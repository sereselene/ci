import { readFileSync, writeFileSync } from "node:fs";

import { ToolingError, isRunDirectly, runEntryPoint } from "./tooling.mjs";

export const MARKER = "<!-- lua-checks-summary -->";

const ANSI_ESCAPE = /\x1b\[[0-9;]*m/g;
const STYLUA_DIFF_FILE = /^Diff in (.+):$/;
const LUACHECK_ISSUE = /^\s+(\S+?):(\d+):(\d+): (.*)$/;
const LUACHECK_TOTAL = /^Total: (\d+) warnings? \/ (\d+) errors? in (\d+) files?/;
const FENCE = "```";

export const DIFF_LINE_LIMIT = 300;
export const ISSUE_LIMIT = 20;
export const RAW_OUTPUT_LIMIT = 50;
export const FILES_TO_FIX_ONE_BY_ONE = 10;

const code = (text) => `\`${text}\``;

const counted = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

const outputLines = (output) => (output ?? "").replace(/\s+$/, "").split("\n");

export const cleanOutput = (text) => text.replace(ANSI_ESCAPE, "").replace(/\r\n/g, "\n");

const notRunLines = (tool, enabled) =>
    enabled
        ? [`${tool} did not run, because an earlier step failed. The job log says which.`]
        : [`${tool} is switched off for this repository.`];

const rawOutputLines = (tool, output) => {
    if ((output ?? "").trim() === "") {
        return [`${tool} failed and left no output. The job log may say more.`];
    }
    const lines = outputLines(output);
    const shown = [FENCE, ...lines.slice(0, RAW_OUTPUT_LIMIT), FENCE];
    if (lines.length > RAW_OUTPUT_LIMIT) {
        shown.push("", `This is the first ${RAW_OUTPUT_LIMIT} of ${lines.length} lines; the job log has all of them.`);
    }
    return [`${tool} failed without naming anything to fix, so it probably could not read a file. Its output:`, "", ...shown];
};

const styluaFixCommand = (config, targets) =>
    code(["npx stylua", ...(["", ".editorconfig"].includes(config) ? [] : ["--config-path", config]), targets].join(" "));

export const styluaSection = ({ enabled, outcome, output, config, paths }) => {
    if (outcome === "success") {
        return ["#### StyLua formatting: passed", "", `StyLua checked ${code(paths)} with ${config === "" ? "its defaults" : code(config)}.`];
    }
    if (outcome !== "failure") {
        return ["#### StyLua formatting: not run", "", ...notRunLines("StyLua", enabled)];
    }
    const section = ["#### StyLua formatting: failed", ""];
    const files = outputLines(output)
        .map((line) => STYLUA_DIFF_FILE.exec(line)?.[1])
        .filter((file) => file !== undefined);
    if (files.length === 0) {
        return [...section, ...rawOutputLines("StyLua", output)];
    }
    section.push(`Files needing formatting (${files.length}):`, "", ...files.map((file) => `- ${code(file)}`), "");
    if (files.length <= FILES_TO_FIX_ONE_BY_ONE) {
        section.push(`Run ${styluaFixCommand(config, files.join(" "))} to fix just these files.`);
    } else {
        section.push(`Run ${styluaFixCommand(config, paths)} to fix every file StyLua checks.`);
    }
    const diff = outputLines(output);
    section.push("", "<details><summary>Show the formatting diff</summary>", "", `${FENCE}diff`, ...diff.slice(0, DIFF_LINE_LIMIT), FENCE);
    if (diff.length > DIFF_LINE_LIMIT) {
        section.push("", `This is the first ${DIFF_LINE_LIMIT} of ${diff.length} lines of the diff; the job log has all of it.`);
    }
    section.push("", "</details>");
    return section;
};

const luacheckTotals = (output) => {
    const total = outputLines(output)
        .map((line) => LUACHECK_TOTAL.exec(line))
        .find((match) => match !== null);
    if (total === undefined) {
        return "Luacheck reported no total.";
    }
    const [, warnings, errors, files] = total.map(Number);
    return `Luacheck found ${counted(warnings, "warning")} and ${counted(errors, "error")} in ${counted(files, "file")}.`;
};

export const luacheckSection = ({ enabled, outcome, output, config, paths }) => {
    if (outcome === "success") {
        return ["#### Luacheck lint: passed", "", `Luacheck checked ${code(paths)} with ${code(config)}.`, luacheckTotals(output)];
    }
    if (outcome !== "failure") {
        return ["#### Luacheck lint: not run", "", ...notRunLines("Luacheck", enabled)];
    }
    const section = ["#### Luacheck lint: failed", ""];
    const issues = outputLines(output)
        .map((line) => LUACHECK_ISSUE.exec(line))
        .filter((match) => match !== null);
    if (issues.length === 0) {
        return [...section, ...rawOutputLines("Luacheck", output)];
    }
    section.push(luacheckTotals(output), "");
    let previousFile = null;
    for (const [, file, line, column, message] of issues.slice(0, ISSUE_LIMIT)) {
        if (file !== previousFile) {
            if (previousFile !== null) {
                section.push("");
            }
            section.push(`${code(file)}:`, "");
            previousFile = file;
        }
        section.push(`- line ${line}, column ${column}: ${message}`);
    }
    if (issues.length > ISSUE_LIMIT) {
        section.push("", `And ${issues.length - ISSUE_LIMIT} more; the job log has all of them.`);
    }
    return section;
};

export const buildLuaSummary = ({ stylua, luacheck }) =>
    [MARKER, "### Lua formatting and lint", "", ...styluaSection(stylua), "", ...luacheckSection(luacheck), ""].join("\n");

const readOutput = (path) => {
    if (path === undefined || path === "") {
        return "";
    }
    try {
        return cleanOutput(readFileSync(path, "utf8"));
    } catch {
        return "";
    }
};

export const toolFromEnvironment = (environment, prefix) => ({
    enabled: environment[`${prefix}_ENABLED`] === "true",
    outcome: environment[`${prefix}_OUTCOME`] ?? "",
    output: readOutput(environment[`${prefix}_OUTPUT`]),
    config: environment[`${prefix}_CONFIG`] ?? "",
    paths: environment[`${prefix}_PATHS`] ?? "",
});

if (isRunDirectly(import.meta.url)) {
    runEntryPoint(() => {
        const [summaryPath] = process.argv.slice(2);
        if (summaryPath === undefined) {
            throw new ToolingError("Usage: node lua-checks-summary.mjs <summary file>, with the STYLUA_ and LUACHECK_ settings in the environment.");
        }
        const summary = buildLuaSummary({
            stylua: toolFromEnvironment(process.env, "STYLUA"),
            luacheck: toolFromEnvironment(process.env, "LUACHECK"),
        });
        writeFileSync(summaryPath, summary, "utf8");
    });
}
