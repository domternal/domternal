import { describe, it, expect, afterEach, beforeAll } from 'vitest';
import { Plugin } from '@domternal/pm/state';
import { Table } from './Table.js';
import { TableRow } from './TableRow.js';
import { TableCell } from './TableCell.js';
import { TableHeader } from './TableHeader.js';
import { Document, Text, Paragraph, Editor, History, type AnyExtension } from '@domternal/core';
import { columnResizingPluginKey, TableMap } from '@domternal/pm/tables';


// JSDOM doesn't implement elementFromPoint - ProseMirror's posAtCoords calls it
// on mousedown. Mock it to prevent uncaught exceptions during event dispatch.
beforeAll(() => {
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  if (!document.elementFromPoint) {
    document.elementFromPoint = () => null;
  }
});

const baseExtensions = [Document, Text, Paragraph, Table, TableRow, TableCell, TableHeader];

/** Create extensions with a specific resizeBehavior. */
function extensionsWithBehavior(behavior: 'neighbor' | 'independent' | 'redistribute'): AnyExtension[] {
  return [Document, Text, Paragraph, Table.configure({ resizeBehavior: behavior }), TableRow, TableCell, TableHeader];
}

/** HTML for a 2-row × 3-col table with optional colwidths. */
function tableHTML(colwidths?: (number | null)[]): string {
  const cw = colwidths ?? [null, null, null];
  const makeCell = (tag: string, w: number | null): string => {
    const attr = w ? ` data-colwidth="${String(w)}"` : '';
    return `<${tag}${attr}><p>X</p></${tag}>`;
  };
  const headerRow = cw.map((w) => makeCell('th', w)).join('');
  const dataRow = cw.map((w) => makeCell('td', w)).join('');
  return `<table><tr>${headerRow}</tr><tr>${dataRow}</tr></table>`;
}

/** Find the position of the first cell in the table (first header cell). */
function firstCellPos(editor: InstanceType<typeof Editor>): number {
  const doc = editor.state.doc;
  // doc > table > tableRow > tableHeader/tableCell
  // Position of first cell = table start + row start + 1
  // Absolute position: doc(0) + table(1) + row + cell
  let pos = 0;
  doc.nodesBetween(0, doc.content.size, (node, p) => {
    if (pos > 0) return false;
    if (node.type.name === 'tableHeader' || node.type.name === 'tableCell') {
      pos = p;
      return false;
    }
    return true;
  });
  return pos;
}

/** Get all colwidth attrs from cells in the first row of the table. */
function getFirstRowColwidths(editor: InstanceType<typeof Editor>): (number[] | null)[] {
  const doc = editor.state.doc;
  const colwidths: (number[] | null)[] = [];
  const table = doc.firstChild!;
  const firstRow = table.firstChild!;
  for (let i = 0; i < firstRow.childCount; i++) {
    colwidths.push(firstRow.child(i).attrs['colwidth'] as number[] | null);
  }
  return colwidths;
}

function previewWidths(editor: Editor): number[] {
  return Array.from(editor.view.dom.querySelectorAll('col'), col => Number.parseFloat(col.style.width));
}

/** Get all colwidth attrs from cells in the second row. */
function getSecondRowColwidths(editor: InstanceType<typeof Editor>): (number[] | null)[] {
  const doc = editor.state.doc;
  const colwidths: (number[] | null)[] = [];
  const table = doc.firstChild!;
  const secondRow = table.child(1);
  for (let i = 0; i < secondRow.childCount; i++) {
    colwidths.push(secondRow.child(i).attrs['colwidth'] as number[] | null);
  }
  return colwidths;
}

/** Set the columnResizing plugin's activeHandle to a cell position. */
function setActiveHandle(editor: InstanceType<typeof Editor>, cellPos: number): void {
  const { view } = editor;
  view.dispatch(view.state.tr.setMeta(columnResizingPluginKey, { setHandle: cellPos }));
}

/** Get the columnResizing plugin state. */
type ResizePluginState = { activeHandle: number; dragging: { startX: number; startWidth: number } | null } | undefined;

function getResizeState(editor: InstanceType<typeof Editor>): ResizePluginState {
  return columnResizingPluginKey.getState(editor.state) as ResizePluginState;
}

// ─── Configuration ────────────────────────────────────────────────────────────

describe('resizeBehavior configuration', () => {
  it('defaults to neighbor', () => {
    expect(Table.options.resizeBehavior).toBe('neighbor');
  });

  it('can configure to independent', () => {
    const Custom = Table.configure({ resizeBehavior: 'independent' });
    expect(Custom.options.resizeBehavior).toBe('independent');
  });

  it('can configure to redistribute', () => {
    const Custom = Table.configure({ resizeBehavior: 'redistribute' });
    expect(Custom.options.resizeBehavior).toBe('redistribute');
  });

  it('preserves other options when configuring resizeBehavior', () => {
    const Custom = Table.configure({ resizeBehavior: 'independent', cellMinWidth: 50 });
    expect(Custom.options.resizeBehavior).toBe('independent');
    expect(Custom.options.cellMinWidth).toBe(50);
    expect(Custom.options.defaultCellMinWidth).toBe(100);
  });
});

