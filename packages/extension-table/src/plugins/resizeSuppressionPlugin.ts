/**
 * Suppress column-resize handle during non-resize mouse drags and
 * implement configurable column resize behavior.
 *
 * The columnResizing plugin detects cell borders on every mousemove and
 * shows a blue resize line - confusing when the user is dragging to
 * select cells or text, not to resize a column. This plugin adds a
 * `dm-mouse-drag` CSS class during non-resize drags and blocks
 * columnResizing's mousemove handler from detecting borders.
 *
 * Resize behaviors:
 * - `neighbor`: adjacent column compensates, table width stays constant (Google Docs style)
 * - `independent`: all columns freeze, only dragged column changes, table width grows/shrinks
 * - `redistribute`: original prosemirror-tables behavior, columns redistribute to fill width
 */

import { Plugin } from '@domternal/pm/state';
import { measureColumns, readColWidth, storeColWidths } from '../helpers/resizeWidths.js';
import type { Node as PMNode } from '@domternal/pm/model';
import type { EditorView } from '@domternal/pm/view';
import { columnResizingPluginKey, TableMap, updateColumnsOnResize } from '@domternal/pm/tables';
import { resizeHandleInUnsupportedTable } from '../helpers/guardedTableEditing.js';
import { findTableDom, getContainerWidth } from '../helpers/constrainedColumn.js';
import { resolveSpan } from '../helpers/cellAttributes.js';

export interface ResizeSuppressionOptions {
  resizeBehavior: 'neighbor' | 'independent' | 'redistribute';
  cellMinWidth: number;
  defaultCellMinWidth: number;
  constrainToContainer: boolean;
}

export function createResizeSuppressionPlugin(options: ResizeSuppressionOptions): Plugin {
  const suppression = new WeakMap<EditorView, () => void>();
  const plugin: Plugin = new Plugin({
    appendTransaction(transactions, _, state) {
      const handle = columnResizingPluginKey.getState(state)?.activeHandle ?? -1;
      if (handle < 0) return null;
      const cancel = transactions.some(tr =>
        tr.getMeta('domternal:editable') === false || tr.getMeta('domternal:replaceDocument') === true);
      return cancel ? state.tr.setMeta(columnResizingPluginKey, { setHandle: -1 }) : null;
    },
    view: view => ({
      update() {
        if (!view.editable) suppression.get(view)?.();
        if (!columnResizingPluginKey.getState(view.state)?.dragging) stopResize.get(view)?.();
      },
      destroy() {
        suppression.get(view)?.();
        const stop = stopResize.get(view);
        if (!stop) return;
        // Reconfiguring the same view also destroys its plugin views. Wait
        // for teardown to finish before deciding whether the drag is gone.
        queueMicrotask(() => {
          if (stopResize.get(view) === stop && (view.isDestroyed || !view.state.plugins.includes(plugin))) stop();
        });
      },
    }),
    props: {
      handleDOMEvents: {
        mousedown: (view, event) => {
          suppression.get(view)?.();
          if (event.button !== 0 || !view.editable) return false;
          const resizeState = columnResizingPluginKey.getState(view.state) as
            | { activeHandle: number; dragging: unknown } | undefined;

          // A table that holds an unsupported span is not resized: its table map would be wrong or huge.
          if (resizeHandleInUnsupportedTable(view.state)) return false;
          if (!resizeState || resizeState.activeHandle === -1) {
            const doc = view.dom.ownerDocument;
            const release = (): void => {
              view.dom.classList.remove('dm-mouse-drag');
              doc.removeEventListener('mouseup', release, true);
              doc.removeEventListener('dragend', release, true);
              doc.defaultView?.removeEventListener('blur', release);
              suppression.delete(view);
            };
            suppression.set(view, release);
            view.dom.classList.add('dm-mouse-drag');
            doc.addEventListener('mouseup', release, true);
            doc.addEventListener('dragend', release, true);
            doc.defaultView?.addEventListener('blur', release);
            return false;
          }

          return beginResize(view, event, resizeState.activeHandle, options);
        },
        mousemove: (view, event) => {
          if (event.buttons !== 1) return false;
          // Allow columnResizing to process during active column resize
          const resizeState = columnResizingPluginKey.getState(view.state) as
            | { activeHandle: number; dragging: unknown } | undefined;
          if (resizeState?.dragging) return false;
          // Block columnResizing from detecting borders during drag
          return true;
        },
      },
    },
  });
  return plugin;
}

