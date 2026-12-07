import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";

import { actionPaths, componentName, interfaceOf, jobsOf, largeComponentPaths, listFiles, readText, repositoryRoot } from "./repository-files.mjs";

const README = "README.md";
const README_LINE_LIMIT = 100;
const PLACEHOLDER = "SHA_OF_THE_LATEST_RELEASE";
const PAGE_SECTIONS = ["## Inputs", "## Outputs", "## Permissions", "## Example"];

const components = [...largeComponentPaths(), ...actionPaths()];
const kindOf = (path) => (path.startsWith("actions/") ? "small" : "large");
const pageOf = (path) => `docs/${componentName(path).replace(/\.yml$/, "")}.md`;
const docsPages = () => listFiles("docs").filter((path) => path.endsWith(".md")).sort();
const markdownFiles = () => [README, ...docsPages()];

const pathForReference = (reference) => {
    const path = reference.replace(/^sereselene\/ci\//, "");
    return path.startsWith(".github/workflows/") ? path : `${path}/action.yml`;
};

const exampleCalls = (file) => {
    const lines = readText(file).split("\n");
    const calls = [];
    lines.forEach((line, index) => {
        const match = /^(\s*)(?:- )?uses: (sereselene\/ci\/\S+)@(\S+)$/.exec(line);
        if (match === null) {
            return;
        }
        const indent = match[1].length + (line.trimStart().startsWith("- ") ? 2 : 0);
        const keys = [];
        let withIndent = null;
        for (let next = index + 1; next < lines.length; next += 1) {
            const text = lines[next];
            const lineIndent = text.length - text.trimStart().length;
            if (text.trim() === "" || text.startsWith("```")) {
                break;
            }
            if (withIndent === null) {
                if (lineIndent < indent) {
                    break;
                }
                if (lineIndent === indent && /^\s*with:$/.test(text)) {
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
        calls.push({ where: `${file}:${index + 1}`, reference: match[2], ref: match[3], keys });
    });
    return calls;
};

const allExampleCalls = () => markdownFiles().flatMap(exampleCalls);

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

const headingAnchor = (heading) =>
    heading
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9 _-]/g, "")
        .replace(/ /g, "-");

const anchorsOf = (file) =>
    readText(file)
        .split("\n")
        .filter((line) => /^#{1,6} /.test(line))
        .map((line) => headingAnchor(line.replace(/^#+ /, "")));

const relativeLinks = (file) =>
    [...readText(file).matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1]).filter((target) => !/^[a-z]+:/.test(target));

const readmeTableRows = () =>
    readText(README)
        .split("\n")
        .map((line) => /^\| `([^`]+)` \| (large|small) \| [^|]+ \| \[([^\]]+)\]\(([^)]+)\) \|$/.exec(line))
        .filter((match) => match !== null)
        .map(([, name, kind, text, target]) => ({ name, kind, text, target }));

describe("the docs page for each component", () => {
    test("every component has its own page, headed with its name", () => {
        for (const path of components) {
            const page = pageOf(path);
            assert.ok(existsSync(join(repositoryRoot, page)), `${componentName(path)} has no page at ${page}`);
            assert.equal(readText(page).split("\n")[0], `# \`${componentName(path)}\``, page);
        }
    });

    test("every page has inputs, outputs, permissions and an example, in that order", () => {
        for (const path of components) {
            const lines = readText(pageOf(path)).split("\n");
            const positions = PAGE_SECTIONS.map((heading) => lines.indexOf(heading));
            assert.ok(!positions.includes(-1), `${pageOf(path)} lacks one of ${PAGE_SECTIONS.join(", ")}`);
            assert.deepEqual([...positions].sort((first, second) => first - second), positions, pageOf(path));
        }
    });

    test("each page names every input and output of its component", () => {
        for (const path of components) {
            const page = readText(pageOf(path));
            const { inputs, outputs } = interfaceOf(path);
            for (const name of [...inputs, ...outputs]) {
                assert.ok(page.includes(`| \`${name}\` |`), `${pageOf(path)} does not describe ${name}`);
            }
            assert.equal(page.includes("It has no outputs."), outputs.length === 0, `${pageOf(path)} says whether it has outputs`);
        }
    });

    test("each page says what kind of component it is", () => {
        for (const path of components) {
            assert.match(readText(pageOf(path)), new RegExp(`^A ${kindOf(path)} component: `, "m"), pageOf(path));
        }
    });

    test("each large component's page names every permission its calling job must grant", () => {
        for (const path of largeComponentPaths()) {
            const page = readText(pageOf(path));
            const grantLine = page.split("\n").find((line) => line.startsWith("The calling job grants "));
            assert.ok(grantLine !== undefined, `${pageOf(path)} has no line saying what the calling job grants`);
            const named = [...grantLine.matchAll(/`([a-z-]+: (?:read|write))`/g)].map((match) => match[1]).sort();
            const needed = grantedPermissions(path).sort();
            const strongestNeeded = needed.filter((permission) => !(permission.startsWith("contents: read") && needed.includes("contents: write")));
            assert.deepEqual(named, strongestNeeded, pageOf(path));
        }
    });

    test("every component has at least one example on its own page", () => {
        for (const path of components) {
            const used = exampleCalls(pageOf(path)).map(({ reference }) => pathForReference(reference));
            assert.ok(used.includes(path), `${pageOf(path)} has no example using ${componentName(path)}`);
        }
    });
});

