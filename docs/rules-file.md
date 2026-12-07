# The rules file

[Back to the README](../README.md)

[`pr-title.yml`](pr-title.md) and the local checker both read the commit message rules from a JSON file, `.github/commit-message-rules.json` by default. Every setting is required:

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

Titles read `type(scope): description`, optionally ending with ` #12` for an issue.

An emoji anywhere in the title is refused, whether it is in the type, the scope or the description, and the check shows the title with every emoji taken out. Since v1.0.1 that covers every emoji; v1.0.0 only refused one at the start of the description. Accented letters and other text that is not emoji still pass.

An issue word in the title, or in the body when `issueWordsCountInBody` is true, means the title must end with an issue number.

A setting that is missing, of the wrong kind or unknown stops the check, with every problem listed.

## Checking commit messages locally

The commit message checker is also a package, so your `commit-msg` hook can run the same checker and rules as CI. Add this repository as a development dependency, pinned to the same commit as your workflows:

```json
{
    "devDependencies": {
        "@sereselene/ci": "github:sereselene/ci#SHA_OF_THE_LATEST_RELEASE"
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
