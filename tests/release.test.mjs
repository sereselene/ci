import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";

import { missingFiles, resolveAssets, stageAssets } from "../scripts/release-files.mjs";
import { patternForGlob, planRelease } from "../scripts/release-plan.mjs";
import { ToolingError, appendGithubOutput } from "../scripts/tooling.mjs";
import { repositoryRoot } from "./repository-files.mjs";

const workRoot = mkdtempSync(join(tmpdir(), "release-"));
after(() => rmSync(workRoot, { recursive: true, force: true }));

describe("working out the release from its tag", () => {
    test("a v tag gives its version, with or without a name in front", () => {
        assert.deepEqual(planRelease({ tag: "v0.1.4" }), { tag: "v0.1.4", version: "0.1.4", prerelease: false });
        assert.deepEqual(planRelease({ tag: "garden-helper/v1.2.3" }), { tag: "garden-helper/v1.2.3", version: "1.2.3", prerelease: false });
        assert.equal(planRelease({ tag: "v2.0.0-rc.1" }).version, "2.0.0-rc.1");
    });

    test("anything that is not a version tag is refused", () => {
        for (const tag of ["main", "1.2.3", "v1.2", "v01.2.3", "v1.2.3 ", "", undefined, "name/1.2.3"]) {
            assert.throws(() => planRelease({ tag }), (error) => error instanceof ToolingError && /is not a release tag/.test(error.message), String(tag));
        }
    });

    test("prerelease patterns match the version, not the tag", () => {
        assert.equal(planRelease({ tag: "v0.1.4", prereleaseWhen: "0.*" }).prerelease, true);
        assert.equal(planRelease({ tag: "v1.0.0", prereleaseWhen: "0.*" }).prerelease, false);
        assert.equal(planRelease({ tag: "v1.0.0-rc.1", prereleaseWhen: "0.* *-rc.*" }).prerelease, true);
        assert.equal(planRelease({ tag: "v10.0.0", prereleaseWhen: "1.*" }).prerelease, false);
    });

    test("a glob matches the whole version, and only * and ? are special", () => {
        assert.equal(patternForGlob("0.*").test("0.1.4"), true);
        assert.equal(patternForGlob("0.*").test("10.1.4"), false);
        assert.equal(patternForGlob("1.?.0").test("1.5.0"), true);
        assert.equal(patternForGlob("1.0.0").test("1x0x0"), false);
    });
});

describe("collecting the release files", () => {
    test("the tag and version are filled in, and blank lines are dropped", () => {
        assert.deepEqual(
            resolveAssets({ assets: "release/rsprite-${RELEASE_VERSION}.zip\n\n  release/notes-${RELEASE_TAG}.txt  \n", tag: "v0.1.4", version: "0.1.4" }),
            ["release/rsprite-0.1.4.zip", "release/notes-v0.1.4.txt"],
        );
    });

    test("no files at all is refused", () => {
        assert.throws(() => resolveAssets({ assets: "\n \n", tag: "v1.0.0", version: "1.0.0" }), /names no files to release/);
    });

    test("any other $, a path outside the repository, a backslash or two files with one name are each named", () => {
        assert.throws(
            () =>
                resolveAssets({
                    assets: ["release/$(whoami).zip", "${HOME}/a.zip", "/etc/passwd", "../outside.zip", "release\\a.zip", "one/a.zip", "two/a.zip"].join("\n"),
                    tag: "v1.0.0",
                    version: "1.0.0",
                }),
            (error) => {
                assert.ok(error instanceof ToolingError);
                assert.match(error.message, /release\/\$\(whoami\)\.zip uses a \$ other than/);
                assert.match(error.message, /\$\{HOME\}\/a\.zip uses a \$ other than/);
                assert.match(error.message, /\/etc\/passwd must be a path inside the calling repository/);
                assert.match(error.message, /\.\.\/outside\.zip must be a path inside/);
                assert.match(error.message, /release\\a\.zip must be a path inside/);
                assert.match(error.message, /one\/a\.zip and two\/a\.zip have the same file name/);
                return true;
            },
        );
    });

    test("files that were not built are listed", () => {
        assert.deepEqual(missingFiles(["a.zip", "b.zip"], (path) => path === "a.zip"), ["b.zip"]);
    });

    test("staging copies each file under its own name", () => {
        const copies = [];
        assert.deepEqual(stageAssets(["release/a.zip", "notes/b.txt"], "stage", (from, to) => copies.push([from, to])), ["stage/a.zip", "stage/b.txt"]);
        assert.deepEqual(copies, [["release/a.zip", "stage/a.zip"], ["notes/b.txt", "stage/b.txt"]]);
    });
});

