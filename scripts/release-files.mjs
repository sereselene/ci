import { appendFileSync, copyFileSync, mkdirSync, statSync } from "node:fs";
import { basename, isAbsolute, join } from "node:path";

import { ToolingError, appendGithubOutput, isRunDirectly, runEntryPoint } from "./tooling.mjs";

const PLACEHOLDER = /\$\{(RELEASE_TAG|RELEASE_VERSION)\}/g;

export const resolveAssets = ({ assets, tag, version }) => {
    const lines = (assets ?? "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line !== "");
    if (lines.length === 0) {
        throw new ToolingError("The assets input names no files to release.");
    }
    const problems = [];
    const paths = [];
    for (const line of lines) {
        const path = line.replace(PLACEHOLDER, (placeholder, name) => (name === "RELEASE_TAG" ? tag : version));
        if (path.includes("$")) {
            problems.push(`${line} uses a $ other than \${RELEASE_TAG} or \${RELEASE_VERSION}.`);
        } else if (isAbsolute(path) || path.startsWith("/") || path.includes("\\") || path.split("/").includes("..")) {
            problems.push(`${line} must be a path inside the calling repository, with forward slashes and no .. part.`);
        } else {
            paths.push(path);
        }
    }
    const firstPathByName = new Map();
    for (const path of paths) {
        const name = basename(path);
        if (firstPathByName.has(name)) {
            problems.push(`${firstPathByName.get(name)} and ${path} have the same file name, and a release can only hold one of them.`);
        } else {
            firstPathByName.set(name, path);
        }
    }
    if (problems.length > 0) {
        throw new ToolingError(["The release files cannot be collected:", ...problems.map((problem) => `  ${problem}`)].join("\n"));
    }
    return paths;
};

export const missingFiles = (paths, isFile) => paths.filter((path) => !isFile(path));

export const stageAssets = (paths, stageFolder, copyFile) =>
    paths.map((path) => {
        const staged = join(stageFolder, basename(path)).split("\\").join("/");
        copyFile(path, staged);
        return staged;
    });

const isFile = (path) => {
    try {
        return statSync(path).isFile();
    } catch {
        return false;
    }
};

if (isRunDirectly(import.meta.url)) {
    runEntryPoint(() => {
        const [flag, stageFolder] = process.argv.slice(2);
        if (flag !== "--stage" || stageFolder === undefined) {
            throw new ToolingError("Usage: node release-files.mjs --stage <folder>, with ASSETS, RELEASE_TAG and RELEASE_VERSION in the environment.");
        }
        const paths = resolveAssets({
            assets: process.env.ASSETS,
            tag: process.env.RELEASE_TAG ?? "",
            version: process.env.RELEASE_VERSION ?? "",
        });
        const missing = missingFiles(paths, isFile);
        if (missing.length > 0) {
            throw new ToolingError(["These release files were not built:", ...missing.map((path) => `  ${path}`)].join("\n"));
        }
        mkdirSync(stageFolder, { recursive: true });
        const staged = stageAssets(paths, stageFolder, copyFileSync);
        for (const path of paths) {
            console.log(`Collected ${path}`);
        }
        appendGithubOutput(process.env, (path, text) => appendFileSync(path, text, "utf8"), {
            zips: staged.filter((path) => path.toLowerCase().endsWith(".zip")).join("\n"),
        });
    });
}
