/**
 * Image file insertion
 *
 * Inserts pasted, dropped and chosen image files. Each accepted file gets a
 * placeholder, a widget decoration that shows a loading indicator, so the
 * document never holds temporary data. The file is stored through the
 * `uploadHandler`, or read as a data URL when `allowBase64` allows it, and
 * the images replace their placeholders in the order the files came, however
 * the stores finish. A failed store removes its placeholder and calls
 * `onUploadError`; an image whose placeholder was deleted is dropped.
 *
 * Replacing the document cancels all placeholders. During editing, a
 * placeholder is deleted by a change that removes the content on both
 * sides of it, as selecting across it and typing does. A collaboration binding
 * such as y-prosemirror applies every remote change as one replace of the
 * whole document; a placeholder outside the part that really changed keeps
 * its place through it, so another client typing while a file is read or
 * uploaded does not lose the image.
 */
import { localizeMessage } from '@domternal/core';
import type { I18nService } from '@domternal/core';
import { placeClipboardPaste } from '@domternal/core/clipboard';
import { Plugin, PluginKey, Selection, TextSelection } from '@domternal/pm/state';
import type { EditorState, Transaction } from '@domternal/pm/state';
import { Decoration, DecorationSet } from '@domternal/pm/view';
import type { EditorView } from '@domternal/pm/view';
import { Fragment, Slice } from '@domternal/pm/model';
import type { Node as PMNode, NodeType } from '@domternal/pm/model';
import { ReplaceStep } from '@domternal/pm/transform';
import type { Mappable } from '@domternal/pm/transform';
import { isHistoryTransaction } from '@domternal/pm/history';
import { imageMessages } from './messages.js';

export const imageUploadPluginKey = new PluginKey<DecorationSet>('imageUpload');

/**
 * How the images of a batch are placed: over the selection, as a paste does; at a drop
 * position; or at the selection where setImage places an image, as a chosen file is.
 */
export type ImageFilePlacement = { readonly at: 'selection' } | { readonly at: 'position'; readonly pos: number } | { readonly at: 'command' };

export interface ImageFileInsertionOptions {
  /** The owning editor's live presentation language. */
  i18n?: I18nService;
  /** The image node type from the schema. */
  nodeType: NodeType;
  /** Stores a file and returns its source; null when files cannot be stored. Read for each insertion. */
  store: () => ((file: File) => Promise<string>) | null;
  /** Whether a file is one the configuration accepts: its type and size. */
  accepts: (file: File) => boolean;
  /** The most accepted files one insertion takes, the first ones; 0 for any number. Read for each insertion. */
  maxFiles: () => number;
  /** Whether a stored source may be inserted, as setImage decides. */
  allowsSource: (src: string) => boolean;
  /** Called when a store through the uploadHandler starts. */
  onUploadStart: () => ((file: File) => void) | null;
  /** Called when a store fails or returns a refused source. */
  onUploadError: () => ((error: Error, file: File) => void) | null;
  /** Reports an error a host callback threw, which never stops or holds back an insertion. */
  reportError: (error: Error, context: string) => void;
  /**
   * Places an image at the selection of `tr`, a transaction of `state` without steps, where
   * setImage places one; false when setImage would place none there.
   */
  placeAsCommand: (state: EditorState, tr: Transaction, node: PMNode) => boolean;
}

interface Entry {
  readonly id: string;
  readonly file: File;
  readonly alt: string | undefined;
  status: 'pending' | 'stored' | 'failed';
  src?: string;
}

interface Batch {
  readonly entries: Entry[];
  /** The index of the first entry not placed yet. */
  next: number;
  /** Whether the images go where setImage places one, as a chosen file does. */
  readonly asCommand: boolean;
  /** Whether the paste replaced a selection that the first image should undo with. */
  joinsReplace: boolean;
}

type Action =
  | { type: 'add'; placeholders: readonly { id: string; pos: number }[] }
  | { type: 'settle'; remove: readonly string[]; place: readonly { id: string; pos: number }[] };

const toError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));

let placeholderCounter = 0;
function createPlaceholderId(): string {
  return `image-upload-${String(++placeholderCounter)}`;
}

