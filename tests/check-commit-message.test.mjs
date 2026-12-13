import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { USAGE, rulesLocationLine, runCommitMessageCheck, splitArguments } from "../scripts/check-commit-message.mjs";
import { ToolingError } from "../scripts/tooling.mjs";
import { repositoryRoot } from "./repository-files.mjs";

const RULES_PATH = fileURLToPath(new URL("./fixtures/commit-rules/corpus.json", import.meta.url));
const RULES_TEXT = readFileSync(RULES_PATH, "utf8");
const NEWLINE = String.fromCharCode(10);
const workRoot = mkdtempSync(join(tmpdir(), "check-commit-message-"));
after(() => rmSync(workRoot, { recursive: true, force: true }));

const runWith = (args, { files = {}, environment = {} } = {}) => {
    const appended = [];
    const printed = [];
    const exitCode = runCommitMessageCheck(args, {
        readFile: (path) => {
            if (path === "rules.json") {
                return RULES_TEXT;
            }
            if (!(path in files)) {
                throw new Error(`no file at ${path}`);
            }
            return files[path];
        },
        environment,
        appendFile: (path, text) => appended.push([path, text]),
        printError: (line) => printed.push(line),
    });
    return { exitCode, appended, printed };
};

describe("reading the arguments", () => {
    test("the rules path can come before or after the message, and the output flag anywhere", () => {
        assert.deepEqual(splitArguments(["--rules", "r.json", "message.txt"]), {
            rulesPath: "r.json",
            writesGithubOutput: false,
            messageArguments: ["message.txt"],
        });
        assert.deepEqual(splitArguments(["--github-output", "--title-from-env", "PR_TITLE", "--rules", "r.json"]), {
            rulesPath: "r.json",
            writesGithubOutput: true,
            messageArguments: ["--title-from-env", "PR_TITLE"],
        });
    });

    test("no rules path, an empty one, or two of them are refused with the usage line", () => {
        for (const args of [["message.txt"], ["--rules"], ["--rules", "--github-output", "message.txt"], ["--rules", "a.json", "--rules", "b.json", "message.txt"]]) {
            assert.throws(() => splitArguments(args), (error) => error instanceof ToolingError && error.message === USAGE, args.join(" "));
        }
    });
});

describe("checking a commit message file", () => {
    test("a good message passes quietly", () => {
        const { exitCode, printed } = runWith(["--rules", "rules.json", "message.txt"], {
            files: { "message.txt": `ci(repo): replace the commit tooling with Node${NEWLINE}` },
        });
        assert.equal(exitCode, 0);
        assert.deepEqual(printed, []);
    });

    test("a bad message lists each problem and the rules file it was checked against, and exits 1", () => {
        const { exitCode, printed } = runWith(["--rules", "rules.json", "message.txt"], {
            files: { "message.txt": `fix(repo): Harden the checks.${NEWLINE}` },
        });
        assert.equal(exitCode, 1);
        assert.deepEqual(printed, [
            "This message does not pass the commit message check:",
            "  The description must start with a lowercase letter.",
            "  The title ends with punctuation (.).",
            rulesLocationLine("rules.json"),
        ]);
        assert.equal(rulesLocationLine("rules.json"), "The allowed types and scopes, and every other setting, are in rules.json.");
    });

    test("a merge message is skipped and passes", () => {
        const { exitCode } = runWith(["--rules", "rules.json", "message.txt"], { files: { "message.txt": `Merge branch 'main'${NEWLINE}` } });
        assert.equal(exitCode, 0);
    });

    test("a missing message file, a missing rules file or a wrong set of arguments is refused", () => {
        assert.throws(() => runWith(["--rules", "rules.json", "missing.txt"]), (error) => error instanceof ToolingError && /missing\.txt/.test(error.message));
        assert.throws(() => runWith(["--rules", "other.json", "message.txt"]), /There is no commit message rules file at other\.json/);
        assert.throws(() => runWith([]), (error) => error instanceof ToolingError && error.message === USAGE);
        assert.throws(() => runWith(["--rules", "rules.json"]), (error) => error.message === USAGE);
        assert.throws(() => runWith(["--rules", "rules.json", "one.txt", "two.txt"]), ToolingError);
        assert.throws(() => runWith(["--rules", "rules.json", "--title-from-env"]), ToolingError);
    });
});

