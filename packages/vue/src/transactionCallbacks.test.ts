import { createApp, defineComponent, effectScope, h, nextTick, shallowRef, type App } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Bold, CharacterCount, Extension, type Content, type Editor } from '@domternal/core';
import { Plugin, TextSelection } from '@domternal/pm/state';
import { DomternalEditor } from './DomternalEditor.js';
import { Domternal } from './Domternal.js';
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
let app: App | undefined;
let editors: Editor[];
const onCreate = (editor: Editor): void => { editors.push(editor); };

function mount(render: () => ReturnType<typeof h>): void {
  app = createApp(defineComponent({ setup: () => render }));
  app.mount(container);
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
  container = document.createElement('div');
  document.body.appendChild(container);
  editors = [];
});

afterEach(() => {
  app?.unmount();
  app = undefined;
  container.remove();
});

describe('Vue transaction callbacks', () => {
  it.each([true, false])('forwards history=false at creation, compound=%s', async compound => {
    mount(() => compound
      ? h(Domternal, { history: false, onCreate }, () => h(Domternal.Content))
      : h(DomternalEditor, { history: false, onCreate }));
    await nextTick();
    expect(liveEditor().extensionManager.extensions.some(extension => extension.name === 'history')).toBe(false);
  });

  it('clears full and selected state when a manually supplied editor is destroyed', async () => {
    mount(() => h(DomternalEditor, { content: '<p>Draft</p>', onCreate }));
    await nextTick();
    const first = liveEditor();
    const input = shallowRef<Editor | null>(first);
    const scope = effectScope();
    try {
      scope.run(() => {
        const state = useEditorState(input);
        const selected = useEditorState(input, editor => editor.getText());
        expect(state.htmlContent.value).toBe('<p>Draft</p>');
        expect(selected.value).toBe('Draft');
        first.destroy();
        expect(state.htmlContent.value).toBe('');
        expect(state.jsonContent.value).toBeNull();
        expect(state.isEmpty.value).toBe(true);
        expect(selected.value).toBeUndefined();
      });
    } finally { scope.stop(); }
  });

  it('releases the exposed ref on direct disposal and skips the late model write', async () => {
    const saved = vi.fn();
    const destroyed = vi.fn();
    const exposed = shallowRef<{ editor: Editor | null; isEditable: boolean } | null>(null);
    mount(() => h(DomternalEditor, {
      ref: exposed, onCreate, onDestroy: destroyed, 'onUpdate:modelValue': saved,
      onUpdate: ({ editor }: { editor: Editor }) => { editor.destroy(); },
    }));
    await nextTick();
    const first = liveEditor();
    expect(exposed.value?.isEditable).toBe(true);
    first.commands.insertText('Change');
    await nextTick();
    expect(exposed.value?.editor).toBeNull();
    expect(saved).not.toHaveBeenCalled();
    app?.unmount();
    app = undefined;
    expect(destroyed).toHaveBeenCalledOnce();
  });

  it.each([true, false])('isolates equal content across document keys, legacy peer=%s', async legacy => {
    const key = shallowRef(1);
    const model = shallowRef<Content>('<p>Draft</p>');
    const updates = vi.fn();
    mount(() => h(DomternalEditor, {
      documentKey: key.value, modelValue: model.value, onCreate, onUpdate: updates,
      'onUpdate:modelValue': (value: Content) => { model.value = value; },
    }));
    await nextTick();
    const first = liveEditor();
    first.clearContent();
    await nextTick();
    expect(first.can().undo()).toBe(true);
    expect(model.value).toBe('<p></p>');
    if (legacy) Object.defineProperty(first, 'holdsJSONContent', { value: undefined });
    key.value = 2;
    await nextTick();
    expect(liveEditor().can().undo()).toBe(false);
    expect(liveEditor().can().redo()).toBe(false);
    expect(first.isDestroyed).toBe(legacy);
    expect(updates).toHaveBeenCalledOnce();
  });

  it('locks a rejected key switch and restores the original history on return', async () => {
    const guard = Extension.create({
      name: 'guard', addProseMirrorPlugins: () => [new Plugin({
        filterTransaction: tr => !tr.getMeta('domternal:replaceDocument'),
      })],
    });
    const key = shallowRef('A');
    const updates = vi.fn();
    const rejected = vi.fn();
    mount(() => h(DomternalEditor, {
      extensions: [guard], content: '<p>A</p>', documentKey: key.value, onCreate,
      onUpdate: updates, onContentError: rejected,
    }));
    await nextTick();
    const first = liveEditor();
    first.commands.insertText('X');
    key.value = 'B';
    await nextTick();
    expect(first.isEditable).toBe(false);
    expect(rejected).toHaveBeenCalledOnce();
    first.commands.insertText('Y');
    expect(updates).toHaveBeenCalledOnce();
    key.value = 'A';
    await nextTick();
    expect(first.isEditable).toBe(true);
    expect(first.can().undo()).toBe(true);
  });

  it('serializes HTML once per edit across the state and v-model', async () => {
    const value = shallowRef<Content>('<p>A</p>');
    const exposed = shallowRef<{ htmlContent: string } | null>(null);
    mount(() => h(DomternalEditor, {
      ref: exposed, modelValue: value.value, onCreate, 'onUpdate:modelValue': (next: Content) => { value.value = next; },
    }));
    await nextTick();
    const editor = liveEditor();
    const html = vi.spyOn(editor, 'getHTML');
    const json = vi.spyOn(editor, 'getJSON');
    editor.commands.insertText('1');
    await nextTick();
    editor.commands.insertText('2');
    await nextTick();
    expect(exposed.value?.htmlContent).toBe('<p>12A</p>');
    expect(html).toHaveBeenCalledTimes(2);
    expect(json).not.toHaveBeenCalled();
    expect(value.value).toBe('<p>12A</p>');
  });

  it('only serializes JSON while a JSON model listener is attached', async () => {
    const save = vi.fn();
    const bound = shallowRef(false);
    mount(() => h(DomternalEditor, {
      outputFormat: 'json', onCreate, ...(bound.value ? { 'onUpdate:modelValue': save } : {}),
    }));
    await nextTick();
    const editor = liveEditor();
    const html = vi.spyOn(editor, 'getHTML');
    const json = vi.spyOn(editor, 'getJSON');
    editor.commands.insertText('A');
    expect(json).not.toHaveBeenCalled();
    bound.value = true;
    await nextTick();
    editor.commands.insertText('B');
    expect(save).toHaveBeenCalledWith(editor.state.doc.toJSON());
    bound.value = false;
    await nextTick();
    editor.commands.insertText('C');
    expect(html).not.toHaveBeenCalled();
    expect(json).toHaveBeenCalledOnce();
    expect(save).toHaveBeenCalledOnce();
  });

  it('releases the mounted view when an onCreate callback throws', () => {
    const failure = new Error('Creation failed');
    const report = vi.fn();
    app = createApp({
      setup: () => () => h(DomternalEditor, {
        onCreate: (editor: Editor) => { onCreate(editor); throw failure; },
      }),
    });
    app.config.errorHandler = report;
    app.mount(container);
    expect(report.mock.calls[0]?.[0]).toBe(failure);
    expect(liveEditor().view.isDestroyed).toBe(true);
  });

  it('releases the mounted view when an onDestroy callback throws', async () => {
    mount(() => h(DomternalEditor, {
      onCreate, onDestroy: () => { throw new Error('Cleanup failed'); },
    }));
    await nextTick();
    const current = app;
    app = undefined;
    expect(() => { current?.unmount(); }).toThrow('Cleanup failed');
    expect(liveEditor().view.isDestroyed).toBe(true);
  });

  it.each([true, false])('restores the draft after a rejected write and schema change, editable=%s', async editable => {
    const initial = '<p><strong>A</strong></p>';
    const strong = shallowRef(true);
    const model = shallowRef<Content>(initial);
    mount(() => h(DomternalEditor, {
      extensions: strong.value ? [Bold] : [], modelValue: model.value, editable, onCreate,
    }));
    await nextTick();
    const editor = liveEditor();
    model.value = { type: 'text', text: 'Invalid' };
    await nextTick();
    expect(editor.isEditable).toBe(false);
    model.value = initial;
    strong.value = false;
    await nextTick();
    expect(editor.getHTML()).toBe(initial);
    expect(editor.isEditable).toBe(editable);
    strong.value = true;
    await nextTick();
    expect(liveEditor()).toBe(editor);
    expect(editor.isEditable).toBe(editable);
  });

  it('retries a mark when a changed extension list is copied after mutation', async () => {
    const list = shallowRef<typeof Bold[]>([]);
    const model = shallowRef<Content>('<p>A</p>');
    mount(() => h(DomternalEditor, {
      extensions: list.value, modelValue: model.value, onCreate,
    }));
    await nextTick();
    model.value = { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'B', marks: [{ type: 'bold' }] }] },
    ] };
    await nextTick();
    expect(liveEditor().isEditable).toBe(false);
    list.value.push(Bold);
    list.value = [...list.value];
    await nextTick();
    expect(liveEditor().getHTML()).toBe('<p><strong>B</strong></p>');
    expect(liveEditor().isEditable).toBe(true);
  });

  it('keeps the live draft and its undo history on an incompatible schema change', async () => {
    const strong = shallowRef(true);
    const model = shallowRef('<p><strong>A</strong> draft</p>');
    const errors: unknown[] = [];
    mount(() => h(DomternalEditor, {
      extensions: strong.value ? [Bold] : [], modelValue: model.value, onCreate,
      onContentError: ({ content }: { content: unknown }) => { errors.push(content); },
    }));
    await nextTick();
    const first = liveEditor();
    first.view.dispatch(first.state.tr.insertText('!', 8));
    const before = first.state;
    strong.value = false;
    await nextTick();
    expect(first.isDestroyed).toBe(false);
    expect(first.state).toBe(before);
    expect(first.getHTML()).toBe('<p><strong>A</strong> draft!</p>');
    expect(errors).toEqual([first.getJSON()]);
    model.value = '<p>Next</p>';
    await nextTick();
    expect(first.isDestroyed).toBe(true);
    expect(liveEditor().getText()).toBe('Next');
  });

  it.each([false, true])('blocks stale saves after a rejected switch and recovers, rebuild=%s', async rebuild => {
    const model = shallowRef<Content>('<p>A</p>');
    const changes: Content[] = [];
    const errors: unknown[] = [];
    const limit = CharacterCount.configure({ limit: 5 });
    mount(() => h(DomternalEditor, {
      extensions: rebuild && model.value !== '<p>A</p>' ? [limit, Bold] : [limit], modelValue: model.value, onCreate,
      onContentError: ({ content }: { content: unknown }) => { errors.push(content); },
      onUpdate: () => { changes.push('update'); },
      'onUpdate:modelValue': (value: Content) => { changes.push(value); },
    }));
    await nextTick();
    const first = liveEditor();
    model.value = rebuild ? { type: 'text', text: 'Invalid' } : '<p>Too long</p>';
    await nextTick();
    expect(errors).toEqual([model.value]);
    expect(first.isEditable).toBe(false);
    expect(first.getText()).toBe('A');
    first.view.dispatch(first.state.tr.insertText('!', 2));
    expect(changes).toEqual([]);
    model.value = '<p>B</p>';
    await nextTick();
    const next = liveEditor();
    expect(next.isEditable).toBe(true);
    next.view.dispatch(next.state.tr.insertText('!', 2));
    expect(changes).toEqual(['update', '<p>B!</p>']);
  });

  it.each(['content', 'v-model', 'compound'] as const)(
    'routes edits to the current document when %s and the save callback change together',
    async (path) => {
      const current = shallowRef('First');
      const listening = shallowRef(true);
      const saves: string[] = [];
      const models: unknown[] = [];
      mount(() => {
        const id = current.value;
        const html = `<p>${id}</p>`;
        const props = {
          onCreate,
          extensions: [Bold],
          ...(listening.value && {
            onUpdate: ({ editor }: { editor: Editor }) => { saves.push(`${id}:${editor.getText()}`); },
          }),
        };
        if (path === 'compound') {
          return h(Domternal, { ...props, content: html }, { default: () => h(Domternal.Content) });
        }
        return h(DomternalEditor, {
          ...props,
          ...(path === 'v-model' ? { modelValue: html } : { content: html }),
          'onUpdate:modelValue': (value: unknown) => { models.push(value); },
        });
      });
      await nextTick();
      const editor = liveEditor();
      current.value = 'Second';
      await nextTick();
      expect(liveEditor()).toBe(editor);
      expect(editor.getText()).toBe('Second');
      expect(saves).toEqual([]);
      expect(models).toEqual([]);
      editor.view.dispatch(editor.state.tr.insertText('New ', 1));
      expect(saves).toEqual(['Second:New Second']);
      if (path === 'v-model') expect(models).toEqual(['<p>New Second</p>']);

      listening.value = false;
      await nextTick();
      editor.view.dispatch(editor.state.tr.insertText('1', 1));
      expect(saves).toHaveLength(1);
      listening.value = true;
      await nextTick();
      editor.view.dispatch(editor.state.tr.insertText('2', 1));
      expect(saves).toEqual(['Second:New Second', 'Second:21New Second']);
      expect(editors).toHaveLength(1);
    },
  );

  it('uses the new document and callback during a schema change, keeping edits on a later rebuild', async () => {
    const strong = shallowRef(false);
    const content = shallowRef('<p>First</p>');
    const created: string[] = [];
    mount(() => {
      const label = strong.value ? 'bold' : 'plain';
      return h(DomternalEditor, {
        extensions: strong.value ? [Bold] : [],
        modelValue: content.value,
        onCreate: (editor: Editor) => { onCreate(editor); created.push(`${label}:${editor.getHTML()}`); },
      });
    });
    await nextTick();
    const first = liveEditor();
    strong.value = true;
    content.value = '<p><strong>Second</strong></p>';
    await nextTick();
    expect(first.isDestroyed).toBe(true);
    expect(created).toEqual(['plain:<p>First</p>', 'bold:<p><strong>Second</strong></p>']);
    const second = liveEditor();
    second.setContent('<p>Unsaved</p>');
    strong.value = false;
    await nextTick();
    expect(liveEditor().getText()).toBe('Unsaved');
    expect(created).toHaveLength(3);
    expect(container.querySelectorAll('.ProseMirror')).toHaveLength(1);
  });

  it('skips an exact v-model echo but applies a replacement from the parent', async () => {
    const model = shallowRef<Content>('<p>First</p>');
    mount(() => h(DomternalEditor, {
      modelValue: model.value,
      content: '<p>Fallback</p>',
      onCreate,
      'onUpdate:modelValue': (value: Content) => { model.value = value; },
    }));
    await nextTick();
    const editor = liveEditor();
    const read = vi.spyOn(editor, 'getHTML');
    editor.view.dispatch(editor.state.tr.insertText('New ', 1));
    const reads = read.mock.calls.length;
    await nextTick();
    expect(model.value).toBe('<p>New First</p>');
    expect(read).toHaveBeenCalledTimes(reads);
    expect(editor.state.selection.from).toBe(5);

    model.value = '<p>Second</p>';
    await nextTick();
    expect(editor.getText()).toBe('Second');
  });

  it('only serializes document changes, including changes appended to a selection move', async () => {
    const exposed = shallowRef<{ htmlContent: string; jsonContent: Content } | null>(null);
    mount(() => h(DomternalEditor, { ref: exposed, extensions, content: '<p>Hello</p>', onCreate }));
    await nextTick();
    const editor = liveEditor();
    const html = vi.spyOn(editor, 'getHTML');
    const json = vi.spyOn(editor, 'getJSON');
    moveSelection(editor);
    editor.setEditable(false);
    editor.setEditable(true);
    expect(html).not.toHaveBeenCalled();
    expect(json).not.toHaveBeenCalled();

    moveSelection(editor, { appendDoc: true, skipUpdate: true });
    expect(html).not.toHaveBeenCalled();
    expect(json).not.toHaveBeenCalled();
    expect(exposed.value?.htmlContent).toBe('<p>Hello!</p>');
    expect(json).not.toHaveBeenCalled();
    expect(exposed.value?.jsonContent).toEqual(editor.state.doc.toJSON());
    moveSelection(editor);
    expect(exposed.value?.htmlContent).toBe('<p>Hello!</p>');
    expect(exposed.value?.jsonContent).toEqual(editor.state.doc.toJSON());
    expect(html).toHaveBeenCalledOnce();
    expect(json).toHaveBeenCalledOnce();
  });

  it('reports a selection move that a plugin answers with a change to onSelectionChange, then onUpdate and v-model', async () => {
    const calls: string[] = [];
    const models: unknown[] = [];
    mount(() => h(DomternalEditor, {
      extensions, modelValue: '<p>Hello</p>', onCreate,
      onUpdate: ({ editor }: { editor: Editor }) => { calls.push(`update:${editor.getText()}`); },
      onSelectionChange: () => { calls.push('selection'); },
      'onUpdate:modelValue': (value: unknown) => { models.push(value); },
    }));
    await nextTick();

    moveSelection(liveEditor(), { appendDoc: true });
    expect(calls).toEqual(['selection', 'update:Hello!']);
    expect(models).toEqual(['<p>Hello!</p>']);

    moveSelection(liveEditor());
    expect(calls).toEqual(['selection', 'update:Hello!', 'selection']);
  });

  it('reports nothing for a vetoed transaction and only the selection move of a skipUpdate root with an appended change', async () => {
    const calls: string[] = [];
    mount(() => h(DomternalEditor, {
      extensions, content: '<p>Hello</p>', onCreate,
      onUpdate: () => { calls.push('update'); },
      onSelectionChange: () => { calls.push('selection'); },
    }));
    await nextTick();
    const editor = liveEditor();

    editor.view.dispatch(editor.state.tr.insertText('X', 1).setMeta('veto', true));
    moveSelection(editor, { veto: true });
    expect(calls).toEqual([]);

    moveSelection(editor, { appendDoc: true, skipUpdate: true });
    expect(editor.getText()).toBe('Hello!');
    expect(calls).toEqual(['selection']);
  });
});
