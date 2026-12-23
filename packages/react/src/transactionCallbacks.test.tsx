import { act, createElement, createRef, lazy, startTransition, Suspense, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Document, Editor, Extension, Heading, Paragraph, Text, TrailingNode } from '@domternal/core';
import { Plugin, TextSelection } from '@domternal/pm/state';
import { DomternalEditor, type DomternalEditorRef } from './DomternalEditor.js';
import { useEditorState } from './useEditorState.js';

/** Appends a document change to a root marked appendDoc, and vetoes a root marked veto. */
const AppendProbe = Extension.create({
  name: 'wrapperAppendProbe',
  addProseMirrorPlugins: () => [new Plugin({
    filterTransaction: transaction => transaction.getMeta('veto') !== true,
    appendTransaction(transactions, _previous, state) {
      if (!transactions.some(transaction => transaction.getMeta('appendDoc') === true)) return null;
      return state.tr.insertText('!', state.doc.content.size - 1);
    },
  })],
});
const extensions = [AppendProbe];

let container: HTMLDivElement;
let root: Root;
let editors: Editor[];
const onCreate = (editor: Editor): void => { editors.push(editor); };

async function update(action: () => void): Promise<void> {
  await act(async () => { action(); await Promise.resolve(); });
}

function liveEditor(): Editor {
  const editor = editors.at(-1);
  if (!editor) throw new Error('Expected a live editor.');
  return editor;
}

function moveSelection(editor: Editor, meta: Record<string, unknown> = {}): void {
  const tr = editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 2));
  for (const [key, value] of Object.entries(meta)) tr.setMeta(key, value);
  editor.view.dispatch(tr);
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  editors = [];
});

afterEach(async () => {
  await update(() => { root.unmount(); });
  container.remove();
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT;
});