// ─── constrainToContainer configuration ───────────────────────────────────────

describe('constrainToContainer configuration', () => {
  it('defaults to true', () => {
    expect(Table.options.constrainToContainer).toBe(true);
  });

  it('can configure to false', () => {
    const Custom = Table.configure({ constrainToContainer: false });
    expect(Custom.options.constrainToContainer).toBe(false);
  });

  it('preserves other options when configuring constrainToContainer', () => {
    const Custom = Table.configure({ constrainToContainer: false, cellMinWidth: 50 });
    expect(Custom.options.constrainToContainer).toBe(false);
    expect(Custom.options.cellMinWidth).toBe(50);
    expect(Custom.options.resizeBehavior).toBe('neighbor');
  });
});

// ─── Plugin structure ─────────────────────────────────────────────────────────

describe('resizeSuppression plugin', () => {
  let editor: InstanceType<typeof Editor> | undefined;

  afterEach(() => {
    editor?.destroy();
  });

  it('registers plugins when editor is created', () => {
    editor = new Editor({
      extensions: baseExtensions,
      content: tableHTML(),
    });
    // columnResizing plugin should be active
    const resizeState = getResizeState(editor);
    expect(resizeState).toBeDefined();
    expect(resizeState!.activeHandle).toBe(-1);
    expect(resizeState!.dragging).toBeFalsy();
  });

  it('has initial activeHandle of -1', () => {
    editor = new Editor({
      extensions: baseExtensions,
      content: tableHTML(),
    });
    const state = getResizeState(editor);
    expect(state!.activeHandle).toBe(-1);
  });
});

// ─── dm-mouse-drag class (non-resize drag suppression) ───────────────────────

describe('dm-mouse-drag class', () => {
  let editor: InstanceType<typeof Editor> | undefined;

  afterEach(() => {
    editor?.destroy();
  });

  it('adds dm-mouse-drag on left-click mousedown when not on resize handle', () => {
    editor = new Editor({
      extensions: baseExtensions,
      content: tableHTML(),
    });
    // activeHandle is -1 (not on resize handle)
    const event = new MouseEvent('mousedown', { button: 0, bubbles: true });
    editor.view.dom.dispatchEvent(event);
    expect(editor.view.dom.classList.contains('dm-mouse-drag')).toBe(true);
  });

  it('removes dm-mouse-drag on mouseup', () => {
    editor = new Editor({
      extensions: baseExtensions,
      content: tableHTML(),
    });
    const downEvent = new MouseEvent('mousedown', { button: 0, bubbles: true });
    editor.view.dom.dispatchEvent(downEvent);
    expect(editor.view.dom.classList.contains('dm-mouse-drag')).toBe(true);

    const upEvent = new MouseEvent('mouseup', { bubbles: true });
    document.dispatchEvent(upEvent);
    expect(editor.view.dom.classList.contains('dm-mouse-drag')).toBe(false);
  });

  it('does not add dm-mouse-drag for right-click', () => {
    editor = new Editor({
      extensions: baseExtensions,
      content: tableHTML(),
    });
    const event = new MouseEvent('mousedown', { button: 2, bubbles: true });
    editor.view.dom.dispatchEvent(event);
    expect(editor.view.dom.classList.contains('dm-mouse-drag')).toBe(false);
  });

  it('does not add dm-mouse-drag when on a resize handle', () => {
    editor = new Editor({
      extensions: baseExtensions,
      content: tableHTML([200, 200, 200]),
    });
    const cellPos = firstCellPos(editor);
    setActiveHandle(editor, cellPos);

    const event = new MouseEvent('mousedown', { button: 0, bubbles: true });
    editor.view.dom.dispatchEvent(event);
    // Should NOT have dm-mouse-drag because activeHandle !== -1
    expect(editor.view.dom.classList.contains('dm-mouse-drag')).toBe(false);
  });
});

