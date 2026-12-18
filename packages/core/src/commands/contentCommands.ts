/**
 * Content commands - setContent, clearContent, insertText, insertContent
 */
import { isPreview } from '../helpers/chainPreview.js';
import { TextSelection, type Transaction } from '@domternal/pm/state';
import { Fragment, Slice, DOMParser as ProseMirrorDOMParser } from '@domternal/pm/model';
import type { CommandSpec } from '../types/Commands.js';
import type { Content } from '../types/index.js';
import { createDocument } from '../helpers/index.js';
import { buildDocument, checkJSONShape } from '../helpers/createDocument.js';
import { contentReport, normalizeInto, recordContentDiagnostics } from '../helpers/normalizeContent.js';
import { checkedContent } from '../helpers/fillRequiredContent.js';

/**
 * Options for setContent command
 */
export interface SetContentOptions extends ClearContentOptions {
  /** Parse options for HTML content. */
  parseOptions?: Record<string, unknown>;
}

/** Update notification and local undo settings for a full replacement. */
export interface ClearContentOptions {
  /**
   * Emit update event after setting content
   * @default true
   */
  emitUpdate?: boolean;

  /** Reset local undo and redo. Defaults to true for silent writes. */
  resetHistory?: boolean;
}

function markReplacement(tr: Transaction, { emitUpdate = true, resetHistory = !emitUpdate }: ClearContentOptions): void {
  tr.setMeta('domternal:replaceDocument', true);
  if (resetHistory) tr.setMeta('domternal:resetHistory', true);
  if (resetHistory || !emitUpdate) tr.setMeta('addToHistory', false);
  if (!emitUpdate) tr.setMeta('skipUpdate', true);
}

/**
 * SetContent command - sets the editor content
 *
 * @param content - JSON or HTML content
 * @param options - Options for setting content
 */
export const setContent: CommandSpec<[content: Content, options?: SetContentOptions]> =
  (content: Content, options: SetContentOptions = {}) =>
  ({ state, tr, dispatch }) => {
    const { emitUpdate = true, parseOptions } = options;
    const { schema } = state;

    // Parse content into document (with graceful error handling)
    let doc;
    const report = contentReport();
    try {
      doc = buildDocument(content, schema, { parseOptions }, report);
    } catch {
      // Invalid content - return false to indicate command failed
      return false;
    }

    if (!dispatch && !isPreview(tr)) {
      return true;
    }

    // A same-document echo should not remap a live selection or undo steps.
    if (!emitUpdate && options.resetHistory === false && tr.doc.eq(doc)) {
      recordContentDiagnostics(tr, 'setContent', report);
      dispatch?.(tr);
      return true;
    }

    tr.replaceWith(0, tr.doc.content.size, doc.content);
    for (const [key, value] of Object.entries(doc.attrs)) {
      if (value !== tr.doc.attrs[key]) tr.setDocAttribute(key, value);
    }

    // A full-document replace otherwise leaves the selection wherever the
    // mapping strands it: with a document ENDING in an atom (e.g. block
    // math) that is a NodeSelection on the trailing atom, which disables
    // every mark command until the user clicks. Normalize to the LAST text
    // position instead: the same place the mapping produced for text-final
    // documents (the de-facto contract e2e seeding relies on), but atoms
    // are skipped instead of node-selected. Degenerate atom-only documents
    // fall back to whatever `TextSelection.between` resolves (a
    // NodeSelection there is correct: nothing else is selectable).
    const $end = tr.doc.resolve(tr.doc.content.size);
    tr.setSelection(TextSelection.between($end, $end, -1));

    markReplacement(tr, options);

    recordContentDiagnostics(tr, 'setContent', report);
    dispatch?.(tr);
    return true;
  };

/**
 * ClearContent command - clears the editor content to empty state
 *
 * @param options - Options for clearing content
 */
export const clearContent: CommandSpec<[options?: ClearContentOptions]> =
  (options: ClearContentOptions = {}) =>
  ({ state, tr, dispatch }) => {
    const { schema } = state;

    // Create empty document
    const doc = createDocument(null, schema);

    if (!dispatch && !isPreview(tr)) {
      return true;
    }

    // Replace entire document
    // Use tr.doc for chain compatibility - prior commands may have modified the document
    tr.replaceWith(0, tr.doc.content.size, doc.content);

    markReplacement(tr, options);

    dispatch?.(tr);
    return true;
  };

/**
 * InsertText command - inserts text at the current selection
 *
 * @param text - Text to insert
 */
export const insertText: CommandSpec<[text: string]> =
  (text: string) =>
  ({ tr, dispatch }) => {
    // Use tr.selection for chain compatibility - reflects current position
    const { from, to } = tr.selection;

    // For TextSelection, check if parent allows inline content
    // For other selections (AllSelection, NodeSelection), let ProseMirror handle validation
    if (tr.selection instanceof TextSelection) {
      const { $from } = tr.selection;
      if (!$from.parent.inlineContent) {
        return false;
      }
    }

    if (!dispatch && !isPreview(tr)) {
      return true;
    }

    tr.insertText(text, from, to);
    dispatch?.(tr);
    return true;
  };

/**
 * InsertContent command - inserts content at the current selection
 *
 * @param content - The content to insert (JSON object, array, or HTML string)
 */
export const insertContent: CommandSpec<[content: Content]> =
  (content: Content) =>
  ({ state, tr, dispatch }) => {
    const { schema } = state;

    // Parse content based on type
    let fragment: Fragment | undefined;
    const report = contentReport();

    try {
      if (typeof content === 'string') {
        // HTML string - parse using DOMParser
        if (!content.trim() || typeof window === 'undefined') {
          return false; // Can't parse HTML in SSR without DOM
        }

        const parser = ProseMirrorDOMParser.fromSchema(schema);
        const wrapper = document.createElement('div');
        wrapper.innerHTML = content;
        const parsed = parser.parse(wrapper);
        // A document parser fills the required empty paragraph even when it
        // ignored the entire input. A slice distinguishes that from an
        // explicitly supplied empty block without parsing ordinary text twice.
        if (parsed.childCount === 1 && parsed.firstChild?.isTextblock
          && parsed.firstChild.content.size === 0 && !parser.parseSlice(wrapper).content.size) return false;
        fragment = parsed.content;
      } else if (content && typeof content === 'object') {
        // JSON content
        if (Array.isArray(content)) {
          // An empty array would replace the selection with nothing, silently
          // deleting it; treat it as a no-op failure instead.
          if (content.length === 0) return false;
          for (const item of content) checkJSONShape(item, schema);
          const nodes = normalizeInto(content, schema, report).map(item => checkedContent(schema.nodeFromJSON(item)));
          fragment = Fragment.from(nodes);
        } else if ('type' in content) {
          // Single node or document
          checkJSONShape(content, schema, content.type === schema.topNodeType.name);
          const node = schema.nodeFromJSON(normalizeInto(content, schema, report));
          if (node.type === schema.topNodeType && node.childCount === 0) return false;
          const checked = checkedContent(node);
          fragment = checked.type === schema.topNodeType ? checked.content : Fragment.from(checked);
        } else {
          return false;
        }
      } else {
        return false;
      }
    } catch {
      // Malformed JSON / HTML must not throw out of a command - report failure.
      return false;
    }

    if (!dispatch && !isPreview(tr)) {
      return true;
    }

    // Let the selection place the caret after the fitted slice, including
    // when it spans several blocks or replaces an AllSelection.
    tr.replaceSelection(new Slice(fragment, 0, 0));
    recordContentDiagnostics(tr, 'insertContent', report);
    dispatch?.(tr);
    return true;
  };
