import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { listFiles, readText } from "./repository-files.mjs";

const MAXIMUM_LINE_LENGTH = 200;
const BINARY_FILE = /\.(zip|png|jpg|jpeg|gif|ico)$/i;
const SCRIPT_COMMENT = /^\s*(\/\/|\/\*|\*\/)|[;{}()\],]\s*\/\/(\s|$)/;
const HASH_COMMENT = /^\s*#|\s#(\s|$)/;
const HASH_COMMENT_LINE = /^\s*#/;
const LUA_COMMENT = /^\s*--/;
const HASH_CONFIG_FILES = new Set([".gitattributes", ".nvmrc", "CODEOWNERS"]);

const files = listFiles()
    .filter((path) => !BINARY_FILE.test(path))
    .map((path) => ({ path, text: readText(path) }));

const nameOf = (path) => path.split("/").at(-1);
const isMarkdown = (path) => path.endsWith(".md");

export const commentRuleFor = (path) => {
    const name = nameOf(path);
    if (isMarkdown(path)) {
        return null;
    }
    if (/\.(mjs|js)$/.test(name)) {
        return { rule: "no // or /* comments in scripts", pattern: SCRIPT_COMMENT, allowsShebang: true };
    }
    if (/\.ya?ml$/.test(name)) {
        return { rule: "no # comments in YAML, run blocks included", pattern: HASH_COMMENT };
    }
    if (/\.toml$/.test(name) || HASH_CONFIG_FILES.has(name)) {
        return { rule: "no # comment lines in config files", pattern: HASH_COMMENT_LINE };
    }
    if (/\.lua$/.test(name) || name === ".luacheckrc") {
        return { rule: "no -- comments in Lua", pattern: LUA_COMMENT };
    }
    return null;
};

export const commentProblems = ({ path, text }) => {
    const scanner = commentRuleFor(path);
    if (scanner === null) {
        return [];
    }
    return text
        .split("\n")
        .map((line, index) => ({ line, number: index + 1 }))
        .filter(({ line, number }) => !(scanner.allowsShebang && number === 1 && line.startsWith("#!")))
        .filter(({ line }) => scanner.pattern.test(line))
        .map(({ number }) => `${path}:${number} ${scanner.rule}`);
};

describe("standards across every file in the repository", () => {
    test("the scan finds the scripts, workflows, actions, config and README", () => {
        const paths = files.map((file) => file.path);
        for (const expected of [
            "scripts/check-commit-message.mjs",
            ".github/workflows/pr-title.yml",
            "actions/setup-node/action.yml",
            ".github/commit-message-rules.json",
            ".github/CODEOWNERS",
            ".gitattributes",
            ".nvmrc",
            "package.json",
            "README.md",
        ]) {
            assert.ok(paths.includes(expected), `${expected} is scanned`);
        }
        assert.ok(!paths.some((path) => path.startsWith(".git/")), "nothing under .git is scanned");
    });

    test("every file is plain ASCII, with no control character but tab and newline", () => {
        const problems = files.flatMap(({ path, text }) =>
            text
                .split("\n")
                .map((line, index) => ({ line: index + 1, column: line.search(/[^\x09\x20-\x7e]/) }))
                .filter(({ column }) => column !== -1)
                .map(({ line, column }) => `${path}:${line} only plain ASCII is allowed (column ${column + 1})`),
        );
        assert.deepEqual(problems, []);
    });

    test("every file has LF line endings only", () => {
        assert.deepEqual(
            files.filter(({ text }) => text.includes("\r")).map(({ path }) => `${path} has a carriage return`),
            [],
        );
    });

    test("no line outside Markdown is over 200 characters", () => {
        const problems = files
            .filter(({ path }) => !isMarkdown(path))
            .flatMap(({ path, text }) =>
                text
                    .split("\n")
                    .map((line, index) => ({ line: index + 1, length: line.length }))
                    .filter(({ length }) => length > MAXIMUM_LINE_LENGTH)
                    .map(({ line, length }) => `${path}:${line} is ${length} characters, and the most allowed is ${MAXIMUM_LINE_LENGTH}`),
            );
        assert.deepEqual(problems, []);
    });

    test("no script, workflow, action or config file has a comment", () => {
        const scanned = files.filter(({ path }) => commentRuleFor(path) !== null).map(({ path }) => path);
        for (const expected of [
            "scripts/tooling.mjs",
            ".github/workflows/release.yml",
            "actions/test-zips/action.yml",
            ".github/dependabot.yml",
            ".nvmrc",
            "lefthook/hooks.yml",
            "lua/luacheck.lua",
            "tests/fixtures/lua/.luacheckrc",
        ]) {
            assert.ok(scanned.includes(expected), `${expected} is scanned for comments`);
        }
        assert.deepEqual(files.flatMap(commentProblems), []);
    });

    test("the comment scan catches each kind of comment it is meant to", () => {
        const found = (path, text) => commentProblems({ path, text }).length;
        const slashes = "/".repeat(2);
        assert.equal(found("a.mjs", `${slashes} note\nconst a = 1;\n`), 1);
        assert.equal(found("a.mjs", `const a = 1; ${slashes} note\n`), 1);
        assert.equal(found("a.mjs", "/".concat("* note *", "/\n")), 1);
        assert.equal(found("a.mjs", "#!/usr/bin/env node\nconst url = \"https://example.com\";\n"), 0);
        assert.equal(found("a.yml", "# note\nname: x\n"), 1);
        assert.equal(found("a.yml", "name: x # note\n"), 1);
        assert.equal(found("a.yml", "run: echo \"issue #12\" \"${#paths[@]}\"\n"), 0);
        assert.equal(found("stylua.toml", "# note\n"), 1);
        assert.equal(found("a.lua", "-- note\nreturn {}\n"), 1);
        assert.equal(found("README.md", "# Heading\n"), 0);
    });

    test("no unquoted YAML value holds a colon and a space, which YAML cannot parse", () => {
        const PLAIN_VALUE = /^\s*(?:- )?[A-Za-z0-9_-]+: (?!["'|>])(.*: .*)$/;
        const problems = files
            .filter(({ path }) => /\.ya?ml$/.test(path))
            .flatMap(({ path, text }) => {
                const lines = text.split("\n");
                const blockLines = new Set();
                lines.forEach((line, index) => {
                    if (/:\s*[|>]$/.test(line)) {
                        const indent = line.length - line.trimStart().length;
                        for (let next = index + 1; next < lines.length; next += 1) {
                            const nextIndent = lines[next].length - lines[next].trimStart().length;
                            if (lines[next].trim() !== "" && nextIndent <= indent) {
                                break;
                            }
                            blockLines.add(next);
                        }
                    }
                });
                return lines
                    .map((line, index) => ({ line, index }))
                    .filter(({ line, index }) => !blockLines.has(index) && PLAIN_VALUE.test(line) && !/^\s*(?:- )?[A-Za-z0-9_-]+: \$\{\{.*\}\}$/.test(line))
                    .map(({ index }) => `${path}:${index + 1} quote this value, since it holds a colon and a space`);
            });
        assert.deepEqual(problems, []);
    });

    test("every JSON file parses, so none has a comment", () => {
        const problems = files
            .filter(({ path }) => path.endsWith(".json"))
            .flatMap(({ path, text }) => {
                try {
                    JSON.parse(text);
                    return [];
                } catch (error) {
                    return [`${path} must parse: ${error.message}`];
                }
            });
        assert.deepEqual(problems, []);
    });
});