describe.each([
  ['neighbor', 0], ['neighbor', 1], ['independent', 0], ['redistribute', 0],
] as const)('resize lifecycle in %s mode on column %i', (resizeBehavior, col) => {
  let editor: Editor;

  function drag(): void {
    editor = new Editor({
      extensions: [Document, Text, Paragraph, History, Table.configure({ resizeBehavior, constrainToContainer: false }),
        TableRow, TableCell, TableHeader],
      content: tableHTML([200, 200]),
    });
    const table = editor.state.doc.firstChild!;
    editor.setContent('<p>After</p>', false);
    editor.view.dispatch(editor.state.tr.insert(0, table));
    setActiveHandle(editor, 1 + TableMap.get(table).map[col]!);
    editor.view.dom.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true, clientX: 100 }));
    expect(getResizeState(editor)?.dragging).toBeTruthy();
    window.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientX: 120 }));
  }

  afterEach(() => { editor.destroy(); });

  it('ends a drag when Undo removes the table', () => {
    drag();
    expect(editor.commands.undo()).toBe(true);
    window.dispatchEvent(new MouseEvent('mouseup', { clientX: 150 }));
    expect(getResizeState(editor)?.dragging).toBeFalsy();
    expect(editor.getHTML()).toBe('<p>After</p>');
  });

  it.each(['lock', 'blur'])('restores the preview on %s', reason => {
    drag();
    if (reason === 'lock') {
      editor.setEditable(false);
      editor.setEditable(true);
    } else window.dispatchEvent(new Event('blur'));
    expect(getResizeState(editor)?.dragging).toBeFalsy();
    window.dispatchEvent(new MouseEvent('mouseup', { clientX: 150 }));
    expect(getResizeState(editor)?.dragging).toBeFalsy();
    expect(getFirstRowColwidths(editor)).toEqual([[200], [200]]);
    expect(Array.from(editor.view.dom.querySelectorAll('col'), item => item.style.width)).toEqual(['200px', '200px']);
  });

  it('restores the preview and releases the drag when a filter rejects the width change', () => {
    drag();
    const before = editor.state.doc;
    editor.registerPlugin(new Plugin({ filterTransaction: tr => !tr.docChanged }));
    window.dispatchEvent(new MouseEvent('mouseup', { clientX: 150 }));
    expect(editor.state.doc).toBe(before);
    expect(getResizeState(editor)?.activeHandle).toBe(-1);
    expect(getResizeState(editor)?.dragging).toBeFalsy();
    expect(Array.from(editor.view.dom.querySelectorAll('col'), item => item.style.width)).toEqual(['200px', '200px']);
  });

  it('commits a drag and removes the handle outside the editor', () => {
    drag();
    window.dispatchEvent(new MouseEvent('mouseup', { clientX: 150 }));
    expect(getResizeState(editor)?.activeHandle).toBe(-1);
    expect(getFirstRowColwidths(editor)[col]).toEqual([250]);
    expect(getFirstRowColwidths(editor)[1 - col]).toEqual([resizeBehavior === 'neighbor' && col === 0 ? 150 : 200]);
  });
});

// ─── Redistribute mode ───────────────────────────────────────────────────────

describe('redistribute mode', () => {
  let editor: InstanceType<typeof Editor> | undefined;

  afterEach(() => {
    editor?.destroy();
  });

  it('does not freeze column widths on resize mousedown', () => {
    editor = new Editor({
      extensions: extensionsWithBehavior('redistribute'),
      content: tableHTML(),
    });
    // All colwidths should be null initially
    expect(getFirstRowColwidths(editor)).toEqual([null, null, null]);

    const cellPos = firstCellPos(editor);
    setActiveHandle(editor, cellPos);

    const event = new MouseEvent('mousedown', { button: 0, bubbles: true, clientX: 100 });
    editor.view.dom.dispatchEvent(event);

    // In redistribute mode, colwidths should remain null (no freeze)
    expect(getFirstRowColwidths(editor)).toEqual([null, null, null]);
  });

  it('measures a flexible column and leaves the other flexible columns unset', () => {
    editor = new Editor({ extensions: extensionsWithBehavior('redistribute'), content: tableHTML() });
    const column = editor.view.dom.querySelector('col')!;
    Object.defineProperty(column, 'getBoundingClientRect', { value: () => ({ width: 175 }) });
    setActiveHandle(editor, firstCellPos(editor));
    editor.view.dom.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true, clientX: 100 }));
    window.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientX: 120 }));
    expect(column.style.width).toBe('195px');
    window.dispatchEvent(new MouseEvent('mouseup', { clientX: 120 }));
    expect(getFirstRowColwidths(editor)).toEqual([[195], null, null]);
  });

  it('owns the active drag and prevents native text selection', () => {
    editor = new Editor({
      extensions: extensionsWithBehavior('redistribute'),
      content: tableHTML([200, 200, 200]),
    });
    const cellPos = firstCellPos(editor);
    setActiveHandle(editor, cellPos);

    const event = new MouseEvent('mousedown', { button: 0, bubbles: true, cancelable: true, clientX: 100 });
    editor.view.dom.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(getResizeState(editor)?.dragging).toBeTruthy();
  });
});

// ─── Independent mode ───────────────────────────────────

