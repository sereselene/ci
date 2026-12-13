import { appendFileSync, readFileSync } from "node:fs";

import { compareVersions, parseChangelog } from "./changelog.mjs";
import { EXACT_VERSION } from "./package-version.mjs";
import { ToolingError, appendGithubOutput, isRunDirectly, runEntryPoint } from "./tooling.mjs";

const RELEASE_TAG = /^v\d+\.\d+\.\d+$/;

export const readTagList = (text) =>
    text
        .split(/\r?\n/)
        .map((line) => line.trim().split(/\s+/))
        .filter(([ref, sha]) => ref?.startsWith("refs/tags/") && sha !== undefined)
        .map(([ref, sha]) => ({ name: ref.slice("refs/tags/".length), sha }))
        .filter(({ name }) => RELEASE_TAG.test(name));

export const readNameList = (text) => new Set(text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== ""));

const short = (sha) => `\`${sha.slice(0, 12)}\``;

export const planMergeRelease = ({ versionFile, version, tags, released, commit, changelog, preview = false }) => {
    const rows = [];
    const result = (outcome, message, extra = {}) => ({ outcome, message, rows, release: outcome === "release", ...extra });
    const refuse = (check, detail, ending = null) => {
        rows.push({ check, result: `**Failed.** ${detail}` });
        const general = preview
            ? "Merging this pull request would release nothing. Fix it here first."
            : "Nothing was tagged or released. Fix it in a pull request, and merging that releases it.";
        return result("refused", ending ?? general);
    };
    const pass = (check, detail = "") => rows.push({ check, result: detail === "" ? "Passed" : `Passed. ${detail}` });

    if (typeof version !== "string" || !EXACT_VERSION.test(version)) {
        return refuse(
            "The version is plain X.Y.Z",
            `${versionFile}'s version is \`${version ?? "missing"}\`, and a release needs a plain version such as 1.2.0, with no prerelease or build part.`,
        );
    }
    pass("The version is plain X.Y.Z", version);
    const tag = `v${version}`;

    const resuming = !preview && tags.some(({ name, sha }) => name === tag && sha === commit && !released.has(name));
    const halfDone = tags.filter(({ name, sha }) => !released.has(name) && !(name === tag && sha === commit));
    if (halfDone.length > 0 && !preview) {
        const names = halfDone.map(({ name, sha }) => `${name} at ${short(sha)}`).join(", ");
        const has = halfDone.length === 1 ? "has a tag" : "have tags";
        return refuse(
            "No earlier release is half done",
            `${names} ${has} and no published release. Rerun the failed jobs of the run that made the tag, or publish its release by hand.`,
            "Nothing was tagged or released. Finish that release first.",
        );
    }
    if (!preview) {
        pass("No earlier release is half done");
    }

    const newest = tags
        .filter(({ name }) => !(resuming && name === tag))
        .sort((first, second) => compareVersions(second.name.slice(1), first.name.slice(1)))[0];
    const existing = tags.find(({ name }) => name === tag);
    if (existing !== undefined && released.has(tag) && newest?.name === tag) {
        rows.push({ check: "The version is new", result: `No. ${versionFile} is still at ${version}, which ${tag} released.` });
        const message = preview
            ? "This pull request doesn't change the version, so merging it releases nothing."
            : `${versionFile} is still at ${version}, which ${tag} released, so this merge releases nothing.`;
        return result("unchanged", message);
    }
    if (existing !== undefined && (preview || existing.sha !== commit)) {
        return refuse("The tag doesn't exist yet", `${tag} already exists, at ${short(existing.sha)}, so this commit can't have it. Raise the version past ${version}.`);
    }
    const resumeNote = `An earlier attempt made ${tag} at this commit, so this run finishes that release.`;
    pass("The tag doesn't exist yet", existing === undefined ? "" : resumeNote);

    if (newest !== undefined && compareVersions(version, newest.name.slice(1)) <= 0) {
        return refuse("The version is higher than the newest tag", `${version} isn't higher than the newest tag, ${newest.name}. Raise it above ${newest.name.slice(1)}.`);
    }
    pass("The version is higher than the newest tag", newest === undefined ? "There are no release tags yet." : `The newest is ${newest.name}.`);

    let sections;
    try {
        sections = parseChangelog(changelog ?? "");
    } catch (error) {
        if (error instanceof ToolingError) {
            return refuse("CHANGELOG.md has a section for it", error.message.replace(/\n\s*/g, " "));
        }
        throw error;
    }
    if (sections[0].version !== version) {
        const has = sections.some((section) => section.version === version);
        return refuse(
            "CHANGELOG.md has a section for it",
            has
                ? `CHANGELOG.md has a ${tag} section, but its newest section is v${sections[0].version}. Put ${tag} at the top.`
                : `CHANGELOG.md has no ${tag} section. Add one at the top, above v${sections[0].version}.`,
        );
    }
    pass("CHANGELOG.md has a section for it");

    const message = preview
        ? `Merging this pull request releases ${tag}, once the checks on main pass.`
        : `Tagging ${tag} at ${short(commit)}, then releasing it.`;
    return result("release", message, { tag, version });
};

