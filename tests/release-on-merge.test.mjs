import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";

import { planMergeRelease, readNameList, readTagList, summaryLines } from "../scripts/release-on-merge.mjs";
import { repositoryRoot } from "./repository-files.mjs";

const MERGE = "a".repeat(40);
const OLDER = "b".repeat(40);
const CHANGELOG = "# Changelog\n\n## v1.2.0\n\nNew.\n\n## v1.1.0\n\nOld.\n";
const TAGS = [
    { name: "v1.0.0", sha: "c".repeat(40) },
    { name: "v1.1.0", sha: OLDER },
];
const RELEASED = new Set(["v1.0.0", "v1.1.0"]);
const plan = (changes = {}) =>
    planMergeRelease({ versionFile: "package.json", version: "1.2.0", tags: TAGS, released: RELEASED, commit: MERGE, changelog: CHANGELOG, ...changes });
const failure = (result) => result.rows.at(-1).result;

const workRoot = mkdtempSync(join(tmpdir(), "release-on-merge-"));
after(() => rmSync(workRoot, { recursive: true, force: true }));

describe("deciding what a merge releases", () => {
    test("a higher version with its changelog section is released, after every check passes", () => {
        const result = plan();
        assert.equal(result.outcome, "release");
        assert.deepEqual([result.tag, result.version, result.release], ["v1.2.0", "1.2.0", true]);
        assert.ok(result.rows.every(({ result: row }) => row.startsWith("Passed")));
        assert.equal(result.message, "Tagging v1.2.0 at `aaaaaaaaaaaa`, then releasing it.");
    });

    test("the messages name the version file the version came from", () => {
        const versionFile = "plugins/example/plugin.json";
        assert.match(failure(plan({ versionFile, version: "1.2" })), /^\*\*Failed\.\*\* plugins\/example\/plugin\.json's version is `1\.2`/);
        assert.equal(plan({ versionFile, version: "1.1.0" }).message, "plugins/example/plugin.json is still at 1.1.0, which v1.1.0 released, so this merge releases nothing.");
    });

    test("a merge that leaves the version alone releases nothing, and passes", () => {
        const result = plan({ version: "1.1.0" });
        assert.equal(result.outcome, "unchanged");
        assert.equal(result.release, false);
        assert.match(result.message, /still at 1\.1\.0, which v1\.1\.0 released, so this merge releases nothing/);
    });

    test("a version that isn't plain X.Y.Z is refused", () => {
        for (const version of ["1.2", "1.2.0-rc.1", "v1.2.0", undefined]) {
            const result = plan({ version });
            assert.equal(result.outcome, "refused", String(version));
            assert.match(failure(result), /a release needs a plain version such as 1\.2\.0/);
        }
    });

    test("a version that isn't higher than the newest tag is refused", () => {
        assert.match(failure(plan({ version: "1.0.5" })), /1\.0\.5 isn't higher than the newest tag, v1\.1\.0/);
        assert.match(failure(plan({ version: "1.10.0", changelog: "## v1.10.0\n\nA.\n" })), /^Passed/);
    });

    test("a tag for the version that already exists is refused, whether it was released or not", () => {
        assert.match(failure(plan({ version: "1.0.0" })), /v1\.0\.0 already exists, at `cccccccccccc`/);
        const tags = [...TAGS, { name: "v1.2.0", sha: OLDER }, { name: "v1.3.0", sha: OLDER }];
        assert.match(failure(plan({ tags, released: new Set([...RELEASED, "v1.2.0", "v1.3.0"]) })), /v1\.2\.0 already exists, at `bbbbbbbbbbbb`, so this commit can't have it/);
        assert.match(failure(plan({ tags: tags.slice(0, 3) })), /v1\.2\.0 at `bbbbbbbbbbbb` has a tag and no published release/);
        assert.match(failure(plan({ tags: tags.slice(0, 3), preview: true })), /v1\.2\.0 already exists, at `bbbbbbbbbbbb`, so this commit can't have it/);
    });

    test("a tag an earlier attempt made at this commit is finished, not refused", () => {
        const result = plan({ tags: [...TAGS, { name: "v1.2.0", sha: MERGE }] });
        assert.equal(result.outcome, "release");
        assert.match(result.rows[2].result, /An earlier attempt made v1\.2\.0 at this commit/);
    });

    test("another tag with no published release stops every merge, ending with finish that release first", () => {
        const result = plan({ version: "1.1.0", released: new Set(["v1.0.0"]) });
        assert.equal(result.outcome, "refused");
        assert.match(failure(result), /v1\.1\.0 at `bbbbbbbbbbbb` has a tag and no published release\. Rerun the failed jobs/);
        assert.equal(result.message, "Nothing was tagged or released. Finish that release first.");
        assert.match(failure(plan({ released: new Set() })), /v1\.0\.0 at `cccccccccccc`, v1\.1\.0 at `bbbbbbbbbbbb` have tags and no published release/);
    });

    test("a missing or misplaced changelog section, or an unreadable changelog, is refused", () => {
        assert.match(failure(plan({ changelog: "## v1.1.0\n\nOld.\n" })), /CHANGELOG\.md has no v1\.2\.0 section\. Add one at the top, above v1\.1\.0/);
        assert.match(failure(plan({ changelog: "## v1.3.0\n\nA.\n\n## v1.2.0\n\nB.\n" })), /its newest section is v1\.3\.0\. Put v1\.2\.0 at the top/);
        assert.match(failure(plan({ changelog: null })), /It has no version sections/);
        assert.match(failure(plan({ changelog: "## Next\n\nA.\n" })), /must be a version heading/);
        assert.equal(plan({ changelog: null }).message, "Nothing was tagged or released. Fix it in a pull request, and merging that releases it.");
    });

    test("a preview never checks for half done releases, and says what merging would do", () => {
        assert.equal(plan({ preview: true, released: new Set() }).message, "Merging this pull request releases v1.2.0, once the checks on main pass.");
        assert.match(plan({ preview: true, version: "1.1.0" }).message, /doesn't change the version/);
        assert.equal(plan({ preview: true, version: "1.0.5" }).message, "Merging this pull request would release nothing. Fix it here first.");
    });
});

describe("reading the lists from the API, and the summary", () => {
    test("only plain v tags are kept, with their commits", () => {
        const text = `refs/tags/v1.0.0 ${OLDER}\nrefs/tags/v1.1.0-rc.1 ${OLDER}\nrefs/tags/name/v1.0.0 ${OLDER}\n\n`;
        assert.deepEqual(readTagList(text), [{ name: "v1.0.0", sha: OLDER }]);
        assert.deepEqual([...readNameList("v1.0.0\r\n\nv1.1.0\n")], ["v1.0.0", "v1.1.0"]);
    });

    test("the summary is a table of the checks, then what happens, in bold when refused", () => {
        const lines = summaryLines(plan({ version: "1.0.5" }));
        assert.equal(lines[0], "### Release on merge");
        assert.equal(lines[2], "| Check | Result |");
        assert.match(lines.at(-1), /^\*\*Nothing was tagged or released\./);
        assert.doesNotMatch(summaryLines(plan()).at(-1), /\*\*/);
    });
});

describe("the script run as a process, the way the workflow runs it", () => {
    const run = (name, args, { cwd = repositoryRoot, tags = `refs/tags/v1.0.0 ${OLDER}\n`, releases = "v1.0.0\n" } = {}) => {
        const output = join(workRoot, `${name}-output.txt`);
        writeFileSync(output, "");
        writeFileSync(join(workRoot, "tags.txt"), tags);
        writeFileSync(join(workRoot, "releases.txt"), releases);
        const result = spawnSync(
            process.execPath,
            [join(repositoryRoot, "scripts/release-on-merge.mjs"), ...args, "--tags", join(workRoot, "tags.txt"), "--releases", join(workRoot, "releases.txt")],
            { cwd, encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: "" } },
        );
        return { ...result, output: readFileSync(output, "utf8") };
    };

    test("a plugin.json at 1.0.0 with a v1.0.0 changelog section, in a repository with no tags, releases v1.0.0", () => {
        const plugin = join(workRoot, "plugin-repository");
        mkdirSync(join(plugin, "plugins/example"), { recursive: true });
        writeFileSync(join(plugin, "plugins/example/plugin.json"), '{ "name": "Example", "version": "1.0.0" }\n');
        writeFileSync(join(plugin, "CHANGELOG.md"), "# Changelog\n\n## v1.0.0\n\n### Added\n\n- The first release.\n");
        const options = { cwd: plugin, tags: "", releases: "" };
        const result = run("plugin", ["--version-file", "plugins/example/plugin.json", "--commit", MERGE], options);
        assert.equal(result.status, 0, result.stderr);
        assert.equal(result.output, "release=true\ntag=v1.0.0\nversion=1.0.0\n");
        assert.match(result.stdout, /\| The version is higher than the newest tag \| Passed\. There are no release tags yet\. \|/);
        const missing = run("missing", ["--version-file", "plugins/missing/plugin.json", "--preview"], options);
        assert.equal(missing.status, 1);
        assert.match(missing.stdout, /plugins\/missing\/plugin\.json's version is `missing`/);
    });

    test("with no --version-file it reads this repository's package.json and CHANGELOG.md, and writes the outputs", () => {
        const result = run("release", ["--commit", MERGE]);
        assert.equal(result.status, 0, result.stderr);
        const version = JSON.parse(readFileSync(join(repositoryRoot, "package.json"), "utf8")).version;
        assert.equal(result.output, `release=true\ntag=v${version}\nversion=${version}\n`);
    });

    test("it needs a full commit SHA unless it previews, and both lists to exist", () => {
        assert.equal(run("short", ["--commit", "main"]).status, 1);
        assert.equal(run("preview", ["--preview"]).status, 0);
        const missing = spawnSync(process.execPath, ["scripts/release-on-merge.mjs", "--preview", "--tags", join(workRoot, "none.txt"), "--releases", join(workRoot, "none.txt")], {
            cwd: repositoryRoot,
            encoding: "utf8",
        });
        assert.equal(missing.status, 1);
        assert.match(missing.stderr, /There is no .*none\.txt to read\./);
    });
});
