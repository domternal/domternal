/**
 * Regression tests for the math bug-fix pass: read-only click guard, the
 * insertMathBlock code-context guard, cancel-deletes-empty, the keyboard edit
 * path (Enter on a node-selected equation), the stale-position guard in apply(),
 * and apply-on-focusout.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { MathInline } from './MathInline.js';
import { MathBlock } from './MathBlock.js';
import { mathEditPluginKey } from './MathEditing.js';
import type { MathRenderer } from './renderer.js';
import { Document, Text, Paragraph, CodeBlock, BulletList, ListItem, Editor } from '@domternal/core';
import type { ToolbarButton } from '@domternal/core';
import { NodeSelection, Plugin, TextSelection } from '@domternal/pm/state';
import type { EditorView } from '@domternal/pm/view';

const stub: MathRenderer = { renderToString: (latex) => `<em>${latex}</em>` };

beforeAll(() => {
  if (!('ResizeObserver' in globalThis)) {
    globalThis.ResizeObserver = class {
      observe(): void {
        /* no-op stub for jsdom */
      }
      unobserve(): void {
        /* no-op stub for jsdom */
      }
      disconnect(): void {
        /* no-op stub for jsdom */
      }
    };
  }
  if (!('requestAnimationFrame' in globalThis)) {
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback): number =>
      setTimeout(() => {
        cb(0);
      }, 0));
    globalThis.cancelAnimationFrame = ((id: number): void => {
      clearTimeout(id);
    });
  }
});

function mk(content: string, editable = true): Editor {
  return new Editor({
    element: document.createElement('div'),
    extensions: [
      Document,
      Text,
      Paragraph,
      CodeBlock,
      MathInline.configure({ renderer: stub }),
      MathBlock.configure({ renderer: stub }),
    ],
    content,
    editable,
  });
}

function findPos(editor: Editor, typeName: string): number {
  let pos = -1;
  editor.view.state.doc.descendants((n, p) => {
    if (n.type.name === typeName) pos = p;
  });
  return pos;
}

function count(editor: Editor, typeName: string): number {
  let n = 0;
  editor.view.state.doc.descendants((node) => {
    if (node.type.name === typeName) n++;
  });
  return n;
}

function nodeLatex(editor: Editor, typeName: string): string | null {
  let latex: string | null = null;
  editor.view.state.doc.descendants((n) => {
    if (n.type.name === typeName) latex = (n.attrs['latex'] as string | undefined) ?? null;
  });
  return latex;
}

function shownTextarea(): HTMLTextAreaElement {
  const ta = document.querySelector<HTMLTextAreaElement>('.dm-math-popover[data-show] textarea');
  expect(ta).not.toBeNull();
  return ta!;
}

function openEdit(editor: Editor, pos: number, latex: string, displayMode = false): void {
  editor.view.dispatch(editor.view.state.tr.setMeta(mathEditPluginKey, { pos, latex, displayMode }));
}

describe('composition keys in a formula draft', () => {
  it.each(['Enter', 'Escape'])('leaves %s to the input method through its final key', key => {
    const editor = mk('<p><span data-type="math-inline" data-latex="x"></span></p>');
    try {
      openEdit(editor, 1, 'x');
      const input = shownTextarea();
      input.value = 'draft';
      for (const init of [{ isComposing: true }, { keyCode: 229 }]) {
        const event = new KeyboardEvent('keydown', { ...init, key, bubbles: true, cancelable: true });
        input.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
        expect(nodeLatex(editor, 'mathInline')).toBe('x');
        expect(shownTextarea().value).toBe('draft');
      }
      input.dispatchEvent(new KeyboardEvent('keydown', { key }));
      expect(nodeLatex(editor, 'mathInline')).toBe(key === 'Enter' ? 'draft' : 'x');
    } finally { editor.destroy(); }
  });
});

describe('read-only guard', () => {
  it('does not open the edit popover when the editor is read-only', () => {
    const editor = mk('<p><span data-type="math-inline" data-latex="a"></span></p>', false);
    const el = editor.view.dom.querySelector('.dm-math-inline')!;
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(mathEditPluginKey.getState(editor.view.state)?.edit).toBeNull();
    editor.destroy();
  });
});

