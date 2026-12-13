#!/usr/bin/env node
import { readFileSync } from "node:fs";

import { ToolingError, isRunDirectly, runEntryPoint } from "./tooling.mjs";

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

export const notesFor = ({ sections, version, repositoryUrl, pinnedCommit = null }) => {
    const index = sections.findIndex((section) => section.version === version);
    if (index === -1) {
        throw new ToolingError(`CHANGELOG.md has no v${version} section.`);
    }
    const body = promoted(sections[index].lines).join("\n").trim();
    const previous = sections[index + 1];
    const history = previous === undefined ? `${repositoryUrl}/commits/v${version}` : `${repositoryUrl}/compare/v${previous.version}...v${version}`;
    const pinning =
        pinnedCommit === null
            ? []
            : [
                  "## Pinning",
                  "",
                  `Pin every \`sereselene/ci\` reference, and the \`@sereselene/ci\` development dependency, to this release's commit, \`${pinnedCommit}\`:`,
                  "",
                  `    npm install --save-dev --save-exact --ignore-scripts github:sereselene/ci#${pinnedCommit}`,
                  "",
              ];
    return [body, "", ...pinning, `**Full Changelog**: ${history}`, ""].join("\n");
};

const USAGE =
    "Usage: release-notes <version> [--pinning], with GITHUB_SERVER_URL and GITHUB_REPOSITORY set, and with --pinning the release commit's full SHA in GITHUB_SHA.";

if (isRunDirectly(import.meta.url)) {
    runEntryPoint(() => {
        const [version, ...options] = process.argv.slice(2);
        const { GITHUB_SERVER_URL: server = "", GITHUB_REPOSITORY: repository = "", GITHUB_SHA: commit = "" } = process.env;
        const pinning = options.length === 1 && options[0] === "--pinning";
        if (
            version === undefined ||
            (options.length > 0 && !pinning) ||
            server === "" ||
            repository === "" ||
            (pinning && !/^[0-9a-f]{40}$/.test(commit))
        ) {
            throw new ToolingError(USAGE);
        }
        process.stdout.write(
            notesFor({
                sections: parseChangelog(readFileSync("CHANGELOG.md", "utf8")),
                version,
                repositoryUrl: `${server}/${repository}`,
                pinnedCommit: pinning ? commit : null,
            }),
        );
    });
}