describe('independent mode', () => {
  let editor: InstanceType<typeof Editor> | undefined;

  afterEach(() => {
    editor?.destroy();
  });

  it('freezes only the preview on resize mousedown', () => {
    editor = new Editor({
      extensions: extensionsWithBehavior('independent'),
      content: tableHTML(),
    });
    // No colwidths initially
    expect(getFirstRowColwidths(editor)).toEqual([null, null, null]);

    const cellPos = firstCellPos(editor);
    setActiveHandle(editor, cellPos);

    const event = new MouseEvent('mousedown', { button: 0, bubbles: true, clientX: 100 });
    editor.view.dom.dispatchEvent(event);

    expect(previewWidths(editor)).toEqual([25, 25, 25]);
    expect(getFirstRowColwidths(editor)).toEqual([null, null, null]);
  });

  it('freezes with cellMinWidth as floor (JSDOM has no layout)', () => {
    editor = new Editor({
      extensions: extensionsWithBehavior('independent'),
      content: tableHTML(),
    });
    const cellPos = firstCellPos(editor);
    setActiveHandle(editor, cellPos);

    const event = new MouseEvent('mousedown', { button: 0, bubbles: true, clientX: 100 });
    editor.view.dom.dispatchEvent(event);

    // In JSDOM, cells measure as 0px → clamped to cellMinWidth (25)
    expect(previewWidths(editor)).toEqual([25, 25, 25]);
  });

  it('preserves existing colwidths during freeze', () => {
    editor = new Editor({
      extensions: extensionsWithBehavior('independent'),
      content: tableHTML([200, null, 300]),
    });
    // First and third columns have widths, second doesn't
    expect(getFirstRowColwidths(editor)).toEqual([[200], null, [300]]);

    const cellPos = firstCellPos(editor);
    setActiveHandle(editor, cellPos);

    const event = new MouseEvent('mousedown', { button: 0, bubbles: true, clientX: 100 });
    editor.view.dom.dispatchEvent(event);

    expect(previewWidths(editor)).toEqual([200, 25, 300]);
    expect(getFirstRowColwidths(editor)).toEqual([[200], null, [300]]);
  });

  it('commits all rows in a single undoable edit on mouseup', () => {
    editor = new Editor({
      extensions: [...extensionsWithBehavior('independent'), History],
      content: tableHTML(),
    });
    const cellPos = firstCellPos(editor);
    setActiveHandle(editor, cellPos);

    const event = new MouseEvent('mousedown', { button: 0, bubbles: true, clientX: 100 });
    editor.view.dom.dispatchEvent(event);

    window.dispatchEvent(new MouseEvent('mouseup', { clientX: 125 }));
    expect(getFirstRowColwidths(editor)).toEqual([[50], [25], [25]]);
    expect(getSecondRowColwidths(editor)).toEqual([[50], [25], [25]]);
    expect(editor.commands.undo()).toBe(true);
    expect(getFirstRowColwidths(editor)).toEqual([null, null, null]);
    expect(getSecondRowColwidths(editor)).toEqual([null, null, null]);
    expect(editor.commands.undo()).toBe(false);
  });

  it('skips freeze if all columns already have widths', () => {
    editor = new Editor({
      extensions: extensionsWithBehavior('independent'),
      content: tableHTML([200, 200, 200]),
    });

    const before = getFirstRowColwidths(editor);
    expect(before).toEqual([[200], [200], [200]]);

    const cellPos = firstCellPos(editor);
    setActiveHandle(editor, cellPos);

    const event = new MouseEvent('mousedown', { button: 0, bubbles: true, clientX: 100 });
    editor.view.dom.dispatchEvent(event);

    // Widths should be unchanged (no unnecessary transaction)
    const after = getFirstRowColwidths(editor);
    expect(after).toEqual([[200], [200], [200]]);
  });

  it('owns the active drag and prevents native text selection', () => {
    editor = new Editor({
      extensions: extensionsWithBehavior('independent'),
      content: tableHTML([200, 200, 200]),
    });
    const cellPos = firstCellPos(editor);
    setActiveHandle(editor, cellPos);

    const event = new MouseEvent('mousedown', { button: 0, bubbles: true, cancelable: true, clientX: 100 });
    editor.view.dom.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(getResizeState(editor)?.dragging).toBeTruthy();
  });
});

// ─── Neighbor mode ───────────────────────────────────────────────────────────

