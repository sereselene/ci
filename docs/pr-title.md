# `pr-title.yml`

[Back to the README](../README.md)

A large component: a reusable workflow with the jobs Check and Label.

Checks the pull request title with the commit message checker in `scripts/check-commit-message.mjs`, against your repository's [rules file](rules-file.md). The rules come from the pull request's base commit, so a pull request cannot loosen the rules it is judged by. When the base commit has no rules file yet, the pull request's own copy is used and the run says so.

When the title passes and `label` is on, the Label job adds the label `type: <type>`, such as `type: feat`. Create those labels in your repository first. A missing label only gives a warning.

## Inputs

| Input | Type | Default | What it does |
| --- | --- | --- | --- |
| `rules-file` | string | `.github/commit-message-rules.json` | Your commit message rules file |
| `title` | string | empty | The title to check. Empty means the pull request's own title. |
| `label` | boolean | `true` | Label the pull request with its type when the title passes |
| `fail-on-problems` | boolean | `true` | Fail the Check job when the title does not pass |

## Outputs

| Output | What it holds |
| --- | --- |
| `passed` | `true` when the title passes, `false` when it does not |
| `type` | The title's commit type, empty when the title does not pass |

## Permissions

| Job | Permissions it uses |
| --- | --- |
| Check | `contents: read` |
| Label | `contents: read`, `pull-requests: write` |

The calling job grants `contents: read` and `pull-requests: write`.

Why the caller grants all of them is in [the component model](component-model.md#permissions).

## Example

```yaml
name: Pull request checks

on:
  pull_request:
    types:
      - opened
      - edited
      - synchronize
      - reopened

concurrency:
  group: pull-request-checks-${{ github.event.pull_request.number }}
  cancel-in-progress: true

permissions: {}

jobs:
  title:
    name: Validate PR title format
    permissions:
      contents: read
      pull-requests: write
    uses: sereselene/ci/.github/workflows/pr-title.yml@SHA_OF_THE_LATEST_RELEASE
    with:
      rules-file: .github/commit-message-rules.json
```