describe('React transaction callbacks', () => {
  it('forgets a directly destroyed editor and does not save an edit after disposal', async () => {
    const ref = createRef<DomternalEditorRef>();
    const saved = vi.fn();
    const destroyed = vi.fn();
    await update(() => {
      root.render(<DomternalEditor ref={ref} content="<p>Draft</p>" onCreate={onCreate}
        onUpdate={({ editor }) => { editor.destroy(); }} onChange={saved} onDestroy={destroyed} />);
    });
    const first = liveEditor();
    expect(ref.current?.editor).toBe(first);
    await update(() => { first.commands.insertText('Late '); });
    expect(ref.current?.editor).toBeNull();
    expect(ref.current?.htmlContent).toBe('');
    expect(first.eventNames()).toEqual([]);
    expect(saved).not.toHaveBeenCalled();
    await update(() => { root.render(null); });
    expect(destroyed).toHaveBeenCalledOnce();
  });

  it('never constructs an immediately rendered editor for an abandoned Suspense tree', async () => {
    const created = vi.fn();
    const destroyed = vi.fn();
    const Probe = Extension.create({ name: 'probe', onCreate: created, onDestroy: destroyed });
    const Gate = lazy(() => new Promise<never>(() => { /* no resolution */ }));
    await update(() => {
      root.render(<Suspense fallback="Loading">
        <DomternalEditor immediatelyRender extensions={[Probe]} onCreate={onCreate}>
          <Gate />
        </DomternalEditor>
      </Suspense>);
    });
    expect(container.textContent).toBe('Loading');
    await update(() => { root.render(null); });
    expect(created).not.toHaveBeenCalled();
    expect(destroyed).not.toHaveBeenCalled();
    expect(editors).toHaveLength(0);
  });

  it.each([true, false])('isolates identical drafts across keys, legacy peer=%s', async legacy => {
    const saved: string[] = [];
    const view = (key: string, value: string): ReactNode => (
      <DomternalEditor documentKey={key} value={value} onCreate={onCreate}
        onChange={next => { if (typeof next === 'string') saved.push(`${key}:${next}`); }} />
    );
    await update(() => { root.render(view('A', '<p>Draft</p>')); });
    const first = liveEditor();
    await update(() => { first.clearContent(); });
    await update(() => { root.render(view('A', '<p></p>')); });
    expect(first.can().undo()).toBe(true);
    if (legacy) Object.defineProperty(first, 'holdsJSONContent', { value: undefined });
    await update(() => { root.render(view('B', '<p></p>')); });
    expect(liveEditor().can().undo()).toBe(false);
    expect(liveEditor().can().redo()).toBe(false);
    expect(first.isDestroyed).toBe(legacy);
    expect(saved).toEqual(['A:<p></p>']);
  });

  it('locks a rejected key change and recovers the original history on return', async () => {
    const guard = Extension.create({
      name: 'guard', addProseMirrorPlugins: () => [new Plugin({
        filterTransaction: tr => !tr.getMeta('domternal:replaceDocument'),
      })],
    });
    const updateHandler = vi.fn();
    const rejected = vi.fn();
    const view = (key: number): ReactNode => (
      <DomternalEditor documentKey={key} value="<p>A</p>" extensions={[guard]} onCreate={onCreate}
        onChange={updateHandler} onContentError={rejected} />
    );
    await update(() => { root.render(view(1)); });
    const first = liveEditor();
    await update(() => { first.commands.insertText('X'); });
    await update(() => { root.render(view(2)); });
    expect(first.isEditable).toBe(false);
    expect(rejected).toHaveBeenCalledOnce();
    await update(() => { first.commands.insertText('Y'); });
    expect(updateHandler).toHaveBeenCalledOnce();
    await update(() => { root.render(view(1)); });
    expect(first.isEditable).toBe(true);
    expect(first.can().undo()).toBe(true);
  });

  it('only switches save handlers when a suspended document commits', async () => {
    const saved: string[] = [];
    const Gate = lazy(() => new Promise<never>(() => { /* abandoned transition */ }));
    const view = (id: string): ReactNode => (
      <Suspense fallback="Loading">
        <DomternalEditor value={`<p>${id}</p>`} onCreate={onCreate}
          onChange={value => { if (typeof value === 'string') saved.push(`${id}:${value}`); }} />
        {id === 'B' ? <Gate /> : <output>{id}</output>}
      </Suspense>
    );
    await update(() => { root.render(view('A')); });
    await update(() => { startTransition(() => { root.render(view('B')); }); });
    expect(container.querySelector('output')?.textContent).toBe('A');
    await update(() => { liveEditor().commands.insertText('!'); });
    expect(saved).toEqual(['A:<p>!A</p>']);
    await update(() => { root.render(view('C')); });
    await update(() => { liveEditor().commands.insertText('?'); });
    expect(saved).toEqual(['A:<p>!A</p>', 'C:<p>C?</p>']);
  });

  it('serializes HTML once per edit across state, onChange and the controlled echo', async () => {
    const ref = createRef<DomternalEditorRef>();
    function Controlled(): ReactNode {
      const [value, setValue] = useState('<p>A</p>');
      return <DomternalEditor ref={ref} value={value} onCreate={onCreate} onChange={next => {
        if (typeof next === 'string') setValue(next);
      }} />;
    }
    await update(() => { root.render(<Controlled />); });
    const editor = liveEditor();
    const html = vi.spyOn(editor, 'getHTML');
    const json = vi.spyOn(editor, 'getJSON');
    await update(() => { editor.commands.insertText('1'); });
    await update(() => { editor.commands.insertText('2'); });
    expect(ref.current?.htmlContent).toBe('<p>12A</p>');
    expect(html).toHaveBeenCalledTimes(2);
    expect(json).not.toHaveBeenCalled();
    expect(ref.current?.jsonContent).toEqual(editor.state.doc.toJSON());
    expect(ref.current?.jsonContent).toBe(ref.current?.jsonContent);
    expect(json).toHaveBeenCalledOnce();
    await update(() => { editor.setContent('<p>B</p>', false); editor.setEditable(false); });
    expect(ref.current?.isEditable).toBe(false);
    expect(ref.current?.jsonContent).toEqual(editor.state.doc.toJSON());
    expect(json).toHaveBeenCalledTimes(2);
  });

  it('only serializes JSON for a JSON save handler and skips both formats without a handler', async () => {
    const save = vi.fn();
    await update(() => {
      root.render(<DomternalEditor outputFormat="json" onCreate={onCreate} onChange={save} />);
    });
    const editor = liveEditor();
    const html = vi.spyOn(editor, 'getHTML');
    const json = vi.spyOn(editor, 'getJSON');
    await update(() => { editor.commands.insertText('A'); });
    expect(save).toHaveBeenCalledWith(editor.state.doc.toJSON());
    await update(() => { root.render(<DomternalEditor onCreate={onCreate} />); });
    await update(() => { editor.commands.insertText('B'); });
    expect(html).not.toHaveBeenCalled();
    expect(json).toHaveBeenCalledOnce();
    expect(save).toHaveBeenCalledOnce();
  });

  it.each([false, true])('disposes the view if creation throws, immediate=%s', async immediatelyRender => {
    await expect(update(() => {
      root.render(<DomternalEditor immediatelyRender={immediatelyRender}
        onCreate={editor => { onCreate(editor); throw new Error('Creation failed'); }} />);
    })).rejects.toThrow('Creation failed');
    expect(liveEditor().view.isDestroyed).toBe(true);
  });

  it('disposes the view if the host throws during unmount', async () => {
    await update(() => {
      root.render(<DomternalEditor onCreate={onCreate} onDestroy={() => { throw new Error('Cleanup failed'); }} />);
    });
    await expect(update(() => { root.render(null); })).rejects.toThrow('Cleanup failed');
    expect(liveEditor().view.isDestroyed).toBe(true);
  });

  it('reports a selection move that a plugin answers with a change to onSelectionChange, then onUpdate', async () => {
    const calls: string[] = [];
    await update(() => {
      root.render(<DomternalEditor extensions={extensions} content="<p>Hello</p>" onCreate={onCreate}
        onUpdate={({ editor }) => { calls.push(`update:${editor.getText()}`); }}
        onSelectionChange={() => { calls.push('selection'); }} />);
    });

    await update(() => { moveSelection(liveEditor(), { appendDoc: true }); });
    expect(calls).toEqual(['selection', 'update:Hello!']);

    await update(() => { moveSelection(liveEditor()); });
    expect(calls).toEqual(['selection', 'update:Hello!', 'selection']);
  });

  it('dispatches nothing on mount, so TrailingNode adds no paragraph and onUpdate stays silent', async () => {
    const calls: string[] = [];
    await update(() => {
      root.render(<DomternalEditor extensions={[Heading, TrailingNode]} content="<p>intro</p><h2>Last</h2>" onCreate={onCreate}
        onUpdate={() => { calls.push('update'); }} onSelectionChange={() => { calls.push('selection'); }} />);
    });

    expect(liveEditor().getHTML()).toBe('<p>intro</p><h2>Last</h2>');
    expect(calls).toEqual([]);
  });

  it('applies a changed editable prop without appending document content or emitting onUpdate', async () => {
    const calls: string[] = [];
    const render = (editable: boolean): ReactNode => (
      <DomternalEditor extensions={[Heading, TrailingNode]} content="<p>intro</p><h2>Last</h2>" onCreate={onCreate}
        editable={editable} onUpdate={() => { calls.push('update'); }} />
    );
    await update(() => { root.render(render(true)); });

    await update(() => { root.render(render(false)); });

    expect(editors).toHaveLength(1);
    expect(liveEditor().isEditable).toBe(false);
    expect(liveEditor().view.dom.getAttribute('aria-readonly')).toBe('true');
    expect(liveEditor().getHTML()).toBe('<p>intro</p><h2>Last</h2>');
    expect(calls).toEqual([]);
  });

  it('reports nothing for a vetoed transaction and only the selection move of a skipUpdate root with an appended change', async () => {
    const calls: string[] = [];
    await update(() => {
      root.render(<DomternalEditor extensions={extensions} content="<p>Hello</p>" onCreate={onCreate}
        onUpdate={() => { calls.push('update'); }} onSelectionChange={() => { calls.push('selection'); }} />);
    });
    const editor = liveEditor();

    await update(() => { editor.view.dispatch(editor.state.tr.insertText('X', 1).setMeta('veto', true)); });
    await update(() => { moveSelection(editor, { veto: true }); });
    expect(calls).toEqual([]);

    await update(() => { moveSelection(editor, { appendDoc: true, skipUpdate: true }); });
    expect(editor.getText()).toBe('Hello!');
    expect(calls).toEqual(['selection']);
  });

  it('refreshes useEditorState when only an appended transaction changed the document', async () => {
    const element = document.createElement('div');
    document.body.appendChild(element);
    const editor = new Editor({ element, extensions: [Document, Paragraph, Text, AppendProbe], content: '<p>Hello</p>' });
    function Html(): ReactNode {
      const { htmlContent } = useEditorState(editor);
      return createElement('output', null, htmlContent);
    }
    try {
      await update(() => { root.render(<Html />); });
      expect(container.textContent).toBe('<p>Hello</p>');

      await update(() => { moveSelection(editor, { appendDoc: true }); });
      expect(container.textContent).toBe('<p>Hello!</p>');

      await update(() => { moveSelection(editor, { appendDoc: true, skipUpdate: true }); });
      expect(container.textContent).toBe('<p>Hello!!</p>');
    } finally {
      editor.destroy();
      element.remove();
    }
  });
});
