import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";

import { exactVersionOf, readPackageJson } from "../scripts/package-version.mjs";
import { ToolingError } from "../scripts/tooling.mjs";
import { repositoryRoot } from "./repository-files.mjs";

const NAME = "@johnnymorganz/stylua-bin";
const workRoot = mkdtempSync(join(tmpdir(), "package-version-"));
after(() => rmSync(workRoot, { recursive: true, force: true }));

describe("reading a package's exact version", () => {
    test("an exact version is found among the development dependencies or the dependencies", () => {
        assert.equal(exactVersionOf({ devDependencies: { [NAME]: "2.5.2" } }, NAME), "2.5.2");
        assert.equal(exactVersionOf({ dependencies: { [NAME]: "2.5.2" } }, NAME), "2.5.2");
    });

    test("a range or a tag is refused, so every machine uses the same version", () => {
        for (const version of ["^2.5.2", "~2.5.2", "2.5", "latest", "2.5.2-beta.1"]) {
            assert.throws(() => exactVersionOf({ devDependencies: { [NAME]: version } }, NAME), /must be an exact version such as 2\.5\.2/, version);
        }
    });

    test("a package that is not listed is refused", () => {
        assert.throws(
            () => exactVersionOf({}, NAME, "caller/package.json"),
            (error) => error instanceof ToolingError && /caller\/package\.json does not list @johnnymorganz\/stylua-bin/.test(error.message),
        );
        assert.throws(() => exactVersionOf(null, NAME), ToolingError);
    });

    test("a missing or broken package.json is refused", () => {
        assert.throws(() => readPackageJson("package.json", () => { throw new Error("missing"); }), /There is no package\.json\./);
        assert.throws(() => readPackageJson("package.json", () => "{"), /package\.json is not valid JSON/);
    });

    test("run as a process it prints the version", () => {
        const path = join(workRoot, "package.json");
        writeFileSync(path, JSON.stringify({ devDependencies: { [NAME]: "2.5.2" } }));
        const run = spawnSync(process.execPath, ["scripts/package-version.mjs", path, NAME], { cwd: repositoryRoot, encoding: "utf8" });
        assert.equal(run.status, 0, run.stderr);
        assert.equal(run.stdout, "2.5.2\n");
    });
});