describe('neighbor mode', () => {
  let editor: InstanceType<typeof Editor> | undefined;

  afterEach(() => {
    editor?.destroy();
  });

  it('freezes columns before starting neighbor drag', () => {
    editor = new Editor({
      extensions: extensionsWithBehavior('neighbor'),
      content: tableHTML(),
    });
    expect(getFirstRowColwidths(editor)).toEqual([null, null, null]);

    const cellPos = firstCellPos(editor);
    setActiveHandle(editor, cellPos);

    const event = new MouseEvent('mousedown', { button: 0, bubbles: true, clientX: 100 });
    editor.view.dom.dispatchEvent(event);

    expect(previewWidths(editor)).toEqual([25, 25, 25]);
    window.dispatchEvent(new Event('blur'));
    expect(getFirstRowColwidths(editor)).toEqual([null, null, null]);
  });

  it.each([0, 2])('cancels a drag on column %i if undo removes its table', column => {
    editor = new Editor({ extensions: [...baseExtensions, History], content: tableHTML([200, 200, 200]) });
    const table = editor.state.doc.firstChild!;
    editor.setContent('<p>Keep this</p>', false);
    editor.view.dispatch(editor.state.tr.insert(0, table));
    setActiveHandle(editor, 1 + TableMap.get(table).map[column]!);
    editor.view.dom.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true, clientX: 100 }));
    expect(getResizeState(editor)?.dragging).toBeTruthy();
    expect(editor.commands.undo()).toBe(true);
    window.dispatchEvent(new MouseEvent('mouseup', { clientX: 80 }));

    expect(getResizeState(editor)?.dragging).toBeFalsy();
    expect(editor.getHTML()).toBe('<p>Keep this</p>');
    expect(editor.commands.redo()).toBe(true);
    expect(editor.state.doc.firstChild?.eq(table)).toBe(true);
  });

  it('finishes a live resize after a plugin is registered', async () => {
    editor = new Editor({ extensions: baseExtensions, content: tableHTML([200, 200]) });
    setActiveHandle(editor, firstCellPos(editor));
    editor.view.dom.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true, clientX: 100 }));
    expect(getResizeState(editor)?.dragging).toBeTruthy();
    editor.registerPlugin(new Plugin({}));
    await Promise.resolve();
    window.dispatchEvent(new MouseEvent('mouseup', { clientX: 125 }));
    expect(getResizeState(editor)?.dragging).toBeFalsy();
    expect(getFirstRowColwidths(editor)).toEqual([[225], [175]]);
  });

  it('cancels a drag when its neighboring column is removed', () => {
    editor = new Editor({ extensions: baseExtensions, content: tableHTML([200, 200]) });
    setActiveHandle(editor, firstCellPos(editor));
    editor.view.dom.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true, clientX: 100 }));
    expect(editor.commands.deleteColumn()).toBe(true);
    const afterRemoval = editor.state.doc;
    window.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientX: 130 }));
    window.dispatchEvent(new MouseEvent('mouseup', { clientX: 150 }));
    expect(editor.state.doc).toBe(afterRemoval);
    expect(getResizeState(editor)?.dragging).toBeFalsy();
  });

  it('restores the preview when the editor becomes read-only during a drag', () => {
    editor = new Editor({ extensions: baseExtensions, content: tableHTML([200, 200]) });
    setActiveHandle(editor, firstCellPos(editor));
    editor.view.dom.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true, clientX: 100 }));
    window.dispatchEvent(new MouseEvent('mousemove', { buttons: 1, clientX: 140 }));
    editor.setEditable(false);
    window.dispatchEvent(new MouseEvent('mouseup', { clientX: 140 }));
    expect(getFirstRowColwidths(editor)).toEqual([[200], [200]]);
    expect(Array.from(editor.view.dom.querySelectorAll('col'), col => col.style.width)).toEqual(['200px', '200px']);
    expect(getResizeState(editor)?.dragging).toBeFalsy();
  });

  it('intercepts mousedown and prevents default', () => {
    editor = new Editor({
      extensions: extensionsWithBehavior('neighbor'),
      content: tableHTML([200, 200, 200]),
    });
    const cellPos = firstCellPos(editor);
    setActiveHandle(editor, cellPos);

    const event = new MouseEvent('mousedown', {
      button: 0, bubbles: true, cancelable: true, clientX: 100,
    });
    editor.view.dom.dispatchEvent(event);

    // Neighbor mode intercepts: returns true + calls preventDefault
    expect(event.defaultPrevented).toBe(true);
  });

  it('sets dragging state on columnResizing plugin', () => {
    editor = new Editor({
      extensions: extensionsWithBehavior('neighbor'),
      content: tableHTML([200, 200, 200]),
    });
    const cellPos = firstCellPos(editor);
    setActiveHandle(editor, cellPos);

    expect(getResizeState(editor)!.dragging).toBeFalsy();

    const event = new MouseEvent('mousedown', {
      button: 0, bubbles: true, cancelable: true, clientX: 100,
    });
    editor.view.dom.dispatchEvent(event);

    const state = getResizeState(editor);
    expect(state!.dragging).toBeTruthy();
    expect((state!.dragging as any).startX).toBe(100);
    expect((state!.dragging as any).startWidth).toBe(200);
  });

  it('stores both column widths on mouseup (finish)', () => {
    editor = new Editor({
      extensions: extensionsWithBehavior('neighbor'),
      content: tableHTML([200, 200, 200]),
    });
    const cellPos = firstCellPos(editor);
    setActiveHandle(editor, cellPos);

    // Mousedown at x=100
    const downEvent = new MouseEvent('mousedown', {
      button: 0, bubbles: true, cancelable: true, clientX: 100,
    });
    editor.view.dom.dispatchEvent(downEvent);

    // Mouseup at x=150 (dragged 50px right)
    const upEvent = new MouseEvent('mouseup', {
      bubbles: true, clientX: 150,
    });
    window.dispatchEvent(upEvent);

    // After finish, dragging should be cleared
    const state = getResizeState(editor);
    expect(state!.dragging).toBeFalsy();

    // Both columns should have updated widths
    // Dragged column: 200 + 50 = 250
    // Neighbor column: 200 - 50 = 150
    const firstRow = getFirstRowColwidths(editor);
    expect(firstRow[0]![0]).toBe(250); // dragged column grew
    expect(firstRow[1]![0]).toBe(150); // neighbor shrank
    expect(firstRow[2]![0]).toBe(200); // third column unchanged
  });

  it('preserves total width (neighbor compensates)', () => {
    editor = new Editor({
      extensions: extensionsWithBehavior('neighbor'),
      content: tableHTML([200, 300, 200]),
    });
    const cellPos = firstCellPos(editor);
    setActiveHandle(editor, cellPos);

    const totalBefore = 200 + 300 + 200;

    // Drag 80px right
    const downEvent = new MouseEvent('mousedown', {
      button: 0, bubbles: true, cancelable: true, clientX: 100,
    });
    editor.view.dom.dispatchEvent(downEvent);

    const upEvent = new MouseEvent('mouseup', { bubbles: true, clientX: 180 });
    window.dispatchEvent(upEvent);

    const firstRow = getFirstRowColwidths(editor);
    const totalAfter = firstRow[0]![0]! + firstRow[1]![0]! + firstRow[2]![0]!;
    expect(totalAfter).toBe(totalBefore);
  });

  it('clamps so dragged column does not go below cellMinWidth', () => {
    editor = new Editor({
      extensions: extensionsWithBehavior('neighbor'),
      content: tableHTML([50, 200, 200]),
    });
    const cellPos = firstCellPos(editor);
    setActiveHandle(editor, cellPos);

    // Drag 100px left (try to shrink col 0 from 50 to -50 → clamped to 25)
    const downEvent = new MouseEvent('mousedown', {
      button: 0, bubbles: true, cancelable: true, clientX: 200,
    });
    editor.view.dom.dispatchEvent(downEvent);

    const upEvent = new MouseEvent('mouseup', { bubbles: true, clientX: 100 });
    window.dispatchEvent(upEvent);

    const firstRow = getFirstRowColwidths(editor);
    expect(firstRow[0]![0]).toBe(25); // clamped to cellMinWidth
    expect(firstRow[1]![0]).toBe(225); // neighbor absorbed the difference
  });

  it('clamps so neighbor column does not go below cellMinWidth', () => {
    editor = new Editor({
      extensions: extensionsWithBehavior('neighbor'),
      content: tableHTML([200, 50, 200]),
    });
    const cellPos = firstCellPos(editor);
    setActiveHandle(editor, cellPos);

    // Drag 100px right (try to shrink neighbor from 50 to -50 → clamped to 25)
    const downEvent = new MouseEvent('mousedown', {
      button: 0, bubbles: true, cancelable: true, clientX: 100,
    });
    editor.view.dom.dispatchEvent(downEvent);

    const upEvent = new MouseEvent('mouseup', { bubbles: true, clientX: 200 });
    window.dispatchEvent(upEvent);

    const firstRow = getFirstRowColwidths(editor);
    expect(firstRow[0]![0]).toBe(225); // grew by max allowed (25)
    expect(firstRow[1]![0]).toBe(25);  // clamped to cellMinWidth
  });

  it('stores widths in both rows (not just first row)', () => {
    editor = new Editor({
      extensions: extensionsWithBehavior('neighbor'),
      content: tableHTML([200, 200, 200]),
    });
    const cellPos = firstCellPos(editor);
    setActiveHandle(editor, cellPos);

    const downEvent = new MouseEvent('mousedown', {
      button: 0, bubbles: true, cancelable: true, clientX: 100,
    });
    editor.view.dom.dispatchEvent(downEvent);

    const upEvent = new MouseEvent('mouseup', { bubbles: true, clientX: 130 });
    window.dispatchEvent(upEvent);

    const firstRow = getFirstRowColwidths(editor);
    const secondRow = getSecondRowColwidths(editor);
    // Both rows should have the same updated widths
    expect(firstRow[0]![0]).toBe(secondRow[0]![0]);
    expect(firstRow[1]![0]).toBe(secondRow[1]![0]);
    expect(firstRow[0]![0]).toBe(230); // 200 + 30
    expect(firstRow[1]![0]).toBe(170); // 200 - 30
  });

  it.each([1, 2])('keeps both widths in each of %i merged rows across resize, undo and redo', (count) => {
    const merged = '<tr><td colspan="2" data-colwidth="200,200"><p>Total</p></td></tr>';
    editor = new Editor({
      extensions: [...baseExtensions, History],
      content: '<table><tr><td data-colwidth="200"><p>A</p></td><td data-colwidth="200"><p>B</p></td></tr>'
        + merged.repeat(count) + '</table>',
    });
    const before = editor.state.doc;
    setActiveHandle(editor, firstCellPos(editor));
    editor.view.dom.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true, clientX: 100 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 150 }));

    const after = editor.state.doc;
    expect(getFirstRowColwidths(editor)).toEqual([[250], [150]]);
    for (let row = 1; row <= count; row++) {
      expect(after.firstChild!.child(row).firstChild!.attrs['colwidth']).toEqual([250, 150]);
    }
    expect(editor.commands.undo()).toBe(true);
    expect(editor.state.doc.eq(before)).toBe(true);
    expect(editor.commands.redo()).toBe(true);
    expect(editor.state.doc.eq(after)).toBe(true);
  });

  it('handles zero drag (no movement)', () => {
    editor = new Editor({
      extensions: extensionsWithBehavior('neighbor'),
      content: tableHTML([200, 200, 200]),
    });
    const cellPos = firstCellPos(editor);
    setActiveHandle(editor, cellPos);

    const downEvent = new MouseEvent('mousedown', {
      button: 0, bubbles: true, cancelable: true, clientX: 100,
    });
    editor.view.dom.dispatchEvent(downEvent);

    // Mouseup at same position (no movement)
    const upEvent = new MouseEvent('mouseup', { bubbles: true, clientX: 100 });
    window.dispatchEvent(upEvent);

    const firstRow = getFirstRowColwidths(editor);
    expect(firstRow[0]![0]).toBe(200);
    expect(firstRow[1]![0]).toBe(200);
    expect(firstRow[2]![0]).toBe(200);
  });

  it('updates col elements during mousemove (visual feedback)', () => {
    editor = new Editor({
      extensions: extensionsWithBehavior('neighbor'),
      content: tableHTML([200, 200, 200]),
    });
    const cellPos = firstCellPos(editor);
    setActiveHandle(editor, cellPos);

    const downEvent = new MouseEvent('mousedown', {
      button: 0, bubbles: true, cancelable: true, clientX: 100,
    });
    editor.view.dom.dispatchEvent(downEvent);

    // Simulate mousemove (drag 40px right)
    const moveEvent = new MouseEvent('mousemove', {
      bubbles: true, clientX: 140, buttons: 1,
    });
    window.dispatchEvent(moveEvent);

    // Check colgroup col elements have been updated
    const colgroup = editor.view.dom.querySelector('colgroup');
    if (colgroup) {
      const cols = colgroup.children;
      expect((cols[0] as HTMLElement).style.width).toBe('240px');
      expect((cols[1] as HTMLElement).style.width).toBe('160px');
    }

    // Clean up: finish the drag
    const upEvent = new MouseEvent('mouseup', { bubbles: true, clientX: 140 });
    window.dispatchEvent(upEvent);
  });

  it('clears dragging state on mouseup', () => {
    editor = new Editor({
      extensions: extensionsWithBehavior('neighbor'),
      content: tableHTML([200, 200, 200]),
    });
    const cellPos = firstCellPos(editor);
    setActiveHandle(editor, cellPos);

    const downEvent = new MouseEvent('mousedown', {
      button: 0, bubbles: true, cancelable: true, clientX: 100,
    });
    editor.view.dom.dispatchEvent(downEvent);
    expect(getResizeState(editor)!.dragging).toBeTruthy();

    const upEvent = new MouseEvent('mouseup', { bubbles: true, clientX: 130 });
    window.dispatchEvent(upEvent);
    expect(getResizeState(editor)!.dragging).toBeFalsy();
  });
});

