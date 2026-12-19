import { describe, expect, it } from 'vitest';
import { Mark } from './Mark.js';
import { Editor } from './Editor.js';
import { Document } from './nodes/Document.js';
import { Paragraph } from './nodes/Paragraph.js';
import { Text } from './nodes/Text.js';
import { StarterKit } from './extensions/StarterKit.js';

describe('JSON snapshots', () => {
  it.each(['initial', 'set', 'insert', 'array'])('isolates nested JSON input for %s content', operation => {
    const node = Paragraph.extend({ addAttributes: () => ({ sizes: { default: null, rendered: false } }) });
    const mark = Mark.create({
      name: 'note', addAttributes: () => ({ meta: { default: null, rendered: false } }),
      renderHTML: () => ['span', 0],
    });
    const sizes = [120];
    const meta = { entries: [{ id: 'A' }] };
    const block = { type: 'paragraph', attrs: { sizes }, content: [
      { type: 'text', text: 'Hi', marks: [{ type: 'note', attrs: { meta } }] },
    ] };
    const content = { type: 'doc', content: [block] };
    const editor = new Editor({ extensions: [Document, node, Text, mark], content: operation === 'initial' ? content : '' });
    try {
      if (operation === 'set') expect(editor.setContent(content)).toBe(true);
      if (operation === 'insert' || operation === 'array') {
        expect(editor.commands.insertContent(operation === 'insert' ? block : [block])).toBe(true);
      }
      const before = editor.getJSON();
      expect(before.content![0]!.attrs!['sizes']).toEqual([120]);
      sizes[0] = 300;
      meta.entries[0]!.id = 'B';
      expect(editor.getJSON()).toEqual(before);
    } finally { editor.destroy(); }
  });

  it('detaches node and mark attributes from the editor and other snapshots', () => {
    const html = '<h2>Hello <a href="https://first.example">Link</a></h2>';
    const editor = new Editor({ extensions: [StarterKit], content: html });
    try {
      const first = editor.getJSON();
      const next = editor.getJSON();
      const heading = first.content![0]!;
      heading.attrs!['level'] = 3;
      heading.content![1]!.marks![0]!.attrs!['href'] = 'https://second.example';
      expect(editor.getHTML()).toBe(html);
      expect(editor.getJSON()).toEqual(next);
      expect(next.content![0]!.attrs!['level']).toBe(2);
      expect(next.content![0]!.content![1]!.marks![0]!.attrs!['href']).toBe('https://first.example');
    } finally { editor.destroy(); }
  });

  it('detaches nested root attributes without losing nulls or array entries', () => {
    const root = Document.extend({
      addAttributes: () => ({ meta: { default: null, rendered: false } }),
    });
    const data = { type: 'doc', attrs: { meta: [{ value: 42 }, null] }, content: [{ type: 'paragraph' }] };
    const editor = new Editor({ extensions: [root, Paragraph, Text], content: data });
    try {
      const meta = editor.getJSON().attrs!['meta'] as [{ value: number }, null];
      meta[0].value = 7;
      meta.pop();
      expect(editor.getJSON().attrs!['meta']).toEqual([{ value: 42 }, null]);
    } finally { editor.destroy(); }
  });
});
