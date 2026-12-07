# `setup-lua-tools`

[Back to the README](../README.md)

A small component: a composite action used as a step.

Installs Luacheck through LuaRocks on Lua 5.1, cached by OS, architecture and version, and puts it on the path. With `lua-version`, it also installs that Lua interpreter as `lua<version>`.

## Inputs

| Input | Default | What it does |
| --- | --- | --- |
| `luacheck` | `"true"` | Install Luacheck |
| `luacheck-version` | `"1.2.0"` | The exact Luacheck version |
| `lua-version` | empty | `5.1`, `5.2`, `5.3` or `5.4`, installed as `lua<version>` |

## Outputs

| Output | What it holds |
| --- | --- |
| `luacheck-cache-hit` | `true` when Luacheck came from the cache |

## Permissions

It needs no permissions.

## Example

```yaml
      - name: Set up Lua 5.4
        uses: sereselene/ci/actions/setup-lua-tools@SHA_OF_THE_LATEST_RELEASE
        with:
          luacheck: "false"
          lua-version: "5.4"
```
