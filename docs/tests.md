# `tests.yml`

[Back to the README](../README.md)

A large component: a reusable workflow with the job Test.

Sets up Node from your version file, installs your npm dependencies, and runs your test command with bash in your repository's root.

## Inputs

| Input | Type | Default | What it does |
| --- | --- | --- | --- |
| `command` | string | `npm test` | The command that runs the tests |
| `node-version-file` | string | empty | Your Node version file. Empty uses `.nvmrc` if you have one, and `package.json` otherwise. |
| `install` | boolean | `true` | Install the npm dependencies with `npm ci` first |
| `lua-version` | string | empty | A Lua interpreter to install as `lua<version>`: `5.1`, `5.2`, `5.3` or `5.4` |

## Outputs

It has no outputs.

## Permissions

| Job | Permissions it uses |
| --- | --- |
| Test | `contents: read` |

The calling job grants `contents: read`.

## Example

```yaml
name: CI

on:
  pull_request:
  push:
    branches:
      - main

permissions: {}

jobs:
  tests:
    name: Tests
    permissions:
      contents: read
    uses: sereselene/ci/.github/workflows/tests.yml@SHA_OF_THE_LATEST_RELEASE
    with:
      command: npm test
      lua-version: "5.4"
```
