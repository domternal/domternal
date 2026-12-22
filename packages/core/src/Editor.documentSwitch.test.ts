import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from './Editor.js';
import { Document } from './nodes/Document.js';
import { Paragraph } from './nodes/Paragraph.js';
import { Text } from './nodes/Text.js';
import { History } from './extensions/History.js';
import { CharacterCount } from './extensions/CharacterCount.js';
import { StarterKit } from './extensions/StarterKit.js';
import type { AnyExtension, JSONContent } from './types/index.js';

const editors: Editor[] = [];

function open(content: string | JSONContent, extensions: AnyExtension[] = [StarterKit]): Editor {
  const editor = new Editor({ extensions, content });
  editors.push(editor);
  return editor;
}

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
});

describe('composition keys', () => {
  it('recognizes composition in the view between browser events', () => {
    const editor = open('<p>First</p>');
    const key = new KeyboardEvent('keydown', { key: 'Enter' });
    expect(editor.isComposing(key)).toBe(false);
    editor.view.dom.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    expect(editor.isComposing(key)).toBe(true);
    editor.view.dom.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    expect(editor.isComposing(key)).toBe(false);
  });

  it.each([{ isComposing: true }, { keyCode: 229 }])('bypasses Enter commands without canceling the browser event', init => {
    const editor = open('<p>First</p>');
    const before = editor.state.doc;
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter', ...init });
    editor.view.dom.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(editor.state.doc).toBe(before);
    editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter' }));
    expect(editor.state.doc.childCount).toBe(2);
  });
});

describe('document switches', () => {
  it.each(['replace', 'clear', 'select all'])('isolates undo after a previous %s', operation => {
    const editor = open('<p>First</p>');
    if (operation === 'replace') editor.setContent('<p>Changed</p>');
    else if (operation === 'clear') editor.clearContent();
    else editor.chain().selectAll().insertText('Changed').run();
    expect(editor.can().undo()).toBe(true);
    const saves: string[] = [];
    editor.on('update', () => { saves.push(editor.getText()); });
    expect(editor.setContent('<p>Second</p>', false)).toBe(true);
    expect(editor.can().undo()).toBe(false);
    editor.commands.insertText('!');
    expect(editor.commands.undo()).toBe(true);
    expect(editor.getText()).toBe('Second');
    expect(editor.commands.undo()).toBe(false);
    expect(editor.commands.redo()).toBe(true);
    expect(saves).toEqual(['Second!', 'Second', 'Second!']);
  });

  it('discards redo on a silent clear, but preserves it on a rejected replacement', () => {
    const editor = open('<p>A</p>', [StarterKit, CharacterCount.configure({ limit: 3 })]);
    editor.commands.insertText('1');
    editor.commands.undo();
    expect(editor.setContent('<p>Too long</p>', false)).toBe(false);
    expect(editor.can().redo()).toBe(true);
    expect(editor.clearContent(false)).toBe(true);
    expect(editor.can().redo()).toBe(false);
  });

  it('can request a history boundary independently of update notifications', () => {
    const editor = open('<p>A</p>');
    const updates: string[] = [];
    editor.on('update', () => { updates.push(editor.getText()); });
    editor.commands.insertText('1');
    expect(editor.setContent('<p>B</p>', { resetHistory: true })).toBe(true);
    expect(editor.can().undo()).toBe(false);
    expect(updates).toEqual(['1A', 'B']);
    editor.commands.insertText('!');
    expect(editor.commands.setContent('<p>B!</p>', { emitUpdate: false, resetHistory: false })).toBe(true);
    expect(editor.can().undo()).toBe(true);
    editor.commands.undo();
    expect(editor.getText()).toBe('B');
  });

  it('updates and resets declared root attributes together with the content', () => {
    const root = Document.extend({
      addAttributes: () => ({ revisionId: { default: null, rendered: false } }),
    });
    const data = (id: string, text: string): JSONContent => ({
      type: 'doc', attrs: { revisionId: id }, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    });
    const editor = open(data('A', 'First'), [root, Paragraph, Text, History]);
    expect(editor.setContent(data('B', 'Second'))).toBe(true);
    expect(editor.getJSON()).toEqual(data('B', 'Second'));
    expect(editor.commands.undo()).toBe(true);
    expect(editor.getJSON()).toEqual(data('A', 'First'));
    expect(editor.setContent(data('C', 'First'), false)).toBe(true);
    expect(editor.getJSON()).toEqual(data('C', 'First'));
    expect(editor.clearContent()).toBe(true);
    expect(editor.getJSON().attrs?.['revisionId']).toBeNull();
    expect(editor.commands.undo()).toBe(true);
    expect(editor.getJSON()).toEqual(data('C', 'First'));
    expect(editor.clearContent(false)).toBe(true);
    expect(editor.getJSON().attrs?.['revisionId']).toBeNull();
    expect(editor.can().undo()).toBe(false);
    editor.setContent(data('D', 'Next'));
    editor.setContent('<p>Next</p>', false);
    expect(editor.getJSON().attrs?.['revisionId']).toBeNull();
  });
});
