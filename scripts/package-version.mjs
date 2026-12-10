import { readFileSync } from "node:fs";

import { ToolingError, isRunDirectly, runEntryPoint } from "./tooling.mjs";

export const EXACT_VERSION = /^\d+\.\d+\.\d+$/;

export const exactVersionOf = (packageJson, name, path = "package.json") => {
    const version = packageJson?.devDependencies?.[name] ?? packageJson?.dependencies?.[name];
    if (version === undefined) {
        throw new ToolingError(`${path} does not list ${name}, so there is no version to use. Add it at an exact version.`);
    }
    if (!EXACT_VERSION.test(version)) {
        throw new ToolingError(
            `${path} lists ${name} at ${version}, and it must be an exact version such as 2.5.2, so every machine uses the same one.`,
        );
    }
    return version;
};

export const readPackageJson = (path, readFile) => {
    let text;
    try {
        text = readFile(path);
    } catch {
        throw new ToolingError(`There is no ${path}.`);
    }
    try {
        return JSON.parse(text);
    } catch (error) {
        throw new ToolingError(`${path} is not valid JSON: ${error.message}`);
    }
};

if (isRunDirectly(import.meta.url)) {
    runEntryPoint(() => {
        const [path, name] = process.argv.slice(2);
        if (path === undefined || name === undefined) {
            throw new ToolingError("Usage: node package-version.mjs <package.json> <package name>");
        }
        console.log(exactVersionOf(readPackageJson(path, (file) => readFileSync(file, "utf8")), name, path));
    });
}
