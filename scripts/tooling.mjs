import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export class ToolingError extends Error {
    constructor(message, options) {
        super(message, options);
        this.name = "ToolingError";
    }
}

const realPathOrNull = (path) => {
    try {
        return realpathSync(path);
    } catch {
        return null;
    }
};

export const isRunDirectly = (moduleUrl, entryPath = process.argv[1]) => {
    if (typeof entryPath !== "string" || entryPath === "") {
        return false;
    }
    const modulePath = realPathOrNull(fileURLToPath(moduleUrl));
    return modulePath !== null && modulePath === realPathOrNull(resolve(entryPath));
};

export const runEntryPoint = (main) => {
    try {
        main();
    } catch (error) {
        if (error instanceof ToolingError) {
            process.exitCode = 1;
            console.error(error.message);
            return;
        }
        throw error;
    }
};

export const appendGithubOutput = (environment, appendFile, values) => {
    const outputPath = environment.GITHUB_OUTPUT;
    if (outputPath === undefined || outputPath === "") {
        throw new ToolingError("GITHUB_OUTPUT is not set, so there is no file to write the outputs to.");
    }
    for (const [name, value] of Object.entries(values)) {
        const text = String(value);
        if (text.includes("\n")) {
            const delimiter = `OUTPUT_${name.toUpperCase()}_END`;
            if (text.split("\n").includes(delimiter)) {
                throw new ToolingError(`The value of ${name} contains its own delimiter line.`);
            }
            appendFile(outputPath, `${name}<<${delimiter}\n${text}\n${delimiter}\n`);
        } else {
            appendFile(outputPath, `${name}=${text}\n`);
        }
    }
};
