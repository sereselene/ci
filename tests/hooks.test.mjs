import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { readText, repositoryRoot } from "./repository-files.mjs";

const HOOKS = "lefthook/hooks.yml";

describe("the shared hooks", () => {
    test("they check the commit message, then StyLua with no config flag and Luacheck with the shared config on staged Lua files", () => {
        assert.equal(
            readText(HOOKS),
            [
                "commit-msg:",
                "  commands:",
                "    commit-message:",
                "      run: node node_modules/@sereselene/ci/scripts/check-commit-message.mjs --rules .github/commit-message-rules.json {1}",
                "",
                "pre-commit:",
                "  commands:",
                "    stylua:",
                '      glob: "*.lua"',
                "      run: npx stylua --check {staged_files}",
                "    luacheck:",
                '      glob: "*.lua"',
                "      run: luacheck --config node_modules/@sereselene/ci/lua/luacheck.lua {staged_files}",
                "",
            ].join("\n"),
        );
    });

    test("every file of this package they run exists, and the package ships it", () => {
        const shipped = JSON.parse(readText("package.json")).files;
        const used = [...readText(HOOKS).matchAll(/node_modules\/@sereselene\/ci\/(\S+)/g)].map((match) => match[1]);
        assert.deepEqual(used, ["scripts/check-commit-message.mjs", "lua/luacheck.lua"]);
        for (const path of [HOOKS, ...used]) {
            assert.ok(existsSync(join(repositoryRoot, path)), path);
            assert.ok(shipped.includes(`${path.split("/")[0]}/`), `${path} is not in package.json's files`);
        }
    });
});
