# ci

Shared CI and CD for the sereselene repositories: reusable workflows, composite actions and the scripts behind them. Each repository calls these components instead of keeping its own copy of the same steps.

## The component model

The library has two sizes of component.

- **Large components** are reusable workflows in `.github/workflows/`. Each one is one or more whole jobs, called from a job in your workflow with `uses:`.
- **Small components** are composite actions in `actions/`. Each one is a few steps, used inside a job with `uses:`.

The large components are built from the small ones. Your own custom jobs are built from the small ones too, rather than from copied steps.

Three rules keep it that way:

1. Use the components as much as possible, and tailor them only through their inputs and on and off switches.
2. When a job of your own is needed, build it from the small components.
3. When a repository needs something a component cannot express, the component gains an input. Nothing is copied or forked.

Every job in a large component checks out your repository into `caller` and this repository into `ci`, at exactly the commit you pinned. That way, the scripts and small components a large component runs are always the same version as the workflow you called.

| Large component | What it does | Jobs |
| --- | --- | --- |
| [`pr-title.yml`](#pr-titleyml) | Checks the pull request title against your commit message rules, and labels the pull request with its type | Check, Label |
| [`lua-checks.yml`](#lua-checksyml) | StyLua and Luacheck, with a summary and a pull request comment | Check, Comment |
| [`tests.yml`](#testsyml) | Runs your test command | Test |
| [`generated-check.yml`](#generated-checkyml) | Runs a generator and fails if generated files are out of date | Check |
| [`release.yml`](#releaseyml) | Checks the tag, builds and tests the release files, and creates the GitHub release | Build, Publish |

| Small component | What it does |
| --- | --- |
| [`setup-node`](#setup-node) | Sets up Node from a version file, with npm ci and a cache when asked |
| [`setup-lua-tools`](#setup-lua-tools) | Installs Luacheck with a cache, and a Lua interpreter when asked |
| [`comment-checks-summary`](#comment-checks-summary) | Posts a summary as a pull request comment, updating the same comment each time |
| [`label-pull-request`](#label-pull-request) | Adds a label to the pull request |
| [`test-zips`](#test-zips) | Reads back every entry of each zip and checks its size and CRC |

## Pinning

Always pin by the full 40 character commit SHA of a release tag, never by a branch or tag name:

```yaml
uses: sereselene/ci/.github/workflows/lua-checks.yml@SHA_OF_V1_0_0
```

In the examples below, `SHA_OF_V1_0_0` stands for the commit SHA of the `v1.0.0` tag. Replace it with the real SHA from the release page.

- **Use one SHA throughout.** Every reference to this repository in your workflows should use the same commit.
- **Version tags never move.** Each one is an immutable release, so a SHA and its version always match.
- **Dependabot keeps the pins current.** Its `github-actions` ecosystem updates both reusable workflow and action references to the newest release's commit.
- **Pin to the tag's own commit.** If a pin points at a commit between tags, Dependabot cannot tell which version it is.

## Permissions

The large components grant nothing at the top, and each job asks only for what it needs. GitHub only lets a called job keep or lower the permissions the calling job grants. It checks this when the workflow starts, even for jobs an input switches off.

So the calling job must grant every permission listed for the component, whatever its inputs say. The tables below list them.

None of the components reads a secret. They use the calling job's `GITHUB_TOKEN` and nothing else.

## Large components

### `pr-title.yml`

Checks the pull request title with the commit message checker in `scripts/check-commit-message.mjs`, against your repository's rules file. The rules come from the pull request's base commit, so a pull request cannot loosen the rules it is judged by. When the base commit has no rules file yet, the pull request's own copy is used and the run says so.

When the title passes and `label` is on, the Label job adds the label `type: <type>`, such as `type: feat`. Create those labels in your repository first. A missing label only gives a warning.

| Input | Type | Default | What it does |
| --- | --- | --- | --- |
| `rules-file` | string | `.github/commit-message-rules.json` | Your commit message rules file |
| `title` | string | empty | The title to check. Empty means the pull request's own title. |
| `label` | boolean | `true` | Label the pull request with its type when the title passes |
| `fail-on-problems` | boolean | `true` | Fail the Check job when the title does not pass |

| Output | What it holds |
| --- | --- |
| `passed` | `true` when the title passes, `false` when it does not |
| `type` | The title's commit type, empty when the title does not pass |

| Job | Permissions it uses |
| --- | --- |
| Check | `contents: read` |
| Label | `contents: read`, `pull-requests: write` |

The calling job grants `contents: read` and `pull-requests: write`.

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
    uses: sereselene/ci/.github/workflows/pr-title.yml@SHA_OF_V1_0_0
    with:
      rules-file: .github/commit-message-rules.json
```

#### The rules file

The rules file is JSON, and every setting is required:

```json
{
    "types": ["feat", "fix", "chore", "docs", "refactor", "perf", "test", "ci", "build", "style", "init"],
    "scopes": ["core", "docs", "repo", "ci"],
    "vagueWords": ["stuff", "wip", "misc", "things", "fix", "update", "changes", "tweak"],
    "minimumDescriptionLength": 10,
    "scopeRestatementAllowance": 20,
    "issueWords": ["issue"],
    "issueWordsCountInBody": false,
    "titleMaximumLength": 100,
    "titleMinimumLength": 5,
    "bodyMinimumLength": 20,
    "forbiddenTitleWords": ["WIP"],
    "trailingPunctuation": "?:!.,;",
    "skippedTitleStarts": ["Merge", "fixup!", "amend!", "squash!", "Revert"],
    "commentCharacter": "#"
}
```

Titles read `type(scope): description`, optionally ending with ` #12` for an issue. Emojis are refused.

An issue word in the title, or in the body when `issueWordsCountInBody` is true, means the title must end with an issue number.

A setting that is missing, of the wrong kind or unknown stops the check, with every problem listed.

### `lua-checks.yml`

The Check job runs StyLua and Luacheck over the paths you give it, then writes a plain text summary. When a check fails, the summary lists:

- the files StyLua would reformat, with the command that fixes them;
- the formatting diff;
- Luacheck's problems, grouped by file.

On a pull request, the Comment job posts the summary as a comment, and updates that same comment on each later run. The Comment job never runs code from the pull request.

By default StyLua is the exact `@johnnymorganz/stylua-bin` version in your `package.json`, installed with `npm ci` and so checked against your lockfile. That's the same StyLua your machine uses through `npx stylua`. A repository without that package sets `stylua-version` instead.

Luacheck runs on Lua 5.1 through LuaRocks and is cached by version. The Lua version it runs on has nothing to do with the Lua your code targets, which `std` in `.luacheckrc` sets.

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

| Output | What it holds |
| --- | --- |
| `stylua` | `success`, `failure` or `skipped` |
| `luacheck` | `success`, `failure` or `skipped` |

| Job | Permissions it uses |
| --- | --- |
| Check | `contents: read` |
| Comment | `contents: read`, `pull-requests: write` |

The calling job grants `contents: read` and `pull-requests: write`.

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
    uses: sereselene/ci/.github/workflows/lua-checks.yml@SHA_OF_V1_0_0
    with:
      stylua-paths: .
      luacheck-paths: plugins examples tests
```

### `tests.yml`

Sets up Node from your version file, installs your npm dependencies, and runs your test command with bash in your repository's root.

| Input | Type | Default | What it does |
| --- | --- | --- | --- |
| `command` | string | `npm test` | The command that runs the tests |
| `node-version-file` | string | `.nvmrc` | Your Node version file |
| `install` | boolean | `true` | Install the npm dependencies with `npm ci` first |
| `lua-version` | string | empty | A Lua interpreter to install as `lua<version>`: `5.1`, `5.2`, `5.3` or `5.4` |

It has no outputs.

| Job | Permissions it uses |
| --- | --- |
| Test | `contents: read` |

The calling job grants `contents: read`.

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
    uses: sereselene/ci/.github/workflows/tests.yml@SHA_OF_V1_0_0
    with:
      command: npm test
      lua-version: "5.4"
```

### `generated-check.yml`

Runs a command that generates files, or checks them itself. With `diff-paths`, the check fails when the command changed anything under those paths, and the summary shows what changed. Without it, the command's own exit code decides.

| Input | Type | Default | What it does |
| --- | --- | --- | --- |
| `command` | string | required | The command that generates or checks the files |
| `diff-paths` | string | empty | Files and folders the command writes, separated by spaces |
| `node-version-file` | string | `.nvmrc` | Your Node version file |
| `install` | boolean | `true` | Install the npm dependencies with `npm ci` first |

It has no outputs.

| Job | Permissions it uses |
| --- | --- |
| Check | `contents: read` |

The calling job grants `contents: read`.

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
    uses: sereselene/ci/.github/workflows/generated-check.yml@SHA_OF_V1_0_0
    with:
      command: npm run catalogue -- --check
```

### `release.yml`

The Build job does six things, in order:

1. Works out the version from the tag. It accepts `v1.2.3` and `name/v1.2.3`.
2. Runs your tag check.
3. Builds the release files.
4. Collects the files named in `assets`.
5. Reads back every zip among them.
6. Writes the release notes.

The Publish job then creates the GitHub release with those files attached, as a draft unless `draft` is off.

Your commands run with bash in your repository's root, with `RELEASE_TAG` (such as `v0.1.4`) and `RELEASE_VERSION` (such as `0.1.4`) in their environment. In `assets`, `${RELEASE_TAG}` and `${RELEASE_VERSION}` are filled in. Each asset must be a path inside your repository, and no two may share a file name.

| Input | Type | Default | What it does |
| --- | --- | --- | --- |
| `tag` | string | empty | The release tag. Empty means the tag the workflow runs for. |
| `assets` | string | required | The files to attach, one path per line |
| `validate-command` | string | empty | A command that checks the tag before anything is built |
| `build-command` | string | empty | The command that builds the assets |
| `notes-command` | string | empty | A command whose output is the release notes. Empty gives no notes. |
| `test-zips` | boolean | `true` | Read back every zip among the assets before publishing |
| `draft` | boolean | `true` | Create the release as a draft |
| `prerelease-when` | string | empty | Version patterns, separated by spaces, that mark a prerelease, such as `0.*` |
| `full-history` | boolean | `false` | Fetch your whole history and every tag before the commands run |
| `node-version-file` | string | `.nvmrc` | Your Node version file |
| `install` | boolean | `true` | Install the npm dependencies with `npm ci` first |

| Output | What it holds |
| --- | --- |
| `tag` | The release tag |
| `version` | The version in the tag, without its `v` |
| `prerelease` | `true` when the release is marked as a prerelease |

| Job | Permissions it uses |
| --- | --- |
| Build | `contents: read` |
| Publish | `contents: write` |

The calling job grants `contents: write`.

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
    uses: sereselene/ci/.github/workflows/tests.yml@SHA_OF_V1_0_0

  catalogue:
    name: Catalogue is up to date
    permissions:
      contents: read
    uses: sereselene/ci/.github/workflows/generated-check.yml@SHA_OF_V1_0_0
    with:
      command: npm run catalogue -- --check

  release:
    name: Release
    needs:
      - tests
      - catalogue
    permissions:
      contents: write
    uses: sereselene/ci/.github/workflows/release.yml@SHA_OF_V1_0_0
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

## Small components

The large components use these through their own checkout. Your own jobs use them by reference, pinned like everything else. A small component has no permissions of its own: it uses the token of the job it runs in.

### `setup-node`

Sets up Node from a version file. With `install` on, it runs `npm ci --ignore-scripts`. With `cache` on, it caches npm downloads, keyed on the lockfile. It never turns on caching by itself because of a `packageManager` field.

| Input | Default | What it does |
| --- | --- | --- |
| `node-version-file` | `.nvmrc` | The Node version file, relative to `working-directory` |
| `working-directory` | `.` | The folder holding the version file, `package.json` and `package-lock.json` |
| `install` | `"true"` | Run `npm ci --ignore-scripts` |
| `cache` | `"true"` | Cache npm downloads |

It has no outputs. The job needs `contents: read` to check out your repository.

```yaml
jobs:
  docs:
    name: Docs build
    runs-on: ubuntu-latest
    permissions:
      contents: read
    steps:
      - name: Check out the repository
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
        with:
          persist-credentials: false

      - name: Set up Node
        uses: sereselene/ci/actions/setup-node@SHA_OF_V1_0_0
        with:
          node-version-file: .nvmrc

      - name: Build the docs
        run: npm run docs
```

### `setup-lua-tools`

Installs Luacheck through LuaRocks on Lua 5.1, cached by OS, architecture and version, and puts it on the path. With `lua-version`, it also installs that Lua interpreter as `lua<version>`.

| Input | Default | What it does |
| --- | --- | --- |
| `luacheck` | `"true"` | Install Luacheck |
| `luacheck-version` | `"1.2.0"` | The exact Luacheck version |
| `lua-version` | empty | `5.1`, `5.2`, `5.3` or `5.4`, installed as `lua<version>` |

| Output | What it holds |
| --- | --- |
| `luacheck-cache-hit` | `true` when Luacheck came from the cache |

It needs no permissions.

```yaml
      - name: Set up Lua 5.4
        uses: sereselene/ci/actions/setup-lua-tools@SHA_OF_V1_0_0
        with:
          luacheck: "false"
          lua-version: "5.4"
```

### `comment-checks-summary`

Posts a Markdown file as a pull request comment. If a comment carrying the same marker is already there, it updates that comment instead. Anything that goes wrong is a warning, never a failure. That includes a fork's read only token.

| Input | Default | What it does |
| --- | --- | --- |
| `marker` | required | An HTML comment that identifies this summary's comment |
| `summary-file` | required | The Markdown file to post |
| `label` | required | How the checks are named in warnings, such as `Lua` |

It has no outputs. The job needs `pull-requests: write`.

```yaml
      - name: Comment the summary
        uses: sereselene/ci/actions/comment-checks-summary@SHA_OF_V1_0_0
        with:
          marker: "<!-- docs-checks-summary -->"
          summary-file: ${{ runner.temp }}/docs-summary.md
          label: Docs
```

### `label-pull-request`

Adds one label to the pull request. A label that doesn't exist, or a token that can't write, only gives a warning.

| Input | Default | What it does |
| --- | --- | --- |
| `label` | required | The label to add, such as `type: feat` |

It has no outputs. The job needs `pull-requests: write`.

```yaml
      - name: Label the pull request
        uses: sereselene/ci/actions/label-pull-request@SHA_OF_V1_0_0
        with:
          label: "needs: review"
```

### `test-zips`

Reads back every entry of each zip, and checks its size and CRC against what the zip records. It fails if any zip doesn't read back cleanly. It reads stored and deflated entries, and refuses encrypted entries and zip64 archives.

| Input | Default | What it does |
| --- | --- | --- |
| `files` | required | The zips to test, one path per line |
| `working-directory` | `.` | The folder the paths are relative to |

It has no outputs, and it needs no permissions.

```yaml
      - name: Test the zips
        uses: sereselene/ci/actions/test-zips@SHA_OF_V1_0_0
        with:
          files: |
            release/example.zip
            release/example-extras.zip
```

## Tailoring

There are three ways to tailor a component, in this order of preference:

1. **Inputs.** Paths, config files, versions and commands are all inputs. For example, `lua-checks.yml` takes separate paths for StyLua and Luacheck, and `generated-check.yml` takes any generator command.
2. **Switches.** Boolean inputs turn parts off. For example: `comment` and `fail-on-problems` in `lua-checks.yml`; `label` in `pr-title.yml`; `draft` and `test-zips` in `release.yml`.
3. **Extra jobs built from small components.** When a repository needs a job the large components don't cover, write it in your own workflow from `setup-node`, `setup-lua-tools`, `comment-checks-summary`, `label-pull-request` and `test-zips`, pinned like everything else. If two repositories need the same job, it becomes a large component.

When a component can't express what you need, open a pull request here that adds an input, with a test. Don't copy the component into your repository.

## Checking commit messages locally

The commit message checker is also a package, so your `commit-msg` hook can run the same checker and rules as CI. Add this repository as a development dependency, pinned to the same commit as your workflows:

```json
{
    "devDependencies": {
        "@sereselene/ci": "github:sereselene/ci#SHA_OF_V1_0_0"
    }
}
```

Then, with lefthook:

```yaml
commit-msg:
  commands:
    commit-message-check:
      run: npx --no-install check-commit-message --rules .github/commit-message-rules.json {1}
```

The package has no dependencies and no install scripts.

## This repository's own checks

- **`test.yml`** runs `npm test` (the `node --test` suite in `tests/`) and actionlint. actionlint is a pinned release binary, checked against its published SHA256 before it runs.
- **`self-test.yml`** calls the large components through `./.github/workflows/` on the fixtures in `tests/fixtures/`. A following job checks that each one reported what its fixture should give.
- **`pull-request.yml`** checks this repository's own pull request titles with `pr-title.yml` and `.github/commit-message-rules.json`.

The tests also check this repository against its own standards:

- plain ASCII, lines of at most 200 characters, LF endings, and no comments in scripts, workflows, actions or config;
- every action pinned to a full commit SHA on its node24 release;
- no `pull_request_target`, `workflow_run`, secrets or `secrets: inherit`;
- `permissions: {}` at the top of every large component, and `persist-credentials: false` on every checkout;
- the same caller and `ci` checkout pair at the start of every job in every large component;
- no expressions inside `run:` blocks;
- this README describing every component's inputs and outputs, with examples that only use inputs that exist.
