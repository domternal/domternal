# Optional editor tools

Use `@domternal/core/tools` in a browser. This separate entry has ESM and
CommonJS builds. Importing the editor does not mount a tool or install any
window listener. Use hosts outside the live editor.

## Read-only virtual preview

```ts
import { mountVirtualPreview } from '@domternal/core/tools';

const preview = mountVirtualPreview(host, editor.state.doc, {
  label: 'Review document',
  showAllLabel: 'Show full document',
  estimatedBlockHeight: 64,
});
preview.scrollToBlock(12); // zero-based, for a document with at least 13 blocks
preview.showAll();         // optional, switch permanently to the complete DOM
preview.destroy();         // safe to call again
```

Pass a trusted, validated ProseMirror document with trusted schema renderers.
The preview uses the schema DOM serializer. The host is responsible for media
URLs, custom renderers and content validation, just as when displaying a saved
document. Serialization does not mount interactive framework node views.
Include the theme and set `--dm-preview-height` on a parent to change the default
60vh viewport. Mount again to preview a new immutable snapshot.

The viewport renders complete top-level blocks with overscan on both sides.
Measurements replace estimated heights. One very large table or list remains
one block. Scroll position can adjust as images load or the viewport changes.
The visible button renders the entire document for assistive technology,
browser search, cross-window selection and copying. Without ResizeObserver
the full view is used immediately. Printing also expands all rows. For a print
pipeline that does not send the browser's beforeprint event, call showAll()
first and remove the preview height constraint in the print stylesheet.

The editable document keeps its complete DOM. Per-paragraph CSS containment
had inconsistent latency across engines. Removing active contenteditable
nodes would invalidate selection, input composition and other view mappings.

## Inspector

```ts
import { mountEditorInspector } from '@domternal/core/tools';

const panel = mountEditorInspector(editor, debugHost, {
  label: 'Editor inspector',
  pause: 'Pause',
  clear: 'Clear history',
  history: 'Transactions · latest first',
});
panel.clear();   // discard the recorded dispatch summaries
panel.destroy(); // detach early, or let editor.destroy() release the panel
```

Supply localized controls and the region name from the host application,
as for the virtual preview. Diagnostic fields keep their technical names.
Enable only for development. The panel displays selection positions, the
schema path, active marks and a bounded outline starting at the selection.
It records the last 50 accepted dispatches including the number of appended
transactions and steps. Vetoed operations do not appear. Pause stops
collection. Resume refreshes the outline without replaying missed events.

The panel holds no transaction or past-document log and displays neither
text content, attribute values nor transaction metadata. Schema names,
lengths and positions can still reveal details of the document. Nothing is
sent or saved by the inspector.
