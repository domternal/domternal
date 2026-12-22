import { afterEach, describe, expect, it } from 'vitest';
import { CellSelection } from '@domternal/pm/tables';
import { NodeSelection, Plugin } from '@domternal/pm/state';
import { Editor, Node, Selection, StarterKit, UniqueID } from '@domternal/core';
import { Details } from './Details.js';

const opened = '<details open><summary>Title</summary><p>Body</p><p></p></details>';
let editor: Editor;
function open(content: string, ids = false): Editor {
  editor = new Editor({
    content,
    extensions: [StarterKit, Selection, Details.configure({ persist: true }), ...(ids ? [UniqueID] : [])],
  });
  return editor;
}

afterEach(() => { editor.destroy(); });

describe('Details structure and selection', () => {
  for (const command of ['unsetDetails', 'toggleDetails'] as const) {
    it.each([false, true])(`${command} unwraps the selected disclosure itself, nested: %s`, nested => {
      const source = '<details><summary>Title</summary><p>Body</p></details>';
      const ed = open((nested ? '<details open><summary>Outer</summary>' + source + '</details>' : source) + '<p></p>');
      const before = ed.state.doc;
      let pos = 0;
      before.descendants((node, at) => { if (node.type.name === 'details') pos = at; });
      const select = (): void => {
        ed.view.dispatch(ed.state.tr.setSelection(NodeSelection.create(ed.state.doc, pos)));
      };
      select();
      expect(ed.can().setDetails()).toBe(false);
      expect(ed.can()[command]()).toBe(true);
      expect(ed.commands[command]()).toBe(true);
      ed.state.doc.check();
      const parent = nested ? ed.state.doc.child(0).child(1) : ed.state.doc;
      expect(parent.child(0).type.name).toBe('paragraph');
      expect(parent.child(0).textContent).toBe('Title');
      expect(parent.child(1).textContent).toBe('Body');
      expect(ed.commands.undo()).toBe(true);
      expect(ed.state.doc.eq(before)).toBe(true);
      select();
      expect(ed.commands.openDetails()).toBe(true);
      expect(ed.state.doc.nodeAt(pos)?.attrs['open']).toBe(true);
      expect(ed.commands.closeDetails()).toBe(true);
      expect(ed.state.doc.eq(before)).toBe(true);
    });
  }

  it('does not visually persist a toggle or an Enter that the editor rejected', () => {
    const ed = open('<details><summary>Title</summary><p>Body</p></details>');
    const before = ed.state.doc;
    ed.registerPlugin(new Plugin({ filterTransaction: tr => !tr.docChanged }));
    const button = ed.view.dom.querySelector('button')!;
    const body = ed.view.dom.querySelector<HTMLElement>('[data-details-content]')!;
    button.click();
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(body.hidden).toBe(true);
    ed.commands.setSelection(2);
    ed.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(body.hidden).toBe(true);
    expect(ed.state.doc.eq(before)).toBe(true);
    ed.setEditable(false);
    button.click();
    expect(body.hidden).toBe(false);
    expect(ed.state.doc.eq(before)).toBe(true);
    ed.setEditable(true);
    button.click();
    expect(body.hidden).toBe(true);
    expect(ed.state.doc.eq(before)).toBe(true);
  });

  for (const command of ['setDetails', 'toggleDetails'] as const) {
    it.each([
      '<ul><li>First</li><li>Next</li></ul>',
      '<ol start="0"><li>First</li><li>Next</li></ol>',
      '<ul data-type="taskList"><li data-type="taskItem" data-checked="true">First</li><li data-type="taskItem">Next</li></ul>',
      '<ul><li>Parent<ul><li>First</li><li>Next</li></ul></li></ul>',
    ])(command + ' keeps the wrapped list valid in %s', html => {
      const ed = open(html);
      const positions: number[] = [];
      ed.state.doc.descendants((node, pos) => {
        if (node.text === 'First' || node.text === 'Next') positions.push(pos);
      });
      ed.commands.setSelection(positions[0]!, positions[1]! + 4);
      const before = ed.state.doc;
      const list = ed.state.selection.$from.node(-2);
      expect(ed.can()[command]()).toBe(true);
      expect(ed.commands[command]()).toBe(true);
      ed.state.doc.check();
      expect(ed.state.selection.$from.parent.type.name).toBe('detailsSummary');
      expect(ed.state.selection.$from.node(-1).child(1).firstChild?.eq(list)).toBe(true);
      const json = ed.getJSON();
      expect(ed.commands.undo()).toBe(true);
      expect(ed.state.doc.eq(before)).toBe(true);
      expect(ed.setContent(json)).toBe(true);
    });
  }

  it('preserves the whole item and its nested list when only part of its label is selected', () => {
    const ed = open('<p></p>', true);
    ed.setContent('<ul><li>Parent<ul><li>Nested</li></ul></li><li>Next</li></ul><p></p>', false);
    ed.commands.setSelection(4, 6);
    const list = ed.state.doc.child(0);
    expect(ed.commands.setDetails()).toBe(true);
    ed.state.doc.check();
    const wrapped = ed.state.doc.child(0).child(1).child(0);
    expect(wrapped.child(0).eq(list.child(0))).toBe(true);
    expect(wrapped.attrs['id']).toBe(list.attrs['id']);
    expect(ed.state.doc.child(1).attrs['id']).toBeTruthy();
    expect(ed.state.doc.child(1).attrs['id']).not.toBe(wrapped.attrs['id']);
    expect(ed.state.doc.child(1).textContent).toBe('Next');
  });

  it('converts only the current list label after an earlier edit in a chain', () => {
    const ed = open('<ul><li>A</li><li>B</li></ul><p></p>');
    ed.commands.setSelection(8);
    const before = ed.state.doc;
    expect(ed.can().toggleDetails()).toBe(true);
    expect(ed.state.doc.eq(before)).toBe(true);
    expect(ed.chain().insertText('New ').toggleDetails().run()).toBe(true);
    ed.state.doc.check();
    expect(ed.state.doc.child(0).textContent).toBe('A');
    expect(ed.state.doc.child(1).type.name).toBe('details');
    expect(ed.state.doc.child(1).textContent).toBe('New B');
    expect(ed.commands.undo()).toBe(true);
    expect(ed.state.doc.eq(before)).toBe(true);
  });

  it('splits a numbered list around a selection without changing numbering', () => {
    const ed = open('<ol start="7"><li>A</li><li>B</li><li>C</li><li>D</li></ol>');
    ed.commands.setSelection(8, 14);
    expect(ed.commands.toggleDetails()).toBe(true);
    const doc = ed.state.doc;
    doc.check();
    expect(doc.child(0).attrs['start']).toBe(7);
    expect(doc.child(1).child(1).child(0).attrs['start']).toBe(8);
    expect(doc.child(1).textContent).toBe('BC');
    expect(doc.child(2).attrs['start']).toBe(10);
    expect(doc.child(2).textContent).toBe('D');
  });

  for (const command of ['unsetDetails', 'toggleDetails'] as const) {
    it.each(['<ul><li>List</li></ul>', '<blockquote><p>Quote</p></blockquote>', '<hr><p>After</p>'])(
      command + ' places the cursor in text when an empty title precedes %s', body => {
        const ed = open('<details><summary></summary>' + body + '</details>');
        expect(ed.commands[command]()).toBe(true);
        expect(ed.state.selection.$from.parent.inlineContent).toBe(true);
        expect(ed.commands.insertText('X')).toBe(true);
        expect(ed.getText().trim().startsWith('X')).toBe(true);
      },
    );
  }

  it('exits the final empty paragraph even when it has a generated ID', async () => {
    const ed = open(opened, true);
    await new Promise(resolve => setTimeout(resolve, 5));
    const content = ed.state.doc.firstChild!.child(1);
    expect(content.lastChild?.attrs['id']).toBeTruthy();
    ed.commands.setSelection(ed.state.doc.firstChild!.nodeSize - 3);
    const key = new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true });
    expect(ed.view.someProp('handleKeyDown', handle => handle(ed.view, key))).toBe(true);
    expect(ed.state.selection.$from.depth).toBe(1);
    expect(ed.state.doc.firstChild!.child(1).childCount).toBe(1);
  });

  it.each([true, false])('reflects the latest persisted state after a synchronous update, open=%s', async expanded => {
    const ed = open(opened);
    if (expanded) ed.commands.insertText('New ');
    else ed.commands.closeDetails();
    await new Promise(resolve => setTimeout(resolve, 5));
    expect(ed.state.doc.firstChild!.attrs['open']).toBe(expanded);
    const root = ed.view.dom;
    expect(root.querySelector('button')?.getAttribute('aria-expanded')).toBe(String(expanded));
    expect(root.querySelector('[data-type="details"]')?.classList.contains('is-open')).toBe(expanded);
    expect(root.querySelector('[data-details-content]')?.hasAttribute('hidden')).toBe(!expanded);
  });
});

