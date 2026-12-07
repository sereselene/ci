# `test-zips`

[Back to the README](../README.md)

A small component: a composite action used as a step.

Reads back every entry of each zip, and checks its size and CRC against what the zip records. It fails if any zip doesn't read back cleanly. It reads stored and deflated entries, and refuses encrypted entries and zip64 archives.

## Inputs

| Input | Default | What it does |
| --- | --- | --- |
| `files` | required | The zips to test, one path per line |
| `working-directory` | `.` | The folder the paths are relative to |

## Outputs

It has no outputs.

## Permissions

It needs no permissions.

## Example

```yaml
      - name: Test the zips
        uses: sereselene/ci/actions/test-zips@SHA_OF_THE_LATEST_RELEASE
        with:
          files: |
            release/example.zip
            release/example-extras.zip
```
