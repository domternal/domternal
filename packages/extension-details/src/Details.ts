/**
 * Block-level accordion using native <details>/<summary>. Contains exactly
 * one DetailsSummary followed by one DetailsContent. Parses both native
 * <details> and `<div data-type="details">` for compatibility.
 */

import { Node, findParentNode, findChildren, defaultBlockAt, liftCurrentListItem, isInListItemLabel, localizeMessage, localizedLabel, coreMessages } from '@domternal/core';
import type { CommandSpec, ToolbarItem, FloatingMenuItem } from '@domternal/core';
import { Plugin, PluginKey, Selection, TextSelection } from '@domternal/pm/state';
import type { ResolvedPos } from '@domternal/pm/model';
import type { ViewMutationRecord } from '@domternal/pm/view';
import { isNodeVisible } from './helpers/isNodeVisible.js';
import { findClosestVisibleNode } from './helpers/findClosestVisibleNode.js';
import { setGapCursor } from './helpers/setGapCursor.js';
import { unwrapCopiedBody } from './helpers/unwrapCopiedBody.js';
import { DetailsSummary } from './DetailsSummary.js';
import { DetailsContent } from './DetailsContent.js';
import { DetailsPaste } from './DetailsPaste.js';
import { detailsMessages } from './messages.js';

// Monotonic source of unique ids so each toggle button can point aria-controls
// at its own content region.
let detailsContentIdCounter = 0;

declare module '@domternal/core' {
  interface RawCommands {
    setDetails: CommandSpec;
    unsetDetails: CommandSpec;
    toggleDetails: CommandSpec;
    openDetails: CommandSpec;
    closeDetails: CommandSpec;
    setDetailsOpen: CommandSpec<[open: boolean]>;
  }
}

export interface DetailsOptions {
  /**
   * Whether the open/closed state should be persisted in the document.
   * When true, the `open` attribute is saved and restored.
   * @default false
   */
  persist: boolean;

  /**
   * CSS class name applied when the details is open.
   * @default 'is-open'
   */
  openClassName: string;

  /**
   * Custom HTML attributes for the rendered element.
   */
  HTMLAttributes: Record<string, unknown>;
}

const detailsSelectionPluginKey = new PluginKey('detailsSelection');

const graphemes = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  : null;

/** Measure the preceding grapheme in document positions, even across a mark boundary. */
function summaryBackspaceSize($anchor: ResolvedPos): number {
  const before = $anchor.nodeBefore;
  if (!before) return 0;
  if (!before.isText) return before.nodeSize;

  // An inline atom separates text runs. Its display label need not match its node size.
  let start = $anchor.parentOffset - before.nodeSize;
  for (let i = $anchor.indexAfter() - 2; i >= 0; i--) {
    const node = $anchor.parent.child(i);
    if (!node.isText) break;
    start -= node.nodeSize;
  }
  const text = $anchor.parent.textBetween(start, $anchor.parentOffset);
  const last = graphemes?.segment(text).containing(text.length - 1);
  // Older runtimes can still remove a full code point without splitting a surrogate pair.
  return last?.segment.length ?? Array.from(text).at(-1)?.length ?? 0;
}

