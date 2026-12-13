import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, test } from "node:test";

import { bundlePlugin, createZip } from "../scripts/bundle-plugin.mjs";
import { findEndRecord, readZipEntries } from "../scripts/test-zips.mjs";
import { ToolingError } from "../scripts/tooling.mjs";
import { repositoryRoot } from "./repository-files.mjs";

const FIXTURE = join(repositoryRoot, "tests/fixtures/plugins/example-plugin");
const ZIP_NAME = "example-plugin-1.2.3.zip";
const FOLDER = Symbol("folder");
const EXTRAS = {
    "resources/icon.png": Buffer.from(Array.from({ length: 256 }, (_, index) => index)),
    "resources/old": FOLDER,
    "src/windows.lua": "return 1\r\n",
};
const SHIPPED = ["main.lua", "plugin.json", "resources/colours.txt", "resources/icon.png", "src/app.lua", "src/core/numbers.lua", "src/windows.lua"];

const workRoot = mkdtempSync(join(tmpdir(), "bundle-plugin-"));
after(() => rmSync(workRoot, { recursive: true, force: true }));

let copyCount = 0;
const copyPlugin = (changes = {}) => {
    copyCount += 1;
    const root = join(workRoot, `copy-${copyCount}`);
    const folder = join(root, "plugins", "example-plugin");
    cpSync(FIXTURE, folder, { recursive: true });
    for (const [path, content] of Object.entries({ ...EXTRAS, ...changes })) {
        const target = join(folder, path);
        rmSync(target, { recursive: true, force: true });
        if (content === FOLDER) {
            mkdirSync(target, { recursive: true });
        } else if (content !== null) {
            mkdirSync(dirname(target), { recursive: true });
            writeFileSync(target, content);
        }
    }
    return { root, folder, output: join(root, "standalone") };
};

const bundle = (changes) => {
    const copy = copyPlugin(changes);
    return { ...copy, ...bundlePlugin(copy.folder, copy.output) };
};

describe("bundling a plugin", () => {
    test("the same plugin always makes the same bytes, whatever its files' times", () => {
        const first = bundle();
        const second = copyPlugin();
        for (const path of SHIPPED) {
            utimesSync(join(second.folder, path), new Date("2001-02-03T04:05:06Z"), new Date("2001-02-03T04:05:06Z"));
        }
        const { zipPath } = bundlePlugin(second.folder, second.output);
        assert.ok(readFileSync(first.zipPath).equals(readFileSync(zipPath)));
    });

    test("the zip is named from the folder and version, and holds only the shipped entries, sorted, at the root", () => {
        const { zipPath, output, fileCount } = bundle();
        assert.equal(zipPath, `${output}/${ZIP_NAME}`);
        assert.deepEqual(readdirSync(output), [ZIP_NAME]);
        const { entries, problems } = readZipEntries(readFileSync(zipPath));
        assert.deepEqual(problems, []);
        assert.deepEqual(
            entries.map(({ name }) => name),
            SHIPPED,
        );
        assert.equal(fileCount, SHIPPED.length);
    });

    test("unzipping gives the source files byte for byte, binary and CRLF files included", () => {
        const { folder, zipPath } = bundle();
        const { entries } = readZipEntries(readFileSync(zipPath));
        for (const { name, content } of entries) {
            assert.ok(content.equals(readFileSync(join(folder, name))), name);
        }
        assert.equal(entries.find(({ name }) => name === "src/windows.lua").content.toString(), "return 1\r\n");
    });

    test("every entry is dated 1 January 1980, deflated, with a UTF 8 name, made by DOS 2.0, and has no attributes, extras or comments", () => {
        const zip = readFileSync(bundle().zipPath);
        const end = findEndRecord(zip);
        assert.equal(zip.readUInt16LE(end + 20), 0);
        let offset = zip.readUInt32LE(end + 16);
        for (let index = 0; index < zip.readUInt16LE(end + 10); index += 1) {
            const local = zip.readUInt32LE(offset + 42);
            const central = [4, 6, 8, 10, 12, 14, 30, 32, 34, 36].map((field) => zip.readUInt16LE(offset + field));
            assert.deepEqual([...central, zip.readUInt32LE(offset + 38)], [20, 20, 0x0800, 8, 0, 0x21, 0, 0, 0, 0, 0]);
            assert.deepEqual(
                [4, 6, 8, 10, 12, 28].map((field) => zip.readUInt16LE(local + field)),
                [20, 0x0800, 8, 0, 0x21, 0],
            );
            offset += 46 + zip.readUInt16LE(offset + 28);
        }
    });
});

