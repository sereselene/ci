# `lua-checks.yml`

[Back to the README](../README.md)

A large component: a reusable workflow with the jobs Check and Comment.

The Check job runs StyLua and Luacheck over the paths you give it, then writes a plain text summary. When a check fails, the summary lists:

- the files StyLua would reformat, with the command that fixes them;
- the formatting diff;
- Luacheck's problems, grouped by file.

On a pull request, the Comment job posts the summary as a comment, and updates that same comment on each later run. The Comment job never runs code from the pull request.

By default StyLua is the exact `@johnnymorganz/stylua-bin` version in your `package.json`, installed with `npm ci` and so checked against your lockfile. That's the same StyLua your machine uses through `npx stylua`. A repository without that package sets `stylua-version` instead.

Luacheck runs on Lua 5.1 through LuaRocks and is cached by version. The Lua version it runs on has nothing to do with the Lua your code targets, which `std` in `.luacheckrc` sets.

If your `.luacheckrc` loads [the shared Lua configs](lua-config.md), it needs `npm ci` to run first. It does by default. It doesn't when you set `stylua-version` or turn `stylua` off, and Luacheck then stops because it can't find the shared file.

## Inputs

| Input | Type | Default | What it does |
| --- | --- | --- | --- |
| `stylua` | boolean | `true` | Check formatting with StyLua |
| `luacheck` | boolean | `true` | Lint with Luacheck |
| `stylua-paths` | string | `.` | Files and folders StyLua checks, separated by spaces |
| `luacheck-paths` | string | `.` | Files and folders Luacheck checks, separated by spaces |
| `stylua-config` | string | `stylua.toml` | The StyLua config file |
| `luacheck-config` | string | `.luacheckrc` | The Luacheck config file |
| `stylua-version` | string | empty | An exact StyLua version to install. Empty uses your `package.json`. |
| `luacheck-version` | string | `1.2.0` | The exact Luacheck version to install |
| `node-version-file` | string | `.nvmrc` | Your Node version file |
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