/** Reset placeholder counter (for testing) */
export function _resetPlaceholderCounter(): void {
  placeholderCounter = 0;
}

function updatePlaceholderLabel(element: HTMLElement, i18n: I18nService | undefined): void {
  let revision: number | undefined;
  let label;
  do {
    revision = i18n?.getSnapshot().revision;
    label = localizeMessage(i18n, imageMessages.loading);
  } while (revision !== i18n?.getSnapshot().revision);
  const text = element.querySelector('.domternal-image-uploading__label');
  if (text !== null) text.textContent = label.text;
  element.lang = label.language;
}

function createPlaceholderElement(view: EditorView, i18n: I18nService | undefined): HTMLElement {
  const owner = view.dom.ownerDocument;
  const element = owner.createElement('span');
  element.className = 'domternal-image-uploading';
  element.contentEditable = 'false';
  element.setAttribute('role', 'status');
  element.setAttribute('aria-live', 'polite');
  element.setAttribute('aria-atomic', 'true');
  const spinner = owner.createElement('span');
  spinner.className = 'domternal-image-uploading__spinner';
  spinner.setAttribute('aria-hidden', 'true');
  const label = owner.createElement('span');
  label.className = 'domternal-image-uploading__label';
  element.append(spinner, label);
  updatePlaceholderLabel(element, i18n);
  return element;
}

function placeholder(pos: number, id: string, i18n?: I18nService): Decoration {
  // The key keeps the rendered indicator when a placeholder is placed anew at a mapped position.
  return Decoration.widget(pos, view => createPlaceholderElement(view, i18n), { id, key: id, side: -1 });
}

const byId = (id: string) => (spec: { id?: string }): boolean => spec.id === id;

/**
 * Attach pending IDs to the edit that removed a selection. An empty structural
 * replace changes no content, cannot merge with a neighboring replace and
 * serializes as an ordinary empty replace without the IDs. History retains the
 * local step even after mapping through edits excluded from history. A depth
 * or position alone cannot distinguish simultaneous uploads or a trimmed stack.
 */
class PendingPasteStep extends ReplaceStep {
  constructor(pos: number, readonly ids: readonly string[]) {
    super(pos, pos, Slice.empty, true);
  }

  override invert(): this { return this; }

  override map(mapping: Mappable): PendingPasteStep {
    return new PendingPasteStep(mapping.map(this.from, -1), this.ids);
  }
}

/**
 * The metadata key of y-prosemirror's sync plugin (its `ySyncPluginKey`, a
 * PluginKey named 'y-sync'). A transaction that carries it with
 * `isChangeOrigin` applies a change that arrived from the shared document.
 */
const COLLABORATION_SYNC_META = 'y-sync$';

function appliesRemoteChange(tr: Transaction): boolean {
  const meta: unknown = tr.getMeta(COLLABORATION_SYNC_META);
  return typeof meta === 'object' && meta !== null && (meta as { isChangeOrigin?: unknown }).isChangeOrigin === true;
}

/** The part of a document that changed: `start` to `endA` before the change, `start` to `endB` after it. */
interface DocumentChange { readonly start: number; readonly endA: number; readonly endB: number }

/** Compares two documents, as prosemirror-view does for a DOM change; null when they are equal. */
function documentChange(before: PMNode, after: PMNode): DocumentChange | null {
  const start = before.content.findDiffStart(after.content);
  const end = before.content.findDiffEnd(after.content);
  if (start === null || end === null) return null;
  let { a: endA, b: endB } = end;
  // Repeated content lets the equal ends overlap the equal starts; the change then sits at the start.
  if (endA < start && before.content.size < after.content.size) {
    endB = start + (endB - endA);
    endA = start;
  } else if (endB < start) {
    endA = start + (endA - endB);
    endB = start;
  }
  return { start, endA, endB };
}

/**
 * Maps the placeholders through a transaction. A placeholder stays unless the
 * transaction removed the content on both sides of it; through a remote change
 * of a collaboration binding, which replaces the whole document, it stays
 * wherever the content around it is unchanged.
 */
