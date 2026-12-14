# The shared git hooks

[Back to the README](../README.md)

`lefthook/hooks.yml` comes with the `@sereselene/ci` package, and holds the hooks every plugin repository runs:

| Hook | What it runs |
| --- | --- |
| `commit-msg` | The commit message checker, against your `.github/commit-message-rules.json` |
| `pre-commit` | `npx stylua --check` on your staged Lua files, with no config flag, so StyLua reads your `.editorconfig` |
| `pre-commit` | Luacheck on your staged Lua files, with the shared `lua/luacheck.lua` |

That's the same StyLua settings and Luacheck config CI uses, so a commit the hooks let through passes [`lua-checks.yml`](lua-checks.md) too. Luacheck isn't an npm package, so install it yourself, as for [the shared Lua configs](lua-config.md).

## Setting it up

You need `lefthook` and `@johnnymorganz/stylua-bin` in your `devDependencies`, and `lefthook install` in your `prepare` script, as on [the shared Lua configs](lua-config.md#setting-it-up) page. Then make this your whole `.config/lefthook.yml`:

```yaml
lefthook: node node_modules/lefthook/bin/index.js

extends:
  - node_modules/@sereselene/ci/lefthook/hooks.yml
```

lefthook has looked in `.config` since 1.11.12. It reads `extends` from your repository's root, wherever the file itself is. The `lefthook` line has to stay in your own file, because lefthook ignores it in a file you extend.

Run `npx lefthook dump` to see the hooks it ends up with.

## Adding your own

Put your own hooks in `.config/lefthook.yml` next to `extends`, under names the shared file doesn't use. Where both set the same thing, the shared file wins, because lefthook applies `extends` after your own file.

Before `npm install` there are no hooks at all, since `prepare` installs them. If `node_modules` is missing later on, lefthook skips a file in `extends` without a word, so the shared hooks quietly stop. Run `npm install` again to bring them back.
