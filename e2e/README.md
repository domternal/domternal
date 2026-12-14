# E2E suites

## Matrix discovery

Name new matrix tests `*.spec.ts`. The [root configuration](playwright.config.ts)
and its cross-browser and tutorial variants collect only these files. Focused
`.browser.ts` suites have separate configurations. Run the commands below
from the repository root.

## Local release checks

CI runs the [localization](../.github/workflows/i18n-e2e.yml) and
[link security](../.github/workflows/link-security-e2e.yml) specs and fixtures
automatically. Run `pnpm test:e2e:paste-cleanup` locally or trigger the
[PasteCleanup workflow](../.github/workflows/paste-cleanup-e2e.yml) manually.

The full suites below run locally. For release verification, build the release
commit, run each suite and save the raw logs and results.

| Suite | Command |
| --- | --- |
| Chromium matrix covering the four demos and tutorial fixtures | `pnpm test:e2e:matrix` |
| Full matrix in Chromium, Firefox and WebKit | `pnpm exec playwright test --config e2e/playwright.cross-browser.config.ts` |
| List editing regressions of the four demo applications in three engines | `pnpm exec playwright test --config e2e/list-editing.config.ts` |
| Legacy per-application suites under `apps/demo-*/e2e` | `pnpm test:e2e` |
| Native Office capture tooling, as [its README](native-office-capture/README.md) describes | `node --test e2e/native-office-capture/capture.test.mjs e2e/native-office-capture/offline.test.mjs e2e/native-office-capture/redaction.test.mjs e2e/native-office-capture/preparation.test.mjs` and `pnpm exec playwright test --config e2e/native-office-capture/browser.config.mjs` |
| Paste performance harness, as [its README](paste-performance/README.md) describes | `node --test e2e/paste-performance/fixtures.test.mjs e2e/paste-performance/large.test.mjs e2e/paste-performance/sampler.test.mjs` and `node e2e/paste-performance/runner.mjs --smoke --out <directory>` |
| Content timing and output digests against the published 1.2.0 | Install the [1.2.0 fixture](content-performance/README.md#running) first. Run `node --test e2e/content-performance/provenance.test.mjs` and `node e2e/content-performance/runner.mjs --out <directory> --rounds 1 --browsers chromium`. |

Timings describe one machine. For a strict comparison of content outputs and
diagnostics, use a fresh output directory and replace `--rounds 1` with
`--equivalence v1.2.0,current`. This mode exits with status 1 on differences,
including intentional changes. See [comparing builds](content-performance/README.md#running)
to compare against a saved bundle instead.

### Focused browser checks

These suites run separately from the root matrix.

| Area | Command |
| --- | --- |
| List labels in Chromium, Firefox and WebKit | `pnpm exec playwright test --config e2e/list-label.config.ts` |
| Paste formatting in the Vanilla demo in Chromium | `pnpm exec playwright test --config e2e/paste-formatting-demo.config.ts` |
| Authored Word selection in installed Chrome and Edge | `pnpm exec playwright test --config e2e/paste-word-channels.config.ts` |

Run the list label fixture and the native Office capture server separately.
Both use port 5896.

## Tutorial regression coverage

Run `pnpm build` before testing. The tutorial configuration runs the fixture specs
against the public ESM builds without starting the demo apps. The cross-browser
command below checks the Vanilla, React, Vue and Angular demos.

```sh
pnpm exec playwright test --config e2e/playwright.tutorial.config.ts --project=chromium
pnpm exec playwright test --config e2e/playwright.cross-browser.config.ts e2e/autolink-delimiters.spec.ts e2e/floating-menu-descriptions.spec.ts e2e/toolbar-dropdown-shortcuts.spec.ts e2e/theme-root-overrides.spec.ts --project=chromium
```

Use `--project=firefox` or `--project=webkit` to change the browser. Log raw output
and monitor progress. Keep fixture source unchanged during a run to avoid Vite
reloads. The fixture server shares one installation each of React, Vue and
ProseMirror across the examples.

Tests that use the native clipboard import `test` from `native-clipboard.ts`.
In mixed files, use it only for the native clipboard group. The fixture locks
the clipboard across workers, files and repetitions through the shared project
output directory. Run invocations with separate output directories sequentially.

### Tutorial fixtures

| Browser spec | Scenarios | Related unit tests |
| --- | --- | --- |
| `tutorial-lifecycle.spec.ts` | Delayed mounts, moving the editor DOM, remounts, state and history, live controls, Vue observers, SSR hydration and cleanup | Core, Block Controls, React and Vue adoption suites |
| `tutorial-lifecycle.spec.ts` | React selector snapshots, subscriptions, command availability, child placement and selection across rerenders | React `useEditorState.test.ts` |
| `tutorial-lifecycle.spec.ts` | Toolbar focus with text and cell selections, form buttons and disabled controls across pointer, keyboard and touch input | |
| `tutorial-slash-contracts.spec.ts` | Custom icons, fallback icons, ancestor exclusions and nested list exceptions specific to the slash menu | `SlashCommand.test.ts`, `createSlashSuggestionRenderer.test.ts`, `filterByCursorAncestors.test.ts` |
| `tutorial-input-contracts.spec.ts` | Shortcut dispatch and display, literal and parsed insertion, selection replacement and history | `keyboardShortcutContracts.test.ts`, `contentCommands.test.ts` |
| `tutorial-input-contracts.spec.ts` | Mention and Math identity attributes across HTML round trips | `semanticHTML.test.ts` in both packages |
| `tutorial-toc-storage.spec.ts` | Table of contents activity, custom scroll roots, initial hash, DOM references, notifications and cleanup without a visible outline | `TableOfContentsActivity.test.ts`, `activeStateTracker.test.ts` |
| `tutorial-toc-storage.spec.ts` | Table of contents insertion, undo, JSON node name and navigation after reload | `TableOfContentsExamples.test.ts` also covers heading-only IDs, HTML and JSON round trips and unique IDs on paste |
| `tutorial-toc-storage.spec.ts` | Lowlight languages, aliases, unknown saved values and explicit language changes | `CodeBlockLowlight.storage.test.ts` |

Selection tests set up the editor model and check the native selection or
selected cells before user interaction. Native drag selection and IME
composition are outside the scope of these tutorial tests.

### Demo applications

| Browser spec | Scenarios | Related unit tests |
| --- | --- | --- |
| `autolink-delimiters.spec.ts` | URL growth, delimiters, custom destinations, named links, undo and redo | `autolinkBoundaries.test.ts`, `autolinkPlugin.test.ts` |
| `floating-menu-descriptions.spec.ts` | Literal text, wrapping, compact rows and disabled items | React `tutorialMenuRendering.test.tsx` |
| `toolbar-dropdown-shortcuts.spec.ts` | Platform shortcut formatting, labels, swatches and reset items | React `tutorialMenuRendering.test.tsx` |
| `theme-root-overrides.spec.ts` | Computed styles on the editor, toolbar and external outline | |

### Separate checks

- `pnpm test:types-consumer` checks ESM and CommonJS storage access in
  `tests/consumer-types/tutorial-storage.ts` and `tests/consumer-types/tutorial-storage.cts`,
  including capability narrowing and expected compile errors for unknown storage.
- The Pro repository covers DOM adoption in `tutorial-adoption.spec.ts` and
  Word and PDF downloads, image resolution, comment schemas, authors and warnings
  in `tutorial-export-recipes.spec.ts` and `tutorialRecipes.test.ts`.
- The self-hosting repository runs `seed-persistence.test.mjs` and
  `shutdown.test.mjs` with a real server, clients and SQLite to verify persistence,
  restarts, concurrent clients, failed writes and recovery.

## Localization regression coverage

Build all Free packages before running the localization suites. Finish Nx lint
and typecheck first: their task dependencies can rebuild packages implicitly.
Keep source, fixture, configuration and `dist` files unchanged throughout each
browser run. Rebuilds can trigger Vite reloads and invalidate the results.

```sh
pnpm exec playwright test --config e2e/playwright.cross-browser.config.ts 'i18n.*\.spec\.ts' --workers=4 --reporter=list
pnpm exec playwright test --config e2e/i18n-ownership.config.ts
```

The normal matrix runs the localization specs in Chromium. The cross-browser
command above also runs them in Firefox and WebKit. Across Vanilla, React, Vue
and Angular, the specs exercise live translation, fallback, safe text, reentrant
resolvers, independent editors, open input drafts, menu actions, composition
lifecycle and native pointer targets. State and transaction assertions
distinguish UI updates from document edits.

The separate ownership fixture uses public built packages on port 5894. It checks
reactive prop replacement and removal, imperative ownership, completed parent
rerenders, custom label languages, scroll preservation, destruction, deferred
mention results and pending uploads without network requests. Its `.browser.ts`
files are intentionally excluded from the normal matrix.

Synthetic composition events cover browser lifecycle behavior. Check native
input methods and screen readers separately. Monitor the logs and avoid
concurrent builds or dependency installs during a run.