function mapPlaceholders(tr: Transaction, decorations: DecorationSet, i18n?: I18nService): DecorationSet {
  if (tr.getMeta('domternal:replaceDocument') === true) return DecorationSet.empty;
  if (!tr.docChanged) return decorations;
  const found = decorations.find();
  if (found.length === 0) return decorations.map(tr.mapping, tr.doc);
  const cancelled = new Set<string>();
  if (isHistoryTransaction(tr)) {
    for (const step of tr.steps) {
      if (step instanceof PendingPasteStep) for (const id of step.ids) cancelled.add(id);
    }
  }
  let change: DocumentChange | null | undefined;
  const widgets: Decoration[] = [];
  for (const widget of found) {
    const id = (widget.spec as { id?: string }).id;
    if (id === undefined || cancelled.has(id)) continue;
    const mapped = tr.mapping.mapResult(widget.from, -1);
    let pos: number | undefined = mapped.deletedAcross ? undefined : mapped.pos;
    if (pos === undefined && appliesRemoteChange(tr)) {
      change = change === undefined ? documentChange(tr.before, tr.doc) : change;
      if (change === null || widget.from <= change.start) pos = widget.from;
      else if (widget.from >= change.endA) pos = widget.from - change.endA + change.endB;
    }
    if (pos !== undefined && pos <= tr.doc.content.size) widgets.push(placeholder(pos, id, i18n));
  }
  return DecorationSet.create(tr.doc, widgets);
}

/**
 * Deletes the selection a paste replaces and returns where its images go: where the selection
 * was, and for a selection of several ranges, such as a cell selection, in the first of them in
 * document order.
 */
function replaceSelection(tr: Transaction): number {
  const { ranges } = tr.selection;
  const first = ranges.length > 1 ? Math.min(...ranges.map(range => range.$from.pos)) : undefined;
  const steps = tr.steps.length;
  tr.deleteSelection();
  if (first === undefined) return tr.selection.from;
  const start = tr.mapping.slice(steps).map(first);
  return Selection.findFrom(tr.doc.resolve(start), 1, true)?.from ?? start;
}

/** The position of a placeholder, or undefined once it is gone. */
function placeholderPos(state: EditorState, id: string): number | undefined {
  return imageUploadPluginKey.getState(state)?.find(undefined, undefined, byId(id))[0]?.from;
}

function hasPlaceholder(view: EditorView, entry: Entry): boolean {
  return !view.isDestroyed && placeholderPos(view.state, entry.id) !== undefined;
}

export interface ImageFileInsertion {
  plugin: Plugin<DecorationSet>;
  /** Whether files can be stored at all, so a paste or drop of files is taken. */
  canStore: () => boolean;
  /**
   * Inserts the accepted files in order, with `alt` on the image when there is
   * one file. Returns false when files cannot be stored or none is accepted.
   */
  insert: (view: EditorView, files: readonly File[], placement: ImageFilePlacement, alt?: string) => boolean;
}

