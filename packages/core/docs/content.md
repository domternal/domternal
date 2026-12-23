# Content normalization and migrations

Use this guide when loading persisted JSON, interpreting attributes from a shared document or planning an explicit migration. For release-specific behavior changes, read the [changelog](https://github.com/domternal/domternal/blob/main/CHANGELOG.md).

[Core overview](../README.md) · [URL and style policy](url-and-style-policy.md) · [Editor API](https://domternal.dev/v1/guides/editor-api/)

## List markers

Ordered lists retain `decimal`, `lower-alpha`, `upper-alpha`, `lower-roman` and
`upper-roman`; bullet lists retain `disc`, `circle` and `square`. The persisted
`listStyleType` is `null` when the theme should choose its depth-based marker.
HTML `type` attributes and supported `list-style-type` values populate it. Task
lists keep their checked state and do not gain this attribute. Core's list
commands and [`SmartPaste`](https://github.com/domternal/domternal/tree/main/packages/extension-block-controls) keep lists
separate when their explicit markers differ; an explicit marker and `null` also
remain distinct. Marker classes do not preserve a source application's
exact glyph font, punctuation or indentation.

## Optional list labels

`ListLabels` adds a nullable `listLabel` attribute to `orderedList` and
`bulletList` only when the extension is registered. It is separate from the
existing `listStyleType` fallback and `start`. It is not part of StarterKit and
does not change task lists or a schema that does not include it.

The original counter/text records are available since 1.5.0. Free 1.6.0 adds
compound and picture labels through the additive `ExtendedListLabel` APIs.
Each list takes one label. These examples show the four supported shapes.

```ts
import type { ExtendedListLabel } from '@domternal/core';

export function listLabelExamples(pngDataUrl: string) {
  return {
    ordered: { kind: 'counter', format: 'decimal', prefix: 'Section ', suffix: ') ' },
    bullet: { kind: 'text', text: '✓' },
    nestedOrdered: {
      kind: 'compound',
      parts: [{ ancestor: 1, format: 'inherit' }, '.', { ancestor: 0, format: 'inherit' }, ') '],
      fallback: 'decimal',
    },
    pictureBullet: { kind: 'image', src: pngDataUrl, text: '◆' },
  } satisfies Record<string, ExtendedListLabel>;
}
```

Counter formats are `decimal`, `lower-alpha`, `upper-alpha`, `lower-roman` and
`upper-roman`. The number is calculated from the list's start and current item
order, not stored in each label. Zero is valid; alphabetic zero and Roman values
outside 1 to 3999 use decimal numbering. `formatListLabel(label, ordinal)` exposes
the same plain-text formatting for consumers, accepting whole ordinals from 0 to
2147483647. An invalid label or ordinal returns `null`.

Compound templates contain at most 19 parts and nine counter references. A
reference's `ancestor` is 0 for the current item, 1 for its nearest enclosing list
item, through 8. References occur once each in descending order and must include
0. A format is one of the counter formats above or `inherit`. Inherited own
format uses `fallback`; inherited ancestor format follows that ancestor's
counter label or ordinary list format. Explicit formats can display an ancestor
as decimal even when its own marker uses letters. Starts of zero and separate
list restarts retain their actual values. Intervening blockquotes or other block
containers do not create a counter level. An unordered, unavailable or invalid
referenced counter uses the list's ordinary fallback instead of inventing a
partial compound marker.

`formatExtendedListLabel(label, ordinal, ancestors)` accepts enclosing counter contexts,
nearest first, as `{ ordinal, format }` or `null` for an unordered ancestor. It
returns `null` when a required context is unavailable; callers then retain the
ordinary marker. Compound literal parts share the same 64-code-point total
limit. Adjacent literal parts are canonicalized together, empty literal parts
are removed, and all parts are copied and frozen. Counters are derived from
structure, never saved as text prefixes.

Picture markers accept a canonical `data:image/png;base64,` source only. The
qualified profile is a static, non-interlaced, 8-bit RGB/RGBA PNG, at most 4096
encoded file bytes and 32 pixels on each side. PNG structure and chunk checksums
are checked; the renderer decodes pixels. The profile allows IHDR, IDAT and IEND
plus sRGB, gAMA, cHRM and pHYs metadata. Indexed/grayscale, animated, interlaced,
remote and SVG images are outside this profile. `text` is required and follows
the same nonempty, 64-code-point bounds as a literal bullet.

The companion stylesheet uses the picture's intrinsic dimensions and the
browser's native list-marker placement. It provides the text fallback if the
browser cannot display that picture, and prevents ordinary nested lists from
inheriting it. Without the companion CSS, semantic ordinary bullets remain.
No image element or marker text is inserted into document content. The canonical
record survives JSON, HTML, native copy and matching collaborative schemas.
This source contract does not automatically extract picture bullets from Word.

The combined prefix and suffix, or a literal bullet, contain at most 64 Unicode
code points. Literal bullets cannot be empty or only whitespace. Control
characters, bidirectional formatting controls, line separators and unpaired
surrogates are refused. Natural text, combining characters and emoji joiners are
allowed. Records cannot supply extra properties, HTML, CSS, a font or
an executable callback. Images follow the closed PNG profile above.
`readExtendedListLabel` validates any supported label and returns a frozen
copy, or `null`. `getNodeExtendedListLabel(node)` additionally checks that the node
uses the registered `ListLabels` attribute contract; an unrelated custom
attribute with the same name is not treated as a label.

For compatibility, `ListLabel`, `readListLabel`, `formatListLabel` and
`getNodeListLabel` retain the original counter/text contract. These readers and
the formatter return `null` for compound and picture labels. Use
`ExtendedListLabel` and the extended helpers for all supported variants.

With the extension enabled, invalid JSON labels become `null` with the
`unsupported-list-label` diagnostic. Unsupported HTML labels fall back to the
ordinary list marker. Direct ProseMirror schema validation remains strict.
Different valid labels remain different list identities during Core's list
editing, and new nested wrappers inherit the label without copying a wrapper ID
or source start. An explicit restart uses another ordered list with its own
`start`; this extension does not add a per-item `value` attribute.

### Rendering and serialization

Labels serialize as bounded, canonical JSON in `data-dm-list-label`, together
with an inline native list-style fallback. Importing this HTML with the same
extension recovers the label. `getHTML`, `generateHTML` and clipboard HTML do not
add visible label spans or embed stylesheets. `getText`, `generateText` and plain
clipboard text keep only document text.

For compound labels, the live view derives `data-dm-compound-marker` on list items
through decorations. The HTML and clipboard serializers derive the same snapshot
attribute from the serialized list structure. It is never read as source data,
stored in JSON, added to undo history or sent as a collaboration update. An
isolated copy without its referenced parent falls back until it has valid
ancestry at its destination. Companion CSS displays the derived attribute with
`::marker`. Standalone HTML does not recalculate after external DOM edits;
regenerate it from the updated editor document.

Live editors install native `@counter-style` rules in their document or shadow
root. A shadow editor also retains the definitions in its owner document for
browsers that resolve counter styles there. Owners in the same root share rules, and unused rules are removed when the
content changes or the last editor is destroyed. `ListLabels.configure({ nonce })`
sets a nonce on this owned style element. The host policy must also allow the
editor's ordinary inline style attributes. Set `injectCSS: false` when automatic
style insertion is unsuitable.

For standalone HTML, call `getListLabelStyleSheet(json)` and install its CSS
through the application's stylesheet and CSP policy. The helper does not create
an editor or mutate content. Without this companion stylesheet, or in a consumer
without native counter-style support, HTML keeps an ordinary decimal,
alphabetic, Roman or bullet fallback. Custom prefixes and bullets are therefore
not promised in an external clipboard consumer that discards the metadata or
stylesheet. Fonts supplied by the application still determine glyph appearance.

Workers and server code can import `readListLabel`, `formatListLabel`,
`readExtendedListLabel`, `parseExtendedListLabel`, `formatExtendedListLabel`,
`getListLabelStyleSheet` and the label types from `@domternal/core/list-labels`.
This pure entry loads no editor, ProseMirror runtime or DOM code. The main entry
keeps the same helpers for editor consumers and additionally exposes
`getNodeListLabel` and `getNodeExtendedListLabel`. The pure entry contains
independent, stateless functions, so their function identities across entries
are not a contract.

The contract represents a single counter, a compound counter such as `1.2.3`,
a literal bullet or the bounded local PNG picture profile above. It does not
represent arbitrary picture formats, source-specific marker fonts or layout
geometry. Office conversion adapters and
external exporters need their own explicit support for the optional contract;
registering this extension alone does not add those adapters.

### Collaborative schemas

Enable `ListLabels` on every writer of a collaborative document before storing
labels. Matching clients preserve the attribute through text edits, list splits
and collaborative undo. A client without the extension can display ordinary
list markers, but its schema does not preserve an unknown `listLabel` when it
rewrites a list. Reading with the extension does not rewrite an unknown future
label; it renders the fallback until an explicit
`normalizeContentAttributes({ codes: ['unsupported-list-label'] })` migration.

## Editable document notes

`DocumentNotes` adds an inline `documentNoteReference` atom and an editable
`documentNote` block. Register it alongside `StarterKit` on every collaborative
writer before saving these nodes. The body and its references live in the
document, so history and collaboration work without a separate note store.

`insertDocumentNote` inserts the reference and body in one undoable transaction,
then moves the selection into the new body. It can generate an identity when
`noteId` is omitted and accepts an optional literal `label` for a custom mark.
Set `kind` to `'footnote'` or `'endnote'`. Bodies and references share `noteId`
and `kind`.

To insert another reference, first place the selection in the main text.
`insertDocumentNoteReference` returns `false` inside a note body.
For example, after creating the [sample note](../README.md#editable-document-notes)
and moving the cursor to another paragraph, call `referenceSource(editor)`.

```ts
import type { Editor } from '@domternal/core';

export function referenceSource(editor: Editor) {
  return editor.commands.insertDocumentNoteReference({ noteId: 'source-note', kind: 'footnote' });
}
```

Click a reference, press Enter or Space on it, or call
`editor.commands.focusDocumentNote({ noteId: 'source-note', kind: 'footnote' })`
to select the corresponding body. The body heading links back to its first
reference.

Automatic labels are derived from reference order independently for each kind.
Custom labels do not advance the counter. Rendering never rewrites JSON or Yjs
state. Deleting a reference keeps its body visible for editing. Missing bodies
and duplicate identities display an unresolved status instead of guessing or
discarding content. Copying a body with its references remaps colliding identities.
A reference copied alone retains its target identity.

Identities are limited to 256 UTF-16 units and custom labels to 64 nonblank units,
without control characters or unpaired surrogates. The derived navigation index
is bounded to 512 bodies, 512 references, 100,000 nodes, 64 levels and two million
text units. Exceeding the index bound keeps the content and disables unresolved
navigation. `getDocumentNoteTypes(schema)` recognizes the actual first-party
contract, including renamed nodes that retain its attributes. It does not adopt
unrelated nodes just because they use the same names.

## Static note presentation

`getHTML` and `generateHTML` derive labels for editable `DocumentNotes` automatically.
An application that builds its own read-only preview directly with the schema's
`DOMSerializer` can apply the same presentation with `annotateDocumentNotes`:

```ts
import { annotateDocumentNotes, getDocumentNotes, type Editor } from '@domternal/core';

export function labelPreview(editor: Editor, root: ParentNode) {
  const snapshot = getDocumentNotes(editor.state.doc);
  annotateDocumentNotes(root, snapshot, editor.i18n);
}
```

The helper changes only reference text, note headings and presentation language
or accessibility attributes inside the supplied root. It does not change
`noteId`, `kind`, literal `label` attributes, editor JSON, undo history or shared
content. It does not add editing, navigation handlers or a language subscription.
Call it again when the application's presentation language changes.

Pass the snapshot of the complete document when presenting a fragment or rendering
the document in chunks. That snapshot is authoritative: duplicate or missing note
identities and an exceeded index stay unresolved instead of acquiring misleading
local numbers. Prepare all chunks before annotating a complete preview. When the
snapshot is omitted, the helper derives numbering from the supplied DOM alone;
a reference outside that fragment cannot influence those numbers.

The optional third argument uses the editor's `I18nService` for translated note
headings and accessible reference labels, with ordinary English fallback for a
missing translation. Without it, existing serialized heading templates are
retained. Literal custom marks are written as text, never interpreted as HTML.
The helper observes the note model's combined bound of 512 bodies and 512
references per serialized root.

## Nested lists in HTML

Whole HTML list items that begin with a nested list receive an empty paragraph
label during parsing, so their outer numbering, checked state and later siblings
stay together. This works on load, paste, drop and server-side HTML conversion
without Paste Cleanup. Native partial copies keep their open slice boundaries.
The original DOM and already valid list items are unchanged.

## Loading stored JSON

Pass a complete document to the editor constructor and `setContent`. The root
must match the schema's top node. Required blocks are filled in before the
document is checked. A malformed document at construction triggers
`onContentError` with the original input and falls back to an empty editor.
Keep the original data and suspend autosave until that error has been resolved.

`setContent` refuses invalid JSON without changing the current document.
`insertContent` also accepts individual nodes and arrays of nodes. Invalid
subtrees, misplaced text fields, empty arrays and document roots inside an array
are rejected before they can replace a selection. Pass a complete document on
its own or pass its children as an array. A successful insertion places the
caret after the inserted content, ready for the next edit.

### Schema revisions in the 2.x preview

When changing your stored format, keep the application revision alongside
the complete document. Use [`migrateDocument`](../README.md#versioned-json-documents)
before loading the result. It checks the full path of revision steps before
running them on a copy. Final validation rejects unknown fields, unsupported
attributes and repairs that ordinary loading might make automatically.
Keep the original if migration fails or the editor rejects the replacement.
For collaborative data, see [migrating a shared document](#migrating-a-shared-document).

## Content normalization

JSON content can hold values the editor cannot represent: a list marker this version does not
know, a heading level the `Heading` configuration lacks, such as `5` with the default levels 1
to 4, or a value that is not a level at all, and a link href the [URL policy](url-and-style-policy.md#url-policy)
refuses. The JSON entry points (the initial `content`, `setContent`, `insertContent`,
`createDocument`, `normalizeContent`, `generateHTML`, and `generateText`) replace such a value,
or remove the link that carries it, instead of failing the whole document, and report it:

- An invalid optional list label becomes `null` when `ListLabels` is installed (`unsupported-list-label`).
- An unknown list marker becomes `null`, the default marker (`unknown-list-marker`).
- With Table installed, invalid column widths become automatic widths
  (`unsupported-table-width`). The table keeps its cell text and structure.
  Rendering shared content uses the same safe sizing without changing the stored
  value; `normalizeContentAttributes({ codes: ['unsupported-table-width'] })`
  explicitly migrates it. See the Table README for the accepted width contract.
- A heading level moves to the nearest configured level of equal or lower importance, otherwise
  to the deepest configured level (`unsupported-heading-level`), so a heading is never promoted
  while a deeper level exists and the outline keeps its order. With levels 1 to 4, `5` and `6`
  load as `4`; with levels 2 and 3, `1` loads as `2`. A string that holds a decimal number, such
  as `"5"`, counts as that number. A number that is not a whole level is rounded up into 1 to 6
  first, and any other value loads as the first configured level.
- A link whose href the Link's URL policy refuses is removed and its text kept, including a link
  mark without an href. `unsafe-url` reports an href no configuration allows: a `javascript:`,
  `vbscript:` or `data:` address, credentials in a web, mail or phone address, a control
  character or bidi override anywhere, a format character such as a zero-width joiner in the
  scheme or host, or a value that is not a string. `unsupported-url` reports an href this
  configuration does not allow: a scheme outside `protocols`, a relative link with
  `allowRelative: false`, a network path, a backslash, an address the URL parser rejects, or an
  empty or missing href. An allowed href is kept exactly as stored.

HTML follows the same placement without a report, since HTML is converted rather than loaded:
initial and set HTML content, `insertContent`, `createDocument`, `generateJSON`, and a paste or
drop without PasteCleanup parse every `h1` to `h6` tag as a heading at the nearest configured
level, so with levels 1 to 4 an `h5` becomes a level 4 heading instead of a paragraph. Where a
heading cannot stand, every heading tag, a configured level too, parses as that block's text: at
the start of a list or task item, whose first block is a paragraph, and inside a details summary
or a preformatted block, so the list keeps its items and numbering and the summary its text
instead of a heading moving out and splitting them. Only the heading's text and inline formatting
carry over: its alignment, `id` and other block attributes are dropped without a report, as for
any element parsed as text. Content before the heading in the item, such
as text, a no-break space, a line break, an image or a paragraph element, even an empty `<p></p>`
as `getHTML` writes an empty item label, gives the item its paragraph, so the heading after it
stays a heading and such HTML loads back unchanged. A block before it, such as a horizontal rule,
leaves it after that block, a heading as in 1.2. White space and empty wrappers do not count. Only the
nodes the schema holds count: without a list item, details summary or code block node, or with a
list item whose content may start with a heading (`ListItem.extend({ content: 'block+' })`), the
heading stays a heading there, as in 1.2. A tag the levels lack ranks below every
parse rule at priority 1 or above, so an application node that parses such a tag keeps it, and
among nodes built from Heading, such as a title node with level 1 next to a heading node with
levels 2 to 4, the one whose levels hold the nearest level takes it.

### Observing repairs

Each diagnostic names the `code`, `nodeType`, `attribute`, and `path` of the replaced value, and
the `value` itself when it is a finite number or a string of at most 64 characters. For a removed
link, `nodeType` is the node that carried it, such as `text` or an inline `image`, and `markType`
names the mark, such as `link`. The editor
reports through the `onContentDiagnostic` option and the `contentDiagnostic` event, with the
`source` that loaded the content, the first 100 diagnostics, and the `total`. `createDocument`
and the SSR helpers take an `onDiagnostic` callback instead. The `code` and `source` lists are
open: a minor release can add a value when the editor learns to normalize another attribute or
gains another entry point, so keep a default branch when you switch on them.

```ts
import { Editor, StarterKit, type JSONContent } from '@domternal/core';

export function loadDocument(storedJSON: JSONContent) {
  return new Editor({
    extensions: [StarterKit],
    content: storedJSON,
    onContentDiagnostic: ({ source, diagnostics, total }) => {
      console.warn(`${source} replaced ${String(total)} values`, diagnostics);
    },
  });
}
```

### Validating JSON outside the editor

The schema itself stays strict: `schema.nodeFromJSON` and `Node.check` still reject an unknown
list marker, a heading `level` that is not a whole number from 1 to 6, and a link `href` that is
neither a string nor `null`, and so does `Step.fromJSON` for the nodes and marks a step carries.
Validation accepts every string href, so a document a collaborator with wider `protocols` wrote
still loads. Run
`normalizeContent(json, editor.schema, { onDiagnostic })` before handing stored JSON to other
consumers that validate it, such as y-prosemirror's `prosemirrorJSONToYDoc`. It never mutates its
input and returns it as is when nothing changes. Where it removes a link, it joins the text left
beside a neighbor with the same marks, as loading does, so the result equals the loaded
document's `getJSON()` for JSON an editor wrote.

This preparation matters even when an application never writes attributes itself. For example,
1.2 could parse an invalid HTML table span as `NaN` and save it as JSON `null`. Passing that save
directly to a strict schema or Yjs loader throws; normalizing the JSON first repairs the span
while preserving the cell text. The ordinary `Editor({ content })` and `setContent` paths already
perform this normalization. Strict validation remains enabled for callers using ProseMirror
directly.

### Reading collaborative content

A document can still hold such a value: a collaborative document binds without validation, a
collaborator configured with more heading levels or wider link `protocols` writes them, and undo
can restore a removed node. Dragging content within the editor moves its nodes with the levels
they store, and only an invalid level is replaced. Copy and paste carry HTML, which holds the
rendered level, so a heading cut and pasted, even within the same editor, stores the level it
rendered at.
Rendering shows the replacement in the view, `getHTML()`, and the SSR helpers without changing
the document, and a refused link renders as its text and never opens. `getJSON()` and
`node.attrs` keep the stored value. The readers that drive editing UI read a node attribute as it
renders: `isActive` and `getAttributes` report a heading level the `levels` lack as the level it
renders at, such as `4` for a stored `5` with levels 1 to 4, and an unknown list marker as
`null`, and `toggleHeading` and `toggleBlockType` toggle off a block that renders at the
requested level, an empty one included. So the toolbar marks the level a reader sees, and nothing is rewritten until an
explicit write such as `setHeading` stores a new value. Mark attributes read as stored, so a link
editor can still fix or remove a refused href.

Two experimental helpers answer the same questions for your own code.
`isSupportedAttributeValue(editor.schema, 'link', 'href', href)` answers whether loading would
keep a value; check it before a custom link UI opens or exports a stored href.
`resolveAttributeValue(editor.schema, 'heading', 'level', node.attrs.level)` returns the value
as this configuration renders and reads it, `null` for a mark the value removes; use it where
you read stored attributes yourself, such as in an exporter.

### Migrating a shared document

`editor.commands.normalizeContentAttributes()` is the explicit migration. It replaces every such
value, and removes every such link, in one transaction outside the undo history and reports it
with the source `normalizeContentAttributes`. It returns `false` in a read-only editor or when
nothing needs replacing, so `editor.can().normalizeContentAttributes()` detects a document that
needs it. Run it only when every client shares this version and this heading and link
configuration: a client with an older marker vocabulary, fewer heading levels or narrower
`protocols` would replace values, or remove links, that another client supports. An `unsafe-url`
removal is the same under every configuration, and so is an `unsupported-table-span` repair from
`@domternal/extension-table`: `normalizeContentAttributes({ codes: ['unsafe-url',
'unsupported-table-span'] })` replaces only values reported with those codes, so it can run while
older clients still share the document. Run a migration on exactly one writer client, after synchronization. Repair unsupported table spans before a 1.2.0 client edits them; its table repair can otherwise remove cell content. Upgrade all clients and align their configuration before running an unrestricted migration.

### Adding a normalizer in an extension

Extensions register how loading normalizes their own attributes with the experimental
`registerAttributeNormalizer(validate, normalizer)`, keyed by the function the attribute spec uses
as `validate`, and add `pastedAttributesPlugin(code)` so pasted slices get the replacement too;
every entry point above then follows the attribute.

## Configuring links and headings

`Link.configure({ protocols })` takes schemes such as `'https:'`, in any case and with or without
the colon or slashes, so `['HTTPS']` and `['https://']` mean `https:`, and Tiptap's
`{ scheme: 'tel', optionalSlashes: true }` means `tel:`. An unset value (`undefined` or `null`),
such as `Link.configure({ protocols: props.protocols })` without the prop, means the default
schemes. The option is typed `readonly (string | LinkProtocolOptions)[] | null`, so each of these
forms and an `as const` list type-check, and `allowRelative` (Link) and `maxFiles` (Image) are
optional in their options types, so an options object written in full for 1.2 still compiles. An entry that names no scheme, or that is `javascript:`, `vbscript:` or `data:`, fails
`new Editor(...)` and the SSR helpers with an `ExtensionConfigurationError`, and so does a value
that is not a list. `setMark`, `toggleMark` and `updateAttributes` return `false` for a
link href that is not a string or that the policy refuses, and a stored href does not block a
change to another attribute. Autolink and link paste create a link only for an allowed address:
pasted text must be a single line, and an address with credentials is never linked.

The default `Link.options.protocols` and `LinkPopover.options.protocols` are string arrays at
runtime. Their public types still include `null`, readonly arrays and object entries, so code
that reads the options must handle those forms. See the [protocol copying example](url-and-style-policy.md#url-policy).
The untouched LinkPopover defaults follow the Link policy; an explicitly configured array
narrows it, including an array equal to the displayed defaults.

The published `LinkOptions`, `LinkPopoverOptions` and `IsValidUrlOptions` types still describe
the broader configuration inputs accepted in 1.3. For a locally created mutable URL options object, use
`const options = { protocols: ['https:'] } satisfies IsValidUrlOptions` to check the accepted
shape without widening the array. Prefer `configure()` before creating the editor to set a
policy; a running editor can already hold derived policy and plugin state.

The link `href` is recognized by its validator, so an extension that redefines the attribute
keeps the parent's spec to keep JSON loading, validation and `isSupportedAttributeValue` on the
policy:

```ts
import { Link, type AttributeSpecs } from '@domternal/core';

export const MyLink = Link.extend({
  addAttributes() {
    const parent = (this.parent?.() ?? {}) as AttributeSpecs;
    return {
      ...parent,
      href: { ...parent['href'], parseHTML: element => element.getAttribute('href') },
    };
  },
});
```

Rendering, clicks and the LinkPopover apply the Link's `protocols` and `allowRelative` either way,
and the LinkPopover refuses a script address for any link mark.

`Heading.configure({ levels })` takes a list of whole numbers from 1 to 6, in any order.
A repeated level counts once, at its first position, so each toolbar item, menu item, shortcut and
parse rule appears once, and the option array itself is left as given. The first level is the
default level for content and commands without a level. An empty list is accepted again:
it offers no headings, parses heading tags as ordinary blocks and makes `setHeading` and
`toggleHeading` return `false`. Existing heading nodes still render as `h1`, and headings created
through the generic schema or `setBlockType` use level 1 when no level is given.
Loading JSON with no offered levels normalizes stored heading levels to 1; headings already at
that fallback produce no diagnostic or further migration.
Invalid entries or a non-array option fail `new Editor(...)` and
the SSR helpers with an `ExtensionConfigurationError`. `updateAttributes`, `setBlockType`, and
`toggleBlockType` refuse a level that is not a whole number from 1 to 6, and `setHeading` and
`toggleHeading` accept only configured levels. HTML content parses every heading tag at the
nearest configured level, as [Content normalization](#content-normalization) describes; with
[`@domternal/extension-paste-cleanup`](https://github.com/domternal/domternal/tree/main/packages/extension-paste-cleanup),
a pasted heading moves to the nearest supported level before parsing and is reported.
