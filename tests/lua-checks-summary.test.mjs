import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";

import {
    DIFF_LINE_LIMIT,
    FILES_TO_FIX_ONE_BY_ONE,
    ISSUE_LIMIT,
    MARKER,
    buildLuaSummary,
    cleanOutput,
    luacheckSection,
    styluaSection,
} from "../scripts/lua-checks-summary.mjs";
import { repositoryRoot } from "./repository-files.mjs";

const ESCAPE = String.fromCharCode(27);
const workRoot = mkdtempSync(join(tmpdir(), "lua-checks-summary-"));
after(() => rmSync(workRoot, { recursive: true, force: true }));

const STYLUA_FAILURE = [
    "Diff in plugins/core/init.lua:",
    "1   1    | local unused = 1",
    "2        |-local function add(first,second)",
    "    2    |+local function add(first, second)",
    "Diff in tests/sample_selftest.lua:",
    "3        |-return first+second",
    "    3    |+    return first + second",
].join("\n");

const LUACHECK_FAILURE = [
    "Checking plugins/core/init.lua                    2 warnings",
    "",
    "    plugins/core/init.lua:1:7: unused variable 'unused'",
    "    plugins/core/init.lua:9:1: setting non-standard global variable 'Thing'",
    "",
    "Checking tests/sample_selftest.lua               1 error",
    "",
    "    tests/sample_selftest.lua:4:3: expected 'end' near <eof>",
    "",
    "Total: 2 warnings / 1 error in 2 files",
].join("\n");

const LUACHECK_SUCCESS = ["Checking plugins/core/init.lua                    OK", "", "Total: 0 warnings / 0 errors in 1 file"].join("\n");

const tool = (overrides) => ({ enabled: true, outcome: "success", output: "", config: "stylua.toml", paths: ".", ...overrides });

const EMOJI = /\p{Extended_Pictographic}/u;

describe("the summary as a whole", () => {
    const summary = buildLuaSummary({
        stylua: tool({ outcome: "failure", output: STYLUA_FAILURE }),
        luacheck: tool({ outcome: "failure", output: LUACHECK_FAILURE, config: ".luacheckrc", paths: "plugins tests" }),
    });

    test("it starts with the marker the comment is found by, then the heading", () => {
        assert.equal(MARKER, "<!-- lua-checks-summary -->");
        assert.ok(summary.startsWith(`${MARKER}\n### Lua formatting and lint\n`));
    });

    test("it is plain text: ASCII only, no emoji", () => {
        assert.doesNotMatch(summary, EMOJI);
        assert.doesNotMatch(summary, /[^\x00-\x7e]/);
    });

    test("both tools have a section, StyLua first", () => {
        assert.ok(summary.indexOf("#### StyLua formatting: failed") < summary.indexOf("#### Luacheck lint: failed"));
    });
});