/** Own the drag in every mode so a deleted table can never reach a stale mouseup listener. */
function beginResize(
  view: EditorView,
  event: MouseEvent,
  activeHandle: number,
  { resizeBehavior, cellMinWidth, defaultCellMinWidth, constrainToContainer }: ResizeSuppressionOptions,
): boolean {
  const state = view.state;
  if (view.isDestroyed || !view.editable || activeHandle < 0 || activeHandle > state.doc.content.size) return true;
  const $cell = state.doc.resolve(activeHandle);
  const table = $cell.node(-1);
  const map = TableMap.get(table);
  const tableStart = $cell.start(-1);
  const nodeAfter = $cell.nodeAfter;
  if (!nodeAfter) return false;
  const draggedCol = map.colCount($cell.pos - tableStart) + resolveSpan(nodeAfter.attrs['colspan']) - 1;
  const neighborCol = draggedCol + 1;

  const frozen = resizeBehavior === 'redistribute'
    ? undefined : measureColumns(view, table, map, tableStart, cellMinWidth, defaultCellMinWidth);
  const last = neighborCol >= map.width;
  if (resizeBehavior !== 'neighbor' || (last && !constrainToContainer)) {
    // A flexible column may not have a stored width. The col spans exactly one
    // grid column even when the handle is on the edge of a merged cell.
    const measured = findTableDom(view, tableStart)?.querySelectorAll('colgroup > col')[draggedCol]?.getBoundingClientRect().width ?? 0;
    const startWidth = frozen?.[draggedCol] ?? readColWidth(table, map, draggedCol, measured > 0 ? measured : defaultCellMinWidth);
    const width = (offset: number): number => Math.max(cellMinWidth, Math.round(startWidth + offset));
    const frozenWidth = frozen?.reduce((sum, w) => sum + w, 0);
    return trackResize(view, event, table, tableStart, startWidth, frozen, (offset, columns, dom) => {
      if (frozenWidth !== undefined) {
        (columns[draggedCol] as HTMLElement).style.width = String(width(offset)) + 'px';
        dom.style.width = String(frozenWidth + width(offset) - startWidth) + 'px';
        return;
      }
      const colgroup = dom.querySelector('colgroup');
      if (colgroup) updateColumnsOnResize(table, colgroup, dom, defaultCellMinWidth, draggedCol, width(offset));
    }, offset => [[draggedCol, width(offset)]]);
  }
  if (last) {
    return handleLastColumnResize(view, event, table, map, tableStart, draggedCol, cellMinWidth, defaultCellMinWidth, frozen);
  }

  const startWidth = frozen?.[draggedCol] ?? readColWidth(table, map, draggedCol, defaultCellMinWidth);
  const neighborStartWidth = frozen?.[neighborCol] ?? readColWidth(table, map, neighborCol, defaultCellMinWidth);
  const clamp = (offset: number): number =>
    Math.max(-(startWidth - cellMinWidth), Math.min(offset, neighborStartWidth - cellMinWidth));

  return trackResize(view, event, table, tableStart, startWidth, frozen, (offset, columns) => {
    const delta = clamp(offset);
    (columns[draggedCol] as HTMLElement).style.width = String(startWidth + delta) + 'px';
    (columns[neighborCol] as HTMLElement).style.width = String(neighborStartWidth - delta) + 'px';
  }, offset => {
    const delta = clamp(offset);
    return [[draggedCol, Math.round(startWidth + delta)], [neighborCol, Math.round(neighborStartWidth - delta)]];
  });
}

// ─── Last-column constrained resize ──────────────────────────────────────────

/**
 * Constrained last-column resize: allows shrinking but caps growing so the
 * table never exceeds the container (.tableWrapper) width.
 */
function handleLastColumnResize(
  view: EditorView,
  event: MouseEvent,
  table: PMNode,
  map: TableMap,
  tableStart: number,
  draggedCol: number,
  cellMinWidth: number,
  defaultCellMinWidth: number,
  frozen: number[] | undefined,
): boolean {
  const startWidth = frozen?.[draggedCol] ?? readColWidth(table, map, draggedCol, defaultCellMinWidth);
  let totalWidth = 0;
  for (let c = 0; c < map.width; c++) {
    totalWidth += frozen?.[c] ?? readColWidth(table, map, c, defaultCellMinWidth);
  }

  // Compute max growth before hitting container edge
  const containerWidth = getContainerWidth(view, tableStart);
  const maxGrow = containerWidth > 0 ? containerWidth - totalWidth : 0;

  const clamp = (offset: number): number => Math.max(-(startWidth - cellMinWidth), Math.min(offset, maxGrow));
  return trackResize(view, event, table, tableStart, startWidth, frozen, (offset, columns, dom) => {
    const delta = clamp(offset);
    (columns[draggedCol] as HTMLElement).style.width = String(startWidth + delta) + 'px';
    dom.style.width = String(totalWidth + delta) + 'px';
  }, offset => {
    return [[draggedCol, Math.round(startWidth + clamp(offset))]];
  });
}

