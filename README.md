# Domternal

[![Domternal rich text editor with a toolbar, alignment options and a table](https://domternal.dev/readme/readme-banner.png?v=6)](https://domternal.dev/playground/)

Domternal is an [MIT-licensed](LICENSE) rich text editor toolkit built on [ProseMirror](https://prosemirror.net/). Use the ready-made components for **Angular, React, Vue or vanilla JavaScript**, or build your own interface on the headless core. All packages in this repository are free for personal and commercial use, regardless of organization size or revenue.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![CI](https://github.com/domternal/domternal/actions/workflows/ci.yml/badge.svg)](https://github.com/domternal/domternal/actions/workflows/ci.yml)
[![codecov](https://codecov.io/gh/domternal/domternal/graph/badge.svg)](https://codecov.io/gh/domternal/domternal)
[![npm](https://img.shields.io/npm/v/@domternal/core.svg?label=%40domternal%2Fcore)](https://www.npmjs.com/package/@domternal/core)

**[Try the MIT editor](https://domternal.dev/playground/)** · **[Quick start](#quick-start)** · **[Documentation](https://domternal.dev/v1/getting-started/)** · **[Explore Pro](#domternal-pro)**

## Quick start

For an editor with a toolbar, follow the guide for your application.

**[Angular](https://domternal.dev/v1/guides/angular/)** · **[React](https://domternal.dev/v1/guides/react/)** · **[Vue](https://domternal.dev/v1/guides/vue/)** · **[Vanilla JS](https://domternal.dev/v1/guides/vanilla/)**

To build your own UI, install just the core.

```sh
pnpm add @domternal/core
```

Add a mount point to your page.

```html
<div id="editor"></div>
```

Run this in your application's browser entry point after the element exists.

```js
import { Editor, StarterKit } from '@domternal/core';

const element = document.getElementById('editor');
if (!element) throw new Error('Missing #editor');

const editor = new Editor({
  element,
  extensions: [StarterKit],
  content: '<p>Hello <strong>world</strong>!</p>',
});

editor.on('update', () => {
  console.log(editor.getJSON());
});
```

`StarterKit` includes headings, lists, common text formatting, keyboard shortcuts and undo history. Connect your own toolbar to commands such as `editor.chain().focus().toggleBold().run()`. Call `editor.destroy()` when you remove the editor.

For a styled editor, install and import [`@domternal/theme`](packages/theme/README.md) and put `class="dm-editor"` on the mount or a parent. Add [tables](packages/extension-table/README.md), [images](packages/extension-image/README.md) or [Office paste cleanup](packages/extension-paste-cleanup/README.md) as needed. Each extension's README lists its required packages.

## Features

- **Editing.** Combine 70+ extensions across core and 11 extension packages. Chain 130+ commands to build your own tools.
- **Block editing.** [Try the Notion-style preset](https://domternal.dev/playground/?preset=notion) with slash commands, drag handles, keyboard reordering and a floating outline.
- **Documents.** Merge and split cells, resize columns, add editable footnotes and crop or rotate images without changing the source files.
- **Office paste.** [Try pasting from Word or Google Docs](https://domternal.dev/playground/?preset=full). Keep supported formatting or adapt it to your theme. [PasteCleanup](packages/extension-paste-cleanup/README.md) reports losses when it processes clipboard HTML. Opening a DOCX file is a [separate Pro feature](https://domternal.dev/v1/pro/import/).
- **Server-side rendering.** Use [`generateHTML`, `generateJSON` and `generateText`](packages/core/README.md#server-side-rendering) to convert documents without mounting an editor. The HTML helpers need a DOM implementation such as `linkedom`.
- **Browser output.** Use `editor.getHTML({ styled: true })` for inline styles. Register [`Print`](https://domternal.dev/v1/extensions/print/) to open the browser's print dialog with `editor.commands.printDocument()`.
- **Appearance.** Customize light and dark themes with 150+ CSS custom properties. Improve text contrast on supported backgrounds while preserving authored colors in saved content.
- **TypeScript and testing.** All packages use strict TypeScript. The test suite covers 17,000+ automated test executions across unit tests and browser tests in four demo apps.

JavaScript exports are tree-shakeable, and the optional theme ships as one complete CSS stylesheet. The full `@domternal/core` entry measures **~100 KiB minified and gzipped** (own code), [**~181 KiB minified and gzipped total**](https://domternal.dev/v1/packages/) with runtime dependencies. Wrappers, optional extension packages and theme CSS are separate.

### Localization

Use English defaults, import German catalogs from the packages you use or supply your own translations. You can change the interface language per editor at runtime without changing the document. See the [localization guide](https://domternal.dev/v1/guides/i18n/) for message fallbacks and framework examples.

## Packages

| Package | What it provides |
| --- | --- |
| [`@domternal/core`](https://www.npmjs.com/package/@domternal/core) | Headless editor, StarterKit, commands, toolbar controller, icons and server-side helpers |
| [`@domternal/theme`](https://www.npmjs.com/package/@domternal/theme) | Styles for the editor, toolbar, menus and print |
| [`@domternal/angular`](https://www.npmjs.com/package/@domternal/angular) | Angular editor, toolbar, menus and pickers with signals and OnPush |
| [`@domternal/react`](https://www.npmjs.com/package/@domternal/react) | React 18+ components, hooks and custom node views |
| [`@domternal/vue`](https://www.npmjs.com/package/@domternal/vue) | Vue 3.3+ components, composables and custom node views |
| [`@domternal/vanilla`](https://www.npmjs.com/package/@domternal/vanilla) | DOM components for plain JavaScript, Astro, Svelte, Solid and Web Components |
| [`@domternal/pm`](https://www.npmjs.com/package/@domternal/pm) | Shared ProseMirror modules for your editor and extensions |
| [`@domternal/extension-block-controls`](https://www.npmjs.com/package/@domternal/extension-block-controls) | Block handles, slash commands, context menus, reordering and smart paste |
| [`@domternal/extension-toc`](https://www.npmjs.com/package/@domternal/extension-toc) | Floating outline, inline table of contents and heading navigation |
| [`@domternal/extension-table`](https://www.npmjs.com/package/@domternal/extension-table) | Tables, cell styling, row and column controls and optional layout settings |
| [`@domternal/extension-math`](https://www.npmjs.com/package/@domternal/extension-math) | Inline and block LaTeX equations with an optional KaTeX adapter |
| [`@domternal/extension-markdown`](https://www.npmjs.com/package/@domternal/extension-markdown) | GitHub-flavored Markdown paste, import, export and conversion warnings |
| [`@domternal/extension-paste-cleanup`](https://www.npmjs.com/package/@domternal/extension-paste-cleanup) | Word and Google Docs clipboard cleanup and standalone HTML normalization |
| [`@domternal/extension-image`](https://www.npmjs.com/package/@domternal/extension-image) | Paste and drop uploads, URL input and optional image transforms |
| [`@domternal/extension-emoji`](https://www.npmjs.com/package/@domternal/extension-emoji) | Emoji picker and `:shortcode:` suggestions |
| [`@domternal/extension-mention`](https://www.npmjs.com/package/@domternal/extension-mention) | Mention suggestions with multiple triggers and asynchronous search |
| [`@domternal/extension-details`](https://www.npmjs.com/package/@domternal/extension-details) | Collapsible sections and accordion blocks |
| [`@domternal/extension-code-block-lowlight`](https://www.npmjs.com/package/@domternal/extension-code-block-lowlight) | Code blocks with syntax highlighting powered by lowlight |

The table above lists all 18 current MIT packages. Use `@domternal/extension-block-controls` in place of the deprecated `@domternal/extension-block-menu`. See [package sizes](https://domternal.dev/v1/packages/) and the [Office paste support matrix](e2e/native-office-capture/SUPPORT-MATRIX.md).

## Domternal Pro

[Try Pro](https://domternal.dev/pro/playground/) for comments, version history, real-time collaboration, AI and columns. You can also import DOCX files and export to DOCX or PDF. The nine proprietary Pro editor packages [install from public npm](https://domternal.dev/v1/pro/licensing/) under the [Domternal Pro License Agreement](https://domternal.dev/license/). Pro 1.x from 1.9.0 needs no license key.

| Organization | MIT packages | Pro 1.x from 1.9.0 |
| --- | --- | --- |
| Organizations with fewer than 50 people and under €1 million in annual revenue | Free | Free, production use included |
| Organizations with 50 or more people or at least €1 million in annual revenue | Free | Free evaluation. Production requires Team or Enterprise unless a transition period, grace period or written exception applies. |

Affiliated companies count together. Your application can serve any number of end users. Earlier releases keep the terms they shipped with. Future major versions may have different terms.

**Building for a client?** If the client determines what the application does or you build it solely for them, assess the client's group. Before production, give the client the terms, confirm coverage and keep a record of their authorized acceptance. See [Section 3(e)](https://domternal.dev/license/#section-3-e) for client work, SaaS and branding.

[Check eligibility](https://domternal.dev/pricing/#eligibility) · [Count people and revenue](https://domternal.dev/license-explained/#headcount) · [Compare Free and Pro](https://domternal.dev/free-vs-pro/) · [View pricing](https://domternal.dev/pricing/)

## Professional services

The team behind Domternal can integrate the editor into your application, migrate existing content, develop custom features or provide ongoing engineering support. You can book this work separately from a Pro subscription.

**[Discuss an integration](https://domternal.dev/services/?need=integration#enquiry)** · **[Request a custom feature](https://domternal.dev/services/?need=custom#enquiry)** · **[View rates](https://domternal.dev/services/#rates-title)**

## Support

- Report bugs in the MIT packages or Pro through the [public issue forms](https://github.com/domternal/domternal/issues/new/choose). Public issues have no response target.
- For a private report, remove personal data, passwords and other secrets before emailing [support@domternal.dev](mailto:support@domternal.dev). Never send health or other sensitive data. See [bug reports by email](https://domternal.dev/privacy/#bug-reports).
- Free Pro use excludes individual support. See [Pro support](https://domternal.dev/v1/pro/support/) for Team and Enterprise coverage and response times.
- Report security vulnerabilities privately through [SECURITY.md](SECURITY.md).

## Version compatibility

For the published 1.x line, upgrade installed `@domternal/*` packages together to **1.8.3**. Wrappers require Core `>=1.8.0 <2.0.0`. Extensions require Core and PM in that range. Core 1.8.3 requires PM `>=1.8.3 <2.0.0` at runtime. See the [changelog](CHANGELOG.md) for framework fixes.

Enable the same schema options on every collaborative writer before storing [image transforms](packages/extension-image/README.md#crop-rotate-and-mirror-images), [document notes](packages/core/README.md#editable-document-notes), [table layout](packages/extension-table/README.md#optional-table-layout-settings) or [custom list labels](packages/core/README.md#optional-list-labels).

Upgrading older documents? Review the [1.3.0 breaking changes](CHANGELOG.md#breaking) and [migration guide](packages/core/docs/content.md) before loading stored JSON or mixing client versions. Loading can normalize attributes and remove disallowed links while retaining their text. Use `onContentDiagnostic` to observe repairs and follow the migration steps before running `normalizeContentAttributes` on a live document.

## Upcoming 2.x

The [unreleased changes](CHANGELOG.md#unreleased) require matching development builds. Start with the [upgrade guide](MIGRATING-TO-V2.md) for document switches, stored JSON and command changes. The guides for [custom blocks](docs/custom-blocks.md), [optional editor tools](docs/editor-tools.md) and [theme scopes](packages/theme/README.md#optional-appearance-scopes-for-2x) show how to try each addition independently.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, testing and pull requests. Development requires Node.js 22 or later and pnpm 10.34.4 or later within 10.x. Use `corepack enable` for the pinned version. [Install Corepack](https://github.com/nodejs/corepack#manual-installs) first if your Node.js installation omits it.

## License

This repository uses the [MIT License](LICENSE). The [trademark policy](TRADEMARKS.md) covers the Domternal name and logo.

The [Pro editor packages](#domternal-pro) are licensed separately. The [reference collaboration server](https://domternal.dev/v1/pro/self-hosting/) has its own [MIT repository](https://github.com/domternal/self-hosting). The companion font package `@domternal-pro/extension-export-fonts` uses OFL-1.1.
