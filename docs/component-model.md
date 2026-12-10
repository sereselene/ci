# The component model

[Back to the README](../README.md)

The library has two sizes of component.

- **Large components** are reusable workflows in `.github/workflows/`. Each one is one or more whole jobs, called from a job in your workflow with `uses:`.
- **Small components** are composite actions in `actions/`. Each one is a few steps, used inside a job with `uses:`.

The large components are built from the small ones. Your own custom jobs are built from the small ones too, rather than from copied steps.

Three rules keep it that way:

1. Use the components as much as possible, and tailor them only through their inputs and on and off switches.
2. When a job of your own is needed, build it from the small components.
3. When a repository needs something a component cannot express, the component gains an input. Nothing is copied or forked.

Every job in a large component checks out your repository into `caller` and this repository into `ci`, at exactly the commit you pinned. That way, the scripts and small components a large component runs are always the same version as the workflow you called.

The large components use the small ones through that checkout. Your own jobs use them by reference, pinned like everything else.

## Pinning

Always pin by the full 40 character commit SHA of a release tag, never by a branch or tag name:

```yaml
uses: sereselene/ci/.github/workflows/lua-checks.yml@SHA_OF_THE_LATEST_RELEASE
```

In the examples, `SHA_OF_THE_LATEST_RELEASE` stands for the commit SHA of the newest release tag. Replace it with the real SHA from the release page.

- **Use one SHA throughout.** Every reference to this repository in your workflows should use the same commit.
- **Version tags never move.** Each one is an immutable release, so a SHA and its version always match.
- **Dependabot keeps the pins current.** Its `github-actions` ecosystem updates both reusable workflow and action references to the newest release's commit.
- **Pin to the tag's own commit.** If a pin points at a commit between tags, Dependabot cannot tell which version it is.

## Permissions

The large components grant nothing at the top, and each job asks only for what it needs. GitHub only lets a called job keep or lower the permissions the calling job grants. It checks this when the workflow starts, even for jobs an input switches off.

So the calling job must grant every permission listed for the component, whatever its inputs say. Each large component's page lists them.

A small component has no permissions of its own: it uses the token of the job it runs in.

None of the components reads a secret. They use the calling job's `GITHUB_TOKEN` and nothing else.

## Tailoring

There are three ways to tailor a component, in this order of preference:

1. **Inputs.** Paths, config files, versions and commands are all inputs. For example, `lua-checks.yml` takes separate paths for StyLua and Luacheck, and `generated-check.yml` takes any generator command.
2. **Switches.** Boolean inputs turn parts off. For example: `comment` and `fail-on-problems` in `lua-checks.yml`; `label` in `pr-title.yml`; `draft` and `test-zips` in `release.yml`.
3. **Extra jobs built from small components.** When a repository needs a job the large components don't cover, write it in your own workflow from `setup-node`, `setup-lua-tools`, `comment-checks-summary`, `label-pull-request` and `test-zips`, pinned like everything else. If two repositories need the same job, it becomes a large component.

When a component can't express what you need, open a pull request here that adds an input, with a test. Don't copy the component into your repository.