describe("the examples in the README and docs", () => {
    test("every example names a component that exists, pinned to the placeholder SHA", () => {
        const calls = allExampleCalls();
        assert.ok(calls.length >= components.length, `only ${calls.length} examples`);
        for (const { where, reference, ref } of calls) {
            assert.ok(existsSync(join(repositoryRoot, pathForReference(reference))), `${where} names ${reference}, which does not exist`);
            assert.equal(ref, PLACEHOLDER, where);
        }
    });

    test("every example only sets inputs its component has, and sets every required one", () => {
        for (const { where, reference, keys } of allExampleCalls()) {
            const path = pathForReference(reference);
            const { inputs } = interfaceOf(path);
            for (const key of keys) {
                assert.ok(inputs.includes(key), `${where} sets ${key}, which ${componentName(path)} does not have`);
            }
            const text = readText(path);
            const required = inputs.filter((name) =>
                new RegExp(`^ +${name}:\\n(?: +description: .*\\n)?(?: +type: .*\\n)? +required: true$`, "m").test(text),
            );
            for (const name of required) {
                assert.ok(keys.includes(name), `${where} leaves out ${name}, which ${componentName(path)} requires`);
            }
        }
    });

    test("the README's quick start calls pr-title.yml and lua-checks.yml", () => {
        const used = exampleCalls(README).map(({ reference }) => pathForReference(reference));
        assert.deepEqual(used, [".github/workflows/pr-title.yml", ".github/workflows/lua-checks.yml"]);
    });
});

describe("the README", () => {
    test(`it stays under ${README_LINE_LIMIT} lines`, () => {
        const lines = readText(README).split("\n").length - 1;
        assert.ok(lines < README_LINE_LIMIT, `README.md is ${lines} lines`);
    });

    test("its components table lists every component once, with its kind, linking to its page", () => {
        const rows = readmeTableRows();
        assert.deepEqual(
            rows.map(({ name }) => name).sort(),
            components.map(componentName).sort(),
        );
        for (const path of components) {
            const row = rows.find(({ name }) => name === componentName(path));
            assert.equal(row.kind, kindOf(path), componentName(path));
            assert.equal(row.target, pageOf(path), componentName(path));
            assert.ok(existsSync(join(repositoryRoot, row.target)), `${row.target} does not exist`);
        }
    });

    test("it links to the contributing page and the rules file page", () => {
        const links = relativeLinks(README).map((target) => target.split("#")[0]);
        assert.ok(links.includes("docs/contributing.md"));
        assert.ok(links.includes("docs/rules-file.md"));
    });
});

describe("links between the README and docs", () => {
    test("every relative link points at a file that exists, and at a heading that exists", () => {
        for (const file of markdownFiles()) {
            for (const target of relativeLinks(file)) {
                const [path, anchor] = target.split("#");
                const linked = path === "" ? file : join(dirname(file), path).split("\\").join("/");
                assert.ok(existsSync(join(repositoryRoot, linked)), `${file} links to ${target}, which does not exist`);
                if (anchor !== undefined) {
                    assert.ok(anchorsOf(linked).includes(anchor), `${file} links to ${target}, and ${linked} has no such heading`);
                }
            }
        }
    });

    test("every docs page links back to the README, and the README or another page links to it", () => {
        const linkedPages = new Set(
            markdownFiles().flatMap((file) => relativeLinks(file).map((target) => join(dirname(file), target.split("#")[0]).split("\\").join("/"))),
        );
        for (const page of docsPages()) {
            assert.ok(relativeLinks(page).includes("../README.md"), `${page} has no link back to the README`);
            assert.ok(linkedPages.has(page), `nothing links to ${page}`);
        }
    });
});
