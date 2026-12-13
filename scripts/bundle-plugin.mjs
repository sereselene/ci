#!/usr/bin/env node
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { crc32, deflateRawSync } from "node:zlib";

import { EXACT_VERSION } from "./package-version.mjs";
import { readZipEntries } from "./test-zips.mjs";
import { ToolingError, isRunDirectly, runEntryPoint } from "./tooling.mjs";

const SHIPPED_ENTRIES = ["main.lua", "plugin.json", "resources", "src"];
const OUTPUT_FOLDER = "standalone";
const USAGE = "Usage: bundle-plugin <plugin folder>";

const LOCAL_HEADER = 0x04034b50;
const DIRECTORY_ENTRY = 0x02014b50;
const END_RECORD = 0x06054b50;
const ZIP_VERSION_TWO_ON_DOS = 20;
const UTF8_NAME_FLAG = 0x0800;
const DEFLATED = 8;
const MIDNIGHT = 0;
const FIRST_OF_JANUARY_1980 = (1 << 5) | 1;
const LARGEST_ENTRY_COUNT = 0xffff;
const LARGEST_SIZE = 0xffffffff;
const SYSTEM_FILE_NAMES = ["desktop.ini", "thumbs.db"];
const TEMPORARY_FILE_ENDINGS = ["~", ".bak", ".orig", ".rej", ".swp", ".tmp"];

const isStrayName = (name) =>
    name.startsWith(".") || SYSTEM_FILE_NAMES.includes(name.toLowerCase()) || TEMPORARY_FILE_ENDINGS.some((ending) => name.toLowerCase().endsWith(ending));

const walkFolder = (root) => {
    const files = [];
    const folders = [];
    const links = [];
    const visit = (folder) => {
        for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
            const path = folder === "" ? entry.name : `${folder}/${entry.name}`;
            if (entry.isSymbolicLink()) {
                links.push(path);
            } else if (entry.isDirectory()) {
                folders.push(path);
                visit(path);
            } else {
                files.push(path);
            }
        }
    };
    try {
        visit("");
    } catch {
        throw new ToolingError(`There is no plugin folder at ${root}.`);
    }
    return { files: files.sort(), folders, links };
};

const readManifest = (pluginFolder) => {
    let text;
    try {
        text = readFileSync(join(pluginFolder, "plugin.json"), "utf8");
    } catch {
        throw new ToolingError(`There is no plugin.json in ${pluginFolder}.`);
    }
    let manifest;
    try {
        manifest = JSON.parse(text);
    } catch (error) {
        throw new ToolingError(`${pluginFolder}/plugin.json is not valid JSON: ${error.message}`);
    }
    if (manifest === null || typeof manifest !== "object" || Array.isArray(manifest)) {
        throw new ToolingError(`${pluginFolder}/plugin.json must hold a JSON object.`);
    }
    return { name: manifest.name, version: manifest.version };
};

const checkPlugin = (pluginFolder) => {
    const folderName = basename(resolve(pluginFolder));
    const { files, folders, links } = walkFolder(pluginFolder);
    const { name, version } = readManifest(pluginFolder);
    const shipped = files.filter((path) => SHIPPED_ENTRIES.includes(path.split("/")[0]));
    const problems = [];
    if (typeof name !== "string" || name === "") {
        problems.push(`plugin.json's name, ${JSON.stringify(name) ?? "missing"}, must be text that isn't empty.`);
    } else if (name.toLowerCase().replaceAll(" ", "-") !== folderName) {
        problems.push(`plugin.json's name, "${name}", reads as ${name.toLowerCase().replaceAll(" ", "-")}, and the folder is ${folderName}.`);
    }
    if (typeof version !== "string" || !EXACT_VERSION.test(version)) {
        problems.push(`plugin.json's version, ${JSON.stringify(version) ?? "missing"}, isn't a plain version such as 1.2.0.`);
    }
    if (!files.includes("main.lua")) {
        problems.push("There's no main.lua, and every plugin needs one.");
    }
    if (folders.includes("src") && !shipped.some((path) => path.startsWith("src/"))) {
        problems.push("src holds no files.");
    }
    for (const path of files.filter((file) => file.endsWith(".lua") && !shipped.includes(file))) {
        problems.push(`${path} is Lua outside ${SHIPPED_ENTRIES.join(", ")}, so the zip would leave it out.`);
    }
    for (const path of shipped.filter((file) => file.split("/").some(isStrayName))) {
        problems.push(`${path} is a hidden, system or temporary file, which shouldn't ship.`);
    }
    for (const path of links) {
        problems.push(`${path} is a symbolic link. Put the file itself there instead.`);
    }
    if (problems.length > 0) {
        throw new ToolingError([`${pluginFolder} can't be bundled:`, ...problems.map((problem) => `  ${problem}`)].join("\n"));
    }
    return { folderName, version, shipped };
};

