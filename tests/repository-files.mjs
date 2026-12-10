import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const repositoryRoot = fileURLToPath(new URL("..", import.meta.url));

const SKIPPED_FOLDERS = new Set([".git", "node_modules"]);

export const listFiles = (folder = "") =>
    readdirSync(join(repositoryRoot, folder), { withFileTypes: true }).flatMap((entry) => {
        const path = folder === "" ? entry.name : `${folder}/${entry.name}`;
        if (entry.isDirectory()) {
            return SKIPPED_FOLDERS.has(entry.name) ? [] : listFiles(path);
        }
        return [path];
    });

export const readText = (path) => readFileSync(join(repositoryRoot, path), "utf8");

export const workflowPaths = () =>
    listFiles(".github/workflows")
        .filter((path) => path.endsWith(".yml"))
        .sort();

export const actionPaths = () =>
    listFiles("actions")
        .filter((path) => path.endsWith("/action.yml"))
        .sort();

export const isReusable = (text) => /^ {2}workflow_call:$/m.test(text);

export const INTERNAL_REUSABLE_WORKFLOWS = [".github/workflows/self-test.yml", ".github/workflows/test.yml"];

export const reusableWorkflowPaths = () => workflowPaths().filter((path) => isReusable(readText(path)));

export const largeComponentPaths = () => reusableWorkflowPaths().filter((path) => !INTERNAL_REUSABLE_WORKFLOWS.includes(path));

const indentOf = (line) => line.length - line.trimStart().length;

export const blockFrom = (lines, start) => {
    const indent = indentOf(lines[start]);
    let end = start + 1;
    while (end < lines.length && (lines[end].trim() === "" || indentOf(lines[end]) > indent)) {
        end += 1;
    }
    while (end > start + 1 && lines[end - 1].trim() === "") {
        end -= 1;
    }
    return lines.slice(start, end);
};

export const jobsOf = (text) => {
    const lines = text.split("\n");
    const jobsLine = lines.indexOf("jobs:");
    if (jobsLine === -1) {
        return [];
    }
    const jobs = [];
    for (let index = jobsLine + 1; index < lines.length; index += 1) {
        const match = /^ {2}([a-z][a-z0-9-]*):$/.exec(lines[index]);
        if (match !== null) {
            jobs.push({ id: match[1], lines: blockFrom(lines, index) });
        }
    }
    return jobs;
};

export const stepsOf = (lines) => {
    const steps = [];
    for (let index = 0; index < lines.length; index += 1) {
        if (/^\s+- name: /.test(lines[index])) {
            steps.push(blockFrom(lines, index).map((line) => line.replace(/^(\s+)- /, "$1  ")).join("\n"));
        }
    }
    return steps;
};

export const allSteps = (text) => stepsOf(text.split("\n"));

export const runBlocks = (text) => {
    const lines = text.split("\n");
    const blocks = [];
    for (let index = 0; index < lines.length; index += 1) {
        const match = /^(\s+)run: ?(.*)$/.exec(lines[index]);
        if (match === null) {
            continue;
        }
        if (match[2] === "|" || match[2] === ">") {
            blocks.push(blockFrom(lines, index).slice(1).join("\n"));
        } else {
            blocks.push(match[2]);
        }
    }
    return blocks;
};

export const remoteUses = (text) =>
    text
        .split("\n")
        .map((line, index) => ({ line: index + 1, match: /^\s*(?:- )?uses: (\S+)$/.exec(line) }))
        .filter(({ match }) => match !== null && !match[1].startsWith("./"))
        .map(({ line, match }) => ({ line, reference: match[1] }));

const namesUnder = (lines, headerPattern, keyIndent) => {
    const start = lines.findIndex((line) => headerPattern.test(line));
    if (start === -1) {
        return [];
    }
    const keyPattern = new RegExp(`^ {${keyIndent}}([a-z][a-z0-9-]*):`);
    return blockFrom(lines, start)
        .map((line) => keyPattern.exec(line)?.[1])
        .filter((name) => name !== undefined);
};

export const interfaceOf = (path) => {
    const lines = readText(path).split("\n");
    if (path.startsWith("actions/")) {
        return { inputs: namesUnder(lines, /^inputs:$/, 2), outputs: namesUnder(lines, /^outputs:$/, 2) };
    }
    const jobsLine = lines.indexOf("jobs:");
    const trigger = jobsLine === -1 ? lines : lines.slice(0, jobsLine);
    return { inputs: namesUnder(trigger, /^ {4}inputs:$/, 6), outputs: namesUnder(trigger, /^ {4}outputs:$/, 6) };
};

export const componentName = (path) => (path.startsWith("actions/") ? path.split("/")[1] : path.split("/").at(-1));