export function imageFileInsertion(options: ImageFileInsertionOptions): ImageFileInsertion {
  const { nodeType } = options;

  /**
   * Places a block image at a position like replaceRangeWith: it moves out of a textblock's start
   * or end instead of splitting it. In a code block it goes after the block, whose code it must not split.
   */
  function place(tr: Transaction, pos: number, node: PMNode): void {
    const $pos = tr.doc.resolve(pos);
    if ($pos.parent.type.spec.code === true && $pos.depth > 0) tr.replaceRangeWith($pos.after(), $pos.after(), node);
    else if (nodeType.isInline) tr.insert(pos, node);
    else tr.replaceRangeWith(pos, pos, node);
  }

  /**
   * Places a chosen file's image where setImage places one, at its placeholder. The caret stays
   * where the user moved it while the file was stored; left at the placeholder, it goes where
   * setImage leaves it.
   */
  function placeAsCommand(state: EditorState, tr: Transaction, pos: number, node: PMNode): void {
    const { selection } = state;
    const $pos = tr.doc.resolve(pos);
    if (!$pos.parent.inlineContent) {
      place(tr, pos, node);
      return;
    }
    tr.setSelection(TextSelection.create(tr.doc, pos));
    if (!options.placeAsCommand(state, tr, node)) {
      tr.setSelection(selection);
      place(tr, pos, node);
      return;
    }
    if (!(selection.empty && selection.from === pos)) tr.setSelection(selection.map(tr.doc, tr.mapping));
  }

  /** Places the settled images at the front of the batch, in order, in one transaction. */
  function flush(view: EditorView, batch: Batch): void {
    if (view.isDestroyed) return;
    const { state } = view;
    const tr = state.tr;
    // The remaining placeholders of the batch, in the coordinates of tr.doc.
    const positions = new Map<string, number>();
    for (const entry of batch.entries.slice(batch.next)) {
      const pos = placeholderPos(state, entry.id);
      if (pos !== undefined) positions.set(entry.id, pos);
    }
    const removed: string[] = [];
    const inserted: Entry[] = [];
    while (batch.next < batch.entries.length) {
      const entry = batch.entries[batch.next];
      if (entry === undefined || entry.status === 'pending') break;
      batch.next++;
      removed.push(entry.id);
      const pos = positions.get(entry.id);
      positions.delete(entry.id);
      if (pos === undefined || entry.status === 'failed' || entry.src === undefined) continue;
      const node = nodeType.create({ src: entry.src, ...(entry.alt === undefined ? {} : { alt: entry.alt }) });
      if (batch.joinsReplace) {
        batch.joinsReplace = false;
        // The history groups a change with the one before it only when they touch, and a block
        // image moves out of the textblock the replaced selection left. A step that changes
        // nothing where that selection was lets the image undo with the text it replaced, when
        // it lands within the grouping delay and no other edit came between.
        if (tr.steps.length === 0) tr.step(new ReplaceStep(pos, pos, Slice.empty));
      }
      const before = tr.steps.length;
      // A chosen file is its batch's one entry, so its transaction has no steps yet.
      if (batch.asCommand && before === 0) placeAsCommand(state, tr, pos, node);
      else place(tr, pos, node);
      if (tr.steps.length === before) continue;
      inserted.push(entry);
      let end = pos;
      tr.mapping.maps[tr.mapping.maps.length - 1]?.forEach((_oldStart, _oldEnd, _newStart, newEnd) => { end = newEnd; });
      const steps = tr.mapping.slice(before);
      // A placeholder at the insertion point follows the image, so the next one lands after it.
      for (const [id, at] of positions) positions.set(id, at === pos ? end : steps.map(at));
    }
    if (removed.length === 0) return;
    const remaining = [...positions].map(([id, pos]) => ({ id, pos }));
    tr.setMeta(imageUploadPluginKey, { type: 'settle', remove: removed, place: remaining } satisfies Action);
    if (inserted.length === 0) tr.setMeta('addToHistory', false);
    view.dispatch(tr);
    clearRejected(view, inserted, removed);
  }

  /** A transaction filter can reject the edit together with its placeholder cleanup. */
  function clearRejected(view: EditorView, inserted: readonly Entry[], removed: readonly string[]): void {
    const rejected = inserted.filter(entry => hasPlaceholder(view, entry));
    if (rejected.length === 0) return;
    // Keep the live positions of other placeholders. The rejected mapping never took effect.
    const action: Action = { type: 'settle', remove: removed, place: [] };
    view.dispatch(view.state.tr.setMeta(imageUploadPluginKey, action).setMeta('addToHistory', false));
    for (const entry of rejected) {
      callHost(options.onUploadError(), 'Image.onUploadError', new Error('The editor rejected the image insertion'), entry.file);
    }
  }

  /** Calls a host callback, reporting an error it throws instead of letting it break the insertion. */
  function callHost<A extends unknown[]>(callback: ((...args: A) => void) | null, context: string, ...args: A): void {
    if (callback === null) return;
    try {
      callback(...args);
    } catch (error) {
      options.reportError(toError(error), context);
    }
  }

  function settle(view: EditorView, batch: Batch, entry: Entry, result: { src: string } | { error: Error }): void {
    if ('src' in result) {
      entry.status = 'stored';
      entry.src = result.src;
    } else {
      entry.status = 'failed';
    }
    // The settled images are placed before the host hears of a failure, so its callback cannot hold them back.
    flush(view, batch);
    if ('error' in result) callHost(options.onUploadError(), 'Image.onUploadError', result.error, entry.file);
  }

  const plugin = new Plugin<DecorationSet>({
    key: imageUploadPluginKey,
    state: {
      init: () => DecorationSet.empty,
      apply(tr: Transaction, decorations: DecorationSet) {
        let next = mapPlaceholders(tr, decorations, options.i18n);
        const action = tr.getMeta(imageUploadPluginKey) as Action | undefined;
        if (action?.type === 'add') {
          next = next.add(tr.doc, action.placeholders.map(({ id, pos }) => placeholder(pos, id, options.i18n)));
        } else if (action?.type === 'settle') {
          const gone = new Set([...action.remove, ...action.place.map(({ id }) => id)]);
          next = next.remove(next.find(undefined, undefined, (spec: { id?: string }) => spec.id !== undefined && gone.has(spec.id)));
          next = next.add(tr.doc, action.place.map(({ id, pos }) => placeholder(pos, id, options.i18n)));
        }
        return next;
      },
    },
    props: {
      decorations: state => imageUploadPluginKey.getState(state),
    },
    view(view) {
      const unsubscribe = options.i18n?.subscribe(() => {
        for (const element of Array.from(view.dom.querySelectorAll<HTMLElement>('.domternal-image-uploading'))) {
          updatePlaceholderLabel(element, options.i18n);
        }
      });
      return { destroy: () => { unsubscribe?.(); } };
    },
  });

  const canStore = (): boolean => options.store() !== null;

  function insert(view: EditorView, files: readonly File[], placement: ImageFilePlacement, alt?: string): boolean {
    const store = options.store();
    const limit = options.maxFiles();
    const acceptable = files.filter(file => options.accepts(file));
    // Every file is read or uploaded at once, so the number of one paste or drop is bounded.
    const accepted = limit > 0 ? acceptable.slice(0, limit) : acceptable;
    if (store === null || accepted.length === 0 || view.isDestroyed) return false;
    // A block image pasted where a node places pasted blocks elsewhere, as Details puts blocks
    // pasted into its summary at the start of its content, goes there.
    const placed = placement.at === 'selection' && !nodeType.isInline ? placeClipboardPaste(view, Fragment.from(nodeType.create())) : undefined;
    const tr = placed ?? view.state.tr;
    let pos: number;
    if (placement.at === 'position') {
      pos = placement.pos;
    } else if (placement.at === 'selection' && !tr.selection.empty) {
      pos = replaceSelection(tr);
    } else {
      pos = tr.selection.from;
    }
    const entries: Entry[] = accepted.map(file => ({
      id: createPlaceholderId(), file, status: 'pending',
      alt: accepted.length === 1 ? alt : undefined,
    }));
    if (tr.docChanged) tr.step(new PendingPasteStep(pos, entries.map(entry => entry.id)));
    tr.setMeta(imageUploadPluginKey, { type: 'add', placeholders: entries.map(({ id }) => ({ id, pos })) } satisfies Action);
    // Placeholders alone are not an edit to undo; a replaced selection is.
    if (!tr.docChanged) tr.setMeta('addToHistory', false);
    view.dispatch(tr);
    const batch: Batch = { entries, next: 0, asCommand: placement.at === 'command', joinsReplace: tr.docChanged };
    const start = options.onUploadStart();
    for (const entry of entries) {
      // The transaction may have been filtered, or the host may have changed the document.
      if (!hasPlaceholder(view, entry)) continue;
      callHost(start, 'Image.onUploadStart', entry.file);
      if (!hasPlaceholder(view, entry)) continue;
      let stored: Promise<unknown>;
      try {
        // A handler that returns the source itself instead of a promise is read as await reads it.
        stored = Promise.resolve(store(entry.file));
      } catch (error) {
        stored = Promise.reject(toError(error));
      }
      stored.then(
        src => {
          if (typeof src === 'string' && options.allowsSource(src)) settle(view, batch, entry, { src });
          else settle(view, batch, entry, { error: new RangeError('The stored image source is not allowed') });
        },
        (error: unknown) => { settle(view, batch, entry, { error: toError(error) }); },
      );
    }
    return true;
  }

  return { plugin, canStore, insert };
}