describe('insertMathBlock code-context guard', () => {
  it('refuses to insert block math inside a code block', () => {
    const editor = mk('<pre><code>x = 1</code></pre>');
    editor.view.dispatch(editor.view.state.tr.setSelection(TextSelection.atEnd(editor.view.state.doc)));
    expect(editor.commands.insertMathBlock('a^2')).toBe(false);
    expect(count(editor, 'mathBlock')).toBe(0);
    editor.destroy();
  });
});

describe('cancel removes a freshly inserted empty equation', () => {
  it('Escape deletes a just-inserted empty inline equation', () => {
    const editor = mk('<p>x</p>');
    editor.commands.insertMathInline();
    expect(count(editor, 'mathInline')).toBe(1);
    shownTextarea().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(count(editor, 'mathInline')).toBe(0);
    editor.destroy();
  });

  it('Escape deletes a just-inserted empty block equation', () => {
    const editor = mk('<p>x</p>');
    editor.commands.insertMathBlock();
    expect(count(editor, 'mathBlock')).toBe(1);
    shownTextarea().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(count(editor, 'mathBlock')).toBe(0);
    editor.destroy();
  });

  it('Escape keeps an existing non-empty equation untouched', () => {
    const editor = mk('<p><span data-type="math-inline" data-latex="keep"></span></p>');
    openEdit(editor, findPos(editor, 'mathInline'), 'keep');
    shownTextarea().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(nodeLatex(editor, 'mathInline')).toBe('keep');
    editor.destroy();
  });
});

describe('keyboard edit path', () => {
  function pressEnter(view: EditorView): boolean {
    const event = new KeyboardEvent('keydown', { key: 'Enter' });
    return view.someProp('handleKeyDown', (handler) => handler(view, event)) === true;
  }

  it.each([
    ['mathInline', '<p><span data-type="math-inline" data-latex="x"></span></p>'],
    ['mathBlock', '<div data-type="math-block" data-latex="x"></div>'],
  ] as const)('Enter ignores a selected %s in read-only mode', (name, html) => {
    const editor = mk(html, false);
    try {
      const pos = findPos(editor, name);
      editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos)));
      expect(pressEnter(editor.view)).toBe(false);
      expect(mathEditPluginKey.getState(editor.state)?.edit).toBeNull();
      expect(document.querySelector('.dm-math-popover[data-show]')).toBeNull();
    } finally {
      editor.destroy();
    }
  });

  it('Enter opens the popover for a node-selected inline equation', () => {
    const editor = mk('<p><span data-type="math-inline" data-latex="a"></span></p>');
    const pos = findPos(editor, 'mathInline');
    editor.view.dispatch(editor.view.state.tr.setSelection(NodeSelection.create(editor.view.state.doc, pos)));
    expect(pressEnter(editor.view)).toBe(true);
    expect(mathEditPluginKey.getState(editor.view.state)?.edit?.pos).toBe(pos);
    editor.destroy();
  });

  it('Enter opens the popover for a node-selected block equation', () => {
    const editor = mk('<div data-type="math-block" data-latex="y"></div>');
    const pos = findPos(editor, 'mathBlock');
    editor.view.dispatch(editor.view.state.tr.setSelection(NodeSelection.create(editor.view.state.doc, pos)));
    expect(pressEnter(editor.view)).toBe(true);
    expect(mathEditPluginKey.getState(editor.view.state)?.edit?.pos).toBe(pos);
    expect(mathEditPluginKey.getState(editor.view.state)?.edit?.displayMode).toBe(true);
    editor.destroy();
  });

  it('Enter is a no-op (returns false) for a normal text selection', () => {
    const editor = mk('<p>hello</p>');
    editor.view.dispatch(editor.view.state.tr.setSelection(TextSelection.atEnd(editor.view.state.doc)));
    expect(pressEnter(editor.view)).toBe(false);
    editor.destroy();
  });
});

