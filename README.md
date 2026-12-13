# ci

Shared CI and CD for the sereselene repositories: reusable workflows and composite actions that each repository calls instead of copying the same steps.

## Quick start

```yaml
name: Pull request checks

on:
  pull_request:
    types: [opened, edited, synchronize, reopened]

permissions: {}

jobs:
  title:
    name: Validate PR title format
    permissions:
      contents: read
      pull-requests: write
    uses: sereselene/ci/.github/workflows/pr-title.yml@SHA_OF_THE_LATEST_RELEASE

  lua:
    name: Lua formatting and lint
    permissions:
      contents: read
      pull-requests: write
    uses: sereselene/ci/.github/workflows/lua-checks.yml@SHA_OF_THE_LATEST_RELEASE
    with:
      luacheck-paths: plugins tests
```

`pr-title.yml` reads your [rules file](docs/rules-file.md) at `.github/commit-message-rules.json`.

## Components

Large components are reusable workflows, whole jobs a job of yours calls. Small components are composite actions, steps used inside a job. How they fit together is in [the component model](docs/component-model.md).

| Component | Kind | What it does | Page |
| --- | --- | --- | --- |
| `pr-title.yml` | large | Checks the pull request title against your rules, and labels it with its type | [pr-title](docs/pr-title.md) |
| `lua-checks.yml` | large | StyLua and Luacheck, with a summary and a pull request comment | [lua-checks](docs/lua-checks.md) |
| `tests.yml` | large | Runs your test command | [tests](docs/tests.md) |
| `generated-check.yml` | large | Fails when generated files are out of date | [generated-check](docs/generated-check.md) |
| `release-on-merge.yml` | large | Tags your version when a pull request that raises it merges | [release-on-merge](docs/release-on-merge.md) |
| `release.yml` | large | Checks the tag, builds and tests the files, and creates the GitHub release | [release](docs/release.md) |
| `setup-node` | small | Node from a version file, with npm ci and a cache when asked | [setup-node](docs/setup-node.md) |
| `setup-lua-tools` | small | Luacheck with a cache, and a Lua interpreter when asked | [setup-lua-tools](docs/setup-lua-tools.md) |
| `comment-checks-summary` | small | Posts a summary as a pull request comment, updating it each run | [comment-checks-summary](docs/comment-checks-summary.md) |
| `label-pull-request` | small | Adds a label to the pull request | [label-pull-request](docs/label-pull-request.md) |
| `test-zips` | small | Reads back every zip entry and checks its size and CRC | [test-zips](docs/test-zips.md) |

## Pinning

Pin every reference to this repository by the full 40 character commit SHA of a release tag, using the same SHA throughout. `SHA_OF_THE_LATEST_RELEASE` in these pages stands for the commit of the newest release tag. Dependabot keeps the pins current; the details are in [the component model](docs/component-model.md#pinning).

## Tailoring

- **Inputs.** Paths, config files, versions and commands are all inputs.
- **Switches.** Boolean inputs turn parts off, such as `comment` in `lua-checks.yml` or `label` in `pr-title.yml`.
- **Extra jobs built from small components.** A job the large components don't cover is written from the small components, never from copied steps.

## Checking commit messages locally

Add `"@sereselene/ci": "github:sereselene/ci#SHA_OF_THE_LATEST_RELEASE"` to your `devDependencies`, and run `npx --no-install check-commit-message --rules .github/commit-message-rules.json <message file>` from your `commit-msg` hook. A lefthook example is on the [rules file](docs/rules-file.md#checking-commit-messages-locally) page.

## Shared Lua configs

The same package carries the StyLua, Luacheck, Lua language server and VS Code settings every plugin repository uses. Setting them up is covered in [the shared Lua configs](docs/lua-config.md).

## Contributing

Adding an input, and this repository's own checks, are covered in [docs/contributing.md](docs/contributing.md). What changed in each release is in [the changelog](CHANGELOG.md).