const cell = (text) => String(text).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

export const summaryLines = (plan) => [
    "### Release on merge",
    "",
    "| Check | Result |",
    "| --- | --- |",
    ...plan.rows.map(({ check, result }) => `| ${cell(check)} | ${cell(result)} |`),
    "",
    plan.outcome === "refused" ? `**${plan.message}**` : plan.message,
];

const USAGE = "Usage: node release-on-merge.mjs [--version-file <file>] --tags <file> --releases <file> (--commit <sha> | --preview)";

const readArguments = (args) => {
    const parsed = { preview: false, versionFile: "package.json" };
    for (let position = 0; position < args.length; position += 1) {
        const flag = args[position];
        if (flag === "--preview") {
            parsed.preview = true;
            continue;
        }
        const key = { "--version-file": "versionFile", "--commit": "commit", "--tags": "tags", "--releases": "releases" }[flag];
        if (key === undefined || position + 1 >= args.length) {
            throw new ToolingError(USAGE);
        }
        parsed[key] = args[position + 1];
        position += 1;
    }
    if (parsed.tags === undefined || parsed.releases === undefined || (!parsed.preview && !/^[0-9a-f]{40}$/.test(parsed.commit ?? ""))) {
        throw new ToolingError(USAGE);
    }
    return parsed;
};

const readOptional = (path) => {
    try {
        return readFileSync(path, "utf8");
    } catch {
        return null;
    }
};

const readRequired = (path) => {
    const text = readOptional(path);
    if (text === null) {
        throw new ToolingError(`There is no ${path} to read.`);
    }
    return text;
};

if (isRunDirectly(import.meta.url)) {
    runEntryPoint(() => {
        const { versionFile, commit, tags, releases, preview } = readArguments(process.argv.slice(2));
        let version;
        try {
            version = JSON.parse(readFileSync(versionFile, "utf8")).version;
        } catch {
            version = undefined;
        }
        const plan = planMergeRelease({
            versionFile,
            version,
            tags: readTagList(readRequired(tags)),
            released: readNameList(readRequired(releases)),
            commit,
            changelog: readOptional("CHANGELOG.md"),
            preview,
        });
        const lines = summaryLines(plan);
        console.log(lines.join("\n"));
        if (process.env.GITHUB_STEP_SUMMARY) {
            appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`, "utf8");
        }
        if (process.env.GITHUB_OUTPUT) {
            appendGithubOutput(process.env, (path, text) => appendFileSync(path, text, "utf8"), {
                release: plan.release,
                tag: plan.tag ?? "",
                version: plan.version ?? "",
            });
        }
        if (plan.outcome === "refused") {
            console.log(`::error title=Not released::${plan.rows.at(-1).result.replace(/\*\*/g, "")}`);
            process.exitCode = 1;
        }
    });
}
