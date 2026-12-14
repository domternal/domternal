# Contributing to Domternal

Start with [local setup and checks](#development). For specific tasks, see
[commit messages](#commit-messages), [pull requests](#pull-requests),
[repository gates](#repository-gates), [E2E tests](#e2e-tests),
[releases](#releases) and the [license of contributions](#license-of-contributions).

## Commit Messages

We follow [Conventional Commits](https://www.conventionalcommits.org/). Format:

```
type(scope): description
      │            │
   package    what changed
```

### Types

| Type | Description |
|------|-------------|
| `feat` | New feature |
| `fix` | Bug fix |
| `docs` | Documentation only |
| `style` | Code style (formatting, semicolons, etc.) |
| `refactor` | Code change that neither fixes a bug nor adds a feature |
| `perf` | Performance improvement |
| `test` | Adding or fixing tests |
| `chore` | Maintenance (build, CI, dependencies) |

### Scope

Scope is the **package name**: `core`, `angular`, `react`, etc.

Omit scope for changes that affect the whole repo (root configs, CI, etc.).

### Examples

```
feat(core): add editor state management
fix(angular): resolve change detection issue
docs(core): add API documentation
chore: upgrade TypeScript to 5.9
```

## Pull Requests

### PR Title

PR title follows the same format as commit messages:

```
feat(core): add toolbar plugin
```

### Merge Strategy

We use **Squash and Merge**. The PR title becomes the final commit message.

### PR Description

Include:
- **Summary** - Short summary of all the changes (required)
- **Features** - Which features were added (if any)
- **Fix** - What was fixed, which bugs (if any)
- **Changes** - Which changes were made (if any)
- **Verified** - What was tested and how (e.g. "built all packages, ran unit tests, tested in demo app")

A PR can have just one of Features/Fix/Changes, or all of them. The
[PR template](.github/PULL_REQUEST_TEMPLATE.md) pre-fills these sections.

## Development

Use the Node version in [`.nvmrc`](.nvmrc) and the pnpm version in
[`package.json`](package.json). Check the committed translations before the
build regenerates them. Lint and the E2E type check need the built declarations.

```bash
pnpm install --frozen-lockfile
node tests/i18n/generate-locales.mjs --check
pnpm build
pnpm lint
pnpm typecheck
pnpm typecheck:e2e
pnpm test
```

See the [translation guide](locales/README.md) for catalog changes and the
[local release checks](e2e/README.md#local-release-checks) for browser coverage.

### Repository gates

After [building the workspace](#development), run the checks relevant to your change.

| Command | What it checks |
| --- | --- |
| `pnpm test:api-surface` | Public exports match the committed snapshots. For intentional changes, run `pnpm test:api-surface:update` and review the diff. |
| `pnpm test:types-consumer` | External ESM and CommonJS consumers can compile against the built declarations. |
| `pnpm test:ssr-import` | Published entries load in Node without browser globals. |
| `pnpm test:subpath-reexports` | Subpaths share their main entry's registries within each module format. |
| `pnpm test:mixed-version` | Current clients can load content and share Yjs documents with 1.2.0 clients. |
| `pnpm test:i18n` | Message definitions, UI text, catalogs and generated translations pass the [localization checks](tests/i18n/README.md). |
| `pnpm test:hidden-attribute` | Theme styles respect the HTML `hidden` attribute. |
| `pnpm test:css-vars` | CSS variables used without fallbacks have definitions. |
| `pnpm test:theme-tokens` | Light and dark themes define the same tokens. |
| `pnpm test:single-prosemirror` | Each lockfile resolves one version of each identity-sensitive ProseMirror and Yjs package. |
| `pnpm test:source-boundaries` | Packages import shared ProseMirror modules through `@domternal/pm` and use package names for module augmentation. |
| `pnpm test:frozen-contract` | Each ProseMirror registration uses the expected export for its module. |
| `pnpm test:pm-ranges` | ProseMirror dependency and peer ranges allow a shared version. |
| `pnpm test:dedupe-reachable` | Vite can resolve each `resolve.dedupe` entry from its project root. Skipped locally when no dedupe list is present. |
| `pnpm test:externals` | Bundles keep shared dependencies external and relative imports resolve. |
| `pnpm test:package-policy` | Versions, dependency ranges, manifests, package descriptions and public licensing guidance agree. |
| `pnpm test:package-artifacts` | Packed files, export paths and archive sizes meet package policy. |
| `pnpm test:bundle-size` | Published entries have size budgets and stay within them. |
| `pnpm test:third-party-notices` | Packages include the required notices for bundled dependencies. |
| `pnpm test:release-readiness` | The readiness list is valid and blocks publication of unreleased packages. |
| `pnpm test:coverage-reports` | Packages with tests produce coverage reports. Run `pnpm test:coverage` first. |
| `pnpm test:evidence` | Historical tools, reports and declared redactions match the recorded evidence. |
| `pnpm test:privacy` | Tracked files and metadata contain no private identifiers or local paths. Use placeholders such as `example.com` and `$HOME`. |
| `pnpm test:ci-wiring` | CI includes the required checks and builds packages before lint and E2E type checks. |

When adding a check, include a test that demonstrates the failure it catches.
Add the check to [CI](.github/workflows/ci.yml) in the same commit.

### E2E tests

Add cross-framework specs to the [root matrix](e2e/README.md#matrix-discovery).
Name them `*.spec.ts` and use `e2e/targets.ts` to run the same behavior against
all four demo apps. Keep existing per-app tests and wrapper-specific behavior
in the corresponding demo's `e2e/` directory.

## Releases

Only the project maintainer manages releases, updates package versions and the
changelog, and publishes packages to npm.

## License of contributions

By submitting a contribution you agree that it is licensed under the MIT
license of this repository.