describe("writing workflow outputs", () => {
    test("single and multiline values are written the way GitHub reads them", () => {
        const written = [];
        appendGithubOutput({ GITHUB_OUTPUT: "out.txt" }, (path, text) => written.push([path, text]), { version: "1.0.0", zips: "a.zip\nb.zip", prerelease: false });
        assert.deepEqual(written, [
            ["out.txt", "version=1.0.0\n"],
            ["out.txt", "zips<<OUTPUT_ZIPS_END\na.zip\nb.zip\nOUTPUT_ZIPS_END\n"],
            ["out.txt", "prerelease=false\n"],
        ]);
    });

    test("no GITHUB_OUTPUT, or a value holding its own delimiter, is refused", () => {
        assert.throws(() => appendGithubOutput({}, () => {}, { a: "b" }), /GITHUB_OUTPUT is not set/);
        assert.throws(() => appendGithubOutput({ GITHUB_OUTPUT: "o" }, () => {}, { zips: "a\nOUTPUT_ZIPS_END\nb" }), /contains its own delimiter/);
    });
});

describe("the scripts run as processes, the way the release component runs them", () => {
    test("the plan writes the tag, version and prerelease outputs", () => {
        const output = join(workRoot, "plan-output.txt");
        writeFileSync(output, "");
        const run = spawnSync(process.execPath, ["scripts/release-plan.mjs"], {
            cwd: repositoryRoot,
            encoding: "utf8",
            env: { ...process.env, RELEASE_TAG: "v0.1.4", PRERELEASE_WHEN: "0.*", GITHUB_OUTPUT: output },
        });
        assert.equal(run.status, 0, run.stderr);
        assert.equal(readFileSync(output, "utf8"), "tag=v0.1.4\nversion=0.1.4\nprerelease=true\n");
    });

    test("collecting stages the built files and names the zips among them", () => {
        const caller = join(workRoot, "caller");
        mkdirSync(join(caller, "release"), { recursive: true });
        writeFileSync(join(caller, "release", "rsprite-0.1.4.zip"), "zip");
        writeFileSync(join(caller, "release", "notes.md"), "notes");
        const output = join(workRoot, "files-output.txt");
        writeFileSync(output, "");
        const stage = join(workRoot, "stage").split("\\").join("/");
        const run = spawnSync(process.execPath, [join(repositoryRoot, "scripts", "release-files.mjs"), "--stage", stage], {
            cwd: caller,
            encoding: "utf8",
            env: {
                ...process.env,
                ASSETS: "release/rsprite-${RELEASE_VERSION}.zip\nrelease/notes.md",
                RELEASE_TAG: "v0.1.4",
                RELEASE_VERSION: "0.1.4",
                GITHUB_OUTPUT: output,
            },
        });
        assert.equal(run.status, 0, run.stderr);
        assert.ok(existsSync(join(stage, "rsprite-0.1.4.zip")));
        assert.ok(existsSync(join(stage, "notes.md")));
        assert.equal(readFileSync(output, "utf8"), `zips=${stage}/rsprite-0.1.4.zip\n`);
    });

    test("collecting fails and names every file that was not built", () => {
        const run = spawnSync(process.execPath, [join(repositoryRoot, "scripts", "release-files.mjs"), "--stage", join(workRoot, "unused")], {
            cwd: workRoot,
            encoding: "utf8",
            env: { ...process.env, ASSETS: "release/a.zip\nrelease/b.zip", RELEASE_TAG: "v1.0.0", RELEASE_VERSION: "1.0.0", GITHUB_OUTPUT: join(workRoot, "unused.txt") },
        });
        assert.equal(run.status, 1);
        assert.match(run.stderr, /These release files were not built:\n {2}release\/a\.zip\n {2}release\/b\.zip/);
    });
});
