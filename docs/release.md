# `release.yml`

[Back to the README](../README.md)

A large component: a reusable workflow with the jobs Build and Publish.

The Build job does six things, in order:

1. Works out the version from the tag. It accepts `v1.2.3` and `name/v1.2.3`.
2. Runs your tag check.
3. Builds the release files.
4. Collects the files named in `assets`.
5. Reads back every zip among them.
6. Writes the release notes.

The Publish job then creates the GitHub release with those files attached, as a draft unless `draft` is off.

Your commands run with bash in your repository's root, with `RELEASE_TAG` (such as `v0.1.4`) and `RELEASE_VERSION` (such as `0.1.4`) in their environment. In `assets`, `${RELEASE_TAG}` and `${RELEASE_VERSION}` are filled in. Each asset must be a path inside your repository, and no two may share a file name. Leave `assets` out for a release with no files, such as a library used by its commit.

To release when a version bump merges instead of on a tag push, call this after [`release-on-merge.yml`](release-on-merge.md). Its example releases a plugin, with the zip built by [`bundle-plugin`](bundle-plugin.md).

## Inputs

| Input | Type | Default | What it does |
| --- | --- | --- | --- |
| `tag` | string | empty | The release tag. Empty means the tag the workflow runs for. |
| `assets` | string | empty | The files to attach, one path per line. Empty attaches none. |
| `validate-command` | string | empty | A command that checks the tag before anything is built |
| `build-command` | string | empty | The command that builds the assets |
| `notes-command` | string | empty | A command whose output is the release notes. Empty gives no notes. |
| `test-zips` | boolean | `true` | Read back every zip among the assets before publishing |
| `draft` | boolean | `true` | Create the release as a draft |
| `prerelease-when` | string | empty | Version patterns, separated by spaces, that mark a prerelease, such as `0.*` |
| `full-history` | boolean | `false` | Fetch your whole history and every tag before the commands run |
| `node-version-file` | string | empty | Your Node version file. Empty uses `.nvmrc` if you have one, and `package.json` otherwise. |
| `install` | boolean | `true` | Install the npm dependencies with `npm ci` first |

## Outputs

| Output | What it holds |
| --- | --- |
| `tag` | The release tag |
| `version` | The version in the tag, without its `v` |
| `prerelease` | `true` when the release is marked as a prerelease |

## Permissions

| Job | Permissions it uses |
| --- | --- |
| Build | `contents: read` |
| Publish | `contents: write` |

The calling job grants `contents: write`.

Why the caller grants all of them is in [the component model](component-model.md#permissions).

## Example

Run your tests and generated file checks as their own calling jobs, and make the release wait for them with `needs:`:

```yaml
name: Release

on:
  push:
    tags:
      - v*

concurrency:
  group: release-${{ github.ref }}
  cancel-in-progress: false

permissions: {}

jobs:
  tests:
    name: Tests
    permissions:
      contents: read
    uses: sereselene/ci/.github/workflows/tests.yml@SHA_OF_THE_LATEST_RELEASE

  catalogue:
    name: Catalogue is up to date
    permissions:
      contents: read
    uses: sereselene/ci/.github/workflows/generated-check.yml@SHA_OF_THE_LATEST_RELEASE
    with:
      command: npm run catalogue -- --check

  release:
    name: Release
    needs:
      - tests
      - catalogue
    permissions:
      contents: write
    uses: sereselene/ci/.github/workflows/release.yml@SHA_OF_THE_LATEST_RELEASE
    with:
      full-history: true
      validate-command: npm run validate-tag -- "$RELEASE_TAG"
      build-command: npm run package
      assets: |
        release/example-${RELEASE_VERSION}.zip
        release/example-extras-${RELEASE_VERSION}.zip
      notes-command: node scripts/release-notes.mjs "$RELEASE_TAG"
      prerelease-when: 0.*
```
