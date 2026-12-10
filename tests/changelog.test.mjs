import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { describe, test } from "node:test";

import { compareVersions, notesFor, parseChangelog } from "../scripts/changelog.mjs";
import { ToolingError } from "../scripts/tooling.mjs";
import { readText, repositoryRoot } from "./repository-files.mjs";

const COMMIT = "0123456789abcdef0123456789abcdef01234567";

describe("this repository's CHANGELOG.md", () => {
    const sections = parseChangelog(readText("CHANGELOG.md"));

    test("its newest section is the version in package.json", () => {
        assert.equal(sections[0].version, JSON.parse(readText("package.json")).version);
    });

    test("it goes back to v1.0.0", () => {
        assert.equal(sections.at(-1).version, "1.0.0");
    });

    test("every section gives release notes", () => {
        for (const { version } of sections) {
            assert.match(notesFor({ sections, version, commit: COMMIT }), /\*\*Full Changelog\*\*: https:\/\/github\.com\/sereselene\/ci\//, version);
        }
    });
});

describe("reading a changelog", () => {
    test("versions compare by number, not as text", () => {
        assert.ok(compareVersions("1.10.0", "1.9.0") > 0);
        assert.ok(compareVersions("2.0.0", "10.0.0") < 0);
        assert.equal(compareVersions("1.2.3", "1.2.3"), 0);
    });

    test("each version heading starts a section, and a heading inside a code fence does not", () => {
        const text = "# Changelog\n\nIntro.\n\n## v1.1.0\n\n```\n## not a heading\n```\n\n## v1.0.0\n\nFirst.\n";
        assert.deepEqual(
            parseChangelog(text).map(({ version }) => version),
            ["1.1.0", "1.0.0"],
        );
    });

    test("a heading that isn't a plain version, an empty section, or sections out of order are each named", () => {
        assert.throws(
            () => parseChangelog("## Unreleased\n\nA.\n\n## v1.0.0\n\n## v1.1.0\n\nB.\n\n## v1.1.0\n\nC.\n"),
            (error) => {
                assert.ok(error instanceof ToolingError);
                assert.match(error.message, /Line 1, "## Unreleased", must be a version heading/);
                assert.match(error.message, /The v1\.0\.0 section is empty\./);
                assert.match(error.message, /v1\.1\.0 comes after v1\.0\.0/);
                assert.match(error.message, /v1\.1\.0 comes after v1\.1\.0/);
                return true;
            },
        );
        assert.throws(() => parseChangelog("# Changelog\n"), /It has no version sections/);
    });
});

describe("writing the release notes", () => {
    const sections = parseChangelog("## v1.1.0\n\n### Added\n\n- A thing.\n\n```\n### kept\n```\n\n## v1.0.0\n\nFirst.\n");

    test("headings move up a level, outside code fences, and the commit and full changelog follow", () => {
        const notes = notesFor({ sections, version: "1.1.0", commit: COMMIT });
        assert.match(notes, /^## Added\n\n- A thing\.\n\n```\n### kept\n```\n\n## Pinning\n/);
        assert.match(notes, new RegExp(`github:sereselene/ci#${COMMIT}\\n`));
        assert.match(notes, /\*\*Full Changelog\*\*: https:\/\/github\.com\/sereselene\/ci\/compare\/v1\.0\.0\.\.\.v1\.1\.0\n$/);
    });

    test("the first release links to its commits, and a missing version is refused", () => {
        assert.match(notesFor({ sections, version: "1.0.0", commit: COMMIT }), /ci\/commits\/v1\.0\.0\n$/);
        assert.throws(() => notesFor({ sections, version: "1.2.0", commit: COMMIT }), /has no v1\.2\.0 section/);
    });

    test("run as a process it prints the notes, and needs the commit in GITHUB_SHA", () => {
        const version = JSON.parse(readText("package.json")).version;
        const run = (sha) =>
            spawnSync(process.execPath, ["scripts/changelog.mjs", "notes", version], {
                cwd: repositoryRoot,
                encoding: "utf8",
                env: { ...process.env, GITHUB_SHA: sha },
            });
        const good = run(COMMIT);
        assert.equal(good.status, 0, good.stderr);
        assert.match(good.stdout, new RegExp(`#${COMMIT}\\n`));
        const bad = run("");
        assert.equal(bad.status, 1);
        assert.match(bad.stderr, /Usage: node changelog\.mjs notes <version>/);
    });
});