describe("the StyLua section", () => {
    test("a pass names what was checked and with which config", () => {
        assert.deepEqual(styluaSection(tool({ paths: "plugins tests" })), [
            "#### StyLua formatting: passed",
            "",
            "StyLua checked `plugins tests` with `stylua.toml`.",
        ]);
    });

    test("a failure lists each file and the command that fixes just those files", () => {
        const section = styluaSection(tool({ outcome: "failure", output: STYLUA_FAILURE })).join("\n");
        assert.match(section, /Files needing formatting \(2\):\n\n- `plugins\/core\/init\.lua`\n- `tests\/sample_selftest\.lua`\n/);
        assert.match(section, /Run `npx stylua --config-path stylua\.toml plugins\/core\/init\.lua tests\/sample_selftest\.lua` to fix just these files\./);
        assert.match(section, /<details><summary>Show the formatting diff<\/summary>\n\n```diff\nDiff in plugins\/core\/init\.lua:/);
    });

    test("more files than can be listed in one command get the command for every checked path", () => {
        const output = Array.from({ length: FILES_TO_FIX_ONE_BY_ONE + 1 }, (_, index) => `Diff in file${index}.lua:\n-a\n+b`).join("\n");
        const section = styluaSection(tool({ outcome: "failure", output, paths: "plugins tests" })).join("\n");
        assert.match(section, /Files needing formatting \(11\)/);
        assert.match(section, /Run `npx stylua --config-path stylua\.toml plugins tests` to fix every file StyLua checks\./);
    });

    test("when StyLua found .editorconfig itself, or nothing at all, the fix command needs no config flag", () => {
        for (const [config, named] of [[".editorconfig", "`.editorconfig`"], ["", "its defaults"]]) {
            assert.equal(styluaSection(tool({ config }))[2], `StyLua checked \`.\` with ${named}.`);
            const section = styluaSection(tool({ outcome: "failure", output: STYLUA_FAILURE, config })).join("\n");
            assert.match(section, /Run `npx stylua plugins\/core\/init\.lua tests\/sample_selftest\.lua` to fix just these files\./, config);
        }
    });

    test("a long diff is cut, and the cut is said", () => {
        const output = ["Diff in big.lua:", ...Array.from({ length: DIFF_LINE_LIMIT + 50 }, (_, index) => `+line ${index}`)].join("\n");
        const section = styluaSection(tool({ outcome: "failure", output })).join("\n");
        assert.match(section, new RegExp(`This is the first ${DIFF_LINE_LIMIT} of ${DIFF_LINE_LIMIT + 51} lines of the diff`));
        assert.doesNotMatch(section, new RegExp(`\\+line ${DIFF_LINE_LIMIT + 10}\\b`));
    });

    test("a failure naming no file shows StyLua's own output instead", () => {
        const section = styluaSection(tool({ outcome: "failure", output: "error: could not parse broken.lua" })).join("\n");
        assert.match(section, /StyLua failed without naming anything to fix/);
        assert.match(section, /```\nerror: could not parse broken\.lua\n```/);
    });

    test("a failure with no output at all says so", () => {
        assert.match(styluaSection(tool({ outcome: "failure", output: "" })).join("\n"), /StyLua failed and left no output/);
    });

    test("switched off and not reached read differently", () => {
        assert.match(styluaSection(tool({ enabled: false, outcome: "skipped" })).join("\n"), /StyLua is switched off for this repository\./);
        assert.match(styluaSection(tool({ outcome: "skipped" })).join("\n"), /StyLua did not run, because an earlier step failed/);
        assert.match(styluaSection(tool({ outcome: "" })).join("\n"), /#### StyLua formatting: not run/);
    });
});

