# Contributing

## Language

Everything in the repository is written in **English**: code, comments, test names, docs, commit messages, branch
names, pull requests and issues. The **app UI is German by default and can be switched to English**. UI strings in the
code are written in German, wrapped in `tr()`, with the English text in `src/core/i18n/en.ts`; they are the only
German text that should be added (see [docs/architecture.md](docs/architecture.md#rules)).

Older files still have German comments. Translate the comments of a file when you change that file anyway; don't open
pull requests that only translate comments.

## Branches

`main` is always releasable and protected by CI. Work happens on short-lived branches named after the change type:

| Prefix | Use |
|---|---|
| `feat/<topic>` | New feature, e.g. `feat/assembly-mode` |
| `fix/<topic>` | Bug fix, e.g. `fix/drawer-collision-rear` |
| `refactor/<topic>` | Code change without behaviour change |
| `docs/<topic>` | Documentation only |
| `chore/<topic>` | Build, CI, dependencies, tooling |

Automated sessions may use `claude/<topic>` when their environment requires it. Delete the branch after merging.
One pull request = one topic. If a feature depends on an open pull request, base the branch on that branch and say
so in the description.

## Commits

[Conventional Commits](https://www.conventionalcommits.org/):

```
<type>(<optional scope>): <imperative summary, max ~72 chars>

<optional body: why, not what>
```

Types: `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `chore`, `ci`, `build`. Useful scopes: `core`, `vehicle`,
`viewport`, `ui`, `io`, `tauri`, `presets`, `ci`. Example: `feat(viewport): render rivets on wall panels`.
Mark a breaking change of the project file with `!` (`feat(core)!: …`) and a `BREAKING CHANGE:` footer.

## Pull requests

- Title in Conventional Commit form; it becomes the squash commit message.
- Fill in the template: summary, how it was tested, screenshots for visual changes.
- Add a line to `## [Unreleased]` in `CHANGELOG.md` for user-visible changes.
- CI must be green: `npm run typecheck`, `npm test`, browser build, Windows and Mac builds.
- Merge with **squash merge**, then delete the branch.

## Versions and releases

[Semantic Versioning](https://semver.org/). See [docs/building.md](docs/building.md#cutting-a-release).
Every push to `main` updates the `nightly` pre-release; tags `vX.Y.Z` create stable releases.

## Tests

- Logic goes into `src/core` with a unit test in `tests/<module>.test.ts`.
- User flows get a Playwright test in `e2e/`. Tests use `data-testid` attributes, not German labels, where possible.
- Screenshots written by e2e tests go to `docs/images/`.
