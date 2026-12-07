import { appendFileSync } from "node:fs";

import { ToolingError, appendGithubOutput, isRunDirectly, runEntryPoint } from "./tooling.mjs";

const VERSION_TAG = /^(?:[^/\s]+\/)*v(?<version>(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z.]+)?)$/;

export const patternForGlob = (glob) =>
    new RegExp(
        `^${[...glob]
            .map((character) => {
                if (character === "*") {
                    return ".*";
                }
                if (character === "?") {
                    return ".";
                }
                return character.replace(/[.+^${}()|[\]\\]/g, "\\$&");
            })
            .join("")}$`,
    );

export const planRelease = ({ tag, prereleaseWhen = "" }) => {
    const match = VERSION_TAG.exec(tag ?? "");
    if (match === null) {
        throw new ToolingError(
            `The tag '${tag ?? ""}' is not a release tag. It must end in v and a version, such as v1.2.3 or name/v1.2.3.`,
        );
    }
    const { version } = match.groups;
    const globs = prereleaseWhen.split(/\s+/).filter((glob) => glob !== "");
    return { tag, version, prerelease: globs.some((glob) => patternForGlob(glob).test(version)) };
};

if (isRunDirectly(import.meta.url)) {
    runEntryPoint(() => {
        const plan = planRelease({ tag: process.env.RELEASE_TAG, prereleaseWhen: process.env.PRERELEASE_WHEN ?? "" });
        console.log(`Tag ${plan.tag}, version ${plan.version}, ${plan.prerelease ? "a prerelease" : "not a prerelease"}.`);
        appendGithubOutput(process.env, (path, text) => appendFileSync(path, text, "utf8"), plan);
    });
}
