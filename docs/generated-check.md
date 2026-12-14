# `generated-check.yml`

[Back to the README](../README.md)

A large component: a reusable workflow with the job Check.

Runs a command that generates files, or checks them itself. With `diff-paths`, the check fails when the command changed anything under those paths, and the summary shows what changed. Without it, the command's own exit code decides.

## Inputs

| Input | Type | Default | What it does |
| --- | --- | --- | --- |
| `command` | string | required | The command that generates or checks the files |
| `diff-paths` | string | empty | Files and folders the command writes, separated by spaces |
| `node-version-file` | string | empty | Your Node version file. Empty uses `.nvmrc` if you have one, and `package.json` otherwise. |
| `install` | boolean | `true` | Install the npm dependencies with `npm ci` first |

## Outputs

It has no outputs.

## Permissions

| Job | Permissions it uses |
| --- | --- |
| Check | `contents: read` |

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
  catalogue:
    name: Catalogue is up to date
    permissions:
      contents: read
    uses: sereselene/ci/.github/workflows/generated-check.yml@SHA_OF_THE_LATEST_RELEASE
    with:
      command: npm run catalogue -- --check
```
