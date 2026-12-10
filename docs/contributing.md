# Contributing

[Back to the README](../README.md)

When a component can't express what you need, open a pull request here that adds an input, with a test. Don't copy the component into your repository. How components fit together is in [the component model](component-model.md).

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
- the same Lua version, globals and missing libraries in all the [shared Lua configs](lua-config.md);
- a docs page for every component, describing its inputs, outputs and permissions, with examples that only use inputs that exist;
- a README under 100 lines whose components table links every component to its page.