// ─── Last column edge case ───────────────────────────────────────────────────

describe('neighbor mode - last column fallback', () => {
  let editor: InstanceType<typeof Editor> | undefined;

  afterEach(() => {
    editor?.destroy();
  });

  it('falls back to independent when dragging last column (no neighbor)', () => {
    editor = new Editor({
      extensions: extensionsWithBehavior('neighbor'),
      content: tableHTML([200, 200, 200]),
    });

    // Find the LAST cell in the first row (third column)
    const doc = editor.state.doc;
    const table = doc.firstChild!;
    let lastCellPos = 0;
    doc.nodesBetween(0, doc.content.size, (node, p) => {
      if (node.type.name === 'tableHeader' || node.type.name === 'tableCell') {
        lastCellPos = p; // keep overwriting, last one wins
      }
      return true;
    });

    // Verify we got the last cell in the first row
    const map = TableMap.get(table);
    const tableStart = 1; // doc(0) + table content starts at 1
    const $cell = editor.state.doc.resolve(lastCellPos);
    const col = map.colCount($cell.pos - tableStart);
    expect(col).toBe(map.width - 1); // should be last column

    setActiveHandle(editor, lastCellPos);

    const event = new MouseEvent('mousedown', {
      button: 0, bubbles: true, cancelable: true, clientX: 100,
    });
    editor.view.dom.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(getResizeState(editor)?.dragging).toBeTruthy();
  });
});

