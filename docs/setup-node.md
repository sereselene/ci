# `setup-node`

[Back to the README](../README.md)

A small component: a composite action used as a step.

Sets up Node from a version file. With `install` on, it runs `npm ci --ignore-scripts`. With `cache` on, it caches npm downloads, keyed on the lockfile. It never turns on caching by itself because of a `packageManager` field.

## Inputs

| Input | Default | What it does |
| --- | --- | --- |
| `node-version-file` | `.nvmrc` | The Node version file, relative to `working-directory` |
| `working-directory` | `.` | The folder holding the version file, `package.json` and `package-lock.json` |
| `install` | `"true"` | Run `npm ci --ignore-scripts` |
| `cache` | `"true"` | Cache npm downloads |

## Outputs

It has no outputs.

## Permissions

The job needs `contents: read` to check out your repository.

## Example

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
        uses: sereselene/ci/actions/setup-node@SHA_OF_THE_LATEST_RELEASE
        with:
          node-version-file: .nvmrc

      - name: Build the docs
        run: npm run docs
```
