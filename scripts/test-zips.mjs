import { readFileSync } from "node:fs";
import { crc32, inflateRawSync } from "node:zlib";

import { ToolingError, isRunDirectly, runEntryPoint } from "./tooling.mjs";

const END_RECORD = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
const LOCAL_HEADER = 0x04034b50;
const END_RECORD_SIZE = 22;
const DIRECTORY_ENTRY_SIZE = 46;
const LOCAL_HEADER_SIZE = 30;
const LONGEST_COMMENT = 0xffff;
const STORED = 0;
const DEFLATED = 8;
const ENCRYPTED_FLAG = 1;

const hex = (value) => value.toString(16).padStart(8, "0");

export const findEndRecord = (buffer) => {
    const lowest = Math.max(0, buffer.length - END_RECORD_SIZE - LONGEST_COMMENT);
    for (let offset = buffer.length - END_RECORD_SIZE; offset >= lowest; offset -= 1) {
        if (buffer.readUInt32LE(offset) === END_RECORD && offset + END_RECORD_SIZE + buffer.readUInt16LE(offset + 20) === buffer.length) {
            return offset;
        }
    }
    return -1;
};

const readDirectoryEntry = (buffer, offset) => {
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    return {
        flags: buffer.readUInt16LE(offset + 8),
        method: buffer.readUInt16LE(offset + 10),
        crc: buffer.readUInt32LE(offset + 16),
        compressedSize: buffer.readUInt32LE(offset + 20),
        size: buffer.readUInt32LE(offset + 24),
        localOffset: buffer.readUInt32LE(offset + 42),
        name: buffer.toString("utf8", offset + DIRECTORY_ENTRY_SIZE, offset + DIRECTORY_ENTRY_SIZE + nameLength),
        next: offset + DIRECTORY_ENTRY_SIZE + nameLength + extraLength + commentLength,
    };
};

const entryContent = (buffer, entry) => {
    if ((entry.flags & ENCRYPTED_FLAG) !== 0) {
        return { problem: `${entry.name} is encrypted, so it cannot be read back.` };
    }
    const header = entry.localOffset;
    if (header + LOCAL_HEADER_SIZE > buffer.length || buffer.readUInt32LE(header) !== LOCAL_HEADER) {
        return { problem: `${entry.name} has no local header where the central directory says it starts.` };
    }
    const start = header + LOCAL_HEADER_SIZE + buffer.readUInt16LE(header + 26) + buffer.readUInt16LE(header + 28);
    if (start + entry.compressedSize > buffer.length) {
        return { problem: `${entry.name} runs past the end of the file.` };
    }
    const data = buffer.subarray(start, start + entry.compressedSize);
    if (entry.method === STORED) {
        return { content: data };
    }
    if (entry.method !== DEFLATED) {
        return { problem: `${entry.name} uses compression method ${entry.method}, and only stored and deflated entries can be read back.` };
    }
    try {
        return { content: inflateRawSync(data) };
    } catch (error) {
        return { problem: `${entry.name} does not inflate: ${error.message}` };
    }
};

export const readZipEntries = (buffer) => {
    const endRecord = buffer.length >= END_RECORD_SIZE ? findEndRecord(buffer) : -1;
    if (endRecord === -1) {
        return { entryCount: 0, entries: [], problems: ["It has no end of central directory record, so it is not a zip or it is cut short."] };
    }
    const entryCount = buffer.readUInt16LE(endRecord + 10);
    const directoryOffset = buffer.readUInt32LE(endRecord + 16);
    if (entryCount === 0xffff || directoryOffset === 0xffffffff) {
        return { entryCount: 0, entries: [], problems: ["It is a zip64 archive, which this check does not read."] };
    }
    const entries = [];
    const problems = [];
    let offset = directoryOffset;
    for (let index = 0; index < entryCount; index += 1) {
        if (offset + DIRECTORY_ENTRY_SIZE > endRecord || buffer.readUInt32LE(offset) !== DIRECTORY_ENTRY) {
            problems.push(`Entry ${index + 1} of ${entryCount} is missing from the central directory.`);
            break;
        }
        const entry = readDirectoryEntry(buffer, offset);
        offset = entry.next;
        const { content, problem } = entryContent(buffer, entry);
        if (problem !== undefined) {
            problems.push(problem);
        } else if (content.length !== entry.size) {
            problems.push(`${entry.name} reads back as ${content.length} bytes, and the zip records ${entry.size}.`);
        } else if (crc32(content) >>> 0 !== entry.crc) {
            problems.push(`${entry.name} reads back with CRC ${hex(crc32(content) >>> 0)}, and the zip records ${hex(entry.crc)}.`);
        } else {
            entries.push({ name: entry.name, content });
        }
    }
    return { entryCount, entries, problems };
};

export const testZip = (buffer) => {
    const { entryCount, problems } = readZipEntries(buffer);
    return { entries: entryCount, problems };
};

export const filesFrom = (args, environment) => {
    const files = args.length > 0 ? args : (environment.FILES ?? "").split(/\r?\n/);
    return files.map((file) => file.trim()).filter((file) => file !== "");
};

export const testZipFiles = (files, readFile) => {
    if (files.length === 0) {
        throw new ToolingError("No zip files were named, so there is nothing to test.");
    }
    const lines = [];
    let failed = false;
    for (const file of files) {
        let buffer;
        try {
            buffer = readFile(file);
        } catch {
            lines.push(`${file}: there is no such file.`);
            failed = true;
            continue;
        }
        const { entries, problems } = testZip(buffer);
        if (problems.length === 0) {
            lines.push(`${file}: ${entries} ${entries === 1 ? "entry reads" : "entries read"} back with matching CRCs.`);
        } else {
            failed = true;
            lines.push(`${file}: failed.`, ...problems.map((problem) => `  ${problem}`));
        }
    }
    return { failed, lines };
};

if (isRunDirectly(import.meta.url)) {
    runEntryPoint(() => {
        const { failed, lines } = testZipFiles(filesFrom(process.argv.slice(2), process.env), (file) => readFileSync(file));
        for (const line of lines) {
            console.log(line);
        }
        if (failed) {
            throw new ToolingError("At least one zip did not read back cleanly.");
        }
    });
}
