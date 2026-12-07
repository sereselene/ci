# `label-pull-request`

[Back to the README](../README.md)

A small component: a composite action used as a step.

Adds one label to the pull request. A label that doesn't exist, or a token that can't write, only gives a warning.

## Inputs

| Input | Default | What it does |
| --- | --- | --- |
| `label` | required | The label to add, such as `type: feat` |

## Outputs

It has no outputs.

## Permissions

The job needs `pull-requests: write`.

## Example

```yaml
      - name: Label the pull request
        uses: sereselene/ci/actions/label-pull-request@SHA_OF_THE_LATEST_RELEASE
        with:
          label: "needs: review"
```
