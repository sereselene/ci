#!/usr/bin/env node
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { EXACT_VERSION, readPackageJson } from "./package-version.mjs";
import { ToolingError, isRunDirectly, runEntryPoint } from "./tooling.mjs";

const CHECK_FLAG = "--check";
const GLOBAL_FLAG = "--global";
const GLOBALS_SETTING = "Lua.diagnostics.globals";
const REPLACED_PATHS = ["stylua.toml", ".styluaignore", ".luarc.json"];
const PACKAGE_PATH = "package.json";
const STYLUA_PACKAGE = "@johnnymorganz/stylua-bin";
const STYLUA_VERSION_SETTING = "stylua.targetReleaseVersion";
const LUA_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

export const USAGE = `Usage: sync-lua-config [${CHECK_FLAG}] [${GLOBAL_FLAG} <name>], with ${GLOBAL_FLAG} once for each extra global.`;

export const splitArguments = (args) => {
    let checksOnly = false;
    const extraGlobals = [];
    for (let index = 0; index < args.length; index += 1) {
        if (args[index] === CHECK_FLAG) {
            checksOnly = true;
        } else if (args[index] === GLOBAL_FLAG && LUA_NAME.test(args[index + 1] ?? "")) {
            extraGlobals.push(args[index + 1]);
            index += 1;
        } else {
            throw new ToolingError(USAGE);
        }
    }
    return { checksOnly, extraGlobals };
};

export const styluaVersionIn = (packageText) => {
    if (packageText === null) {
        return null;
    }
    const version = readPackageJson(PACKAGE_PATH, () => packageText)?.devDependencies?.[STYLUA_PACKAGE];
    return EXACT_VERSION.test(version) ? version : null;
};

export const vscodeSettingsWith = (sharedText, extraGlobals, styluaVersion) => {
    const settings = JSON.parse(sharedText);
    settings[GLOBALS_SETTING] = [...new Set([...settings[GLOBALS_SETTING], ...extraGlobals])];
    if (styluaVersion !== null) {
        settings[STYLUA_VERSION_SETTING] = `v${styluaVersion}`;
    }
    return `${JSON.stringify(settings, null, 2)}\n`;
};

export const runLuaConfigSync = (args, { readShared, readFile, writeFile, removeFile, print, printError }) => {
    const { checksOnly, extraGlobals } = splitArguments(args);
    const styluaVersion = styluaVersionIn(readFile(PACKAGE_PATH));
    if (styluaVersion === null) {
        print(`${STYLUA_VERSION_SETTING} is left out, because ${PACKAGE_PATH} has no exact ${STYLUA_PACKAGE} version in devDependencies.`);
    }
    const expected = [
        { path: ".editorconfig", text: readShared("editorconfig") },
        { path: ".gitattributes", text: readShared("gitattributes") },
        { path: ".vscode/settings.json", text: vscodeSettingsWith(readShared("vscode-settings.json"), extraGlobals, styluaVersion) },
        { path: ".vscode/extensions.json", text: readShared("vscode-extensions.json") },
    ];
    const outdated = expected.filter(({ path, text }) => readFile(path) !== text);
    const replaced = REPLACED_PATHS.filter((path) => readFile(path) !== null);

    if (outdated.length === 0 && replaced.length === 0) {
        print("The Lua configs match the shared ones.");
        return 0;
    }
    if (checksOnly) {
        if (outdated.length > 0) {
            printError("These files do not match the shared Lua configs in @sereselene/ci:");
            for (const { path } of outdated) {
                printError(`  ${path}`);
            }
        }
        if (replaced.length > 0) {
            printError("These files are no longer shared, and override the shared settings while they exist:");
            for (const path of replaced) {
                printError(`  ${path}`);
            }
        }
        printError(`Run the same command without ${CHECK_FLAG}, and commit what it changes.`);
        return 1;
    }
    for (const { path, text } of outdated) {
        writeFile(path, text);
        print(`Wrote ${path}.`);
    }
    for (const path of replaced) {
        removeFile(path);
        print(`Deleted ${path}, which the shared settings replace.`);
    }
    return 0;
};

const readFileOrNull = (path) => {
    try {
        return readFileSync(path, "utf8");
    } catch (error) {
        if (error.code === "ENOENT") {
            return null;
        }
        throw error;
    }
};

if (isRunDirectly(import.meta.url)) {
    runEntryPoint(() => {
        process.exitCode = runLuaConfigSync(process.argv.slice(2), {
            readShared: (name) => readFileSync(new URL(`../lua/${name}`, import.meta.url), "utf8"),
            readFile: readFileOrNull,
            writeFile: (path, text) => {
                mkdirSync(dirname(path), { recursive: true });
                writeFileSync(path, text, "utf8");
            },
            removeFile: (path) => rmSync(path),
            print: (line) => console.log(line),
            printError: (line) => console.error(line),
        });
    });
}