describe('apply guards against a stale position', () => {
  const pair = '<p><span data-type="math-inline" data-latex="x"></span><span data-type="math-inline" data-latex="y"></span></p>';

  it('keeps an unsaved draft attached to its equation across accepted and appended transactions', () => {
    const editor = mk(pair);
    const append = new Plugin({
      appendTransaction(transactions, _old, state) {
        if (transactions.some(tr => tr.getMeta('insertPrefix') === true)) return state.tr.insertText('B', 2);
        return null;
      },
    });
    editor.view.updateState(editor.state.reconfigure({ plugins: [...editor.state.plugins, append] }));
    openEdit(editor, 2, 'y');
    const ta = shownTextarea();
    ta.value = 'y^3';
    editor.view.dispatch(editor.state.tr.insertText('A', 1).setMeta('insertPrefix', true));
    expect(shownTextarea().value).toBe('y^3');
    expect(mathEditPluginKey.getState(editor.state)?.edit?.pos).toBe(4);
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(editor.state.doc.nodeAt(3)?.attrs['latex']).toBe('x');
    expect(editor.state.doc.nodeAt(4)?.attrs['latex']).toBe('y^3');
    editor.destroy();
  });

  it('maps an insertion at the target boundary before applying on blur', () => {
    const editor = mk(pair);
    openEdit(editor, 2, 'y');
    const ta = shownTextarea();
    ta.value = 'new';
    editor.view.dispatch(editor.state.tr.insert(2, editor.state.doc.nodeAt(1)!));
    ta.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }));
    expect(editor.state.doc.nodeAt(2)?.attrs['latex']).toBe('x');
    expect(editor.state.doc.nodeAt(3)?.attrs['latex']).toBe('new');
    editor.destroy();
  });

  it.each(['delete', 'replace', 'change source'])('never writes to another equation after %s', operation => {
    const editor = mk(pair);
    openEdit(editor, 1, 'x');
    const ta = shownTextarea();
    ta.value = 'draft';
    const { tr, doc } = editor.state;
    if (operation === 'delete') tr.delete(1, 2);
    else if (operation === 'replace') tr.replaceWith(1, 2, doc.nodeAt(1)!);
    else tr.setNodeAttribute(1, 'latex', 'remote');
    editor.view.dispatch(tr);
    const changed = editor.state.doc;
    expect(document.querySelector('.dm-math-popover[data-show]')).toBeNull();
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(editor.state.doc.eq(changed)).toBe(true);
    editor.destroy();
  });

  it('cancels the moved empty block without deleting a newly inserted neighbor', () => {
    const editor = mk('<div data-type="math-block"></div>');
    openEdit(editor, 0, '', true);
    const first = editor.state.doc.child(0);
    const inserted = first.type.create({ latex: 'keep' });
    editor.view.dispatch(editor.state.tr.insert(0, inserted));
    shownTextarea().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(count(editor, 'mathBlock')).toBe(1);
    expect(nodeLatex(editor, 'mathBlock')).toBe('keep');
    editor.destroy();
  });

  it('remaps the next equation after an empty draft is committed', () => {
    const editor = mk(pair);
    openEdit(editor, 1, 'x');
    shownTextarea().value = '';
    openEdit(editor, 2, 'y');
    const ta = shownTextarea();
    ta.value = 'y^2';
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(count(editor, 'mathInline')).toBe(1);
    expect(nodeLatex(editor, 'mathInline')).toBe('y^2');
    editor.destroy();
  });

  it('does not corrupt the document when the target node is gone', () => {
    const editor = mk('<p><span data-type="math-inline" data-latex="a"></span>b</p>');
    const pos = findPos(editor, 'mathInline');
    openEdit(editor, pos, 'a');
    const ta = shownTextarea();
    // Delete the math node out from under the open popover.
    editor.view.dispatch(editor.view.state.tr.delete(pos, pos + 1));
    expect(count(editor, 'mathInline')).toBe(0);
    expect(document.querySelector('.dm-math-popover[data-show]')).toBeNull();
    ta.value = 'zzz';
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(count(editor, 'mathInline')).toBe(0);
    expect(editor.getText().includes('zzz')).toBe(false);
    editor.destroy();
  });
});

describe('apply on focus loss', () => {
  it('applies the edit when focus leaves the popover', () => {
    const editor = mk('<p><span data-type="math-inline" data-latex="a"></span></p>');
    openEdit(editor, findPos(editor, 'mathInline'), 'a');
    const ta = shownTextarea();
    ta.value = 'blurred';
    ta.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }));
    expect(nodeLatex(editor, 'mathInline')).toBe('blurred');
    editor.destroy();
  });
});

