# `release-on-merge.yml`

[Back to the README](../README.md)

A large component: a reusable workflow with the jobs Plan and Tag.

It releases your version when a pull request that raises it merges, so you never make a tag by hand.

**Plan** reads the version from `version-file`, your `v` tags, your published releases and your `CHANGELOG.md`. It writes a table of its checks to the run summary. The version must be plain X.Y.Z, new, higher than the newest tag, and have a section at the top of the changelog headed with its tag, such as `## v1.2.0`. While an earlier tag has no published release, it stops every merge until that release is finished. A merge that leaves the version alone releases nothing and passes.

**Tag** makes the tag at the merge commit when the plan says so. It only runs for a push to your default branch. On a pull request, or any other event, the plan is a preview: it says what merging would release, or why it wouldn't, and nothing is tagged.

It doesn't build or publish anything itself. Your next job calls [`release.yml`](release.md) when `tagged` is `true`, with the tag from this one.

## Inputs

| Input | Type | Default | What it does |
| --- | --- | --- | --- |
| `version-file` | string | `package.json` | The JSON file whose `version` is released, such as `plugins/example/plugin.json` |
| `node-version-file` | string | empty | Your Node version file. Empty uses `.nvmrc` if you have one, and `package.json` otherwise. |

## Outputs

| Output | What it holds |
| --- | --- |
| `tagged` | `true` when the tag is at this commit, so the release can go ahead |
| `tag` | The release tag, such as `v1.2.0` |
| `version` | The version in the tag, without its `v` |

## Permissions

| Job | Permissions it uses |
| --- | --- |
| Plan | `contents: read` |
| Tag | `contents: write` |

The calling job grants `contents: write`.

That goes for a pull request preview too. GitHub checks every called job's permissions when the run starts, before it knows Tag will be skipped. Tag still only runs for a push to your default branch, and a pull request from a fork gets a read only token whatever you grant.

Your tag ruleset must let this workflow's token create `v` tags, so leave Restrict creations off. The other tag rules can stay.

Why the caller grants all of them is in [the component model](component-model.md#permissions).

## Example

On a push to main, run your checks, then tag, then release. Give the workflow a concurrency group that never cancels, so two merges can't tag at once:

```yaml
name: Release on merge

on:
  push:
    branches:
      - main

concurrency:
  group: release-on-merge
  cancel-in-progress: false

permissions: {}

jobs:
  tests:
    name: Tests
    permissions:
      contents: read
    uses: sereselene/ci/.github/workflows/tests.yml@SHA_OF_THE_LATEST_RELEASE

  release-on-merge:
    name: Release on merge
    needs:
      - tests
    permissions:
      contents: write
    uses: sereselene/ci/.github/workflows/release-on-merge.yml@SHA_OF_THE_LATEST_RELEASE
    with:
      version-file: plugins/example/plugin.json

  release:
    name: Release
    needs:
      - release-on-merge
    if: needs.release-on-merge.outputs.tagged == 'true'
    permissions:
      contents: write
    uses: sereselene/ci/.github/workflows/release.yml@SHA_OF_THE_LATEST_RELEASE
    with:
      tag: ${{ needs.release-on-merge.outputs.tag }}
      draft: false
      build-command: npx bundle-plugin plugins/example
      assets: standalone/example-${RELEASE_VERSION}.zip
      notes-command: npx release-notes "$RELEASE_VERSION"
```

`bundle-plugin` and `release-notes` come with the `@sereselene/ci` development dependency. [Bundling a plugin](bundle-plugin.md) covers both.

On your pull requests, call it again for the preview. Make it a required check, so a pull request that would fail to release can't merge:

```yaml
  release-plan:
    name: Release plan
    permissions:
      contents: write
    uses: sereselene/ci/.github/workflows/release-on-merge.yml@SHA_OF_THE_LATEST_RELEASE
    with:
      version-file: plugins/example/plugin.json
```

The check to require is `Release plan / Plan`.
