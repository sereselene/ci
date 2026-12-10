import { readFileSync } from "node:fs";

import { ToolingError, isRunDirectly, runEntryPoint } from "./tooling.mjs";

export const REPOSITORY_URL = "https://github.com/sereselene/ci";

const SECTION_HEADING = /^## (.*)$/;
const VERSION_HEADING = /^v(\d+)\.(\d+)\.(\d+)$/;

export const compareVersions = (first, second) => {
    const a = first.split(".").map(Number);
    const b = second.split(".").map(Number);
    for (let index = 0; index < 3; index += 1) {
        if (a[index] !== b[index]) {
            return a[index] - b[index];
        }
    }
    return 0;
};

export const parseChangelog = (text) => {
    const sections = [];
    const problems = [];
    let fenced = false;
    text.split("\n").forEach((line, index) => {
        if (line.startsWith("```")) {
            fenced = !fenced;
        }
        const heading = fenced ? null : SECTION_HEADING.exec(line);
        if (heading === null) {
            sections.at(-1)?.lines.push(line);
            return;
        }
        if (!VERSION_HEADING.test(heading[1])) {
            problems.push(`Line ${index + 1}, "${line}", must be a version heading such as "## v1.2.0".`);
            return;
        }
        sections.push({ version: heading[1].slice(1), line: index + 1, lines: [] });
    });
    for (const section of sections) {
        if (section.lines.every((line) => line.trim() === "")) {
            problems.push(`The v${section.version} section is empty.`);
        }
    }
    sections.slice(1).forEach((section, index) => {
        if (compareVersions(sections[index].version, section.version) <= 0) {
            problems.push(`v${section.version} comes after v${sections[index].version}, and the sections must go from newest to oldest.`);
        }
    });
    if (sections.length === 0) {
        problems.push("It has no version sections.");
    }
    if (problems.length > 0) {
        throw new ToolingError(["CHANGELOG.md can't be read:", ...problems.map((problem) => `  ${problem}`)].join("\n"));
    }
    return sections;
};

const promoted = (lines) => {
    let fenced = false;
    return lines.map((line) => {
        if (line.startsWith("```")) {
            fenced = !fenced;
        }
        return !fenced && /^#{3,6} /.test(line) ? line.slice(1) : line;
    });
};

export const notesFor = ({ sections, version, commit }) => {
    const index = sections.findIndex((section) => section.version === version);
    if (index === -1) {
        throw new ToolingError(`CHANGELOG.md has no v${version} section.`);
    }
    const body = promoted(sections[index].lines).join("\n").trim();
    const previous = sections[index + 1];
    const history = previous === undefined ? `${REPOSITORY_URL}/commits/v${version}` : `${REPOSITORY_URL}/compare/v${previous.version}...v${version}`;
    return [
        body,
        "",
        "## Pinning",
        "",
        `Pin every \`sereselene/ci\` reference, and the \`@sereselene/ci\` development dependency, to this release's commit, \`${commit}\`:`,
        "",
        `    npm install --save-dev --save-exact --ignore-scripts github:sereselene/ci#${commit}`,
        "",
        `**Full Changelog**: ${history}`,
        "",
    ].join("\n");
};

if (isRunDirectly(import.meta.url)) {
    runEntryPoint(() => {
        const [command, version] = process.argv.slice(2);
        const commit = process.env.GITHUB_SHA ?? "";
        if (command !== "notes" || version === undefined || !/^[0-9a-f]{40}$/.test(commit)) {
            throw new ToolingError("Usage: node changelog.mjs notes <version>, with the release commit's full SHA in GITHUB_SHA.");
        }
        process.stdout.write(notesFor({ sections: parseChangelog(readFileSync("CHANGELOG.md", "utf8")), version, commit }));
    });
}
