# @domternal/extension-paste-cleanup

[![Version](https://img.shields.io/npm/v/@domternal/extension-paste-cleanup.svg)](https://www.npmjs.com/package/@domternal/extension-paste-cleanup)
[![MIT License](https://img.shields.io/badge/License-MIT-blue.svg)](https://github.com/domternal/domternal/blob/main/LICENSE)

Clean clipboard HTML from Word, Google Docs and web pages before pasting into [Domternal](https://domternal.dev). Keep supported source formatting or match the editor's theme. Users see a notice when cleanup removes content or blocks a paste.

PasteCleanup is an opt-in **Domternal Free** extension available since 1.3.0. To open a DOCX file, use the separate [Domternal Pro Import](https://domternal.dev/v1/pro/import/) package.

[Documentation](https://domternal.dev/v1/extensions/paste-cleanup/) · [Try pasting](https://domternal.dev/playground/?preset=full) · [Source](https://github.com/domternal/domternal/tree/main/packages/extension-paste-cleanup/src)

## Install

Use Node.js 22 or later for tooling.

```bash
pnpm add @domternal/core @domternal/pm @domternal/theme @domternal/extension-paste-cleanup
```

Requires `@domternal/core` and `@domternal/pm` peers in `>=1.8.0 <2.0.0`.
Use version 1.8.3 for all installed Domternal Free packages.

## Quick start

Add a host and initialize the editor in your browser entry point.

```html
<div id="editor" class="dm-editor"></div>
```

```ts
import { Editor, StarterKit } from '@domternal/core';
import { PasteCleanup } from '@domternal/extension-paste-cleanup';
import '@domternal/theme';

const editor = new Editor({
  element: document.getElementById('editor')!,
  extensions: [StarterKit, PasteCleanup.configure({ formatting: 'preserve' })],
  content: '<p>Paste content from a document here.</p>',
});
```

Use the same extension array in Vanilla, React, Vue or Angular. Call `editor.destroy()` when removing a Core editor.

StarterKit supplies paragraphs, headings, lists and basic marks. Add extensions for tables, images, fonts, colors and alignment as needed. Cleanup can block a table the destination cannot represent. Unsupported formatting produces diagnostics.

## Preserve or adapt formatting

| Option | Effect |
| --- | --- |
| `formatting: 'preserve'` (default) | Keep supported typography, alignment, structure and emphasis. |
| `formatting: 'adapt'` | Keep structure and emphasis. Remove source fonts, sizes, colors, alignment and line spacing. |
| `preserveTextAlignment: true` | Retain supported alignment in Adapt mode. |

To let users choose before pasting, add a checkbox and replace the PasteCleanup configuration above.

```html
<label><input id="match-theme" type="checkbox"> Match editor formatting</label>
```

```ts
const matchTheme = document.querySelector<HTMLInputElement>('#match-theme')!;

PasteCleanup.configure({
  formattingForPaste: () => matchTheme.checked ? 'adapt' : 'preserve',
});
```

`formattingForPaste` runs synchronously once per paste. It receives only `defaultFormatting` and `origin` (`native` or `programmatic`). Exceptions, promises and invalid or missing values keep the default. The choice survives asynchronous image preparation. Drops and standalone normalization use `formatting`. See the [Vanilla demo](https://github.com/domternal/domternal/tree/main/apps/demo-vanilla).

### What survives a paste

- In Preserve mode, an external paste into an empty paragraph can carry over the first paragraph's alignment, line spacing and background, including inside lists and table cells. Existing text and headings keep their usual insertion behavior.
- `BlockColor` paints full-width paragraph and heading fills. Otherwise cleanup reports the loss and retains an inline highlight where supported. Adapt removes both.
- Preserve reads Word font names, sizes and colors from supported simple selectors, respecting inline styles and `!important`. It keeps Unicode spelling, reports unsupported CSS and downloads no fonts. Page layout and arbitrary stylesheets are outside its scope.
- Bare rows and cells at the start of the HTML or a recognized clipboard fragment become a table where supported. After an unmarked paragraph, only their text may survive. Complete and nested tables keep their structure. The usual resource limits and original warning offsets apply.
- Recognized same-page copies between PasteCleanup editors retain editor formatting in either mode. Core's optional `ListLabels` metadata can preserve compound counters and bounded local PNG markers. This does not recognize arbitrary Word numbering or picture bullets. See [list support](https://github.com/domternal/domternal/blob/main/packages/extension-paste-cleanup/docs/lists.md).

Markdown, Link, SmartPaste and history keep their normal behavior. Plain text and code-block pastes retain their interpretation within the limits below.

## Observe the result

The default nonmodal notice shows warnings and blocked input. Users can inspect details and dismiss it. Press `Alt+Shift+P` to focus it and `Escape` to restore the selection. Tab keeps its list behavior. Clean pastes and intentional adaptation stay quiet. Successful asynchronous image preparation announces completion.

```ts
PasteCleanup.configure({
  onPasteResult(result) {
    console.log(result.status, result.diagnostics);
  },
});
```

| Status | Meaning |
| --- | --- |
| `applied` | An accepted tagged transaction changed the document. |
| `rejected` | Cleanup blocked insertion. |
| `noop` | Nothing survived parsing or an accepted transaction changed nothing. |
| `untracked` | No receipt confirmed insertion. A custom handler may still have inserted content. |

`onResult` reports normalization. `onPasteResult` reports the outcome after synchronous insertion processing and is required for `feedback: 'application'`. Both include the operation ID and formatting choice. Diagnostics omit source HTML.

A bounded check can report formatting lost in appended transactions. Matching text alone cannot identify the original content, and `applied` cannot guarantee full fidelity. See [clipboard integration](https://github.com/domternal/domternal/blob/main/packages/extension-paste-cleanup/docs/clipboard-integration.md).

## Normalize HTML without an editor

The `/html` entry needs no DOM, editor or ProseMirror instance.

```ts
import { normalizePasteHTML } from '@domternal/extension-paste-cleanup/html';

const result = normalizePasteHTML(
  '<p style="color: red"><strong>Hello</strong> world</p>',
  { formatting: 'adapt', limits: { maxInputLength: 500_000 } },
);

if (result.status === 'cleaned') console.log(result.html);
else console.warn('Paste rejected', result.diagnostics);
```

Treat output as editor input subject to the destination schema. Apply your own publication policy. Rejection returns empty HTML. Both entries support ESM and CommonJS. If using the extension, import `normalizePasteHTML` from its main entry to avoid bundling it twice. See the [standalone API](https://github.com/domternal/domternal/blob/main/packages/extension-paste-cleanup/docs/html-normalization.md#standalone-api).

## Images, network access and limits

The normalizer makes no network requests. Image rendering, upload handlers and application resolvers can contact other hosts.

- Remote images are removed by default. `allowRemoteImages: true` retains HTTP(S) references.
- `allowDataImages: true` accepts bounded PNG, JPEG, GIF and static WebP data images. SVG, APNG and animated WebP are removed. Use Image's `allowBase64: true` to embed them or `allowBase64: false` with a resolver to store them as HTTP(S) resources.
- Local preparation is off by default. Use `imageAssets: { mode: 'embedded' }` for [local raster files](https://github.com/domternal/domternal/blob/main/packages/extension-paste-cleanup/docs/images.md) or an [application resolver](https://github.com/domternal/domternal/blob/main/packages/extension-paste-cleanup/docs/image-resolver.md) for storage. Mixed HTML requires explicit bindings. Word and CID references are never matched automatically. Image-only pastes can use Image's usual upload or embedding behavior.
- Only selected files count toward the total byte limit, once per File object. Exceeding it rejects the paste before reading files or inserting content.

| Resource | Default ceiling |
| --- | ---: |
| Input length | 2,000,000 UTF-16 units |
| Parser allocations and generated tree nodes | 30,000 |
| Tree depth | 128 |
| Diagnostics | 100 |
| Expanded table cells | 20,000 |
| Images | 200 |
| Total declared raster pixels | 50,000,000 |

You can lower HTML limits only. Outside code blocks, plain text and Markdown also have a markup-token budget. Rejection inserts nothing. HTML is never truncated to fit. Cleanup runs synchronously. These ceilings guarantee neither memory usage nor latency. Repeated inline styles share a bounded cache for one cleanup pass. Inheritance and diagnostics are evaluated per element. See [limits and security](https://github.com/domternal/domternal/blob/main/packages/extension-paste-cleanup/docs/limits-and-security.md).

## Tested source boundaries

Historical native tests on macOS 26.5.2 covered Word 16.113.3 for Mac through Safari 26.5.2, Chrome 154 and Firefox 155, and Google Docs through Chrome 153. Google Docs through Safari or Firefox, Word for Windows or web, LibreOffice and Collabora remain unqualified. The [support matrix](https://github.com/domternal/domternal/blob/main/e2e/native-office-capture/SUPPORT-MATRIX.md) distinguishes those tests from current regression fixtures.

## License

[MIT](https://github.com/domternal/domternal/blob/main/LICENSE) · [Third-party notices](https://github.com/domternal/domternal/blob/main/packages/extension-paste-cleanup/THIRD-PARTY-LICENSES.md)

For DOCX import, see the separate [Pro licensing guide](https://domternal.dev/license-explained/) and [License Agreement](https://domternal.dev/license/).
