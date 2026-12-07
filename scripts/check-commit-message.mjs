#!/usr/bin/env node
import { appendFileSync, readFileSync } from "node:fs";

import { checkCommitMessage, commitTypeOf, loadCommitMessageRules } from "./commit-message-checks.mjs";
import { ToolingError, isRunDirectly, runEntryPoint } from "./tooling.mjs";

const RULES_FLAG = "--rules";
const TITLE_FROM_ENVIRONMENT_FLAG = "--title-from-env";
const GITHUB_OUTPUT_FLAG = "--github-output";

export const USAGE =
    `Usage: check-commit-message ${RULES_FLAG} <rules file> <message file>, ` +
    `or check-commit-message ${RULES_FLAG} <rules file> ${TITLE_FROM_ENVIRONMENT_FLAG} <variable name>, ` +
    `with ${GITHUB_OUTPUT_FLAG} anywhere to write the title's type for a workflow.`;

export const rulesLocationLine = (rulesPath) =>
    `The allowed types and scopes, and every other setting, are in ${rulesPath}.`;

export const splitArguments = (args) => {
    let rulesPath = null;
    let writesGithubOutput = false;
    const messageArguments = [];
    for (let index = 0; index < args.length; index += 1) {
        const argument = args[index];
        if (argument === RULES_FLAG) {
            const value = args[index + 1];
            if (rulesPath !== null || value === undefined || value.startsWith("--")) {
                throw new ToolingError(USAGE);
            }
            rulesPath = value;
            index += 1;
        } else if (argument === GITHUB_OUTPUT_FLAG) {
            writesGithubOutput = true;
        } else {
            messageArguments.push(argument);
        }
    }
    if (rulesPath === null) {
        throw new ToolingError(USAGE);
    }
    return { rulesPath, writesGithubOutput, messageArguments };
};

const readMessage = (args, { readFile, environment }) => {
    if (args.length === 2 && args[0] === TITLE_FROM_ENVIRONMENT_FLAG) {
        const title = environment[args[1]];
        if (title === undefined) {
            throw new ToolingError(`${args[1]} is not set, so there is no title to check.`);
        }
        return `${title}\n`;
    }
    if (args.length === 1 && !args[0].startsWith("--")) {
        try {
            return readFile(args[0]);
        } catch {
            throw new ToolingError(`There is no commit message file at ${args[0]}.`);
        }
    }
    throw new ToolingError(USAGE);
};

export const runCommitMessageCheck = (args, { readFile, environment, appendFile, printError }) => {
    const { rulesPath, writesGithubOutput, messageArguments } = splitArguments(args);
    const rules = loadCommitMessageRules(rulesPath, readFile);
    const result = checkCommitMessage(readMessage(messageArguments, { readFile, environment }), rules);

    if (writesGithubOutput) {
        const outputPath = environment.GITHUB_OUTPUT;
        if (outputPath === undefined || outputPath === "") {
            throw new ToolingError(`${GITHUB_OUTPUT_FLAG} needs GITHUB_OUTPUT to name the file to write to.`);
        }
        const type = result.problems.length === 0 ? (commitTypeOf(result.title, rules) ?? "") : "";
        appendFile(outputPath, `type=${type}\n`);
    }

    if (result.problems.length === 0) {
        return 0;
    }
    printError("This message does not pass the commit message check:");
    for (const problem of result.problems) {
        printError(`  ${problem.message}`);
    }
    printError(rulesLocationLine(rulesPath));
    return 1;
};

if (isRunDirectly(import.meta.url)) {
    runEntryPoint(() => {
        process.exitCode = runCommitMessageCheck(process.argv.slice(2), {
            readFile: (path) => readFileSync(path, "utf8"),
            environment: process.env,
            appendFile: (path, text) => appendFileSync(path, text, "utf8"),
            printError: (line) => console.error(line),
        });
    });
}
