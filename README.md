# Domternal

[![Domternal Editor](https://domternal.dev/readme/readme-banner.png?v=5)](https://domternal.dev)

A rich text editor toolkit built on [ProseMirror](https://prosemirror.net/), with a headless core and first-class **Angular**, **React**, **Vue**, and **Vanilla** components. Take the core alone and drive the DOM yourself, add the toolbar and theme for a finished editor, or mount the components for your framework. Notion-style block editing, drag handle, slash menu and floating outline are included. JavaScript exports are tree-shakeable; the optional theme ships as one complete CSS stylesheet.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![CI](https://github.com/domternal/domternal/actions/workflows/ci.yml/badge.svg)](https://github.com/domternal/domternal/actions/workflows/ci.yml)
[![codecov](https://codecov.io/gh/domternal/domternal/graph/badge.svg)](https://codecov.io/gh/domternal/domternal)
[![npm](https://img.shields.io/npm/v/@domternal/core.svg?label=%40domternal%2Fcore)](https://www.npmjs.com/package/@domternal/core)

**[Website](https://domternal.dev)** · **[Getting Started](https://domternal.dev/v1/getting-started)** · **[Packages & Bundle Size](https://domternal.dev/v1/packages)**

**[Try the editor](https://domternal.dev/pro/playground/)** with document workflows, or open the **[Core editor examples](https://domternal.dev/playground/)** to explore the MIT packages.

**[Domternal Pro](https://domternal.dev/pro/)** adds comments, version history, real-time collaboration, AI, columns, Word import, and Word and PDF export. The [Pro 1.x packages from 1.9.0](#domternal-pro) are free for production use by organizations with fewer than 50 people and under €1 million in annual revenue.

## Features

- **Headless core** - use with any framework or vanilla JS/TS
- **Angular components** - editor, toolbar, bubble menu, floating menu, emoji picker, notion color picker (signals, OnPush, zoneless-ready)
- **React components** - composable `Domternal` component, toolbar, bubble menu, floating menu, emoji picker, notion color picker, custom node views (React 18+)
- **Vue components** - composable `Domternal` component, `useEditor`/`useEditorState` composables, toolbar, bubble menu, floating menu, emoji picker, notion color picker, custom node views (Vue 3.3+)
- **Vanilla wrapper** - framework-free class-based API for Astro, Svelte, Solid, plain HTML, and Web Components - editor, toolbar, bubble menu, floating menu, emoji picker, notion color picker
- **Notion-style block UX** - drag-to-reorder, block context menu, slash command, smart paste, keyboard reorder, floating Table of Contents, from `@domternal/extension-block-controls` and `@domternal/extension-toc`, with `preset: 'notion'` for the layout and preset-aware behavior
- **Print to paper or PDF** - `printDocument()` leaves your app's chrome off the page, with optional image/font preparation and eligible repeated table headers; the theme's paper layer also applies to Ctrl/Cmd+P
- **70+ extensions across core and 11 extension packages** - nodes, marks, and behavior extensions
- **130+ chainable commands** - `editor.chain().focus().toggleBold().run()`
- **Full table support** - cell merging, column resize, row/column controls, cell toolbar and opt-in row heights, cell padding/borders and page-break preferences
- **Optional image geometry:** crop, rotate and mirror images without changing source bytes
- **Editable document notes:** opt-in footnote/endnote bodies and references in ordinary editor JSON, with navigation and undo
- **Office paste cleanup:** opt-in Word and Google Docs HTML normalization, preserve/adapt formatting, list reconstruction, and localized feedback about content the editor cannot keep
- **Optional custom list labels:** native counters, bounded compound templates, Unicode bullets and local PNG markers, with matching collaborative schemas and companion CSS for standalone HTML
- **Tree-shakeable JavaScript** - import only the JavaScript exports you use; the optional `@domternal/theme` deliberately ships one complete stylesheet
- **~95 KiB minified and gzipped** (own code), [**~176 KiB minified and gzipped total**](https://domternal.dev/v1/packages) with runtime dependencies: see Packages for the full bundle breakdown
- **TypeScript first** - every package builds under `strict`, with `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess`
- **17,000+ automated test executions** - unit coverage and a Playwright matrix across four demo apps
- **Light and dark theme** - 150+ CSS custom properties for full visual control
- **Optional text contrast:** improve literal text colors on supported backgrounds while preserving authored colors in stored content, HTML, clipboard output and print
- **Per-editor UI localization:** replace labels at creation or runtime, keep English fallback text, and opt into complete German catalogs
- **Inline styles export** - `getHTML({ styled: true })` produces inline CSS ready for email clients, CMS, and Google Docs
- **Headless and SSR helpers** - `createSchema` for shared editor/worker schemas, plus `generateHTML`, `generateJSON` and `generateText` for server-side conversion

## Quick Start

### Headless (Vanilla JS/TS)

```bash
pnpm add @domternal/core
```

```ts
import { Editor, Document, Text, Paragraph, Bold, Italic, Underline } from '@domternal/core';

const editor = new Editor({
  element: document.getElementById('editor')!,
  extensions: [Document, Text, Paragraph, Bold, Italic, Underline],
  content: '<p>Hello <strong>World</strong>!</p>',
});
```

The example above wires the minimum schema by hand to show the headless model; in practice use `StarterKit` for a batteries-included setup with headings, lists, code blocks, history, and more.

> **[Getting Started Guide](https://domternal.dev/v1/getting-started)** - headless core, themed UI with toolbar, and Angular/React/Vue component setup

### Word and Google Docs paste

Add the optional `@domternal/extension-paste-cleanup` package alongside your editor:

```bash
pnpm add @domternal/extension-paste-cleanup
```

```ts
import { Editor, StarterKit } from '@domternal/core';
import { PasteCleanup } from '@domternal/extension-paste-cleanup';

const editor = new Editor({
  element: document.getElementById('editor')!,
  extensions: [StarterKit, PasteCleanup.configure({ formatting: 'preserve' })],
});
```

Register the same extension in Angular, React, Vue, or Vanilla. `preserve` keeps
supported source formatting; `adapt` uses the receiving editor's formatting.
Register Table, Image, and other extensions for content your editor should keep.
The built-in notice and `onPasteResult` report losses, and the standalone `/html`
entry normalizes HTML without a DOM. PasteCleanup is not part of StarterKit or
the wrappers' default extensions. It handles clipboard HTML, not `.docx` files.
See the [package README](packages/extension-paste-cleanup/README.md) for options,
image handling, feedback, and source-specific limits.

## Localization

Every editor starts with English UI text and accepts its own `i18n` configuration. German
catalogs are available as optional `/locales/de` imports from core and each extension that
owns UI messages. Merge only the catalogs for the features you use:

```ts
import type { I18nOptions } from '@domternal/core';
import {
  deMessages as coreDe,
  deSearchAliases as coreAliasesDe,
} from '@domternal/core/locales/de';
import {
  deMessages as tableDe,
  deSearchAliases as tableAliasesDe,
} from '@domternal/extension-table/locales/de';

const german = {
  locale: 'de',
  messages: { ...coreDe, ...tableDe },
  searchAliases: { ...coreAliasesDe, ...tableAliasesDe },
} satisfies I18nOptions;

editor.i18n.set(german);
```

Missing messages fall back to English. Runtime language changes update Domternal's UI
without translating or changing the document. Domternal does not add a language selector;
your application chooses when to pass a new configuration. See the
[localization guide](https://domternal.dev/v1/guides/i18n) for wrapper examples, partial
catalogs, formatting, and custom translation resolvers.

In 1.4.0, message authors can mark additive definitions with `optionalTranslation: true`.
`CompleteMessages` keeps existing unmarked messages required while allowing those new
translations to use the built-in fallback. Use `Required<CompleteMessages<...>>` to
check a translation for every current message.

## Version compatibility

Upgrade installed `@domternal/*` packages together to **1.8.3**. Wrappers require
core `>=1.8.0 <2.0.0`, and extensions require both core and pm as peers in that
range. Core 1.8.3 requires pm `>=1.8.3 <2.0.0` at runtime.

Version 1.8.3 preserves the selection in Angular, React and Vue when only the
order of JSON object keys changes. React keeps JSON state current even when
the HTML stays the same. Vue skips serializing the document when only the
selection or editability changes.

Features that change the document schema are opt-in:
[image transforms](packages/extension-image/README.md#crop-rotate-and-mirror-images),
[document notes](packages/core/README.md#editable-document-notes),
[table layout settings](packages/extension-table/README.md#optional-table-layout-settings)
and custom [list labels](packages/core/README.md#optional-list-labels). Enable the
same schema options on every collaborative writer before storing that content.

The migration requirements for content validation and transaction callbacks
introduced in 1.3.0 still apply. Loading JSON normalizes unsupported heading levels,
list markers and table spans, and removes links the configured URL policy refuses
while keeping their text.
Stored JSON, strict loaders and mixed-version collaborative documents may need
migration. Review the [1.3.0 breaking changes](CHANGELOG.md#breaking) and the
[Core migration guidance](packages/core/docs/content.md) before upgrading; use
`onContentDiagnostic` to observe repairs and `normalizeContentAttributes` for
an explicit migration of a live document.

See the [changelog](CHANGELOG.md) for what each release added and fixed.

## Packages

| Package                                                                                                              | Description                                                                                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`@domternal/core`](https://www.npmjs.com/package/@domternal/core)                                                   | Editor engine with built-in nodes and marks, optional document notes, list-label and headless schema helpers, toolbar controller and icons                                                                               |
| [`@domternal/theme`](https://www.npmjs.com/package/@domternal/theme)                                                 | Light and dark themes with 150+ CSS custom properties                                                                                                                        |
| [`@domternal/angular`](https://www.npmjs.com/package/@domternal/angular)                                             | Angular wrapper: 6 components (editor, toolbar, bubble menu, floating menu, emoji picker, notion color picker)                                                         |
| [`@domternal/react`](https://www.npmjs.com/package/@domternal/react)                                                 | React 18+ wrapper: composable component, toolbar, bubble menu, floating menu, emoji picker, notion color picker, node views                                                  |
| [`@domternal/vue`](https://www.npmjs.com/package/@domternal/vue)                                                     | Vue 3.3+ wrapper: composable component, composables, toolbar, bubble menu, floating menu, emoji picker, notion color picker, node views                                      |
| [`@domternal/vanilla`](https://www.npmjs.com/package/@domternal/vanilla)                                             | Framework-free class-based wrapper for Astro, Svelte, Solid, plain HTML, and Web Components                                                                                  |
| [`@domternal/pm`](https://www.npmjs.com/package/@domternal/pm)                                                       | ProseMirror re-exports (state, view, model, transform, commands, keymap, history, tables, and more)                                                                          |
| [`@domternal/extension-block-controls`](https://www.npmjs.com/package/@domternal/extension-block-controls)           | Notion-style block UX: block handle, context menu, drag-to-reorder, keyboard reorder, slash command, floating menu, smart paste (formerly `@domternal/extension-block-menu`) |
| [`@domternal/extension-toc`](https://www.npmjs.com/package/@domternal/extension-toc)                                 | Notion-style Table of Contents: floating outline, inline `/toc` block, `scrollToHeading` command                                                                             |
| [`@domternal/extension-table`](https://www.npmjs.com/package/@domternal/extension-table)                             | Tables with merge, split, resize, cell styling, row/column controls and opt-in row/cell layout settings                                                                                             |
| [`@domternal/extension-math`](https://www.npmjs.com/package/@domternal/extension-math)                               | LaTeX math: inline and block equations with a pluggable renderer (KaTeX)                                                                                                     |
| [`@domternal/extension-markdown`](https://www.npmjs.com/package/@domternal/extension-markdown)                       | GitHub-flavored Markdown import and export: markdown paste, `insertMarkdown`/`setMarkdownContent`, headless parser and serializer with fidelity warnings                     |
| [`@domternal/extension-paste-cleanup`](https://www.npmjs.com/package/@domternal/extension-paste-cleanup)              | Opt-in Office HTML paste normalization, preserve/adapt formatting, and bounded diagnostics through the extension or standalone `/html` entry                                |
| [`@domternal/extension-image`](https://www.npmjs.com/package/@domternal/extension-image)                             | Images with paste/drop upload, URL input, XSS protection, bubble menu and opt-in crop, rotate and mirror geometry                                                                                                         |
| [`@domternal/extension-emoji`](https://www.npmjs.com/package/@domternal/extension-emoji)                             | Emoji picker panel and `:shortcode:` autocomplete                                                                                                                            |
| [`@domternal/extension-mention`](https://www.npmjs.com/package/@domternal/extension-mention)                         | `@mention` autocomplete with multi-trigger and async support                                                                                                                 |
| [`@domternal/extension-details`](https://www.npmjs.com/package/@domternal/extension-details)                         | Collapsible details/accordion blocks                                                                                                                                         |
| [`@domternal/extension-code-block-lowlight`](https://www.npmjs.com/package/@domternal/extension-code-block-lowlight) | Syntax-highlighted code blocks powered by lowlight                                                                                                                           |

The table above lists all 18 current MIT packages in this workspace, including `@domternal/extension-paste-cleanup`, introduced in 1.3.0. npm search may still show `@domternal/extension-block-menu` as a historical, deprecated 0.x entry. It is not an additional current package. Briefly published 1.0.x builds were withdrawn from the registry; import `@domternal/extension-block-controls` directly.

PasteCleanup normalizes pasted HTML, rebuilds lists from explicit Office list metadata, and keeps a bounded set of inherited inline formatting. Reviewed native captures qualify Word 16.113.3 for Mac copied in Safari 26.5.2, Chrome 154 and Firefox 155, and Google Docs web copied in Chrome 153 on macOS. Those captures were replayed through synthetic paste events; the current English regression fixtures are authored derivatives, not new native captures. Google Docs in Safari and Firefox, Word for Windows, Word on the web, LibreOffice and Collabora remain unqualified. See the [support matrix](e2e/native-office-capture/SUPPORT-MATRIX.md) for exact limits. DOCX file import is available separately in [Domternal Pro](https://domternal.dev/v1/pro/import/), under the [Pro licensing terms](#domternal-pro).

See [Packages & Bundle Size](https://domternal.dev/v1/packages) for a full breakdown of what each package includes and how tree-shaking works.

## Domternal Pro

[Domternal Pro](https://domternal.dev/pro/) adds [comments](https://domternal.dev/v1/pro/comments/), [version history](https://domternal.dev/v1/pro/version-history/), real-time [collaboration](https://domternal.dev/v1/pro/collaboration/), [AI](https://domternal.dev/v1/pro/ai/), [columns](https://domternal.dev/v1/pro/columns/), and [Word import](https://domternal.dev/v1/pro/import/) and [export](https://domternal.dev/v1/pro/export/). The nine Pro editor packages install from public npm under the [Domternal Pro License Agreement](https://domternal.dev/license/). Pro 1.x from 1.9.0 needs no license key. Earlier releases keep the terms they shipped with. Future major versions may have different terms. The separate `@domternal-pro/extension-export-fonts` package uses the SIL Open Font License 1.1.

The reference [self-hosted collaboration server](https://domternal.dev/v1/pro/self-hosting/) is a separate [MIT repository](https://github.com/domternal/self-hosting).

|                                                                                | MIT editor (`@domternal/*`) | Domternal Pro editor packages (1.x from 1.9.0)                                                                                |
| ------------------------------------------------------------------------------ | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Organizations with fewer than 50 people and under €1 million in annual revenue | Free                        | Free, production use included                                                                                                  |
| Organizations with 50 or more people or at least €1 million in annual revenue  | Free                        | Free evaluation. Production requires Team or Enterprise unless a transition period, grace period or written exception applies. |
| License                                                                        | MIT, open source            | Domternal Pro License Agreement, not open source                                                                               |
| License key                                                                    | None                        | None                                                                                                                           |

Your application can serve any number of end users. Commercial applications, including SaaS, qualify for the same free tier. You can bundle Pro in the application you distribute to those users. Selling the editor itself or distributing it as a reusable SDK requires separate rights under the [distribution terms](https://domternal.dev/license/#5-scope-and-restrictions).

Organizations assess their own eligibility. Affiliated companies count together. Apply both limits to the same group. Free use without a paid Order requires no registration, routine reports, financial statements or 24-month headcount history. If Domternal has concrete grounds to suspect production use outside the license, it may request a short confirmation under the [verification terms](https://domternal.dev/license/#12-verification).

If an eligible organization reaches either limit while using Pro under License 2.0, free production continues through the 90th day after crossing. Reaching the other limit does not restart the transition. A new transition requires at least 180 consecutive days below both limits immediately before crossing again. If a change of control or business transfer triggers a crossing, check the earliest transition started in the preceding 180 days by your organization, a current affiliate (even before affiliation) or the predecessor for that business. Only the time remaining, including any valid extension, carries over.

An organization already at or above either limit when it first uses Pro under License 2.0 gets no initial transition, even if it used an earlier release under License 1.0. It needs a subscription before production use unless an exception applies. First use includes evaluation of any Pro package under License 2.0. Upgrades never reset that date.

Once a Section 16(b) assignment takes effect, a successor already Large on first use may continue the same covered production use only for the predecessor’s remaining transition, including any valid extension for a timely request. Earlier Section 3(d) deadlines still apply. The assignment neither restarts the period nor covers unrelated use.

A complete written Order request received by the original deadline can protect use pending acceptance for up to 30 additional UTC days under Section 3(b). The [license guide](https://domternal.dev/license-explained/) covers repeat crossings and renewal grace.

Use euros for annual revenue even when paying in USD. Use each current group member’s separate accounts in its functional currency or, if none, the currency of its regular books. Count worldwide gross revenue from ordinary activities, including operating grants even when offset against expenses. Deduct returns, discounts, taxes collected for others and sales between current members only once, including sales before acquisition. Exclude genuine equity funding, borrowed principal and unrestricted gifts without consideration.

When acquiring a continuing business or independently operating division, count its applicable predecessor revenue once. Exclude sales in both directions with the buyer’s current group, even before transfer. Use the predecessor’s functional currency or, if none, its books’ currency. Convert non-euro revenue once at the historical average rate for the pre-transfer portion included, even before the buyer existed.

Use each member’s latest completed financial year from the UTC day after it closes. Use full years as reported, including leap and regular 52- or 53-week years. Otherwise multiply by 365 and divide by actual days, subject to the exception below.

If no year has closed or the only completed year had fewer than 90 days, estimate the next 12 months in good faith. Set the estimate and exchange rate on first use or entry into the group, on the first UTC day after each calendar quarter and on material changes in outlook. Apply the actual revenue minimum as soon as known or reasonably apparent. Use the preceding 12 months or the period since formation if shorter, including the full 12 months of a continuing business even if it predates the buyer. A reasonable good-faith estimate protects earlier use, but errors can result in fees for uncovered production use. See [Section 1](https://domternal.dev/license/#1-definitions) for conversion, acquisitions and corrections.

For headcount, count each qualifying person once across the group. This includes employees, owners, partners, directors and officers who work in the business, and contractors engaged for 20 hours a week or more or who worked at least 260 hours for the group in the past three months.

Count staff a provider supplies to work under the group’s direction or assigns exclusively to the group for at least 20 hours a week. This staffing rule excludes personnel who independently deliver a defined application under the provider’s direction. A contractor responsible for delivering a defined result independently is excluded even if the hours test is met, subject to the staffing rule. Invoicing through a company alone changes nothing. Count developer places separately. See the [definitions and exclusions](https://domternal.dev/license/#1-definitions) and the [rules for client work](https://domternal.dev/license/#3-crossing-the-threshold).

- [Installation and licensing](https://domternal.dev/v1/pro/licensing/) - install from public npm; no license key, account or registration
- [Pricing](https://domternal.dev/pricing/) - compare Team and Enterprise subscription options
- [Compare packages](https://domternal.dev/free-vs-pro/) and [License explained](https://domternal.dev/license-explained/) - what the MIT editor and Domternal Pro each include, and which terms apply to you
- [Domternal playground](https://domternal.dev/pro/playground/) for live document workflow examples
- [Support and reporting issues](https://domternal.dev/v1/pro/support/) - Pro defects are tracked in this repository through the [Pro bug report](https://github.com/domternal/domternal/issues/new?template=pro_bug_report.yml) template

## Support and services

- Report bugs in the MIT packages and in Domternal Pro through the [issue forms](https://github.com/domternal/domternal/issues/new/choose). Public issues have no response target.
- If a bug requires a private example, remove personal data, passwords and other secrets before emailing [support@domternal.dev](mailto:support@domternal.dev). Never send health or other sensitive data. See [bug reports by email](https://domternal.dev/privacy/#bug-reports). Free use of Pro includes no individual support. Team email support aims to provide a first substantive response within one business day. This target carries no guarantee. An Enterprise order sets its own support terms.
- Report security vulnerabilities privately, as described in [SECURITY.md](SECURITY.md).
- For paid engineering work, [plan an integration](https://domternal.dev/services/?need=integration#enquiry) or [discuss a custom feature](https://domternal.dev/services/?need=custom#enquiry). This work is separate from licensing and support.

## Documentation

Full documentation, live playgrounds, and API reference at **[domternal.dev](https://domternal.dev)**.

- [Getting Started](https://domternal.dev/v1/getting-started) - install and create your first editor
- [Introduction](https://domternal.dev/v1/introduction) - core concepts, architecture, and design decisions
- [Packages & Bundle Size](https://domternal.dev/v1/packages) - what each package includes and bundle size breakdown

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for commit conventions, PR guidelines, and development setup.

```bash
pnpm install    # Install dependencies
pnpm build      # Build all packages
pnpm test       # Run tests
pnpm lint       # Run linter
pnpm typecheck  # Type check
```

Requires Node.js >= 22 and pnpm 10 (10.34.4 or later, below 11). Run `corepack enable` to use the pinned version. If your Node installation omits Corepack, including on Node 25 and later, [install Corepack](https://github.com/nodejs/corepack#manual-installs) first.

## License

The source code is available under the [MIT License](LICENSE). Use of the Domternal name and logo is governed by the [Trademark Usage Policy](TRADEMARKS.md).

The [Pro editor packages](#domternal-pro) are published separately under the Domternal Pro License Agreement. Their companion font package, `@domternal-pro/extension-export-fonts`, is licensed under OFL-1.1.