describe("checking a pull request title from the environment", () => {
    test("the title is read from the named variable", () => {
        const passing = runWith(["--rules", "rules.json", "--title-from-env", "PR_TITLE"], {
            environment: { PR_TITLE: "ci(repo): replace the commit tooling with Node" },
        });
        assert.equal(passing.exitCode, 0);
        const failing = runWith(["--rules", "rules.json", "--title-from-env", "PR_TITLE"], { environment: { PR_TITLE: "Update stuff" } });
        assert.equal(failing.exitCode, 1);
    });

    test("an unset variable is refused", () => {
        assert.throws(() => runWith(["--rules", "rules.json", "--title-from-env", "PR_TITLE"]), (error) => /PR_TITLE is not set/.test(error.message));
    });

    test("with the GitHub output flag it writes the type of a passing title", () => {
        const { exitCode, appended } = runWith(["--rules", "rules.json", "--title-from-env", "PR_TITLE", "--github-output"], {
            environment: { PR_TITLE: "ci(repo): replace the commit tooling with Node", GITHUB_OUTPUT: "output.txt" },
        });
        assert.equal(exitCode, 0);
        assert.deepEqual(appended, [["output.txt", `type=ci${NEWLINE}`]]);
    });

    test("a skipped or failing title writes an empty type, so the label job skips", () => {
        for (const title of ['Revert "ci(repo): replace the commit tooling"', "fixup! ci(repo): x", "Update stuff"]) {
            const { appended } = runWith(["--rules", "rules.json", "--title-from-env", "PR_TITLE", "--github-output"], {
                environment: { PR_TITLE: title, GITHUB_OUTPUT: "output.txt" },
            });
            assert.deepEqual(appended, [["output.txt", `type=${NEWLINE}`]], title);
        }
    });

    test("the GitHub output flag without GITHUB_OUTPUT is refused", () => {
        assert.throws(
            () => runWith(["--rules", "rules.json", "--title-from-env", "PR_TITLE", "--github-output"], { environment: { PR_TITLE: "x" } }),
            (error) => /GITHUB_OUTPUT/.test(error.message),
        );
    });
});

describe("the entry run as a process, the way the hook and the workflow run it", () => {
    const runEntry = (args, environment = {}) =>
        spawnSync(process.execPath, ["scripts/check-commit-message.mjs", ...args], {
            cwd: repositoryRoot,
            encoding: "utf8",
            env: { ...process.env, ...environment },
        });

    test("a failing message file exits 1 and prints the problems", () => {
        const path = join(workRoot, "message.txt");
        writeFileSync(path, `fix(tooling): harden the checks${NEWLINE}`, "utf8");
        const run = runEntry(["--rules", RULES_PATH, path]);
        assert.equal(run.status, 1);
        assert.match(run.stderr, /with an allowed type and an allowed scope/);
        assert.match(run.stderr, /corpus\.json\./);
    });

    test("a passing title from the environment exits 0 and writes its type", () => {
        const outputPath = join(workRoot, "github-output.txt");
        writeFileSync(outputPath, "", "utf8");
        const run = runEntry(["--rules", RULES_PATH, "--title-from-env", "PR_TITLE", "--github-output"], {
            PR_TITLE: "ci(repo): replace the commit tooling with Node",
            GITHUB_OUTPUT: outputPath,
        });
        assert.equal(run.status, 0, run.stdout + run.stderr);
        assert.equal(readFileSync(outputPath, "utf8"), `type=ci${NEWLINE}`);
    });

    test("wrong arguments exit 1 with the usage line", () => {
        const run = runEntry([]);
        assert.equal(run.status, 1);
        assert.match(run.stderr, /^Usage: check-commit-message --rules <rules file>/);
    });

    test("a broken rules file exits 1 and names what is wrong", () => {
        const path = join(workRoot, "broken-rules.json");
        writeFileSync(path, JSON.stringify({ types: ["feat"] }), "utf8");
        const run = runEntry(["--rules", path, "--title-from-env", "PR_TITLE"], { PR_TITLE: "feat(repo): add a thing that works" });
        assert.equal(run.status, 1);
        assert.match(run.stderr, /scopes is missing\./);
    });
});

describe("the package's bin entries", () => {
    test("every bin points at its script, which starts with a shebang so npm can link it", () => {
        const packageJson = JSON.parse(readFileSync(join(repositoryRoot, "package.json"), "utf8"));
        assert.deepEqual(packageJson.bin, {
            "bundle-plugin": "scripts/bundle-plugin.mjs",
            "check-commit-message": "scripts/check-commit-message.mjs",
            "release-notes": "scripts/changelog.mjs",
            "sync-lua-config": "scripts/sync-lua-config.mjs",
        });
        for (const path of Object.values(packageJson.bin)) {
            assert.match(readFileSync(join(repositoryRoot, path), "utf8"), /^#!\/usr\/bin\/env node\n/, path);
        }
    });
});
