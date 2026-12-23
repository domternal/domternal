# @domternal/theme

[![Version](https://img.shields.io/npm/v/@domternal/theme.svg)](https://www.npmjs.com/package/@domternal/theme)
[![MIT License](https://img.shields.io/badge/License-MIT-blue.svg)](https://github.com/domternal/domternal/blob/main/LICENSE)

Default styles for the [Domternal](https://domternal.dev) editor, toolbar, menus,
pickers, and document content. Includes light and dark themes, CSS custom
properties for customization, and print styles. This package contains CSS and Sass
source, with no JavaScript runtime.

[Documentation](https://domternal.dev/v1/guides/theming/) · [Playground](https://domternal.dev/playground/) · [Source](https://github.com/domternal/domternal/tree/main/packages/theme/src)

## Install

```bash
pnpm add @domternal/theme
```

Use Node.js 22 or later for tooling. This package has no peer dependencies.
Use version 1.8.3 for the theme, editor and framework wrapper so component markup
and styles stay aligned.

## Usage

Import the compiled CSS once in your application's entry point.

```ts
import '@domternal/theme';
```

For a Sass pipeline, use the source entry point instead.

```scss
@use '@domternal/theme/scss';
```

React, Vue, and Angular components add the editor's `.dm-editor` class. With
`@domternal/core` or `@domternal/vanilla`, add that class to the host yourself.

## Light and dark mode

Light is the default. Add a theme class to a common ancestor of the editor and its
UI so sibling toolbars and menus receive the same palette.

```html
<div class="dm-theme-dark">
  <div class="dm-toolbar">...</div>
  <div class="dm-editor">...</div>
</div>
```

Use `dm-theme-auto` to follow the system preference, or `dm-theme-light` to force a
light palette. Toggle the class at runtime without recreating the editor.
For a borderless document layout, create the editor with `preset: 'notion'`. See
[Notion mode](https://domternal.dev/v1/guides/notion-mode/).

## Customize the theme

Load overrides after the theme. Defaults live on the component elements, so set
variables directly on `.dm-editor` and `.dm-toolbar`.

```css
.my-app .dm-editor,
.my-app .dm-toolbar {
  --dm-accent: #e11d48;
  --dm-accent-hover: #be123c;
  --dm-accent-surface: rgba(225, 29, 72, 0.1);
}

.my-app .dm-editor {
  --dm-editor-bg: #fefce8;
  --dm-editor-border-radius: 0.5rem;
}
```

The [theming guide](https://domternal.dev/v1/guides/theming/) covers custom palettes,
separately mounted UI, scrolling, Sass, and the complete
[CSS property reference](https://domternal.dev/v1/guides/theming/#css-custom-properties-reference).

## Rendering and print behavior

- Print styles hide editor controls and use a light palette, including when the
  screen theme is dark. To isolate the editor from your application's surrounding
  UI, use the [Print extension](https://domternal.dev/v1/extensions/print/).
  Color overrides for print need `!important` in a later `@media print` rule.
  See [printing](https://domternal.dev/v1/guides/theming/#printing).
- Core, Table and the theme have supported eligible multirow print headers
  since 1.6.0 with the Print extension and standard Table view. The print-only header group
  leaves document JSON and selection unchanged. Browser pagination still applies.
  Core's optional resource preparation can wait for live images and fonts before
  command-driven printing. See [optional print preparation](https://github.com/domternal/domternal/blob/main/packages/core/README.md#optional-print-preparation).
- Highlights and shaded table cells retain authored backgrounds. In the live
  editor, text without an authored color adapts to that background. This behavior
  is not serialized into `getHTML()`. Use a read-only editor to display saved
  content with the same contrast handling. See
  [text on kept backgrounds](https://domternal.dev/v1/guides/theming/#text-on-kept-backgrounds)
  for custom themes, browser fallbacks, and experimental tone helpers.
- Core and the theme preserve full-width paragraph and heading fills, including
  empty blocks, through `BlockColor` (available since 1.5.0). Default text uses a readable
  tone on known backgrounds. Explicit text colors follow the selected contrast
  policy. See [block backgrounds](https://github.com/domternal/domternal/blob/main/packages/core/docs/url-and-style-policy.md#full-block-backgrounds).
- Pending image files show a localized loading status with reduced-motion
  support. The indicator is view-only and hidden in print. Custom themes should
  style `.domternal-image-uploading` and its `__spinner` and `__label` children.
- Core and the theme have supported `TextColor.configure({ contrast: 'auto' })`
  for literal text colors since 1.4.0. Enable this optional setting in Core.
  The live editor adjusts an opaque literal color only when its measured contrast
  is below 4.5:1 on a known solid background. The original color remains in stored
  content, HTML, clipboard output, export and print. Tokens, translucent text and
  uncertain paint are unchanged. See the [contrast guide](https://github.com/domternal/domternal/blob/main/packages/core/docs/url-and-style-policy.md#readable-literal-colors)
  for the supported paint, custom mark views and stylesheet requirements.
- Use `TextColorStorage.preview(root, marks)` (Core 1.8.0 or later) for literal-color
  adjustments in isolated DOM previews with the same theme stylesheet. See
  [read-only previews](https://github.com/domternal/domternal/blob/main/packages/core/docs/url-and-style-policy.md#read-only-previews) for the required markup
  and preview lifecycle.
- The native `hidden` attribute hides themed elements.
  [`hidden="until-found"` keeps its browser behavior](https://domternal.dev/v1/guides/theming/#hiding-an-element).
- The stylesheet includes [PasteCleanup feedback](https://domternal.dev/v1/extensions/paste-cleanup/)
  and [floating-menu descriptions](https://domternal.dev/v1/extensions/floating-menu/).
  Load the corresponding extensions or components to enable those features.

## Entry points

| Import | Contents |
| --- | --- |
| `@domternal/theme` | Compiled CSS, or Sass source with Sass-aware resolution |
| `@domternal/theme/css` | Explicit compiled CSS |
| `@domternal/theme/scss` | Sass source |

## License

[MIT](https://github.com/domternal/domternal/blob/main/LICENSE) · [Third-party notices](https://github.com/domternal/domternal/blob/main/packages/theme/THIRD-PARTY-LICENSES.md)

## Optional appearance scopes for 2.x

Use a shared parent for a toolbar, editor and any panels that belong together.
The brand values are inherited inputs. The existing component tokens remain
available for more specific overrides. With no attributes, existing themes
and sizes stay unchanged.

```html
<section class="dm-theme-auto" data-dm-brand data-dm-density="comfortable">
  <div class="dm-toolbar"></div>
  <div class="dm-editor"></div>
</section>
```

```css
[data-dm-brand] {
  --dm-brand-light: #6554c0;
  --dm-brand-dark: #c6b5ff;
  --dm-brand-radius: 0.875rem;
  --dm-brand-font: system-ui, sans-serif;
  --dm-brand-size: 1.0625rem;
  --dm-brand-leading: 1.7;
}
```

Set `--dm-brand-hover` for a custom hover color. Browsers without
`light-dark()` use the light accent. Test contrast against each background.
Use either `compact` or `comfortable` for toolbar density, or remove the
attribute for the existing default. Compact buttons keep a 44px minimum
when the primary pointer is coarse. These overrides apply to screen media.
A menu portaled outside the scope needs its own scoped parent and theme.
