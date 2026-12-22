import type { Node as PMNode } from '@domternal/pm/model';
import type { Transaction } from '@domternal/pm/state';
import type { EditorView } from '@domternal/pm/view';
import { TableMap } from '@domternal/pm/tables';
import { findTableDom } from './constrainedColumn.js';
import { resolveSpan } from './cellAttributes.js';

/** Read the effective column width from the first-row cell at the given column index. */
export function readColWidth(table: PMNode, map: TableMap, col: number, fallback: number): number {
  const offset = map.map[col] ?? 0;
  const cell = table.nodeAt(offset);
  if (!cell) return fallback;
  const idx = col - map.colCount(offset);
  const colwidth = cell.attrs['colwidth'] as number[] | null;
  const width = colwidth?.[idx] ?? 0;
  return width > 0 ? width : fallback;
}

/** Measure flexible widths once. The preview must not modify the document or its history. */
export function measureColumns(
  view: EditorView,
  table: PMNode,
  map: TableMap,
  tableStart: number,
  cellMinWidth: number,
  defaultCellMinWidth: number,
): number[] | undefined {
  const colNeedsWidth = Array.from({ length: map.width }, (_, col) => !readColWidth(table, map, col, 0));
  if (!colNeedsWidth.includes(true)) return;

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

  return measuredWidths;
}

/** Collect column updates by cell so each merged cell needs at most one step. */
export function storeColWidths(
  tr: Transaction,
  table: PMNode,
  start: number,
  changed: [number, number][],
  measured?: number[],
): void {
  const map = TableMap.get(table);
  if (changed.every(([col, width]) => width === readColWidth(table, map, col, measured?.[col] ?? 0))) return;
  const widths = new Map(changed);
  measured?.forEach((width, col) => {
    if (!widths.has(col) && !readColWidth(table, map, col, 0)) widths.set(col, width);
  });

  const edits = new Map<number, number[]>();
  for (const [col, width] of widths) {
    for (let row = 0; row < map.height; row++) {
      const index = row * map.width + col;
      const pos = map.map[index];
      if (pos === undefined || (row && pos === map.map[index - map.width])) continue;
      const cell = table.nodeAt(pos);
      if (!cell) continue;
      const span = resolveSpan(cell.attrs['colspan']);
      const slot = span === 1 ? 0 : col - map.colCount(pos);
      const old = cell.attrs['colwidth'] as number[] | null;
      if (old?.[slot] === width) continue;
      const next = edits.get(pos) ?? old?.slice() ?? new Array<number>(span).fill(0);
      next[slot] = width;
      edits.set(pos, next);
    }
  }

  for (const [pos, colwidth] of edits) {
    const cell = table.nodeAt(pos);
    if (cell) tr.setNodeMarkup(start + pos, null, { ...cell.attrs, colwidth });
  }
}
