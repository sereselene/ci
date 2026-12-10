# The shared Lua configs

[Back to the README](../README.md)

Every plugin repository wants the same StyLua, Luacheck and Lua language server settings, so they live here in `lua/` and come with the `@sereselene/ci` package you already install for the commit message checker. They target Lua 5.4, which is what the game client runs.

They're the standard for every sereselene repository. If yours needs something different, open a pull request here and change the shared config, so everyone gets it. Don't keep a local copy of your own.

| File | How your repository uses it |
| --- | --- |
| `lua/luacheck.lua` | Your `.luacheckrc` loads it and adds to it |
| `lua/stylua.toml` | Copied to your `stylua.toml` |
| `lua/styluaignore` | Copied to your `.styluaignore`, so StyLua skips `node_modules` |
| `lua/luarc.json` | Copied to your `.luarc.json`, with your own globals added |
| `lua/vscode-settings.json` | Copied to your `.vscode/settings.json`, with your StyLua version added |
| `lua/vscode-extensions.json` | Copied to your `.vscode/extensions.json` |
| `lua/editorconfig` | Copied to your `.editorconfig` |

StyLua, the language server, VS Code and EditorConfig can't load these settings from the package, which is why those are copies. `sync-lua-config` writes them, and CI tells you when they've drifted.

The VS Code pair only makes StyLua the formatter for Lua, formats on save, and recommends the Lua language server, StyLua and EditorConfig extensions. Nothing personal goes in them, so your theme, font and zoom stay in your own user settings.

The StyLua version in the VS Code settings follows the exact `@johnnymorganz/stylua-bin` version in your `package.json`, so format on save gives the same result as CI. The language server's own formatter is switched off, so it never competes with StyLua.

## Setting it up

Pin the package to the same commit as your workflows:

```json
{
    "devDependencies": {
        "@sereselene/ci": "github:sereselene/ci#SHA_OF_THE_LATEST_RELEASE"
    }
}
```

Make this your whole `.luacheckrc`:

```lua
return require("node_modules/@sereselene/ci/lua/luacheck")
```

Use `require` here, not `dofile`. Luacheck looks for a required file next to your `.luacheckrc`, so it also works when you run it from a subfolder.

If you already have a `.styluaignore` or `.editorconfig`, delete it before the first sync, because the sync replaces both. If yours has a setting you still need, add it to the shared one here first.

Then add a script to your `package.json`, and run `npm run lua-config` to write the copies:

```json
{
    "scripts": {
        "lua-config": "sync-lua-config"
    }
}
```

It writes these six files, and makes the `.vscode` folder if you don't have one:

- `.editorconfig`
- `stylua.toml`
- `.styluaignore`
- `.luarc.json`
- `.vscode/settings.json`
- `.vscode/extensions.json`

Commit all six. Don't edit them by hand, because the next sync puts them back. Run the script again whenever you change your StyLua version, or the check in CI fails.

Anything else VS Code drops in `.vscode` is yours, so keep it out of the repository with these lines in your `.gitignore`:

```
.vscode/*
!.vscode/settings.json
!.vscode/extensions.json
```

## Adding your own globals

Say your plugin adds a global called `rsprite`. Luacheck and the language server each need to know about it.

For Luacheck, add it to the shared table before you return it. Settings for one folder go in `files`, as in any Luacheck config:

```lua
local config = require("node_modules/@sereselene/ci/lua/luacheck")

table.insert(config.read_globals, "rsprite")

config.files = {
    ["tests"] = {
        read_globals = { "selftest" },
    },
}

return config
```

For the language server, name it in the script, with one `--global` for each name:

```json
{
    "scripts": {
        "lua-config": "sync-lua-config --global rsprite"
    }
}
```

## Unused arguments and warning codes

Start an unused argument with an underscore, such as `_event`, and neither Luacheck nor your editor will complain about it. Luacheck also shows each warning's code, such as `(W212)`, so you know what to put in `ignore` or a `files` entry: just the number, `212`.

## Libraries the client lacks

Lua 5.4 comes with `os`, but the game client doesn't have it. Luacheck and your editor both flag it, so you find out before your plugin breaks in the game. Luacheck does it with `not_globals`, and the language server with `runtime.builtin`.

If your tests run outside the game and need `os`, give it back to that folder in your `.luacheckrc` with `globals = { "os" }`. Your editor will still flag it there, because `.luarc.json` covers the whole repository.

## Checking for drift in CI

Call [`generated-check.yml`](generated-check.md) with the same script and `--check`. It fails when any copy is missing or different, and the log names the file:

```yaml
jobs:
  lua-config:
    name: Lua configs are up to date
    permissions:
      contents: read
    uses: sereselene/ci/.github/workflows/generated-check.yml@SHA_OF_THE_LATEST_RELEASE
    with:
      command: npm run lua-config -- --check
```

## Moving to a new release

Move the package and the workflow pins together, then sync:

1. Change every `sereselene/ci` pin in your workflows to the new commit.
2. Run `npm install --save-dev --save-exact --ignore-scripts github:sereselene/ci#SHA_OF_THE_LATEST_RELEASE`.
3. Run `npm run lua-config`, then StyLua and Luacheck, as new settings can flag code that used to pass.
4. Commit it all in one pull request.

If Dependabot skips the package in your repository, its pull request only moves the workflow pins. Do steps 2 and 3 on its branch before you merge.