describe("what the bundler refuses, writing no zip", () => {
    const REFUSALS = [
        ["no plugin.json", { "plugin.json": null }, /There is no plugin\.json in /],
        ["a plugin.json that isn't JSON", { "plugin.json": "{" }, /plugin\.json is not valid JSON/],
        ["a plugin.json that isn't an object", { "plugin.json": "[]" }, /plugin\.json must hold a JSON object/],
        ["no name", { "plugin.json": '{ "version": "1.2.3" }' }, /plugin\.json's name, missing, must be text that isn't empty/],
        ["an empty name", { "plugin.json": '{ "name": "", "version": "1.2.3" }' }, /plugin\.json's name, "", must be text/],
        ["a name that isn't the folder's", { "plugin.json": '{ "name": "Other Plugin", "version": "1.2.3" }' }, /"Other Plugin", reads as other-plugin, and the folder is example-plugin/],
        ["no version", { "plugin.json": '{ "name": "Example Plugin" }' }, /plugin\.json's version, missing, isn't a plain version/],
        ...["1.0", "v1.0.0", "1.0.0-beta", 1].map((version) => [
            `the version ${JSON.stringify(version)}`,
            { "plugin.json": JSON.stringify({ name: "Example Plugin", version }) },
            /plugin\.json's version, .+, isn't a plain version such as 1\.2\.0/,
        ]),
        ["no main.lua", { "main.lua": null }, /There's no main\.lua/],
        ["an src holding only empty folders", { src: null, "src/empty": FOLDER }, /src holds no files/],
        ["Lua outside the shipped entries", { "tests/check.lua": "return true\n" }, /tests\/check\.lua is Lua outside main\.lua, plugin\.json, resources, src/],
        [
            "hidden, system and temporary files",
            { "src/.DS_Store": "x", "resources/Thumbs.db": "x", "src/app.lua.bak": "x" },
            [/resources\/Thumbs\.db is a hidden/, /src\/\.DS_Store is a hidden/, /src\/app\.lua\.bak is a hidden/],
        ],
    ];

    for (const [description, changes, patterns] of REFUSALS) {
        test(description, () => {
            const { folder, output } = copyPlugin(changes);
            assert.throws(
                () => bundlePlugin(folder, output),
                (error) => {
                    assert.ok(error instanceof ToolingError);
                    for (const pattern of [patterns].flat()) {
                        assert.match(error.message, pattern);
                    }
                    return true;
                },
            );
            assert.ok(!existsSync(output));
        });
    }

    test("no plugin folder", () => {
        assert.throws(() => bundlePlugin(join(workRoot, "nowhere"), join(workRoot, "unused")), /There is no plugin folder at /);
    });

    test("a symbolic link", () => {
        const { folder, output } = copyPlugin();
        symlinkSync(join(folder, "src", "core"), join(folder, "src", "linked"), "junction");
        assert.throws(() => bundlePlugin(folder, output), /src\/linked is a symbolic link/);
    });

    test("a refused bundle leaves an earlier zip of the same version alone, and no partial file", () => {
        const { folder, output } = copyPlugin();
        bundlePlugin(folder, output);
        const earlier = readFileSync(join(output, ZIP_NAME));
        writeFileSync(join(folder, "src", ".hidden"), "x");
        assert.throws(() => bundlePlugin(folder, output), /src\/\.hidden is a hidden/);
        assert.deepEqual(readdirSync(output), [ZIP_NAME]);
        assert.ok(readFileSync(join(output, ZIP_NAME)).equals(earlier));
    });

    test("more files, or a bigger file, than a zip without zip64 can hold", () => {
        const tooMany = Array.from({ length: 65536 }, (_, index) => ({ name: `file-${index}`, content: Buffer.alloc(0) }));
        assert.throws(() => createZip(tooMany), /holds at most 65535 files, and this plugin has 65536/);
        assert.throws(() => createZip([{ name: "huge.bin", content: { length: 2 ** 32 } }]), /huge\.bin is over 4 GiB/);
    });
});

describe("the bin run as a process, from a repository's root", () => {
    const run = (cwd, args) => spawnSync(process.execPath, [join(repositoryRoot, "scripts/bundle-plugin.mjs"), ...args], { cwd, encoding: "utf8" });

    test("it writes standalone/<folder>-<version>.zip and says so", () => {
        const { root } = copyPlugin();
        const result = run(root, ["plugins/example-plugin"]);
        assert.equal(result.status, 0, result.stderr);
        assert.equal(result.stdout, `Wrote standalone/${ZIP_NAME} with ${SHIPPED.length} files, and read it back.\n`);
        assert.ok(existsSync(join(root, "standalone", ZIP_NAME)));
    });

    test("a refused plugin, or anything but one folder, exits 1 with the reason", () => {
        const { root } = copyPlugin({ "main.lua": null });
        const refused = run(root, ["plugins/example-plugin"]);
        assert.equal(refused.status, 1);
        assert.match(refused.stderr, /There's no main\.lua/);
        for (const args of [[], ["plugins/a", "plugins/b"], ["--check"]]) {
            const result = run(root, args);
            assert.equal(result.status, 1, args.join(" "));
            assert.match(result.stderr, /^Usage: bundle-plugin <plugin folder>$/m);
        }
    });
});
