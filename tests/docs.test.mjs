import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { actionPaths, componentName, interfaceOf, jobsOf, largeComponentPaths, readText, repositoryRoot } from "./repository-files.mjs";

const readme = readText("README.md");
const readmeLines = readme.split("\n");
const PLACEHOLDER = "SHA_OF_V1_0_0";
const components = [...largeComponentPaths(), ...actionPaths()];

const sectionOf = (name) => {
    const start = readmeLines.indexOf(`### \`${name}\``);
    if (start === -1) {
        return null;
    }
    const end = readmeLines.findIndex((line, index) => index > start && /^#{2,3} /.test(line));
    return readmeLines.slice(start, end === -1 ? readmeLines.length : end).join("\n");
};

const pathForReference = (reference) => {
    const path = reference.replace(/^sereselene\/ci\//, "");
    return path.startsWith(".github/workflows/") ? path : `${path}/action.yml`;
};

const exampleCalls = () => {
    const calls = [];
    readmeLines.forEach((line, index) => {
        const match = /^(\s*)(?:- )?uses: (sereselene\/ci\/\S+)@(\S+)$/.exec(line);
        if (match === null) {
            return;
        }
        const indent = match[1].length + (line.trimStart().startsWith("- ") ? 2 : 0);
        const keys = [];
        let withIndent = null;
        for (let next = index + 1; next < readmeLines.length; next += 1) {
            const text = readmeLines[next];
            const lineIndent = text.length - text.trimStart().length;
            if (text.trim() === "" || text.startsWith("```")) {
                break;
            }
            if (withIndent === null) {
                if (lineIndent < indent || (lineIndent === indent && !/^\s*with:$/.test(text))) {
                    if (lineIndent < indent) {
                        break;
                    }
                    continue;
                }
                if (/^\s*with:$/.test(text)) {
                    withIndent = lineIndent;
                }
                continue;
            }
            if (lineIndent <= withIndent) {
                break;
            }
            const key = /^\s*([a-z][a-z0-9-]*):/.exec(text);
            if (key !== null && lineIndent === withIndent + 2) {
                keys.push(key[1]);
            }
        }
        calls.push({ line: index + 1, reference: match[2], ref: match[3], keys });
    });
    return calls;
};

const grantedPermissions = (path) => {
    const strongest = new Map();
    for (const job of jobsOf(readText(path))) {
        for (const line of job.lines) {
            const match = /^ {6}([a-z-]+): (read|write)$/.exec(line);
            if (match !== null && strongest.get(match[1]) !== "write") {
                strongest.set(match[1], match[2]);
            }
        }
    }
    return [...strongest].map(([scope, level]) => `${scope}: ${level}`);
};

describe("the README", () => {
    test("every component has its own section", () => {
        for (const path of components) {
            assert.notEqual(sectionOf(componentName(path)), null, `README has no section for ${componentName(path)}`);
        }
    });

    test("each section names every input and output of its component", () => {
        for (const path of components) {
            const section = sectionOf(componentName(path));
            const { inputs, outputs } = interfaceOf(path);
            for (const name of [...inputs, ...outputs]) {
                assert.ok(section.includes(`| \`${name}\` |`), `${componentName(path)}: README does not describe ${name}`);
            }
        }
    });

    test("each large component's section names every permission its calling job must grant", () => {
        for (const path of largeComponentPaths()) {
            const section = sectionOf(componentName(path));
            const grantLine = section.split("\n").find((line) => line.startsWith("The calling job grants "));
            assert.ok(grantLine !== undefined, `${componentName(path)} has no line saying what the calling job grants`);
            const named = [...grantLine.matchAll(/`([a-z-]+: (?:read|write))`/g)].map((match) => match[1]).sort();
            const needed = grantedPermissions(path).sort();
            const strongestNeeded = needed.filter((permission) => !(permission.startsWith("contents: read") && needed.includes("contents: write")));
            assert.deepEqual(named, strongestNeeded, componentName(path));
        }
    });

    test("every example names a component that exists, pinned to the placeholder SHA", () => {
        const calls = exampleCalls();
        assert.ok(calls.length >= components.length, `only ${calls.length} examples`);
        for (const { line, reference, ref } of calls) {
            assert.ok(existsSync(join(repositoryRoot, pathForReference(reference))), `README:${line} names ${reference}, which does not exist`);
            assert.equal(ref, PLACEHOLDER, `README:${line}`);
        }
    });

    test("every component has at least one example", () => {
        const used = new Set(exampleCalls().map(({ reference }) => pathForReference(reference)));
        assert.deepEqual(components.filter((path) => !used.has(path)), []);
    });

    test("every example only sets inputs its component has, and sets every required one", () => {
        for (const { line, reference, keys } of exampleCalls()) {
            const path = pathForReference(reference);
            const { inputs } = interfaceOf(path);
            for (const key of keys) {
                assert.ok(inputs.includes(key), `README:${line} sets ${key}, which ${componentName(path)} does not have`);
            }
            const text = readText(path);
            const required = inputs.filter((name) =>
                new RegExp(`^ +${name}:\\n(?: +description: .*\\n)?(?: +type: .*\\n)? +required: true$`, "m").test(text),
            );
            for (const name of required) {
                assert.ok(keys.includes(name), `README:${line} leaves out ${name}, which ${componentName(path)} requires`);
            }
        }
    });
});
