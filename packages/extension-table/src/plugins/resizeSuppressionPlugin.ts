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
import type { Transaction } from '@domternal/pm/state';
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
        if (!columnResizingPluginKey.getState(view.state)?.dragging) stopResize.get(view)?.();
      },
      destroy() {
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
          if (event.button !== 0 || !view.editable) return false;
          const resizeState = columnResizingPluginKey.getState(view.state) as
            | { activeHandle: number; dragging: unknown } | undefined;

          // A table that holds an unsupported span is not resized: its table map would be wrong or huge.
          if (resizeHandleInUnsupportedTable(view.state)) return false;
          if (!resizeState || resizeState.activeHandle === -1) {
            // Non-resize drag - suppress columnResizing border detection
            view.dom.classList.add('dm-mouse-drag');
            document.addEventListener('mouseup', () => {
              view.dom.classList.remove('dm-mouse-drag');
            }, { once: true });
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
  if (resizeBehavior !== 'redistribute') {
    freezeColumnWidths(view, activeHandle, cellMinWidth, defaultCellMinWidth);
  }

  // Read the mapped handle after freezing widths.
  const state = view.state;
  const resizeState = columnResizingPluginKey.getState(state) as
    | { activeHandle: number; dragging: unknown } | undefined;
  const handle = resizeState?.activeHandle ?? -1;
  if (view.isDestroyed || !view.editable || handle < 0 || handle > state.doc.content.size) return true;

  const $cell = state.doc.resolve(handle);
  const table = $cell.node(-1);
  const map = TableMap.get(table);
  const tableStart = $cell.start(-1);
  const nodeAfter = $cell.nodeAfter;
  if (!nodeAfter) return false;
  const draggedCol = map.colCount($cell.pos - tableStart) + resolveSpan(nodeAfter.attrs['colspan']) - 1;
  const neighborCol = draggedCol + 1;

  const last = neighborCol >= map.width;
  if (resizeBehavior !== 'neighbor' || (last && !constrainToContainer)) {
    // A flexible column may not have a stored width. The col spans exactly one
    // grid column even when the handle is on the edge of a merged cell.
    const measured = findTableDom(view, tableStart)?.querySelectorAll('colgroup > col')[draggedCol]?.getBoundingClientRect().width ?? 0;
    const startWidth = readColWidth(table, map, draggedCol, measured > 0 ? measured : defaultCellMinWidth);
    const width = (offset: number): number => Math.max(cellMinWidth, Math.round(startWidth + offset));
    return trackResize(view, event, table, tableStart, startWidth, (offset, _columns, dom) => {
      const colgroup = dom.querySelector('colgroup');
      if (colgroup) updateColumnsOnResize(table, colgroup, dom, defaultCellMinWidth, draggedCol, width(offset));
    }, (offset, tr, start) => {
      storeColWidth(tr, map, start, draggedCol, width(offset));
    });
  }
  if (last) {
    return handleLastColumnResize(view, event, table, map, tableStart, draggedCol, cellMinWidth, defaultCellMinWidth);
  }

  const startWidth = readColWidth(table, map, draggedCol, defaultCellMinWidth);
  const neighborStartWidth = readColWidth(table, map, neighborCol, defaultCellMinWidth);
  const clamp = (offset: number): number =>
    Math.max(-(startWidth - cellMinWidth), Math.min(offset, neighborStartWidth - cellMinWidth));

  return trackResize(view, event, table, tableStart, startWidth, (offset, columns) => {
    const delta = clamp(offset);
    (columns[draggedCol] as HTMLElement).style.width = String(startWidth + delta) + 'px';
    (columns[neighborCol] as HTMLElement).style.width = String(neighborStartWidth - delta) + 'px';
  }, (offset, tr, start) => {
    const delta = clamp(offset);
    storeColWidth(tr, map, start, draggedCol, Math.round(startWidth + delta));
    storeColWidth(tr, map, start, neighborCol, Math.round(neighborStartWidth - delta));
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
): boolean {
  const startWidth = readColWidth(table, map, draggedCol, defaultCellMinWidth);
  // Compute total width from frozen attrs
  let totalWidth = 0;
  for (let c = 0; c < map.width; c++) {
    totalWidth += readColWidth(table, map, c, defaultCellMinWidth);
  }

  // Compute max growth before hitting container edge
  const containerWidth = getContainerWidth(view, tableStart);
  const maxGrow = containerWidth > 0 ? containerWidth - totalWidth : 0;

  const clamp = (offset: number): number => Math.max(-(startWidth - cellMinWidth), Math.min(offset, maxGrow));
  return trackResize(view, event, table, tableStart, startWidth, (offset, columns, dom) => {
    const delta = clamp(offset);
    (columns[draggedCol] as HTMLElement).style.width = String(startWidth + delta) + 'px';
    dom.style.width = String(totalWidth + delta) + 'px';
  }, (offset, tr, start) => {
    storeColWidth(tr, map, start, draggedCol, Math.round(startWidth + clamp(offset)));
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
  preview: (offset: number, columns: HTMLCollection, dom: HTMLTableElement) => void,
  commit: (offset: number, tr: Transaction, start: number) => void,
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
    const tr = state.tr;
    commit(offset, tr, cell.start(-1));
    view.dispatch(tr.setMeta(columnResizingPluginKey, { setHandle: -1 }));
  };

  stopResize.set(view, () => {
    stop();
    if (!view.isDestroyed && tableStart <= view.state.doc.content.size && view.state.doc.nodeAt(tableStart - 1) === table) restore();
  });
  win.addEventListener('blur', cancel);
  win.addEventListener('mouseup', handle);
  win.addEventListener('mousemove', handle);
  event.preventDefault();
  return true;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Read the effective column width from the first-row cell at the given column index. */
function readColWidth(table: PMNode, map: TableMap, col: number, fallback: number): number {
  const offset = map.map[col] ?? 0;
  const cell = table.nodeAt(offset);
  if (!cell) return fallback;
  const idx = col - map.colCount(offset);
  const colwidth = cell.attrs['colwidth'] as number[] | null;
  const width = colwidth?.[idx] ?? 0;
  return width > 0 ? width : fallback;
}

/**
 * Store a single column's width across all rows in a transaction.
 * Same pattern as prosemirror-tables' updateColumnWidth.
 */
function storeColWidth(
  tr: Transaction,
  map: TableMap,
  tableStart: number,
  col: number,
  width: number,
): void {
  for (let row = 0; row < map.height; row++) {
    const mapIndex = row * map.width + col;
    // Skip if same cell as row above (rowspan)
    if (row > 0 && map.map[mapIndex] === map.map[mapIndex - map.width]) continue;

    const pos = map.map[mapIndex];
    if (pos === undefined) continue;
    // Both columns can share a merged cell. Read the first width change from
    // this transaction before writing the second. Attribute edits keep positions stable.
    const cellNode = tr.doc.nodeAt(tableStart + pos);
    if (!cellNode) continue;

    const attrs = cellNode.attrs;
    const colspan = resolveSpan(attrs['colspan']);
    const index = colspan === 1 ? 0 : col - map.colCount(pos);
    const colwidth = attrs['colwidth'] as number[] | null;

    if (colwidth?.[index] === width) continue;

    const newColwidth = colwidth ? colwidth.slice() : new Array(colspan).fill(0) as number[];
    newColwidth[index] = width;
    tr.setNodeMarkup(tableStart + pos, null, { ...attrs, colwidth: newColwidth });
  }
}

// ─── Freeze all columns ──────────────────────────────────────────────────────

/**
 * Measure all column widths from the DOM and store them as colwidth attributes
 * on every cell. Converts the table from CSS-distributed widths to fixed pixel
 * widths so columns don't redistribute during resize.
 */
function freezeColumnWidths(view: EditorView, handlePos: number, cellMinWidth: number, defaultCellMinWidth: number): void {
  const state = view.state;
  const $cell = state.doc.resolve(handlePos);

  // Find the table node
  let tableDepth = -1;
  for (let d = $cell.depth; d > 0; d--) {
    if ($cell.node(d).type.name === 'table') {
      tableDepth = d;
      break;
    }
  }
  if (tableDepth === -1) return;

  const table = $cell.node(tableDepth);
  const tableStart = $cell.start(tableDepth);
  const map = TableMap.get(table);
  const firstRow = table.firstChild;
  if (!firstRow) return;

  // Check which columns need width measurement (don't have explicit colwidth)
  const colNeedsWidth: boolean[] = [];
  let anyNeedsWidth = false;

  for (let col = 0; col < map.width; col++) {
    const cellOffset = map.map[col] ?? 0;
    const cellNode = table.nodeAt(cellOffset);
    if (!cellNode) {
      colNeedsWidth.push(true);
      anyNeedsWidth = true;
      continue;
    }
    const colWithinCell = col - map.colCount(cellOffset);
    const colwidth = cellNode.attrs['colwidth'] as number[] | null;
    if (colwidth?.[colWithinCell]) {
      colNeedsWidth.push(false);
    } else {
      colNeedsWidth.push(true);
      anyNeedsWidth = true;
    }
  }

  if (!anyNeedsWidth) return;

  // Measure column widths from DOM (same approach as prosemirror-tables' currentColWidth)
  const measuredWidths: number[] = new Array(map.width) as number[];

  for (let col = 0; col < map.width; col++) {
    const cellOffset = map.map[col] ?? 0;
    const cellNode = table.nodeAt(cellOffset);
    if (!cellNode) {
      measuredWidths[col] = defaultCellMinWidth;
      continue;
    }
    const colspan = resolveSpan(cellNode.attrs['colspan']);
    const colwidth = cellNode.attrs['colwidth'] as number[] | null;
    const colWithinCell = col - map.colCount(cellOffset);

    if (!colNeedsWidth[col]) {
      measuredWidths[col] = colwidth?.[colWithinCell] ?? defaultCellMinWidth;
      continue;
    }

    // Measure from DOM
    try {
      const dom = view.domAtPos(tableStart + cellOffset);
      const cellDom = dom.node.childNodes[dom.offset] as HTMLElement | undefined;
      if (cellDom) {
        let domWidth = cellDom.offsetWidth;
        let parts = colspan;
        if (colwidth) {
          for (let j = 0; j < colspan; j++) {
            const cw = colwidth[j];
            if (cw) {
              domWidth -= cw;
              parts--;
            }
          }
        }
        measuredWidths[col] = Math.max(cellMinWidth, Math.round(domWidth / parts));
      } else {
        measuredWidths[col] = defaultCellMinWidth;
      }
    } catch {
      measuredWidths[col] = defaultCellMinWidth;
    }
  }

  // Prevent table growth from sub-pixel border rounding in border-collapse.
  // Each cell.offsetWidth rounds independently, so their sum can exceed
  // the table's content area by 1-2px. Additionally, border-collapse adds
  // the outer collapsed border (~1px) on top of the content width, so
  // frozen colwidths must sum to content_area, not border-box width.
  // We subtract 1 from floor(BCR) to account for the collapsed border.
  try {
    const tableDom = findTableDom(view, tableStart);
    if (tableDom) {
      const actualWidth = Math.floor(tableDom.getBoundingClientRect().width) - 1;
      if (actualWidth > 0) {
        let measuredTotal = 0;
        for (let col = 0; col < map.width; col++) measuredTotal += (measuredWidths[col] ?? 0);
        const diff = measuredTotal - actualWidth;
        if (diff > 0) {
          for (let col = map.width - 1; col >= 0; col--) {
            if (colNeedsWidth[col]) {
              measuredWidths[col] = Math.max(cellMinWidth, (measuredWidths[col] ?? 0) - diff);
              break;
            }
          }
        }
      }
    }
  } catch { /* DOM lookup failed - continue with unadjusted widths */ }

  // Accumulate colwidth arrays per cell (handles colspan cells visited multiple times)
  const cellColwidths = new Map<number, number[]>();

  for (let col = 0; col < map.width; col++) {
    if (!colNeedsWidth[col]) continue;

    const width = measuredWidths[col] ?? 0;

    for (let row = 0; row < map.height; row++) {
      const mapIndex = row * map.width + col;
      // Skip if same cell as row above (rowspan)
      if (row > 0 && map.map[mapIndex] === map.map[mapIndex - map.width]) continue;

      const pos = map.map[mapIndex] ?? 0;
      const cellNode = table.nodeAt(pos);
      if (!cellNode) continue;

      const attrs = cellNode.attrs;
      const colspan = resolveSpan(attrs['colspan']);
      const index = colspan === 1 ? 0 : col - map.colCount(pos);

      if (!cellColwidths.has(pos)) {
        const existing = attrs['colwidth'] as number[] | null;
        cellColwidths.set(pos, existing ? existing.slice() : new Array(colspan).fill(0) as number[]);
      }
      const arr = cellColwidths.get(pos);
      if (arr) arr[index] = width;
    }
  }

  // Apply accumulated changes in a single transaction
  const tr = state.tr;

  for (const [pos, colwidth] of cellColwidths) {
    const cellNode = table.nodeAt(pos);
    if (!cellNode) continue;
    tr.setNodeMarkup(tableStart + pos, null, {
      ...cellNode.attrs,
      colwidth,
    });
  }

  if (tr.docChanged) {
    view.dispatch(tr);
  }
}
