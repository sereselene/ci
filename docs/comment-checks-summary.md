# `comment-checks-summary`

[Back to the README](../README.md)

A small component: a composite action used as a step.

Posts a Markdown file as a pull request comment. If a comment carrying the same marker is already there, it updates that comment instead. Anything that goes wrong is a warning, never a failure. That includes a fork's read only token.

## Inputs

| Input | Default | What it does |
| --- | --- | --- |
| `marker` | required | An HTML comment that identifies this summary's comment |
| `summary-file` | required | The Markdown file to post |
| `label` | required | How the checks are named in warnings, such as `Lua` |

## Outputs

It has no outputs.

## Permissions

The job needs `pull-requests: write`.

## Example

```yaml
      - name: Comment the summary
        uses: sereselene/ci/actions/comment-checks-summary@SHA_OF_THE_LATEST_RELEASE
        with:
          marker: "<!-- docs-checks-summary -->"
          summary-file: ${{ runner.temp }}/docs-summary.md
          label: Docs
```
