# The shared Lua configs

[Back to the README](../README.md)

Every plugin repository wants the same StyLua, Luacheck and Lua language server settings, so they live here in `lua/` and come with the `@sereselene/ci` package you already install for the commit message checker. They target Lua 5.4, which is what the game client runs.

They're the standard for every sereselene repository. If yours needs something different, open a pull request here and change the shared config, so everyone gets it. Don't keep a local copy of your own.

| File | How your repository uses it |
| --- | --- |
| `lua/editorconfig` | Copied to your `.editorconfig`. Its Lua section holds StyLua's settings too |
| `lua/gitattributes` | Copied to your `.gitattributes` |
| `lua/vscode-settings.json` | Copied to your `.vscode/settings.json`, with your own globals and your StyLua version added |
| `lua/vscode-extensions.json` | Copied to your `.vscode/extensions.json` |
| `lua/luacheck.lua` | Used straight from the package, so nothing is copied |

Git, EditorConfig and VS Code only read their files from your repository, which is why those four are copies. `sync-lua-config` writes them, and CI tells you when they've drifted.

StyLua reads `.editorconfig` whenever there's no `stylua.toml`, so its settings ride along in the Lua section and you don't need a StyLua file at all. A bare `stylua .`, format on save and CI all find the same settings, even before `npm install`. StyLua also skips anything in your `.gitignore` and any hidden folder, so it leaves `node_modules` alone without an ignore file.

The language server reads its settings from `.vscode/settings.json`, with a `Lua.` in front of each one. The VS Code settings also make StyLua the formatter for Lua and format on save, and the language server's own formatter is switched off, so it never competes with StyLua. Nothing personal goes in them, so your theme, font and zoom stay in your own user settings.

The StyLua version in the VS Code settings follows the exact `@johnnymorganz/stylua-bin` version in your `package.json`, so format on save gives the same result as CI.

## Setting it up

Add these to your `package.json`, with your own Node version, and pin the package to the same commit as your workflows:

```json
{
  "devEngines": {
    "runtime": {
      "name": "node",
      "version": "22.12.0",
      "onFail": "ignore"
    }
  },
  "scripts": {
    "prepare": "lefthook install && sync-lua-config",
    "lua-config": "sync-lua-config",
    "format": "stylua .",
    "format:check": "stylua --check .",
    "lint": "luacheck --config node_modules/@sereselene/ci/lua/luacheck.lua ."
  },
  "devDependencies": {
    "@johnnymorganz/stylua-bin": "2.5.2",
    "@sereselene/ci": "github:sereselene/ci#SHA_OF_THE_LATEST_RELEASE",
    "lefthook": "2.3.1"
  }
}
```

What each part does:

- **`devEngines`** tells CI your exact Node version, so you don't need a `.nvmrc`. Keep `onFail` at `ignore`: npm 11 checks `devEngines` itself, and without it every npm command stops on any other Node. [setup-node](setup-node.md) has the details.
- **`prepare`** runs on every plain `npm install`. It installs [the shared git hooks](hooks.md) and writes the copies, so they follow the package. CI installs with `--ignore-scripts`, so it runs neither.
- **`format`** and **`format:check`** need no config flag, because StyLua finds `.editorconfig` itself.
- **`lint`** points Luacheck at the shared config. That's the same file the hooks and [`lua-checks.yml`](lua-checks.md) use.

Then run `npm install`, which writes these four files, and makes the `.vscode` folder if you don't have one:

- `.editorconfig`
- `.gitattributes`
- `.vscode/settings.json`
- `.vscode/extensions.json`

Commit all four, since GitHub, CI and your editor read them before anything is installed. Don't edit them by hand, because the next sync puts them back. If a plain `npm install` changes them after you move to a new release, commit that too.

Anything else VS Code drops in `.vscode` is yours, so keep it out of the repository with these lines in your `.gitignore`:

```
.vscode/*
!.vscode/settings.json
!.vscode/extensions.json
```

## Coming from an earlier release

Earlier releases copied three more files. They'd quietly override the shared settings now, because StyLua prefers `stylua.toml` to `.editorconfig`, and the language server prefers `.luarc.json` to your VS Code settings. So the sync deletes a leftover `stylua.toml`, `.styluaignore` or `.luarc.json`, and says so. The check in CI fails while any of them is still there.

Three more files can go by hand once the setup above is in:

- `.luacheckrc`, if it only loads the shared config. Luacheck already gives files in `spec` ending `_spec.lua` the busted globals.
- `.nvmrc`, once `devEngines` names your Node version.
- `lefthook.yml`, once `.config/lefthook.yml` extends the shared hooks.

## Adding your own globals

Say your plugin adds a global called `rsprite`. Luacheck and the language server each need to know about it.

For Luacheck, make a `.luacheckrc` that adds it to the shared table before returning it. Settings for one folder go in `files`, as in any Luacheck config:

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

Use `require` here, not `dofile`. Luacheck looks for a required file from where it found your config, so it also works when you run it from a subfolder. `lua-checks.yml` picks your `.luacheckrc` up by itself. Point your `lint` script at it with `--config .luacheckrc`. The shared hooks always use the shared config, so they're for repositories without a `.luacheckrc`.

For the language server, name it in both scripts that sync, with one `--global` for each name:

```json
{
  "scripts": {
    "prepare": "lefthook install && sync-lua-config --global rsprite",
    "lua-config": "sync-lua-config --global rsprite"
  }
}
```

## Unused arguments and warning codes

Start an unused argument with an underscore, such as `_event`, and neither Luacheck nor your editor will complain about it. Luacheck also shows each warning's code, such as `(W212)`, so you know what to put in `ignore` or a `files` entry: just the number, `212`.

## Libraries the client lacks

Lua 5.4 comes with `os`, but the game client doesn't have it. Luacheck and your editor both flag it, so you find out before your plugin breaks in the game. Luacheck does it with `not_globals`, and the language server with `Lua.runtime.builtin`.

If your tests run outside the game and need `os`, give it back to that folder in your `.luacheckrc` with `globals = { "os" }`. Your editor will still flag it there, because the VS Code settings cover the whole repository.

## Checking for drift in CI

Call [`generated-check.yml`](generated-check.md) with the same script and `--check`. It fails when any copy is missing or different, or a file the sync replaces is still there, and the log names the file:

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
2. Run `npm install --save-dev --save-exact github:sereselene/ci#SHA_OF_THE_LATEST_RELEASE`, which also syncs through `prepare`.
3. Run `npm run format:check` and `npm run lint`, as new settings can flag code that used to pass.
4. Commit it all in one pull request.

If Dependabot skips the package in your repository, its pull request only moves the workflow pins. Do steps 2 and 3 on its branch before you merge.
