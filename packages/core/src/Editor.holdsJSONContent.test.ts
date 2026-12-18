import { afterEach, describe, expect, it, vi } from 'vitest';
import { Editor } from './Editor.js';
import { Document } from './nodes/Document.js';
import { Paragraph } from './nodes/Paragraph.js';
import { Text } from './nodes/Text.js';
import { Heading } from './nodes/Heading.js';
import type { JSONContent } from './types/index.js';

let editor: Editor;

afterEach(() => { editor.destroy(); });

describe('Editor.holdsJSONContent', () => {
  it('ignores object key order but preserves nested values, array order and shape', () => {
    const doc = Document.extend({
      addAttributes: () => ({ meta: { default: null, rendered: false } }),
    });
    const content: JSONContent = {
      type: 'doc', attrs: { meta: { tags: ['a', 'b'], published: false } },
      content: [{ type: 'paragraph' }, { type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] }],
    };
    editor = new Editor({ extensions: [doc, Paragraph, Text], content });
    const state = editor.state;
    const read = vi.spyOn(editor, 'getJSON');
    expect(editor.holdsJSONContent({
      attrs: { meta: { published: false, tags: ['a', 'b'] } }, type: 'doc',
      content: [{ type: 'paragraph' }, { content: [{ text: 'Hi', type: 'text' }], type: 'paragraph' }],
    })).toBe(true);
    for (const meta of [
      { tags: ['b', 'a'], published: false }, { tags: ['a', 'b'], published: true },
      { tags: { 0: 'a', 1: 'b' }, published: false }, { tags: ['a', 'b'], renamed: false },
    ]) {
      expect(editor.holdsJSONContent({ ...content, attrs: { meta } })).toBe(false);
    }
    expect(editor.holdsJSONContent({ ...content, content: [...(content.content ?? [])].reverse() })).toBe(false);
    for (const value of [null, '<p>Hi</p>', [], { type: 'text', text: 'Hi' }]) {
      expect(editor.holdsJSONContent(value)).toBe(false);
    }
    expect(read).not.toHaveBeenCalled();
    expect(editor.state).toBe(state);
  });

  it('accepts a normalized input and a raw echo without dispatching or reporting a repair', () => {
    const report = vi.fn();
    editor = new Editor({
      extensions: [Document, Paragraph, Text, Heading.configure({ levels: [1, 2] })],
      content: '<h2>A</h2>', onContentDiagnostic: report,
    });
    const stored = editor.getJSON();
    const heading = stored.content?.[0];
    if (!heading) throw new Error('Missing heading');
    heading.attrs = { ...heading.attrs, level: 4 };
    const state = editor.state;
    expect(editor.holdsJSONContent(stored)).toBe(true);
    expect(editor.state).toBe(state);
    expect(heading.attrs['level']).toBe(4);
    editor.view.dispatch(editor.state.tr.setNodeAttribute(0, 'level', 4));
    expect(editor.holdsJSONContent(stored)).toBe(true);
    expect(editor.holdsJSONContent({ ...stored, content: [{ type: 'paragraph' }] })).toBe(false);
    expect(report).not.toHaveBeenCalled();
  });
});
