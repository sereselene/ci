# `lua-checks.yml`

[Back to the README](../README.md)

A large component: a reusable workflow with the jobs Check and Comment.

The Check job runs StyLua and Luacheck over the paths you give it, then writes a plain text summary. When a check fails, the summary lists:

- the files StyLua would reformat, with the command that fixes them;
- the formatting diff;
- Luacheck's problems, grouped by file.

On a pull request, the Comment job posts the summary as a comment, and updates that same comment on each later run. The Comment job never runs code from the pull request.

By default StyLua is the exact `@johnnymorganz/stylua-bin` version in your `package.json`, installed with `npm ci` and so checked against your lockfile. That's the same StyLua your machine uses through `npx stylua`. A repository without that package sets `stylua-version` instead.

Luacheck runs on Lua 5.1 through LuaRocks and is cached by version. The Lua version it runs on has nothing to do with the Lua your code targets, which `std` in your Luacheck config sets.

Leave the config inputs empty and each tool finds its own:

- **StyLua** uses your `stylua.toml` if you have one, and otherwise your `.editorconfig`, which is where [the shared Lua configs](lua-config.md) keep its settings.
- **Luacheck** uses your `.luacheckrc` if you have one, and otherwise the shared `lua/luacheck.lua` from the components' own checkout, so it needs no `npm ci`.

The summary names the config each tool used, and shows the shared Luacheck config as `../ci/lua/luacheck.lua`.

A `.luacheckrc` that loads the shared config from `node_modules` needs `npm ci` to run first. It does by default. It doesn't when you set `stylua-version` or turn `stylua` off, and Luacheck then stops because it can't find the shared file.

## Inputs

| Input | Type | Default | What it does |
| --- | --- | --- | --- |
| `stylua` | boolean | `true` | Check formatting with StyLua |
| `luacheck` | boolean | `true` | Lint with Luacheck |
| `stylua-paths` | string | `.` | Files and folders StyLua checks, separated by spaces |
| `luacheck-paths` | string | `.` | Files and folders Luacheck checks, separated by spaces |
| `stylua-config` | string | empty | The StyLua config file. Empty lets StyLua find `stylua.toml`, or else `.editorconfig`, itself. |
| `luacheck-config` | string | empty | The Luacheck config file. Empty uses your `.luacheckrc` if you have one, and the shared config otherwise. |
| `stylua-version` | string | empty | An exact StyLua version to install. Empty uses your `package.json`. |
| `luacheck-version` | string | `1.2.0` | The exact Luacheck version to install |
| `node-version-file` | string | empty | Your Node version file. Empty uses `.nvmrc` if you have one, and `package.json` otherwise. |
| `comment` | boolean | `true` | Comment the summary on the pull request |
| `fail-on-problems` | boolean | `true` | Fail the Check job when StyLua or Luacheck fails |

## Outputs

| Output | What it holds |
| --- | --- |
| `stylua` | `success`, `failure` or `skipped` |
| `luacheck` | `success`, `failure` or `skipped` |

## Permissions

| Job | Permissions it uses |
| --- | --- |
| Check | `contents: read` |
| Comment | `contents: read`, `pull-requests: write` |

The calling job grants `contents: read` and `pull-requests: write`.

Why the caller grants all of them is in [the component model](component-model.md#permissions).

## Example

```yaml
name: CI

on:
  pull_request:
    types:
      - opened
      - reopened
      - synchronize
  push:
    branches:
      - main

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true

permissions: {}

jobs:
  lua:
    name: Lua formatting and lint
    permissions:
      contents: read
      pull-requests: write
    uses: sereselene/ci/.github/workflows/lua-checks.yml@SHA_OF_THE_LATEST_RELEASE
    with:
      stylua-paths: .
      luacheck-paths: plugins examples tests
```
