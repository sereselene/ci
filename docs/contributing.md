# Contributing

[Back to the README](../README.md)

When a component can't express what you need, open a pull request here that adds an input, with a test. Don't copy the component into your repository. How components fit together is in [the component model](component-model.md).

## This repository's own checks

- **`test.yml`** runs `npm test` (the `node --test` suite in `tests/`) and actionlint. actionlint is a pinned release binary, checked against its published SHA256 before it runs.
- **`self-test.yml`** calls the large components through `./.github/workflows/` on the fixtures in `tests/fixtures/`. A following job checks that each one reported what its fixture should give.
- **`pull-request.yml`** checks this repository's own pull request titles with `pr-title.yml` and `.github/commit-message-rules.json`, and its Release plan job calls `release-on-merge.yml` to say what merging would release.
- **`main.yml`** runs on every merge to main. It calls `test.yml` and `self-test.yml` on the merge commit, then `release-on-merge.yml`, which tags the version in `package.json` when it's new, then `release.yml` to publish it. Releasing is below.

The tests also check this repository against its own standards:

- plain ASCII, lines of at most 200 characters, LF endings, and no comments in scripts, workflows, actions or config;
- every action pinned to a full commit SHA on its node24 release;
- no `pull_request_target`, `workflow_run`, secrets or `secrets: inherit`;
- `contents: write` only in the Tag job of `release-on-merge.yml`, the Publish job of `release.yml`, and the jobs in `main.yml` and `pull-request.yml` that call them;
- `permissions: {}` at the top of every large component, and `persist-credentials: false` on every checkout;
- the same caller and `ci` checkout pair at the start of every job in every large component;
- no expressions inside `run:` blocks;
- the same Lua version, globals and missing libraries in all the [shared Lua configs](lua-config.md);
- a docs page for every component, describing its inputs, outputs and permissions, with examples that only use inputs that exist;
- a README under 100 lines whose components table links every component to its page.

## Releasing

Releases happen on their own when a pull request that bumps the version merges. You never make a tag yourself.

1. In the pull request, raise `version` in `package.json`. Bump the patch for a fix, the minor for a new input or anything else that's added, and the major when a caller has to change something.
2. Add a section for it at the top of `CHANGELOG.md`, headed with the tag, such as `## v1.2.0`. Use `### Added`, `### Changed`, `### Fixed` and `### Upgrading` as they fit, and say under Upgrading whether any input, output or permission changed. Leave out the commit. The release adds it, with the install line and a link to the full changelog.
3. The Release plan check on the pull request says what merging would release, or why it wouldn't. It fails when the version isn't plain X.Y.Z, isn't higher than the newest tag, already has a tag, or has no section at the top of the changelog.
4. Merge it. Main runs the tests and the self test on the merge commit, then Release on merge makes the tag there, and Release publishes it with the changelog section as its notes.

A pull request that leaves the version alone releases nothing.

Keep changes to `main.yml`, `release-on-merge.yml`, `release.yml` or the release scripts out of a pull request that bumps the version. That way a new release workflow runs once on main without releasing, before it's trusted with a tag.

### When a release fails

Nothing is tagged until the tests and self test pass. A flaky failure can be rerun from the Actions tab. Anything else needs a fix in a pull request, and merging that releases the version.

If a run fails after it made the tag, rerun its failed jobs and it carries on from the tag. Until then the release plan fails on every merge, so a half finished release can't be missed.

A published release can't be changed apart from its title and notes, and its version can't be used again. If one goes out wrong, fix it in the next patch version.