describe("the Luacheck section", () => {
    test("a pass gives Luacheck's totals", () => {
        assert.deepEqual(luacheckSection(tool({ output: LUACHECK_SUCCESS, config: ".luacheckrc", paths: "plugins" })), [
            "#### Luacheck lint: passed",
            "",
            "Luacheck checked `plugins` with `.luacheckrc`.",
            "Luacheck found 0 warnings and 0 errors in 1 file.",
        ]);
    });

    test("a failure gives the totals, then each problem grouped under its file", () => {
        const section = luacheckSection(tool({ outcome: "failure", output: LUACHECK_FAILURE })).join("\n");
        assert.match(section, /Luacheck found 2 warnings and 1 error in 2 files\./);
        assert.ok(
            section.includes(
                [
                    "`plugins/core/init.lua`:",
                    "",
                    "- line 1, column 7: unused variable 'unused'",
                    "- line 9, column 1: setting non-standard global variable 'Thing'",
                    "",
                    "`tests/sample_selftest.lua`:",
                    "",
                    "- line 4, column 3: expected 'end' near <eof>",
                ].join("\n"),
            ),
            section,
        );
    });

    test("a problem keeps its code when Luacheck shows codes", () => {
        const output = [
            "Checking plugins/core/init.lua                    1 warning",
            "",
            "    plugins/core/init.lua:1:7: (W211) unused variable 'unused'",
            "",
            "Checking tests/sample_selftest.lua               1 error",
            "",
            "    tests/sample_selftest.lua:4:3: (E011) expected 'end' near <eof>",
            "",
            "Total: 1 warning / 1 error in 2 files",
        ].join("\n");
        assert.deepEqual(luacheckSection(tool({ outcome: "failure", output })), [
            "#### Luacheck lint: failed",
            "",
            "Luacheck found 1 warning and 1 error in 2 files.",
            "",
            "`plugins/core/init.lua`:",
            "",
            "- line 1, column 7: (W211) unused variable 'unused'",
            "",
            "`tests/sample_selftest.lua`:",
            "",
            "- line 4, column 3: (E011) expected 'end' near <eof>",
        ]);
    });

    test("only the first problems are listed, and the rest are counted", () => {
        const output = [...Array.from({ length: ISSUE_LIMIT + 5 }, (_, index) => `    a.lua:${index + 1}:1: unused variable 'x${index}'`), "Total: 25 warnings / 0 errors in 1 file"].join("\n");
        const section = luacheckSection(tool({ outcome: "failure", output })).join("\n");
        assert.match(section, /line 20, column 1/);
        assert.doesNotMatch(section, /line 21, column 1/);
        assert.match(section, /And 5 more; the job log has all of them\./);
    });

    test("a failure listing no problem shows Luacheck's own output", () => {
        const section = luacheckSection(tool({ outcome: "failure", output: "Critical error: cannot open .luacheckrc" })).join("\n");
        assert.match(section, /Luacheck failed without naming anything to fix/);
        assert.match(section, /Critical error: cannot open \.luacheckrc/);
    });

    test("switched off reads as switched off", () => {
        assert.match(luacheckSection(tool({ enabled: false, outcome: "skipped" })).join("\n"), /Luacheck is switched off/);
    });
});

describe("cleaning tool output", () => {
    test("colour codes and Windows line endings are taken out", () => {
        assert.equal(cleanOutput(`${ESCAPE}[31mred${ESCAPE}[0m\r\nnext`), "red\nnext");
    });
});

describe("the script run as a process, the way the workflow runs it", () => {
    test("it reads the settings and output files from the environment and writes the summary", () => {
        const styluaOutput = join(workRoot, "stylua.txt");
        const summaryPath = join(workRoot, "summary.md");
        writeFileSync(styluaOutput, `${ESCAPE}[1m${STYLUA_FAILURE}${ESCAPE}[0m`, "utf8");
        const run = spawnSync(process.execPath, ["scripts/lua-checks-summary.mjs", summaryPath], {
            cwd: repositoryRoot,
            encoding: "utf8",
            env: {
                ...process.env,
                STYLUA_ENABLED: "true",
                STYLUA_OUTCOME: "failure",
                STYLUA_OUTPUT: styluaOutput,
                STYLUA_CONFIG: "stylua.toml",
                STYLUA_PATHS: ".",
                LUACHECK_ENABLED: "false",
                LUACHECK_OUTCOME: "skipped",
                LUACHECK_OUTPUT: join(workRoot, "missing.txt"),
            },
        });
        assert.equal(run.status, 0, run.stderr);
        const summary = readFileSync(summaryPath, "utf8");
        assert.match(summary, /Files needing formatting \(2\)/);
        assert.match(summary, /Luacheck is switched off for this repository\./);
        assert.ok(!summary.includes(ESCAPE));
    });

    test("without a summary path it exits 1 with its usage", () => {
        const run = spawnSync(process.execPath, ["scripts/lua-checks-summary.mjs"], { cwd: repositoryRoot, encoding: "utf8" });
        assert.equal(run.status, 1);
        assert.match(run.stderr, /^Usage: node lua-checks-summary\.mjs/);
    });
});