const stopResize = new WeakMap<EditorView, () => void>();

/** Keep a drag bound to the grid that supplied its widths, even when its document position moves. */
function trackResize(
  view: EditorView,
  event: MouseEvent,
  table: PMNode,
  tableStart: number,
  startWidth: number,
  frozen: number[] | undefined,
  preview: (offset: number, columns: HTMLCollection, dom: HTMLTableElement) => void,
  changes: (offset: number) => [number, number][],
): boolean {
  const dom = findTableDom(view, tableStart);
  const columns = dom?.querySelector('colgroup')?.children;
  if (!dom || columns?.length !== TableMap.get(table).width) return false;
  const originalWidth = dom.style.width;
  const originalMinWidth = dom.style.minWidth;
  const widths = Array.from(columns, col => (col as HTMLElement).style.width);
  const win = view.dom.ownerDocument.defaultView ?? window;
  const drag = { startX: event.clientX, startWidth };
  stopResize.get(view)?.();
  view.dispatch(view.state.tr.setMeta(columnResizingPluginKey, { setDragging: drag }));

  event.preventDefault();
  if (view.isDestroyed || columnResizingPluginKey.getState(view.state)?.dragging !== drag) return true;
  if (frozen) {
    frozen.forEach((width, i) => { (columns[i] as HTMLElement).style.width = String(width) + 'px'; });
    dom.style.width = String(frozen.reduce((sum, width) => sum + width, 0)) + 'px';
    dom.style.minWidth = '';
  }
  const stop = (): void => {
    win.removeEventListener('blur', cancel);
    win.removeEventListener('mouseup', handle);
    win.removeEventListener('mousemove', handle);
    stopResize.delete(view);
  };
  const restore = (): void => {
    if (columns.length !== widths.length) return;
    dom.style.width = originalWidth;
    dom.style.minWidth = originalMinWidth;
    widths.forEach((width, i) => { (columns[i] as HTMLElement).style.width = width; });
  };
  const cancel = (): void => { finish(); };
  const handle = (event: MouseEvent): void => { finish(event); };
  const finish = (e?: MouseEvent): void => {
    if (view.isDestroyed) { stop(); return; }
    const state = view.state;
    const plugin = columnResizingPluginKey.getState(state);
    if (plugin?.dragging !== drag) { stop(); return; }
    const cell = plugin.activeHandle < 0 || plugin.activeHandle > state.doc.content.size
      ? null : state.doc.resolve(plugin.activeHandle);
    // A changed table has already redrawn its columns. Never overwrite those
    // widths or reuse indices that may now point into a different grid.
    if (!e || cell?.node(-1) !== table || columns.length !== widths.length || !view.editable) {
      stop();
      if (cell?.node(-1) === table) restore();
      view.dispatch(state.tr.setMeta(columnResizingPluginKey, { setHandle: -1 }));
      return;
    }
    const offset = e.clientX - drag.startX;
    if (e.type === 'mousemove' && e.buttons) {
      preview(offset, columns, dom);
      return;
    }
    stop();
    restore();
    const tr = state.tr;
    if (offset) storeColWidths(tr, table, cell.start(-1), changes(offset), frozen);
    view.dispatch(tr.setMeta(columnResizingPluginKey, { setHandle: -1 }));
    // A transaction filter may reject the edit. End the drag independently.
    // A dispatch can also destroy the view synchronously.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    if (!view.isDestroyed && columnResizingPluginKey.getState(view.state)?.dragging === drag) {
      view.dispatch(view.state.tr.setMeta(columnResizingPluginKey, { setHandle: -1 }));
    }
  };

  stopResize.set(view, () => {
    stop();
    if (!view.isDestroyed && tableStart <= view.state.doc.content.size && view.state.doc.nodeAt(tableStart - 1) === table) restore();
  });
  win.addEventListener('blur', cancel);
  win.addEventListener('mouseup', handle);
  win.addEventListener('mousemove', handle);
  return true;
}