// ─── Colwidth serialization round-trip ───────────────────────────────────────

describe('colwidth preservation through resize', () => {
  let editor: InstanceType<typeof Editor> | undefined;

  afterEach(() => {
    editor?.destroy();
  });

  it('stores colwidths that survive getHTML round-trip', () => {
    editor = new Editor({
      extensions: extensionsWithBehavior('neighbor'),
      content: tableHTML([200, 200, 200]),
    });
    const cellPos = firstCellPos(editor);
    setActiveHandle(editor, cellPos);

    // Drag 50px right
    const downEvent = new MouseEvent('mousedown', {
      button: 0, bubbles: true, cancelable: true, clientX: 100,
    });
    editor.view.dom.dispatchEvent(downEvent);

    const upEvent = new MouseEvent('mouseup', { bubbles: true, clientX: 150 });
    window.dispatchEvent(upEvent);

    // Get HTML and re-parse
    const html = editor.getHTML();
    expect(html).toContain('data-colwidth="250"');
    expect(html).toContain('data-colwidth="150"');
    expect(html).toContain('data-colwidth="200"');

    // Create new editor with the HTML to verify round-trip
    const editor2 = new Editor({
      extensions: baseExtensions,
      content: html,
    });
    const firstRow = getFirstRowColwidthsFrom(editor2);
    expect(firstRow[0]).toEqual([250]);
    expect(firstRow[1]).toEqual([150]);
    expect(firstRow[2]).toEqual([200]);
    editor2.destroy();
  });
});

function getFirstRowColwidthsFrom(editor: InstanceType<typeof Editor>): (number[] | null)[] {
  const doc = editor.state.doc;
  const colwidths: (number[] | null)[] = [];
  const table = doc.firstChild!;
  const firstRow = table.firstChild!;
  for (let i = 0; i < firstRow.childCount; i++) {
    colwidths.push(firstRow.child(i).attrs['colwidth'] as number[] | null);
  }
  return colwidths;
}

// ─── Mousemove suppression ───────────────────────────────────────────────────

