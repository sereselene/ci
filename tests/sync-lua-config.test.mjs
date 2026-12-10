import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, describe, test } from "node:test";

import { USAGE, luarcWith, splitArguments, styluaVersionIn, vscodeSettingsWith } from "../scripts/sync-lua-config.mjs";
import { listFiles, readText, repositoryRoot } from "./repository-files.mjs";

const SCRIPT = join(repositoryRoot, "scripts", "sync-lua-config.mjs");
const sharedStylua = readText("lua/stylua.toml");
const sharedLuarc = readText("lua/luarc.json");
const sharedLuacheck = readText("lua/luacheck.lua");
const sharedVscodeSettings = readText("lua/vscode-settings.json");
const sharedVscodeExtensions = readText("lua/vscode-extensions.json");
const sharedStyluaIgnore = readText("lua/styluaignore");
const sharedEditorconfig = readText("lua/editorconfig");

const packageWith = (version) => JSON.stringify({ devDependencies: { "@johnnymorganz/stylua-bin": version } });

const luacheckList = (name) => {
    const block = new RegExp(`^    ${name} = \\{\\n([^}]*)^    \\},$`, "m").exec(sharedLuacheck);
    assert.ok(block !== null, `lua/luacheck.lua has no ${name} list`);
    return [...block[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
};

describe("the shared Lua configs", () => {
    test("all three target Lua 5.4", () => {
        assert.match(sharedLuacheck, /^    std = "lua54",$/m);
        assert.match(sharedStylua, /^syntax = "Lua54"$/m);
        assert.equal(JSON.parse(sharedLuarc)["runtime.version"], "Lua 5.4");
    });

    test("Luacheck and the language server know the same globals", () => {
        assert.deepEqual(JSON.parse(sharedLuarc)["diagnostics.globals"], [...luacheckList("read_globals"), ...luacheckList("globals")]);
    });

    test("a library the client lacks is never a shared global too", () => {
        const missing = luacheckList("not_globals");
        assert.ok(missing.includes("os"));
        assert.deepEqual(missing.filter((name) => JSON.parse(sharedLuarc)["diagnostics.globals"].includes(name)), []);
    });

    test("every library Luacheck flags as missing is disabled for the language server, and no other", () => {
        const disabled = Object.fromEntries(luacheckList("not_globals").map((name) => [name, "disable"]));
        assert.deepEqual(JSON.parse(sharedLuarc)["runtime.builtin"], disabled);
    });

    test("Luacheck ignores an unused self, and an unused argument that starts with an underscore", () => {
        assert.deepEqual(luacheckList("ignore"), ["212/self", "212/_.*"]);
    });

    test("the language server ignores unused names that start with an underscore too", () => {
        assert.deepEqual(JSON.parse(sharedLuarc)["diagnostics.unusedLocalExclude"], ["_*"]);
    });

    test("Luacheck shows the code of every warning", () => {
        assert.match(sharedLuacheck, /^    codes = true,$/m);
    });

    test("the language server leaves formatting to StyLua, and never asks about third party libraries", () => {
        const settings = JSON.parse(sharedLuarc);
        assert.equal(settings["format.enable"], false);
        assert.equal(settings["workspace.checkThirdParty"], false);
    });

    test("the language server config names the schema editors check it against", () => {
        assert.equal(JSON.parse(sharedLuarc).$schema, "https://raw.githubusercontent.com/sumneko/vscode-lua/master/setting/schema.json");
    });

    test("StyLua skips node_modules", () => {
        assert.equal(sharedStyluaIgnore, "node_modules\n");
    });

    test("this repository's own .editorconfig is the shared one", () => {
        assert.equal(readText(".editorconfig"), sharedEditorconfig);
    });

    test("every JSON file the package ships is written with 2 space indents", () => {
        const shipped = ["package.json", ...listFiles("lua").filter((path) => path.endsWith(".json"))];
        assert.ok(shipped.length >= 4, shipped.join(", "));
        for (const path of shipped) {
            assert.equal(readText(path), `${JSON.stringify(JSON.parse(readText(path)), null, 2)}\n`, path);
        }
    });

    test("every JSON file in this repository starts its indents at 2 spaces", () => {
        for (const path of listFiles().filter((name) => name.endsWith(".json"))) {
            assert.match(readText(path), /^[{[]\n {2}\S/, path);
        }
    });

    test("the VS Code settings only make StyLua the Lua formatter and format Lua on save", () => {
        assert.deepEqual(JSON.parse(sharedVscodeSettings), {
            "[lua]": {
                "editor.defaultFormatter": "JohnnyMorganz.stylua",
                "editor.formatOnSave": true,
            },
        });
    });

    test("the VS Code extensions recommend the language server, StyLua and EditorConfig, formatter included", () => {
        const { recommendations } = JSON.parse(sharedVscodeExtensions);
        assert.deepEqual(recommendations, ["sumneko.lua", "JohnnyMorganz.stylua", "EditorConfig.EditorConfig"]);
        assert.ok(recommendations.includes(JSON.parse(sharedVscodeSettings)["[lua]"]["editor.defaultFormatter"]));
    });

    test("the package ships them", () => {
        assert.ok(JSON.parse(readText("package.json")).files.includes("lua/"));
    });
});

describe("the arguments", () => {
    test("every --global adds a name, and --check can go anywhere", () => {
        assert.deepEqual(splitArguments([]), { checksOnly: false, extraGlobals: [] });
        assert.deepEqual(splitArguments(["--global", "rsprite", "--check", "--global", "selftest"]), {
            checksOnly: true,
            extraGlobals: ["rsprite", "selftest"],
        });
    });

    test("an unknown argument, or a --global without a Lua name, is refused with the usage", () => {
        for (const args of [["--nope"], ["rsprite"], ["--global"], ["--global", "--check"], ["--global", "a.b"], ["--global", "1a"]]) {
            assert.throws(() => splitArguments(args), { name: "ToolingError", message: USAGE }, args.join(" "));
        }
    });
});

describe("the language server config", () => {
    test("the extra globals follow the shared ones, each listed once, and nothing else changes", () => {
        const shared = JSON.parse(sharedLuarc);
        const globals = [...shared["diagnostics.globals"], "rsprite"];
        assert.deepEqual(JSON.parse(luarcWith(sharedLuarc, ["rsprite", "ui", "rsprite"])), { ...shared, "diagnostics.globals": globals });
    });

    test("with no extra globals it is the shared file, byte for byte", () => {
        assert.equal(luarcWith(sharedLuarc, []), sharedLuarc);
    });
});

describe("the StyLua version in the VS Code settings", () => {
    test("it is the exact version in devDependencies, as a release tag outside the [lua] block", () => {
        assert.equal(styluaVersionIn(packageWith("2.5.2")), "2.5.2");
        assert.deepEqual(JSON.parse(vscodeSettingsWith(sharedVscodeSettings, "2.5.2")), {
            ...JSON.parse(sharedVscodeSettings),
            "stylua.targetReleaseVersion": "v2.5.2",
        });
    });

    test("no package.json, no StyLua or no exact version gives none, and the settings stay as shared", () => {
        assert.equal(styluaVersionIn(null), null);
        for (const text of ["{}", JSON.stringify({ devDependencies: {} }), ...["^2.5.2", "~2.5.2", "2.5", "latest"].map(packageWith)]) {
            assert.equal(styluaVersionIn(text), null, text);
        }
        assert.equal(vscodeSettingsWith(sharedVscodeSettings, null), sharedVscodeSettings);
    });

    test("a package.json that does not parse is refused", () => {
        assert.throws(() => styluaVersionIn("{"), { name: "ToolingError", message: /^package\.json is not valid JSON/ });
    });
});

describe("run as a process", () => {
    const WRITTEN_FILES = [".editorconfig", "stylua.toml", ".styluaignore", ".luarc.json", ".vscode/settings.json", ".vscode/extensions.json"];
    const workRoot = mkdtempSync(join(tmpdir(), "sync-lua-config-"));
    after(() => rmSync(workRoot, { recursive: true, force: true }));

    const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: workRoot, encoding: "utf8" });
    const pathOf = (name) => join(workRoot, name);

    const setStyluaVersion = (version) => writeFileSync(pathOf("package.json"), packageWith(version));

    beforeEach(() => {
        for (const name of WRITTEN_FILES) {
            rmSync(pathOf(name), { force: true });
        }
        rmSync(pathOf(".vscode"), { recursive: true, force: true });
        setStyluaVersion("2.5.2");
    });

    test("it writes all six files, making the .vscode folder, and the check then passes", () => {
        const written = run("--global", "rsprite");
        assert.equal(written.status, 0, written.stderr);
        assert.equal(written.stdout, WRITTEN_FILES.map((name) => `Wrote ${name}.\n`).join(""));
        assert.equal(readFileSync(pathOf(".editorconfig"), "utf8"), sharedEditorconfig);
        assert.equal(readFileSync(pathOf(".styluaignore"), "utf8"), sharedStyluaIgnore);
        assert.equal(readFileSync(pathOf("stylua.toml"), "utf8"), sharedStylua);
        assert.equal(readFileSync(pathOf(".luarc.json"), "utf8"), luarcWith(sharedLuarc, ["rsprite"]));
        assert.equal(readFileSync(pathOf(".vscode/settings.json"), "utf8"), vscodeSettingsWith(sharedVscodeSettings, "2.5.2"));
        assert.equal(readFileSync(pathOf(".vscode/extensions.json"), "utf8"), sharedVscodeExtensions);
        assert.equal(run("--global", "rsprite", "--check").status, 0);
    });

    test("the check fails on a missing file, and writes nothing", () => {
        const checked = run("--check");
        assert.equal(checked.status, 1);
        assert.ok(checked.stderr.includes(`:\n${WRITTEN_FILES.map((name) => `  ${name}\n`).join("")}Run `), checked.stderr);
        for (const name of WRITTEN_FILES) {
            assert.throws(() => readFileSync(pathOf(name)), { code: "ENOENT" }, name);
        }
    });

    test("the check names only the file that drifted, and a sync puts it back", () => {
        run();
        writeFileSync(pathOf("stylua.toml"), sharedStylua.replace("column_width = 100", "column_width = 120"));
        const checked = run("--check");
        assert.equal(checked.status, 1);
        assert.match(checked.stderr, /^ {2}stylua\.toml$/m);
        assert.doesNotMatch(checked.stderr, /luarc/);
        assert.equal(run().stdout, "Wrote stylua.toml.\n");
        assert.equal(run("--check").status, 0);
    });

    test("the check fails when the extra globals differ", () => {
        run("--global", "rsprite");
        assert.equal(run("--check").status, 1);
    });

    for (const name of [".styluaignore", ".editorconfig"]) {
        test(`the check names ${name} alone when it is missing or changed, and a sync puts it back`, () => {
            run();
            const shared = readFileSync(pathOf(name), "utf8");
            for (const spoil of [() => rmSync(pathOf(name)), () => writeFileSync(pathOf(name), `${shared}extra\n`)]) {
                spoil();
                const checked = run("--check");
                assert.equal(checked.status, 1);
                assert.ok(checked.stderr.includes(`:\n  ${name}\nRun `), checked.stderr);
                assert.equal(run().stdout, `Wrote ${name}.\n`);
                assert.equal(readFileSync(pathOf(name), "utf8"), shared);
            }
        });
    }

    test("the check names the VS Code settings when the StyLua version in package.json moves, and a sync follows it", () => {
        run();
        setStyluaVersion("2.5.3");
        const checked = run("--check");
        assert.equal(checked.status, 1);
        assert.ok(checked.stderr.includes(":\n  .vscode/settings.json\nRun "), checked.stderr);
        assert.equal(run().stdout, "Wrote .vscode/settings.json.\n");
        assert.equal(JSON.parse(readFileSync(pathOf(".vscode/settings.json"), "utf8"))["stylua.targetReleaseVersion"], "v2.5.3");
        assert.equal(run("--check").status, 0);
    });

    test("without an exact StyLua version it says so in one line, and leaves the setting out", () => {
        const notice = "stylua.targetReleaseVersion is left out, because package.json has no exact @johnnymorganz/stylua-bin version in devDependencies.\n";
        setStyluaVersion("^2.5.2");
        const written = run();
        assert.equal(written.status, 0, written.stderr);
        assert.ok(written.stdout.startsWith(`${notice}Wrote `), written.stdout);
        assert.equal(readFileSync(pathOf(".vscode/settings.json"), "utf8"), sharedVscodeSettings);
        rmSync(pathOf("package.json"));
        const checked = run("--check");
        assert.equal(checked.status, 0, checked.stderr);
        assert.equal(checked.stdout, `${notice}The Lua configs match the shared ones.\n`);
    });

    test("the check names a VS Code file that changed, and a sync puts it back", () => {
        run();
        writeFileSync(pathOf(".vscode/settings.json"), sharedVscodeSettings.replace("true", "false"));
        const checked = run("--check");
        assert.equal(checked.status, 1);
        assert.match(checked.stderr, /^ {2}\.vscode\/settings\.json$/m);
        assert.doesNotMatch(checked.stderr, /stylua\.toml|luarc|extensions/);
        assert.equal(run().stdout, "Wrote .vscode/settings.json.\n");
        assert.equal(run("--check").status, 0);
    });

    test("the check names a VS Code file that is missing, and a sync puts it back", () => {
        run();
        rmSync(pathOf(".vscode/extensions.json"));
        const checked = run("--check");
        assert.equal(checked.status, 1);
        assert.match(checked.stderr, /^ {2}\.vscode\/extensions\.json$/m);
        assert.doesNotMatch(checked.stderr, /stylua\.toml|luarc|settings/);
        assert.equal(run().stdout, "Wrote .vscode/extensions.json.\n");
        assert.equal(run("--check").status, 0);
    });
});