const recordStart = (signature, length) => {
    const record = Buffer.alloc(length);
    record.writeUInt32LE(signature, 0);
    return record;
};

export const createZip = (entries) => {
    if (entries.length > LARGEST_ENTRY_COUNT) {
        throw new ToolingError(`A zip without zip64 holds at most ${LARGEST_ENTRY_COUNT} files, and this plugin has ${entries.length}.`);
    }
    const localParts = [];
    const directoryParts = [];
    let offset = 0;
    for (const { name, content } of entries) {
        if (content.length > LARGEST_SIZE) {
            throw new ToolingError(`${name} is over 4 GiB, which a zip without zip64 can't hold.`);
        }
        const nameBytes = Buffer.from(name, "utf8");
        const deflated = deflateRawSync(content, { level: 9 });
        const sharedFields = Buffer.alloc(26);
        sharedFields.writeUInt16LE(ZIP_VERSION_TWO_ON_DOS, 0);
        sharedFields.writeUInt16LE(UTF8_NAME_FLAG, 2);
        sharedFields.writeUInt16LE(DEFLATED, 4);
        sharedFields.writeUInt16LE(MIDNIGHT, 6);
        sharedFields.writeUInt16LE(FIRST_OF_JANUARY_1980, 8);
        sharedFields.writeUInt32LE(crc32(content), 10);
        sharedFields.writeUInt32LE(deflated.length, 14);
        sharedFields.writeUInt32LE(content.length, 18);
        sharedFields.writeUInt16LE(nameBytes.length, 22);
        const directoryEntry = recordStart(DIRECTORY_ENTRY, 46);
        directoryEntry.writeUInt16LE(ZIP_VERSION_TWO_ON_DOS, 4);
        sharedFields.copy(directoryEntry, 6);
        directoryEntry.writeUInt32LE(offset, 42);
        localParts.push(recordStart(LOCAL_HEADER, 4), sharedFields, nameBytes, deflated);
        directoryParts.push(directoryEntry, nameBytes);
        offset += 30 + nameBytes.length + deflated.length;
    }
    const directory = Buffer.concat(directoryParts);
    if (offset + directory.length > LARGEST_SIZE) {
        throw new ToolingError("The zip would be over 4 GiB, which a zip without zip64 can't hold.");
    }
    const endRecord = recordStart(END_RECORD, 22);
    endRecord.writeUInt16LE(entries.length, 8);
    endRecord.writeUInt16LE(entries.length, 10);
    endRecord.writeUInt32LE(directory.length, 12);
    endRecord.writeUInt32LE(offset, 16);
    return Buffer.concat([...localParts, directory, endRecord]);
};

export const bundlePlugin = (pluginFolder, outputFolder) => {
    const { folderName, version, shipped } = checkPlugin(pluginFolder);
    const entries = shipped.map((path) => ({ name: path, content: readFileSync(join(pluginFolder, path)) }));
    const zipPath = `${outputFolder}/${folderName}-${version}.zip`;
    const partialPath = `${zipPath}.partial`;
    mkdirSync(outputFolder, { recursive: true });
    writeFileSync(partialPath, createZip(entries));
    try {
        const readBack = readZipEntries(readFileSync(partialPath));
        const matches =
            readBack.problems.length === 0 &&
            readBack.entries.length === entries.length &&
            readBack.entries.every((entry, index) => entry.name === entries[index].name && entry.content.equals(entries[index].content));
        if (!matches) {
            throw new ToolingError(["The zip didn't read back as the plugin's files, so it was thrown away.", ...readBack.problems.map((problem) => `  ${problem}`)].join("\n"));
        }
        renameSync(partialPath, zipPath);
    } finally {
        rmSync(partialPath, { force: true });
    }
    return { zipPath, fileCount: entries.length };
};

if (isRunDirectly(import.meta.url)) {
    runEntryPoint(() => {
        const args = process.argv.slice(2);
        if (args.length !== 1 || args[0].startsWith("-")) {
            throw new ToolingError(USAGE);
        }
        const { zipPath, fileCount } = bundlePlugin(args[0], OUTPUT_FOLDER);
        console.log(`Wrote ${zipPath} with ${fileCount} files, and read it back.`);
    });
}