describe('mousemove suppression', () => {
  let editor: InstanceType<typeof Editor> | undefined;

  afterEach(() => {
    editor?.destroy();
  });

  it('does not suppress mousemove when no button is pressed', () => {
    editor = new Editor({
      extensions: baseExtensions,
      content: tableHTML(),
    });
    // buttons = 0 → no suppression (returns false)
    const event = new MouseEvent('mousemove', { buttons: 0, bubbles: true });
    // We can't directly test the return value of handleDOMEvents,
    // but we can verify the event propagates normally
    const propagated = editor.view.dom.dispatchEvent(event);
    expect(propagated).toBe(true); // not cancelled
  });
});

// ─── Freeze width normalization (sub-pixel border rounding fix) ─────────────

describe('freeze width normalization', () => {
  let editor: InstanceType<typeof Editor> | undefined;

  // Save original descriptors so we can mock/restore per test
  const origDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const origBCR = HTMLElement.prototype.getBoundingClientRect;

  afterEach(() => {
    editor?.destroy();
    if (origDescriptor) {
      Object.defineProperty(HTMLElement.prototype, 'offsetWidth', origDescriptor);
    }
    HTMLElement.prototype.getBoundingClientRect = origBCR;
  });

  it('adjusts measured widths when sum exceeds table offsetWidth', () => {
    editor = new Editor({
      extensions: extensionsWithBehavior('independent'),
      content: tableHTML(), // no colwidths → all columns need measurement
    });

    // Mock offsetWidth: each cell returns 134; table BCR returns 400
    // sum(134, 134, 134) = 402 > 399 (floor(400) - 1) → normalization kicks in
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
      configurable: true,
      get() {
        if (this.tagName === 'TABLE') return 400;
        if (this.tagName === 'TH' || this.tagName === 'TD') return 134;
        return 0;
      },
    });
    HTMLElement.prototype.getBoundingClientRect = function () {
      const w = this.tagName === 'TABLE' ? 400 : 0;
      return new DOMRect(0, 0, w, 0);
    };

    const cellPos = firstCellPos(editor);
    setActiveHandle(editor, cellPos);

    const event = new MouseEvent('mousedown', { button: 0, bubbles: true, clientX: 100 });
    editor.view.dom.dispatchEvent(event);

    // Verify: colwidths should sum to 399 (target = floor(400) - 1 for collapsed border)
    const firstRow = previewWidths(editor);
    const sum = firstRow.reduce((s, cw) => s + cw, 0);
    expect(sum).toBe(399);

    // Last column absorbs the 3px difference: 134 - 3 = 131
    expect(firstRow[0]).toBe(134);
    expect(firstRow[1]).toBe(134);
    expect(firstRow[2]).toBe(131);
  });

  it('does not adjust when sum matches table offsetWidth', () => {
    editor = new Editor({
      extensions: extensionsWithBehavior('independent'),
      content: tableHTML(),
    });

    // Mock: sum(133*3) = 399 = floor(400) - 1 → no adjustment needed
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
      configurable: true,
      get() {
        if (this.tagName === 'TABLE') return 400;
        if (this.tagName === 'TH' || this.tagName === 'TD') return 133;
        return 0;
      },
    });
    HTMLElement.prototype.getBoundingClientRect = function () {
      const w = this.tagName === 'TABLE' ? 400 : 0;
      return new DOMRect(0, 0, w, 0);
    };

    const cellPos = firstCellPos(editor);
    setActiveHandle(editor, cellPos);

    const event = new MouseEvent('mousedown', { button: 0, bubbles: true, clientX: 100 });
    editor.view.dom.dispatchEvent(event);

    // sum(133, 133, 133) = 399 ≤ 399 → no shrinkage applied
    const firstRow = previewWidths(editor);
    expect(firstRow[0]).toBe(133);
    expect(firstRow[1]).toBe(133);
    expect(firstRow[2]).toBe(133);
  });

  it('applies normalization in neighbor mode too', () => {
    editor = new Editor({
      extensions: extensionsWithBehavior('neighbor'),
      content: tableHTML(),
    });

    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
      configurable: true,
      get() {
        if (this.tagName === 'TABLE') return 600;
        if (this.tagName === 'TH' || this.tagName === 'TD') return 201;
        return 0;
      },
    });
    HTMLElement.prototype.getBoundingClientRect = function () {
      const w = this.tagName === 'TABLE' ? 600 : 0;
      return new DOMRect(0, 0, w, 0);
    };

    const cellPos = firstCellPos(editor);
    setActiveHandle(editor, cellPos);

    const event = new MouseEvent('mousedown', {
      button: 0, bubbles: true, cancelable: true, clientX: 100,
    });
    editor.view.dom.dispatchEvent(event);

    // sum(201, 201, 201) = 603 > 599 (floor(600) - 1) → last col adjusted to 201 - 4 = 197
    const firstRow = previewWidths(editor);
    const sum = firstRow.reduce((s, cw) => s + cw, 0);
    expect(sum).toBe(599);

    // Clean up the drag
    const upEvent = new MouseEvent('mouseup', { bubbles: true, clientX: 100 });
    window.dispatchEvent(upEvent);
  });
});
