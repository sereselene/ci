# Changelog

[Back to the README](README.md)

Every release of `sereselene/ci`, newest first. Each section becomes the notes of its GitHub release when the pull request that bumps the version merges, and the release adds the commit to pin and a link to the full list of changes.

## v1.4.0

### Added

- StyLua's settings live in the Lua section of the shared `.editorconfig`, which StyLua reads when there's no `stylua.toml`. A bare `stylua .`, format on save and CI all agree, even before `npm install`.
- The language server's settings live in the shared `.vscode/settings.json`, under `Lua.`, along with your `--global` names.
- A shared `.gitattributes`, which `sync-lua-config` writes too.
- `lefthook/hooks.yml`, the shared `commit-msg` and `pre-commit` hooks, for `extends` in your `.config/lefthook.yml`.
- `stylua-config` and `luacheck-config` in `lua-checks.yml` default to empty. StyLua then finds `stylua.toml` or `.editorconfig` itself, Luacheck uses your `.luacheckrc` if you have one and the shared config otherwise, and the summary names the config each one used.
- `node-version-file` defaults to empty everywhere, which uses `.nvmrc` if you have one and `package.json` otherwise, so an exact version in `devEngines` can replace `.nvmrc`.

### Upgrading

If you have a `stylua.toml`, `.luacheckrc` or `.nvmrc`, it's used as before, and so is any input you pass. No input, output or permission was removed.

`sync-lua-config` no longer writes `stylua.toml`, `.styluaignore` or `.luarc.json`, and deletes them when it finds them, because they'd override the shared settings. Its check fails while any of them is there, so run `npm run lua-config` and commit what it changes. `lua/stylua.toml`, `lua/styluaignore` and `lua/luarc.json` are gone from the package.

`docs/lua-config.md` has the `package.json` lines, and `docs/hooks.md` the `.config/lefthook.yml`, for clearing the rest out of your root.

## v1.3.0

### Added

- `release-on-merge.yml` is now a large component, so any repository can release when a pull request that raises its version merges. Point `version-file` at a `plugin.json` to release a plugin. It plans and tags, and your next job calls `release.yml` when `tagged` is `true`.
- `bundle-plugin` builds `standalone/<folder>-<version>.zip` from a plugin folder, with `plugin.json`, `main.lua`, `src` and `resources` at the root. The same files always make the same zip, and it's read back before it's kept.
- `release-notes` prints a version's `CHANGELOG.md` section with a link to what changed, for `notes-command` in `release.yml`.

### Upgrading

Nothing changes until you call `release-on-merge.yml`. The calling job grants `contents: write`, for pull request previews too, and your tag ruleset has to leave Restrict creations off. No input, output or permission of any other component changed.

## v1.2.0

### Added

- Releases of `sereselene/ci` now happen on their own when a pull request that bumps the version merges. The notes come from the new `CHANGELOG.md`, which has every release back to v1.0.0.
- `assets` in `release.yml` is optional. Leave it out for a release with no files, such as a library used by its commit.

### Upgrading

Callers that pass `assets` see no difference. No outputs or permissions changed, and no input was removed.

## v1.1.0

### Added

- Shared StyLua, Luacheck and Lua language server configs for Lua 5.4, in `lua/` in the `@sereselene/ci` package. They are the standard for every sereselene repository.
- A shared `.editorconfig`, and a `.styluaignore` that keeps StyLua out of `node_modules`.
- Shared VS Code settings, which make StyLua the formatter for Lua with format on save, at the exact version in your `package.json`, and recommend the Lua, StyLua and EditorConfig extensions.
- Luacheck and the language server both flag `os`, which Lua 5.4 has and the game client lacks.
- Luacheck and the language server both accept an unused argument that starts with an underscore, such as `_event`.
- Luacheck shows the code of every warning, such as `(W212)`, so you know what to put in `ignore` or a `files` entry.
- The language server's own formatter is switched off, so it never competes with StyLua.
- `sync-lua-config`, which writes `.editorconfig`, `stylua.toml`, `.styluaignore`, `.luarc.json`, `.vscode/settings.json` and `.vscode/extensions.json` from the shared configs. With `--check` it fails when a copy has drifted.

### Upgrading

Pin every `sereselene/ci` reference, and the `@sereselene/ci` development dependency, to this release's commit:

    npm install --save-dev --save-exact --ignore-scripts github:sereselene/ci#9031c97b4b609bd8db3a0fb3f1ce8fd9556272da

`docs/lua-config.md` covers setting up the shared configs, including the `.gitignore` lines that keep anything else in `.vscode` out of your repository. Delete your own `.styluaignore` and `.editorconfig` before the first sync, because it replaces them. Nothing changes until you set them up.

No inputs, outputs or permissions changed.

## v1.0.1

### Fixed

- The commit message checker now refuses an emoji **anywhere** in the title (type, scope or description). v1.0.0 only caught one at the start of the description.
- The suggested fix removes every emoji and tidies the spaces, so you can use it as it is.
- Joined emoji, flags, skin tones and keycaps each count as one emoji.

Accented letters and other non emoji text still pass. The copyright, registered and trade mark signs count as emoji under Unicode, so they're refused too.

### Upgrading

Pin every `sereselene/ci` reference to this release's commit. If you check commits locally, move the dev dependency to the same commit:

    npm install --save-dev --save-exact --ignore-scripts github:sereselene/ci#e64ebe5e78098c9f164c31302eeb57d3fefd59c1

No inputs, outputs or permissions changed.

## v1.0.0

First release of the sereselene CI component library.

**Large components:** `pr-title`, `lua-checks`, `tests`, `generated-check`, `release`

**Small components:** `setup-node`, `setup-lua-tools`, `comment-checks-summary`, `label-pull-request`, `test-zips`

Pin by full commit SHA. See the README for inputs, permissions and examples.

Built in pull request #1.
