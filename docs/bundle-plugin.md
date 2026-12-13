# Bundling a plugin

[Back to the README](../README.md)

The `@sereselene/ci` package has two commands for plugin releases: `bundle-plugin` builds the zip, and `release-notes` writes the notes from your changelog. Add the package to your `devDependencies` as the [README](../README.md#checking-commit-messages-locally) shows, then run them with `npx` from your repository's root.

## `bundle-plugin`

```sh
npx bundle-plugin plugins/example
```

It reads `name` and `version` from the folder's `plugin.json`, and nothing else, then writes `standalone/example-1.2.0.zip`, named from the folder and the version.

**What ships:** `plugin.json`, `main.lua`, `src` and `resources`, and nothing else in the folder. They sit at the root of the zip, with no folder around them, so `plugin.json` and `main.lua` are the first things in it.

**It refuses, naming every problem at once and writing nothing, when:**

- there's no `plugin.json`, or it isn't a JSON object;
- `name` is missing or empty, or doesn't read as the folder's name once it's lower cased with each space as a dash, so `Example Plugin` has to live in `example-plugin`;
- `version` isn't a plain version such as `1.2.0`;
- there's no `main.lua`;
- `src` is there but holds no files;
- a Lua file sits outside the entries that ship, where the zip would leave it behind;
- a hidden, system or temporary file sits inside them, such as `.DS_Store`, `Thumbs.db` or `main.lua.bak`;
- anything in the folder is a symbolic link.

**The same files always make the same zip,** byte for byte. Entries are sorted, every one is dated 1 January 1980, and none records permissions. File times, the order files were made in, and the machine make no difference. One thing does: deflate can change between Node versions, so use the one in your `.nvmrc`. Keep `* text=auto eol=lf` in `.gitattributes` too, so a Windows checkout has the same line endings as CI.

Before it puts the zip in `standalone`, it reads it back and checks every file against the folder. A zip that doesn't match is thrown away, and an earlier zip of the same version is left alone. Add `standalone/` to your `.gitignore`.

## `release-notes`

```sh
npx release-notes 1.2.0
```

It prints the `## v1.2.0` section of your `CHANGELOG.md` with its headings moved up a level, then a link to everything that changed since the version below it, or to the release's commits for your first one. The link goes to the repository in `GITHUB_SERVER_URL` and `GITHUB_REPOSITORY`, which every Actions run sets. Locally, set them yourself.

`--pinning` adds the section on pinning `sereselene/ci`, which only this repository's own releases use.

## In a release

[`release-on-merge.yml`](release-on-merge.md) has the whole workflow. The part that uses these is the call to [`release.yml`](release.md):

```yaml
      build-command: npx bundle-plugin plugins/example
      assets: standalone/example-${RELEASE_VERSION}.zip
      notes-command: npx release-notes "$RELEASE_VERSION"
```

`release.yml` installs your dependencies first, unless `install` is off, and reads back the zip again before it publishes.