describe('inline equation as a selection action (Notion-style)', () => {
  it('wraps the selected text as the equation source', () => {
    const editor = mk('<p>x^2</p>');
    editor.view.dispatch(editor.view.state.tr.setSelection(TextSelection.create(editor.view.state.doc, 1, 4)));
    editor.commands.insertMathInline();
    expect(nodeLatex(editor, 'mathInline')).toBe('x^2');
    editor.destroy();
  });

  it('keeps the radical toolbar button and is flagged for the text bubble menu; block keeps sigma', () => {
    const editor = mk('<p></p>');
    const buttons = editor.toolbarItems.filter((i): i is ToolbarButton => i.type === 'button');
    const inline = buttons.find((i) => i.name === 'mathInline');
    // Inline stays in the main toolbar (classic editor) with a distinct radical
    // icon, and is also offered as a selection action in the text bubble menu.
    expect(inline?.toolbar).not.toBe(false);
    expect(inline?.bubbleMenu).toBe('text');
    expect(inline?.icon).toBe('radical');
    // Block equation is a separate toolbar insert button with the sigma icon.
    const block = buttons.find((i) => i.name === 'mathBlock');
    expect(block?.toolbar).not.toBe(false);
    expect(block?.icon).toBe('sigma');
    editor.destroy();
  });
});

describe('insertMathBlock replaces an empty line (no dangling paragraph)', () => {
  it('replaces an empty line with the block', () => {
    const editor = mk('<p></p>');
    editor.commands.insertMathBlock('x^2');
    expect(count(editor, 'mathBlock')).toBe(1);
    expect(count(editor, 'paragraph')).toBe(0);
    editor.destroy();
  });

  it('inserts after a non-empty line and keeps the paragraph', () => {
    const editor = mk('<p>abc</p>');
    editor.commands.insertMathBlock('x^2');
    expect(count(editor, 'mathBlock')).toBe(1);
    expect(count(editor, 'paragraph')).toBe(1);
    expect(editor.getText()).toContain('abc');
    editor.destroy();
  });

  it('replaces only the empty line between content, keeping its neighbors', () => {
    const editor = mk('<p>a</p><p></p><p>b</p>');
    let emptyPos = -1;
    editor.view.state.doc.descendants((n, p) => {
      if (n.type.name === 'paragraph' && n.content.size === 0) emptyPos = p;
    });
    editor.view.dispatch(
      editor.view.state.tr.setSelection(TextSelection.create(editor.view.state.doc, emptyPos + 1)),
    );
    editor.commands.insertMathBlock('x^2');
    expect(count(editor, 'mathBlock')).toBe(1);
    expect(count(editor, 'paragraph')).toBe(2);
    expect(editor.getText()).toContain('a');
    expect(editor.getText()).toContain('b');
    editor.destroy();
  });

  it('inside a list item, inserts after the empty line (the leading paragraph is schema-required)', () => {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: [
        Document,
        Text,
        Paragraph,
        BulletList,
        ListItem,
        MathBlock.configure({ renderer: stub }),
      ],
      content: '<ul><li><p></p></li></ul>',
    });
    editor.view.dispatch(
      editor.view.state.tr.setSelection(TextSelection.atStart(editor.view.state.doc)),
    );
    editor.commands.insertMathBlock('x^2');
    expect(count(editor, 'mathBlock')).toBe(1);
    // A list item is `paragraph block*`, so its leading paragraph cannot be dropped;
    // the equation lands after it inside the same item rather than replacing it.
    let children: string[] = [];
    editor.view.state.doc.descendants((n) => {
      if (n.type.name === 'listItem') {
        children = [];
        n.forEach((c) => children.push(c.type.name));
      }
    });
    expect(children).toEqual(['paragraph', 'mathBlock']);
    editor.destroy();
  });

  it('inserts after a node-selected top-level block (depth-0 selection)', () => {
    const editor = mk('<div data-type="math-block" data-latex="a"></div>');
    const pos = findPos(editor, 'mathBlock');
    editor.view.dispatch(
      editor.view.state.tr.setSelection(NodeSelection.create(editor.view.state.doc, pos)),
    );
    editor.commands.insertMathBlock('b');
    expect(count(editor, 'mathBlock')).toBe(2);
    editor.destroy();
  });
});

