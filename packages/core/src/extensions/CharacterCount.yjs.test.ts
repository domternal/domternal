import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { undo, redo, ySyncPlugin, yUndoPlugin } from 'y-prosemirror';
import { Editor } from '../Editor.js';
import { Extension } from '../Extension.js';
import { StarterKit } from './StarterKit.js';
import { CharacterCount, type CharacterCountOptions, type CharacterCountStorage } from './CharacterCount.js';

const clients: { editor: Editor; doc: Y.Doc }[] = [];
afterEach(() => {
  for (const { editor, doc } of clients.splice(0)) {
    editor.destroy();
    doc.destroy();
  }
});

function connect(options: Partial<CharacterCountOptions>, doc = new Y.Doc()): {
  editor: Editor;
  doc: Y.Doc;
  counter: CharacterCountStorage;
} {
  const sync = Extension.create({
    name: 'sync',
    addProseMirrorPlugins: () => [ySyncPlugin(doc.getXmlFragment('default')), yUndoPlugin()],
  });
  const editor = new Editor({
    extensions: [StarterKit.configure({ history: false }), CharacterCount.configure(options), sync],
  });
  clients.push({ editor, doc });
  return { editor, doc, counter: editor.storage['characterCount'] as CharacterCountStorage };
}

function send(from: Y.Doc, to: Y.Doc): void {
  Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)), 'remote');
}

describe('CharacterCount with shared documents', () => {
  it('accepts concurrent inserts over the limit without losing either edit on the next deletion', () => {
    const a = connect({ limit: 5 });
    const b = connect({ limit: 5 });
    a.editor.setContent('<p>abc</p>');
    send(a.doc, b.doc);
    a.editor.view.dispatch(a.editor.state.tr.insertText('12', 4));
    b.editor.view.dispatch(b.editor.state.tr.insertText('34', 4));
    send(a.doc, b.doc);
    send(b.doc, a.doc);

    const merged = a.editor.getText();
    expect(merged).toMatch(/^abc(?:1234|3412)$/);
    expect(b.editor.getText()).toBe(merged);
    expect(a.counter.isLimitExceeded()).toBe(true);
    a.editor.commands.insertText('x');
    expect(a.editor.getText()).toBe(merged);
    a.editor.view.dispatch(a.editor.state.tr.delete(1, 2));
    send(a.doc, b.doc);
    expect(a.editor.getText()).toBe(merged.slice(1));
    expect(b.editor.getText()).toBe(merged.slice(1));
    expect(b.doc.getXmlFragment('default').toJSON()).toContain(merged.slice(1));
  });

  it('loads over-limit shared content and accepts Yjs undo and redo', () => {
    const a = connect({});
    a.editor.setContent('<p>one two three</p>');
    const doc = new Y.Doc();
    send(a.doc, doc);
    const b = connect({ wordLimit: 1 }, doc);
    expect(b.counter.words()).toBe(3);
    b.editor.view.dispatch(b.editor.state.tr.delete(8, 14));
    expect(b.counter.words()).toBe(2);
    expect(undo(b.editor.state)).toBe(true);
    expect(b.editor.getText()).toBe('one two three');
    expect(redo(b.editor.state)).toBe(true);
    expect(b.editor.getText()).toBe('one two');
  });
});
