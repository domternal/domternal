import type { Node as PMNode } from '@domternal/pm/model';
import { TableMap } from '@domternal/pm/tables';
import { resolveSpan } from './cellAttributes.js';
import { resolveColumnWidths } from './columnWidths.js';
import { tableHoldsUnsupportedSpan } from './guardedTableEditing.js';

/**
 * Whether two versions of a table have as many rows and columns as each other. The later version
 * holds only supported spans; an earlier one that held other spans builds no table map and
 * counts as a different size.
 */
export function sameGridSize(previous: PMNode, current: PMNode): boolean {
  if (tableHoldsUnsupportedSpan(previous)) return false;
  const before = TableMap.get(previous);
  const after = TableMap.get(current);
  return before.width === after.width && before.height === after.height;
}

/**
 * The table offsets of the first and last cells lying wholly in one row or column, or null when
 * merged cells cover all of it. A cell reaching into the line before or after is left out, so a
 * selection between the two covers that one line, and a command run on it changes no other.
 */
export function lineCells(node: PMNode, axis: 'row' | 'column', index: number): [number, number] | null {
  const map = TableMap.get(node);
  const { width } = map;
  const column = axis === 'column';
  if (index < 0 || index >= (column ? width : map.height)) return null;
  let first: number | undefined;
  let last: number | undefined;
  for (let i = 0, length = column ? map.height : width; i < length; i++) {
    const slot = column ? i * width + index : index * width + i;
    const offset = map.map[slot];
    if (offset === undefined || offset === last) continue;
    // A cell spans into a neighbouring line when the slot next to it across the line holds it
    // too: left or right for a column, above or below for a row. Past the first or last column
    // the map goes on in another row, so those slots are not compared.
    const spans = column
      ? (index > 0 && map.map[slot - 1] === offset) || (index < width - 1 && map.map[slot + 1] === offset)
      : map.map[slot - width] === offset || map.map[slot + width] === offset;
    if (spans) continue;
    first ??= offset;
    last = offset;
  }
  return first === undefined || last === undefined ? null : [first, last];
}

/**
 * Update colgroup col elements based on cell widths.
 * Matches prosemirror-tables' updateColumnsOnResize behavior:
 * - Reuses existing col elements (avoids DOM churn during resize)
 * - Uses defaultCellMinWidth for totalWidth calc (matches columnResizing plugin)
 * - Columns without explicit widths get empty style.width (table-layout:
 *   fixed distributes), with the table floored at defaultCellMinWidth per
 *   column so a narrow container scrolls instead of crushing the cells
 */
export function syncColumns(node: PMNode, table: HTMLTableElement, colgroup: HTMLElement, defaultCellMinWidth: number): void {
  let totalWidth = 0;
  let fixedWidth = true;
  let nextDOM = colgroup.firstChild as HTMLElement | null;
  const firstRow = node.firstChild;
  if (!firstRow) return;

  for (let i = 0; i < firstRow.childCount; i++) {
    const cell = firstRow.child(i);
    // A stored span loading would replace draws as its replacement, at most 1,000 columns.
    const colspan = resolveSpan(cell.attrs['colspan']);
    const colwidth = resolveColumnWidths(cell.attrs['colwidth']);

    for (let j = 0; j < colspan; j++) {
      const hasWidth = colwidth?.[j];
      const cssWidth = hasWidth ? String(hasWidth) + 'px' : '';
      totalWidth += hasWidth === 0 || hasWidth === undefined ? defaultCellMinWidth : hasWidth;
      if (!hasWidth) fixedWidth = false;

      if (!nextDOM) {
        const colEl = table.ownerDocument.createElement('col');
        colEl.style.width = cssWidth;
        colgroup.appendChild(colEl);
      } else {
        if (nextDOM.style.width !== cssWidth) {
          nextDOM.style.width = cssWidth;
        }
        nextDOM = nextDOM.nextElementSibling as HTMLElement | null;
      }
    }
  }

  // Remove excess col elements
  while (nextDOM) {
    const after = nextDOM.nextElementSibling as HTMLElement | null;
    nextDOM.remove();
    nextDOM = after;
  }

  if (fixedWidth && totalWidth > 0) {
    table.style.width = String(totalWidth) + 'px';
    table.style.minWidth = '';
  } else {
    // Floor at defaultCellMinWidth per column even when constrained to the
    // container: without it a table in a narrow flex column compressed to
    // unreadable slivers, since `width: 100%` never exceeds the wrapper and
    // its `overflow-x: auto` had nothing to scroll.
    table.style.width = '';
    table.style.minWidth = String(totalWidth) + 'px';
  }
}
