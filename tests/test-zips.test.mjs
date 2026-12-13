import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { crc32, deflateRawSync } from "node:zlib";

import { filesFrom, findEndRecord, readZipEntries, testZip, testZipFiles } from "../scripts/test-zips.mjs";
import { ToolingError } from "../scripts/tooling.mjs";
import { repositoryRoot } from "./repository-files.mjs";

const workRoot = mkdtempSync(join(tmpdir(), "test-zips-"));
after(() => rmSync(workRoot, { recursive: true, force: true }));

const makeZip = (entries, { comment = "" } = {}) => {
    const locals = [];
    const directory = [];
    let offset = 0;
    for (const { name, content, method = 8, crcOverride, flags = 0 } of entries) {
        const data = Buffer.from(content);
        const stored = method === 8 ? deflateRawSync(data) : data;
        const nameBytes = Buffer.from(name);
        const crc = crcOverride ?? crc32(data) >>> 0;
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(20, 4);
        local.writeUInt16LE(flags, 6);
        local.writeUInt16LE(method, 8);
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(stored.length, 18);
        local.writeUInt32LE(data.length, 22);
        local.writeUInt16LE(nameBytes.length, 26);
        locals.push(local, nameBytes, stored);
        const central = Buffer.alloc(46);
        central.writeUInt32LE(0x02014b50, 0);
        central.writeUInt16LE(20, 4);
        central.writeUInt16LE(20, 6);
        central.writeUInt16LE(flags, 8);
        central.writeUInt16LE(method, 10);
        central.writeUInt32LE(crc, 16);
        central.writeUInt32LE(stored.length, 20);
        central.writeUInt32LE(data.length, 24);
        central.writeUInt16LE(nameBytes.length, 28);
        central.writeUInt32LE(offset, 42);
        directory.push(central, nameBytes);
        offset += local.length + nameBytes.length + stored.length;
    }
    const directoryBytes = Buffer.concat(directory);
    const commentBytes = Buffer.from(comment);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(directoryBytes.length, 12);
    end.writeUInt32LE(offset, 16);
    end.writeUInt16LE(commentBytes.length, 20);
    return Buffer.concat([...locals, directoryBytes, end, commentBytes]);
};

const GOOD_ENTRIES = [
    { name: "plugin/", content: "", method: 0 },
    { name: "plugin/init.lua", content: "return {}\n".repeat(50) },
    { name: "plugin/readme.txt", content: "stored as it is", method: 0 },
];

describe("reading a zip back", () => {
    test("a good zip with deflated, stored and folder entries reads back cleanly", () => {
        assert.deepEqual(testZip(makeZip(GOOD_ENTRIES)), { entries: 3, problems: [] });
    });

    test("each entry that reads back cleanly comes with its name and bytes", () => {
        const { entryCount, entries, problems } = readZipEntries(makeZip(GOOD_ENTRIES));
        assert.deepEqual([entryCount, problems], [3, []]);
        assert.deepEqual(
            entries.map(({ name, content }) => [name, content.toString()]),
            GOOD_ENTRIES.map(({ name, content }) => [name, content]),
        );
    });

    test("a zip with a comment after its end record is still found", () => {
        const zip = makeZip(GOOD_ENTRIES, { comment: "built for a release" });
        assert.equal(findEndRecord(zip), zip.length - 22 - "built for a release".length);
        assert.deepEqual(testZip(zip).problems, []);
    });

    test("an empty zip has no entries and no problems", () => {
        assert.deepEqual(testZip(makeZip([])), { entries: 0, problems: [] });
    });

    test("a changed byte in a deflated entry is caught", () => {
        const zip = makeZip([{ name: "a.lua", content: "local value = 1\n".repeat(40) }]);
        const damaged = Buffer.from(zip);
        damaged[30 + "a.lua".length + 3] ^= 0xff;
        assert.equal(testZip(damaged).problems.length, 1);
        assert.match(testZip(damaged).problems[0], /^a\.lua (does not inflate|reads back)/);
    });

    test("a wrong CRC is caught and both values are named", () => {
        const { problems } = testZip(makeZip([{ name: "a.txt", content: "hello", method: 0, crcOverride: 0x12345678 }]));
        assert.equal(problems.length, 1);
        assert.match(problems[0], /^a\.txt reads back with CRC [0-9a-f]{8}, and the zip records 12345678\.$/);
    });

    test("a cut short file, or one that is not a zip, is named as such", () => {
        const zip = makeZip(GOOD_ENTRIES);
        for (const buffer of [zip.subarray(0, zip.length - 10), Buffer.from("not a zip at all"), Buffer.alloc(0)]) {
            assert.deepEqual(testZip(buffer).problems, ["It has no end of central directory record, so it is not a zip or it is cut short."]);
        }
    });

    test("an encrypted entry and an unknown compression method are refused", () => {
        assert.match(testZip(makeZip([{ name: "secret.txt", content: "x", method: 0, flags: 1 }])).problems[0], /secret\.txt is encrypted/);
        assert.match(testZip(makeZip([{ name: "odd.bin", content: "x", method: 14 }])).problems[0], /odd\.bin uses compression method 14/);
    });
});

describe("testing named files", () => {
    test("the files come from the arguments, or one per line from FILES", () => {
        assert.deepEqual(filesFrom(["a.zip", " b.zip "], {}), ["a.zip", "b.zip"]);
        assert.deepEqual(filesFrom([], { FILES: "a.zip\r\n\n  b.zip\n" }), ["a.zip", "b.zip"]);
        assert.deepEqual(filesFrom([], {}), []);
    });

    test("no files at all is refused", () => {
        assert.throws(() => testZipFiles([], () => Buffer.alloc(0)), (error) => error instanceof ToolingError && /nothing to test/.test(error.message));
    });

    test("each file gets a line, and a missing or broken file marks the run failed", () => {
        const files = { "good.zip": makeZip(GOOD_ENTRIES), "one.zip": makeZip([GOOD_ENTRIES[1]]), "bad.zip": Buffer.from("nope") };
        const readFile = (file) => {
            if (!(file in files)) {
                throw new Error("missing");
            }
            return files[file];
        };
        assert.deepEqual(testZipFiles(["good.zip", "one.zip"], readFile), {
            failed: false,
            lines: ["good.zip: 3 entries read back with matching CRCs.", "one.zip: 1 entry reads back with matching CRCs."],
        });
        const result = testZipFiles(["good.zip", "bad.zip", "gone.zip"], readFile);
        assert.equal(result.failed, true);
        assert.deepEqual(result.lines.slice(1), [
            "bad.zip: failed.",
            "  It has no end of central directory record, so it is not a zip or it is cut short.",
            "gone.zip: there is no such file.",
        ]);
    });
});

describe("the script run as a process, the way the test-zips component runs it", () => {
    const run = (environment) =>
        spawnSync(process.execPath, ["scripts/test-zips.mjs"], { cwd: repositoryRoot, encoding: "utf8", env: { ...process.env, ...environment } });

    test("good zips exit 0", () => {
        const path = join(workRoot, "good.zip");
        writeFileSync(path, makeZip(GOOD_ENTRIES));
        const result = run({ FILES: path });
        assert.equal(result.status, 0, result.stderr);
        assert.match(result.stdout, /3 entries read back with matching CRCs/);
    });

    test("a broken zip exits 1", () => {
        const path = join(workRoot, "broken.zip");
        writeFileSync(path, makeZip(GOOD_ENTRIES).subarray(0, 40));
        const result = run({ FILES: path });
        assert.equal(result.status, 1);
        assert.match(result.stderr, /At least one zip did not read back cleanly\./);
    });
});