describe('popover event paths', () => {
  it('a mousedown inside the popover does not close it', () => {
    const editor = mk('<p><span data-type="math-inline" data-latex="a"></span></p>');
    openEdit(editor, findPos(editor, 'mathInline'), 'a');
    const el = document.querySelector<HTMLElement>('.dm-math-popover[data-show]')!;
    el.querySelector('textarea')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(document.querySelector('.dm-math-popover[data-show]')).not.toBeNull();
    expect(count(editor, 'mathInline')).toBe(1);
    editor.destroy();
  });

  it('focusout is ignored when the popover is closed', () => {
    const editor = mk('<p>x</p>');
    const el = document.querySelector<HTMLElement>('.dm-math-popover')!;
    el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(count(editor, 'mathInline')).toBe(0);
    editor.destroy();
  });

  it('focusout within the popover does not apply the edit', () => {
    const editor = mk('<p><span data-type="math-inline" data-latex="a"></span></p>');
    openEdit(editor, findPos(editor, 'mathInline'), 'a');
    const el = document.querySelector<HTMLElement>('.dm-math-popover[data-show]')!;
    shownTextarea().value = 'zz';
    el.dispatchEvent(
      new FocusEvent('focusout', {
        bubbles: true,
        relatedTarget: el.querySelector('.dm-math-popover-preview'),
      }),
    );
    expect(nodeLatex(editor, 'mathInline')).toBe('a');
    editor.destroy();
  });

  it('a second edit signal commits the in-flight edit before re-anchoring', () => {
    const editor = mk(
      '<p><span data-type="math-inline" data-latex="a"></span><span data-type="math-inline" data-latex="b"></span></p>',
    );
    const positions: number[] = [];
    editor.view.state.doc.descendants((n, p) => {
      if (n.type.name === 'mathInline') positions.push(p);
    });
    openEdit(editor, positions[0]!, 'a');
    shownTextarea().value = 'AA';
    // A second signal arrives while the first popover is still open.
    openEdit(editor, positions[1]!, 'b');
    let first: string | null = null;
    editor.view.state.doc.descendants((n, p) => {
      if (n.type.name === 'mathInline' && p === positions[0]) first = n.attrs['latex'] as string;
    });
    expect(first).toBe('AA');
    editor.destroy();
  });
});

describe('open formula during editor reconfiguration', () => {
  const html = '<p><span data-type="math-inline" data-latex="x"></span></p>';

  it.each(['Enter', 'blur'])('does not apply on %s after the editor becomes read-only', action => {
    const editor = mk(html);
    try {
      openEdit(editor, 1, 'x');
      const ta = shownTextarea();
      ta.value = 'draft';
      editor.setEditable(false);
      if (action === 'blur') ta.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      else ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      expect(nodeLatex(editor, 'mathInline')).toBe('x');
      expect(document.querySelector('.dm-math-popover[data-show]')).toBeNull();
      editor.setEditable(true);
      expect(document.querySelector('.dm-math-popover[data-show]')).toBeNull();
    } finally {
      editor.destroy();
    }
  });

  it('does not delete an empty equation after the editor becomes read-only', () => {
    const editor = mk('<p>Before</p>');
    try {
      editor.commands.insertMathInline();
      const ta = shownTextarea();
      editor.setEditable(false);
      ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(count(editor, 'mathInline')).toBe(1);
    } finally {
      editor.destroy();
    }
  });

  it('keeps focus, draft and selection through plugin changes', () => {
    const editor = mk(html);
    try {
      openEdit(editor, 1, 'x');
      const ta = shownTextarea();
      ta.value = 'draft';
      ta.setSelectionRange(1, 3);
      editor.registerPlugin(new Plugin({}));
      expect(shownTextarea().value).toBe('draft');
      expect(document.activeElement).toBe(ta);
      expect([ta.selectionStart, ta.selectionEnd]).toEqual([1, 3]);
      expect(nodeLatex(editor, 'mathInline')).toBe('x');
      ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      expect(nodeLatex(editor, 'mathInline')).toBe('draft');
    } finally {
      editor.destroy();
    }
  });

  it('drops the draft on a document switch even if the equation matches', () => {
    const editor = mk(html);
    try {
      openEdit(editor, 1, 'x');
      const ta = shownTextarea();
      ta.value = 'draft';
      editor.setContent(html);
      editor.registerPlugin(new Plugin({}));
      expect(document.querySelector('.dm-math-popover[data-show]')).toBeNull();
      ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      expect(nodeLatex(editor, 'mathInline')).toBe('x');
    } finally {
      editor.destroy();
    }
  });
});
