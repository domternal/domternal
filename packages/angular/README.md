# @domternal/angular

[![Version](https://img.shields.io/npm/v/@domternal/angular.svg)](https://www.npmjs.com/package/@domternal/angular)
[![MIT License](https://img.shields.io/badge/License-MIT-blue.svg)](https://github.com/domternal/domternal/blob/main/LICENSE)

Angular components for the [Domternal](https://domternal.dev) rich text editor.
The standalone editor integrates with reactive forms and `ngModel` through
`ControlValueAccessor`. Toolbar, selection menu, insert menu, and picker components
use signals and OnPush change detection.

[Documentation](https://domternal.dev/v1/guides/angular/) · [Playground](https://domternal.dev/playground/) · [Source](https://github.com/domternal/domternal/tree/main/packages/angular/src)

## Install

Install the editor in an existing Angular application.

```bash
pnpm add @domternal/angular @domternal/core @domternal/theme
```

Use matching versions of `@angular/core`, `@angular/forms`, and
`@angular/platform-browser`. The minimum peer version is 17.3.0 because the
editor uses [Angular's output() API](https://angular.dev/reference/migrations/outputs).
We recommend Angular 21.2.20 or later for this build. Angular officially supports
applications built with the [same or a newer compiler than the library](https://angular.dev/tools/libraries/creating-libraries#ensuring-library-version-compatibility).

The wrapper requires `@domternal/core >=1.8.0 <2.0.0`. Use version 1.8.3 for all installed
Domternal Free packages. Use Node.js 22 or later for tooling and check your Angular
version's [Node.js requirements](https://angular.dev/reference/versions).

Load the theme in your global stylesheet, such as `styles.scss`.

```scss
@use '@domternal/theme/scss';
```

For the [unreleased 2.x changes](https://github.com/domternal/domternal/blob/main/MIGRATING-TO-V2.md),
use matching development builds. The [custom block example](https://github.com/domternal/domternal/blob/main/docs/custom-blocks.md#angular)
shows how to connect `AngularBlockView` to Core's `defineBlock`.

## Quick start

This standalone component binds the document to a form control and adds a toolbar.

```ts
import { Component, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import {
  DomternalEditorComponent,
  DomternalToolbarComponent,
} from '@domternal/angular';
import { StarterKit, type Editor } from '@domternal/core';

@Component({
  selector: 'app-text-editor',
  standalone: true,
  imports: [ReactiveFormsModule, DomternalEditorComponent, DomternalToolbarComponent],
  template: `
    @if (editor(); as ed) {
      <domternal-toolbar [editor]="ed" />
    }
    <domternal-editor
      [extensions]="extensions"
      [formControl]="content"
      (editorCreated)="editor.set($event)"
    />
  `,
})
export class TextEditorComponent {
  readonly editor = signal<Editor | null>(null);
  readonly extensions = [StarterKit];
  readonly content = new FormControl('<p>Hello from Angular!</p>', { nonNullable: true });
}
```

The editor manages its lifecycle. `editorCreated` provides the instance for commands
and sibling UI components. The toolbar renders the controls your extensions
contribute. Subscribe to the form control's `valueChanges` to save content.

## Forms and configuration

- Form values are HTML by default. Use `outputFormat="json"` with a JSON content
  value for structured documents. Changing the format keeps the document and
  selection. The next edit sends the new format to the form control.
  Writing back the same JSON with reordered
  object keys preserves the selection. Calling `disable()` or `enable()` on the form
  control updates editability, and a control created disabled starts the editor
  read-only. The `editable` input and the control decide in the order they change.
- Without a form, pass HTML or JSON through `[content]`, handle `(contentUpdated)`,
  and read `event.editor.getHTML()` or `getJSON()`. The component also exposes
  `htmlContent`, `jsonContent`, `isEmpty`, `isFocused`, and `isEditable` signals.
- When switching files, change `[documentKey]="file.id"` together with the
  content input or form value. A different key resets local undo and redo
  even for identical content. Older Core versions may recreate the editor.
  Collaborative history is controlled by the collaboration provider.
- Replacing the extensions array with the same items in the same order keeps
  the current editor, selection and undo history. Use a new extension instance
  to apply a changed configuration.
- A rejected form value or content input emits `contentError`. The previous
  draft remains visible and read-only until a valid replacement arrives.
  When the extensions and content change together, the new schema reads the
  new document. An incompatible extension change alone keeps the editor and draft.
- The wrapper includes `Document`, `Paragraph`, `Text`, `BaseKeymap`, and `History`.
  For another undo manager, set `[history]="false"` and omit History from your
  extensions, including [StarterKit's history](https://domternal.dev/v1/extensions/history/#disabling-the-built-in-history).
- `preset="notion"` is read at creation. The `i18n` input updates UI translations
  when replaced, without recreating the editor or changing its form value.
- `(contentError)` reports invalid initial content. `(contentDiagnostic)` reports
  normalized values. Initial reports arrive before `editorCreated`. See
  [content diagnostics](https://domternal.dev/v1/guides/editor-api/#content-diagnostics).
- Custom `icons` inputs contain raw SVG. Supply trusted, developer-authored constants.

The [Angular guide](https://domternal.dev/v1/guides/angular/) covers inputs, outputs,
form behavior, and the toolbar, bubble menu, floating menu, emoji picker, and
Notion color picker components.

## Office paste and custom list labels

Add [`PasteCleanup`](https://domternal.dev/v1/extensions/paste-cleanup/) to
`extensions` for supported Word and Google Docs clipboard HTML. Use
`formattingForPaste` to choose Preserve or Adapt on each paste without
recreating the editor. Register the formatting, Table and Image extensions
for content you want to keep. For custom markers, enable
[`ListLabels`](https://github.com/domternal/domternal/blob/main/packages/core/README.md#optional-list-labels)
on every collaborative writer.

## Further reading

- [Editor commands and content API](https://domternal.dev/v1/guides/editor-api/)
- [Theming](https://domternal.dev/v1/guides/theming/) and [localization with `i18n`](https://domternal.dev/v1/guides/i18n/#angular)

## Domternal Pro and services

[Domternal Pro](https://domternal.dev/pro/) adds comments, version history,
real-time collaboration, AI, columns and Word import and export.
Check [eligibility for free production use](https://domternal.dev/license-explained/)
and the [License Agreement](https://domternal.dev/license/).

Need help fitting the editor into your Angular app? [Discuss a paid integration](https://domternal.dev/services/?need=integration#enquiry).

## License

[MIT](https://github.com/domternal/domternal/blob/main/LICENSE).