describe('Details across table cells', () => {
  function openTable(): Editor {
    const table = Node.create({
      name: 'table', group: 'block', content: 'tableRow+', tableRole: 'table',
      parseHTML: () => [{ tag: 'table' }], renderHTML: () => ['table', ['tbody', 0]],
    });
    const row = Node.create({
      name: 'tableRow', content: 'tableCell+', tableRole: 'row',
      parseHTML: () => [{ tag: 'tr' }], renderHTML: () => ['tr', 0],
    });
    const cell = Node.create({
      name: 'tableCell', content: 'block+', tableRole: 'cell', isolating: true,
      parseHTML: () => [{ tag: 'td' }], renderHTML: () => ['td', 0],
      addAttributes: () => ({ colspan: { default: 1 }, rowspan: { default: 1 }, colwidth: { default: null } }),
    });
    editor = new Editor({
      content: '<table><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></table><p></p>',
      extensions: [StarterKit, Selection, Details, table, row, cell],
    });
    return editor;
  }

  it.each([10, 17])('refuses text selections spanning cells at %i without a mutation', end => {
    const ed = openTable();
    const before = ed.state.doc;
    ed.commands.setSelection(4, end);
    for (const command of ['setDetails', 'toggleDetails'] as const) {
      expect(ed.can()[command]()).toBe(false);
      expect(ed.commands[command]()).toBe(false);
      expect(ed.state.doc.eq(before)).toBe(true);
    }
  });

  it.each([1, 2, 4])('wraps and unwraps each cell in a selection of %i', count => {
    const ed = openTable();
    const before = ed.state.doc;
    function selectCells(): void {
      const positions: number[] = [];
      ed.state.doc.descendants((node, pos) => {
        if (node.type.name === 'tableCell') positions.push(pos);
      });
      const cells = CellSelection.create(ed.state.doc, positions[0]!, positions[count - 1]);
      ed.view.dispatch(ed.state.tr.setSelection(cells));
    }
    selectCells();
    expect(ed.commands.toggleDetails()).toBe(true);
    ed.state.doc.check();
    expect(ed.view.dom.querySelectorAll('td [data-type="details"]')).toHaveLength(count);
    selectCells();
    expect(ed.commands.toggleDetails()).toBe(true);
    ed.state.doc.check();
    expect(ed.state.doc.eq(before)).toBe(true);
  });
});
