import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { describe, test } from "node:test";

import { compareVersions, notesFor, parseChangelog } from "../scripts/changelog.mjs";
import { ToolingError } from "../scripts/tooling.mjs";
import { readText, repositoryRoot } from "./repository-files.mjs";

const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const CI_URL = "https://github.com/sereselene/ci";
const PLUGIN_URL = "https://github.com/sereselene/example-plugin";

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
            assert.match(notesFor({ sections, version, repositoryUrl: CI_URL, pinnedCommit: COMMIT }), /\*\*Full Changelog\*\*: https:\/\/github\.com\/sereselene\/ci\//, version);
        }
    });

    test("the v1.2.0 notes with pinning are the published v1.2.0 release, byte for byte", () => {
        const commit = "46e71fe0f35603dd72a1f96028db5bc8200c774a";
        const published = [
            "## Added",
            "",
            "- Releases of `sereselene/ci` now happen on their own when a pull request that bumps the version merges. " +
                "The notes come from the new `CHANGELOG.md`, which has every release back to v1.0.0.",
            "- `assets` in `release.yml` is optional. Leave it out for a release with no files, such as a library used by its commit.",
            "",
            "## Upgrading",
            "",
            "Callers that pass `assets` see no difference. No outputs or permissions changed, and no input was removed.",
            "",
            "## Pinning",
            "",
            `Pin every \`sereselene/ci\` reference, and the \`@sereselene/ci\` development dependency, to this release's commit, \`${commit}\`:`,
            "",
            `    npm install --save-dev --save-exact --ignore-scripts github:sereselene/ci#${commit}`,
            "",
            "**Full Changelog**: https://github.com/sereselene/ci/compare/v1.1.0...v1.2.0",
            "",
        ].join("\n");
        assert.equal(notesFor({ sections, version: "1.2.0", repositoryUrl: CI_URL, pinnedCommit: commit }), published);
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

    test("headings move up a level, outside code fences, and with pinning the commit and full changelog follow", () => {
        const notes = notesFor({ sections, version: "1.1.0", repositoryUrl: CI_URL, pinnedCommit: COMMIT });
        assert.match(notes, /^## Added\n\n- A thing\.\n\n```\n### kept\n```\n\n## Pinning\n/);
        assert.match(notes, new RegExp(`github:sereselene/ci#${COMMIT}\\n`));
        assert.match(notes, /\*\*Full Changelog\*\*: https:\/\/github\.com\/sereselene\/ci\/compare\/v1\.0\.0\.\.\.v1\.1\.0\n$/);
    });

    test("without pinning there is no Pinning section, and the link goes to the repository the notes are for", () => {
        const notes = notesFor({ sections, version: "1.1.0", repositoryUrl: PLUGIN_URL });
        assert.equal(notes, "## Added\n\n- A thing.\n\n```\n### kept\n```\n\n**Full Changelog**: https://github.com/sereselene/example-plugin/compare/v1.0.0...v1.1.0\n");
    });

    test("the first release links to its commits, and a missing version is refused", () => {
        assert.match(notesFor({ sections, version: "1.0.0", repositoryUrl: PLUGIN_URL }), /example-plugin\/commits\/v1\.0\.0\n$/);
        assert.throws(() => notesFor({ sections, version: "1.2.0", repositoryUrl: PLUGIN_URL }), /has no v1\.2\.0 section/);
    });

    test("run as a process it prints the notes for the repository it runs in, and needs the commit in GITHUB_SHA only with --pinning", () => {
        const version = JSON.parse(readText("package.json")).version;
        const run = (args, environment) =>
            spawnSync(process.execPath, ["scripts/changelog.mjs", version, ...args], {
                cwd: repositoryRoot,
                encoding: "utf8",
                env: { ...process.env, GITHUB_SERVER_URL: "https://github.com", GITHUB_REPOSITORY: "sereselene/example-plugin", GITHUB_SHA: "", ...environment },
            });
        const pinned = run(["--pinning"], { GITHUB_REPOSITORY: "sereselene/ci", GITHUB_SHA: COMMIT });
        assert.equal(pinned.status, 0, pinned.stderr);
        assert.match(pinned.stdout, new RegExp(`#${COMMIT}\\n\\n\\*\\*Full Changelog\\*\\*: ${CI_URL}/compare/`));
        const plain = run([], {});
        assert.equal(plain.status, 0, plain.stderr);
        assert.doesNotMatch(plain.stdout, /Pinning|github\.com\/sereselene\/ci/);
        assert.match(plain.stdout, new RegExp(`\\*\\*Full Changelog\\*\\*: ${PLUGIN_URL}/compare/`));
        for (const [args, environment] of [[["--pinning"], {}], [["--pin"], {}], [[], { GITHUB_REPOSITORY: "" }]]) {
            const refused = run(args, environment);
            assert.equal(refused.status, 1);
            assert.match(refused.stderr, /Usage: release-notes <version> \[--pinning\]/);
        }
    });
});