export const Details = Node.create<DetailsOptions>({
  name: 'details',
  group: 'block',
  content: 'detailsSummary detailsContent',
  defining: true,
  isolating: true,
  allowGapCursor: false,

  addOptions() {
    return {
      persist: false,
      openClassName: 'is-open',
      HTMLAttributes: {},
    };
  },

  addAttributes() {
    if (!this.options.persist) {
      return {};
    }

    return {
      open: {
        default: false,
        parseHTML: (element: HTMLElement) => element.hasAttribute('open'),
        renderHTML: (attrs: Record<string, unknown>) => {
          if (!attrs['open']) {
            return {};
          }
          return { open: '' };
        },
      },
    };
  },

  parseHTML() {
    return [
      { tag: 'details' },
      { tag: 'div[data-type="details"]' },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return ['details', { ...this.options.HTMLAttributes, ...HTMLAttributes }, 0];
  },

  addNodeView() {
    const options = this.options;
    const editor = this.editor;
    const nodeType = this.nodeType;

    return (node, _view, getPos) => {
      const dom = document.createElement('div');
      dom.setAttribute('data-type', 'details');

      for (const [key, value] of Object.entries(options.HTMLAttributes)) {
        if (value !== null && value !== undefined) {
          dom.setAttribute(key, typeof value === 'string' ? value : JSON.stringify(value));
        }
      }

      const contentId = `dm-details-content-${String((detailsContentIdCounter += 1))}`;

      const toggle = document.createElement('button');
      toggle.type = 'button';
      const refreshLabel = (): void => {
        const revision = editor?.i18n?.getSnapshot().revision;
        const copy = localizeMessage(editor?.i18n, detailsMessages.toggle);
        if (revision !== editor?.i18n?.getSnapshot().revision) { refreshLabel(); return; }
        toggle.setAttribute('aria-label', copy.text);
        toggle.lang = copy.language;
      };
      refreshLabel();
      const unsubscribeI18n = editor?.i18n?.subscribe(refreshLabel);
      toggle.setAttribute('aria-expanded', String(Boolean(node.attrs['open'])));
      toggle.setAttribute('aria-controls', contentId);
      toggle.addEventListener('mousedown', (e) => { e.preventDefault(); });
      dom.append(toggle);

      const content = document.createElement('div');
      content.id = contentId;
      dom.append(content);

      const toggleDetailsContent = (setToValue?: boolean): void => {
        const isOpen = dom.classList.contains(options.openClassName);
        if (setToValue !== undefined && setToValue === isOpen) return;

        dom.classList.toggle(options.openClassName, setToValue);
        toggle.setAttribute('aria-expanded', String(dom.classList.contains(options.openClassName)));
        content
          .querySelector(':scope > div[data-details-content]')
          ?.dispatchEvent(new Event('toggleDetailsContent'));
      };

      if (node.attrs['open']) {
        setTimeout(() => { toggleDetailsContent(); });
      }

      toggle.addEventListener('click', () => {
        toggleDetailsContent();

        // Read-only keeps the visual toggle (open a section to read it) but
        // must not persist the open attribute, which is a document edit.
        if (editor && !editor.view.editable) return;

        if (!options.persist) {
          if (editor) {
            editor.commands['focus']?.();
          }
          return;
        }

        if (editor && typeof getPos === 'function') {
          const pos = getPos();
          if (pos === undefined) return;

          const { state, view } = editor;
          const { from, to } = state.selection;
          const currentNode = state.doc.nodeAt(pos);

          if (currentNode?.type !== nodeType) return;

          const tr = state.tr.setNodeMarkup(pos, undefined, {
            ...currentNode.attrs,
            open: !currentNode.attrs['open'],
          });
          tr.setSelection(TextSelection.create(tr.doc, from, to));
          view.dispatch(tr);
          editor.commands['focus']?.();
        }
      });

      return {
        dom,
        contentDOM: content,
        destroy() { unsubscribeI18n?.(); },
        ignoreMutation(mutation: ViewMutationRecord) {
          if (mutation.type === 'selection') {
            return false;
          }
          // Ignore our own chrome (toggle button, class / aria toggles); a
          // DOMObserver flush reconciling them would redraw the node view and
          // discard the DOM-only open state after a pointer click.
          return !content.contains(mutation.target) || content === mutation.target;
        },
        update: (updatedNode) => {
          if (updatedNode.type !== nodeType) {
            return false;
          }
          if (updatedNode.attrs['open'] !== undefined) {
            toggleDetailsContent(updatedNode.attrs['open'] as boolean);
          }
          return true;
        },
      };
    };
  },

  addToolbarItems(): ToolbarItem[] {
    const i18n = this.editor?.i18n;
    const group = localizeMessage(i18n, coreMessages.groupInsert);
    return [
      {
        type: 'button',
        name: 'details',
        command: 'toggleDetails',
        isActive: 'details',
        icon: 'caretCircleRight',
        ...localizedLabel(i18n, detailsMessages.toolbar),
        group: 'insert',
        groupLabel: group.text, groupLabelLanguage: group.language,
        priority: 100,
      },
    ];
  },

  addFloatingMenuItems(): FloatingMenuItem[] {
    const i18n = this.editor?.i18n;
    const group = localizeMessage(i18n, coreMessages.groupAdvanced);
    const description = localizeMessage(i18n, detailsMessages.description);
    return [
      {
        name: 'details',
        ...localizedLabel(i18n, detailsMessages.insert),
        description: description.text, descriptionLanguage: description.language,
        icon: 'caretCircleRight',
        group: 'Advanced',
        groupLabel: group.text, groupLabelLanguage: group.language,
        priority: 100,
        keywords: [...(i18n?.getSearchAliases(detailsMessages.insert) ?? detailsMessages.insert.technicalAliases ?? [])],
        command: 'toggleDetails',
      },
    ];
  },

  addExtensions() {
    // Blocks pasted into the summary go into the content, as Enter in the summary does.
    return [DetailsSummary, DetailsContent, DetailsPaste.configure({ persist: this.options.persist, openClassName: this.options.openClassName })];
  },

  addCommands() {
    return {
      setDetails:
        () =>
        ({ state, tr, dispatch }) => {
          const { schema } = state;
          const { $from, $to } = tr.selection;
          const range = $from.blockRange($to);

          if (!range) return false;

          const detailsType = schema.nodes['details'];
          const summaryType = schema.nodes['detailsSummary'];
          const contentType = schema.nodes['detailsContent'];
          if (!detailsType || !summaryType || !contentType) return false;

          // Check if already inside a details node
          for (let d = $from.depth; d > 0; d--) {
            if ($from.node(d).type === detailsType) return false;
          }

          if (!dispatch) return true;

          // Collect selected blocks
          const selectedContent = [];
          for (let i = range.startIndex; i < range.endIndex; i++) {
            selectedContent.push(range.parent.child(i));
          }
          if (selectedContent.length === 0) return false;

          const summary = summaryType.create(null);
          const content = contentType.create(null, selectedContent);
          const details = detailsType.create(null, [summary, content]);

          tr.replaceWith(range.start, range.end, details);
          // Place cursor in the summary (range.start + 1 = inside details, + 1 = inside summary)
          tr.setSelection(TextSelection.create(tr.doc, range.start + 2));
          dispatch(tr.scrollIntoView());
          return true;
        },

      unsetDetails:
        () =>
        ({ state, tr, dispatch }) => {
          const { schema } = state;
          const detailsType = schema.nodes['details'];
          if (!detailsType) return false;

          const details = findParentNode(
            (node) => node.type === detailsType,
          )(tr.selection);

          if (!details) return false;
          if (!dispatch) return true;

          const summaries = findChildren(
            details.node,
            (node) => node.type === schema.nodes['detailsSummary'],
          );
          const contents = findChildren(
            details.node,
            (node) => node.type === schema.nodes['detailsContent'],
          );

          if (!summaries.length || !contents.length) return false;

          const detailsSummary = summaries[0];
          const detailsContent = contents[0];
          if (!detailsSummary || !detailsContent) return false;
          const from = details.pos;
          const $from = tr.doc.resolve(from);
          const to = from + details.node.nodeSize;

          // Convert summary content to a paragraph (or default block type)
          const defaultType = $from.parent.type.contentMatch.defaultType;
          const blocks = [];

          if (defaultType && detailsSummary.node.content.size > 0) {
            blocks.push(defaultType.create(null, detailsSummary.node.content));
          }

          // Extract all content blocks
          detailsContent.node.forEach((child) => blocks.push(child));

          tr.replaceWith(from, to, blocks);
          tr.setSelection(TextSelection.create(tr.doc, from + 1));
          dispatch(tr.scrollIntoView());
          return true;
        },

      toggleDetails:
        () =>
        ({ state, tr, dispatch }) => {
          const { schema } = state;
          const detailsType = schema.nodes['details'];
          const summaryType = schema.nodes['detailsSummary'];
          const contentType = schema.nodes['detailsContent'];
          if (!detailsType || !summaryType || !contentType) return false;

          /** Wrap blocks in $from.blockRange($to) with a details node. Returns start pos or -1. */
          const wrapInDetails = (
            t: typeof tr,
            $from: ReturnType<typeof tr.doc.resolve>,
            $to: ReturnType<typeof tr.doc.resolve>,
          ): number => {
            const range = $from.blockRange($to);
            if (!range) return -1;
            for (let d = $from.depth; d > 0; d--) {
              if ($from.node(d).type === detailsType) return -1;
            }
            const blocks = [];
            for (let i = range.startIndex; i < range.endIndex; i++) {
              blocks.push(range.parent.child(i));
            }
            if (blocks.length === 0) return -1;
            const summary = summaryType.create(null);
            const content = contentType.create(null, blocks);
            t.replaceWith(range.start, range.end, detailsType.create(null, [summary, content]));
            return range.start;
          };

          /** Unwrap a details node found by findParentNode. Returns start pos or -1. */
          const unwrapDetails = (
            t: typeof tr,
            details: { pos: number; node: typeof tr.doc },
          ): number => {
            const sums = findChildren(details.node, (n) => n.type === summaryType);
            const conts = findChildren(details.node, (n) => n.type === contentType);
            if (!sums.length || !conts.length) return -1;
            const detailsSummary = sums[0];
            const detailsContent = conts[0];
            if (!detailsSummary || !detailsContent) return -1;
            const from = details.pos;
            const $f = t.doc.resolve(from);
            const to = from + details.node.nodeSize;
            const defaultType = $f.parent.type.contentMatch.defaultType;
            const result = [];
            if (defaultType && detailsSummary.node.content.size > 0) {
              result.push(defaultType.create(null, detailsSummary.node.content));
            }
            detailsContent.node.forEach((child) => result.push(child));
            t.replaceWith(from, to, result);
            return from;
          };

          const { ranges } = tr.selection;

          // ── Single range (normal TextSelection) ──
          if (ranges.length <= 1) {
            const { $from } = tr.selection;
            for (let d = $from.depth; d > 0; d--) {
              if ($from.node(d).type === detailsType) {
                if (!dispatch) return true;
                const details = findParentNode((n) => n.type === detailsType)(tr.selection);
                if (!details) return false;
                const pos = unwrapDetails(tr, details);
                if (pos < 0) return false;
                tr.setSelection(TextSelection.create(tr.doc, pos + 1));
                dispatch(tr.scrollIntoView());
                return true;
              }
            }
            // Notion-style PROACTIVE lift: when the cursor sits in the
            // LABEL paragraph of a list/task item, `wrapInDetails`'s
            // raw `tr.replaceWith` lets PM auto-fit details *inside*
            // the list item (producing an empty label + nested details
            // - schema-valid but visually wrong). Lift the item out
            // first so the wrap happens at top level.
            //
            // The lift itself only runs during dispatch (it mutates tr);
            // dry-run (`!dispatch`) follows the ProseMirror command
            // convention and reports `true` based on cursor position alone.
            // If a consumer needs strict can-it-actually-succeed semantics,
            // they should probe with the full chain.
            const cursorInListItemLabel =
              tr.selection.empty && isInListItemLabel(tr.selection.$from);

            if (!dispatch) return true;
            if (cursorInListItemLabel) {
              const liftOk = liftCurrentListItem(state, tr);
              if (!liftOk) return false;
            }
            const pos = wrapInDetails(tr, tr.selection.$from, tr.selection.$to);
            if (pos < 0) return false;
            // pos + 1 = inside details, + 1 = inside summary
            tr.setSelection(TextSelection.create(tr.doc, pos + 2));
            dispatch(tr.scrollIntoView());
            return true;
          }

          // ── Multi range (CellSelection) ──
          // CellSelection range.$from is at the cell content start (before children),
          // NOT inside a details node. Check the cell's first child instead.
          const cellHasDetails = (doc: typeof state.doc, from: number): boolean => {
            const $f = doc.resolve(from);
            const cell = $f.parent;
            return cell.childCount === 1 && cell.firstChild?.type === detailsType;
          };

          // Snapshot positions and sort descending to process bottom-first
          const cells = ranges
            .map((r) => ({ from: r.$from.pos, to: r.$to.pos }))
            .sort((a, b) => b.from - a.from);

          // Coordinates already include any earlier commands in this chain.
          const allInDetails = cells.every((c) => cellHasDetails(tr.doc, c.from));
          const firstStep = tr.steps.length;

          if (!dispatch) return true;

          for (const cell of cells) {
            const mapping = tr.mapping.slice(firstStep);
            const from = mapping.map(cell.from);
            const to = mapping.map(cell.to);

            if (allInDetails) {
              // The details node is the first (only) child of the cell, right at `from`
              const detailsNode = tr.doc.nodeAt(from);
              if (detailsNode?.type === detailsType) {
                unwrapDetails(tr, { pos: from, node: detailsNode });
              }
            } else {
              if (cellHasDetails(tr.doc, from)) continue;
              const $f = tr.doc.resolve(from);
              const $to2 = tr.doc.resolve(to);
              wrapInDetails(tr, $f, $to2);
            }
          }

          dispatch(tr.scrollIntoView());
          return true;
        },

      openDetails: () => ({ commands }) => commands.setDetailsOpen(true),
      closeDetails: () => ({ commands }) => commands.setDetailsOpen(false),

      setDetailsOpen:
        (open: boolean) =>
        ({ state, tr, dispatch }) => {
          if (!this.options.persist) return false;

          const detailsType = state.schema.nodes['details'];
          if (!detailsType) return false;

          const details = findParentNode(
            (node) => node.type === detailsType,
          )(tr.selection);

          if (!details) return false;
          if (!!details.node.attrs['open'] === open) return false;

          if (dispatch) {
            tr.setNodeMarkup(details.pos, undefined, {
              ...details.node.attrs,
              open,
            });
            dispatch(tr);
          }
          return true;
        },
    };
  },

  addKeyboardShortcuts() {
    return {
      Backspace: () => {
        const editor = this.editor;
        if (!editor) return false;

        const { schema, selection } = editor.state;
        const { empty, $anchor } = selection;
        const summaryType = schema.nodes['detailsSummary'];

        if (!empty || !summaryType || $anchor.parent.type !== summaryType) {
          return false;
        }

        // Safari can remove the entire summary. Delete one grapheme or inline node.
        if ($anchor.parentOffset !== 0) {
          const size = summaryBackspaceSize($anchor);
          if (size === 0) return false;
          const { tr } = editor.state;
          tr.delete($anchor.pos - size, $anchor.pos);
          editor.view.dispatch(tr);
          return true;
        }

        // At start of summary - unset details
        return editor.commands['unsetDetails']?.() ?? false;
      },

      Enter: () => {
        const editor = this.editor;
        if (!editor) return false;

        const { state, view } = editor;
        const { schema, selection } = state;
        const { $head } = selection;
        const summaryType = schema.nodes['detailsSummary'];

        if (!summaryType || $head.parent.type !== summaryType) {
          return false;
        }

        const isVisible = isNodeVisible($head.after() + 1, editor);

        // If content is hidden, open it first, then fall through to visible logic
        if (!isVisible) {
          const detailsPos = $head.before(-1);
          const detailsDom = view.nodeDOM(detailsPos);

          if (detailsDom instanceof HTMLElement) {
            detailsDom.classList.add(this.options.openClassName);
            const contentEl = detailsDom.querySelector('[data-details-content]');
            if (contentEl) {
              contentEl.dispatchEvent(new Event('toggleDetailsContent'));
            }
          }

          if (this.options.persist) {
            const detailsNode = state.doc.nodeAt(detailsPos);
            if (detailsNode) {
              const { tr } = state;
              tr.setNodeMarkup(detailsPos, undefined, {
                ...detailsNode.attrs,
                open: true,
              });
              const contentStartPos = $head.after() + 1;
              tr.setSelection(Selection.near(tr.doc.resolve(contentStartPos), 1));
              tr.scrollIntoView();
              view.dispatch(tr);
              return true;
            }
          }
        }

        // Content is (now) visible - create new block at start of detailsContent
        const above = state.doc.nodeAt($head.after());

        if (!above) return false;

        const type = defaultBlockAt(above.contentMatchAt(0));

        if (!type || !above.canReplaceWith(0, 0, type)) {
          return false;
        }

        const node = type.createAndFill();
        if (!node) return false;

        const pos = $head.after() + 1;
        const tr = state.tr.replaceWith(pos, pos, node);
        const $pos = tr.doc.resolve(pos);
        const newSelection = Selection.near($pos, 1);

        tr.setSelection(newSelection);
        tr.setMeta('detailsEnterOpen', true);
        tr.scrollIntoView();
        view.dispatch(tr);

        return true;
      },

      ArrowRight: () => {
        const editor = this.editor;
        if (!editor) return false;
        return setGapCursor(editor, 'right');
      },

      ArrowDown: () => {
        const editor = this.editor;
        if (!editor) return false;
        return setGapCursor(editor, 'down');
      },
    };
  },

  addProseMirrorPlugins() {
    const editor = this.editor;
    const nodeType = this.nodeType;

    return [
      // Blocks copied from inside a details body paste as blocks, not in a collapsed details
      // with an empty summary that the paste rebuilt from the copy's context.
      new Plugin({
        props: {
          transformPasted: (slice, view) => {
            const summary = view.state.schema.nodes['detailsSummary'];
            return nodeType && summary ? unwrapCopiedBody(slice, nodeType, summary) : slice;
          },
        },
      }),
      // Prevent text selections within hidden content
      new Plugin({
        key: detailsSelectionPluginKey,
        appendTransaction: (transactions, oldState, newState) => {
          if (!editor) return;

          const isComposing = editor.view.composing;
          if (isComposing) return;

          const selectionSet = transactions.some((t) => t.selectionSet);
          if (!selectionSet || !oldState.selection.empty || !newState.selection.empty) {
            return;
          }

          // Skip when Enter handler intentionally placed cursor into just-opened content
          if (transactions.some((t) => t.getMeta('detailsEnterOpen'))) {
            return;
          }

          if (!nodeType) return;

          // Check if cursor is inside a details node
          const { $from } = newState.selection;
          let inDetails = false;
          for (let d = $from.depth; d > 0; d--) {
            if ($from.node(d).type === nodeType) {
              inDetails = true;
              break;
            }
          }
          if (!inDetails) return;

          const visible = isNodeVisible($from.pos, editor);
          if (visible) return;

          const details = findClosestVisibleNode(
            $from,
            (node) => node.type === nodeType,
            editor,
          );

          if (!details) return;

          const detailsSummaries = findChildren(
            details.node,
            (node) => node.type === newState.schema.nodes['detailsSummary'],
          );

          if (!detailsSummaries.length) return;

          const detailsSummary = detailsSummaries[0];
          if (!detailsSummary) return;

          const selectionDirection =
            oldState.selection.from < newState.selection.from ? 'forward' : 'backward';
          const correctedPosition =
            selectionDirection === 'forward'
              ? details.start + detailsSummary.pos
              : details.pos + detailsSummary.pos + detailsSummary.node.nodeSize;
          const correctedSelection = TextSelection.create(newState.doc, correctedPosition);

          return newState.tr.setSelection(correctedSelection);
        },
      }),
    ];
  },
});
