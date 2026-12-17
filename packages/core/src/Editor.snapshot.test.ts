import { describe, expect, it } from 'vitest';
import { Editor } from './Editor.js';
import { Document } from './nodes/Document.js';
import { Paragraph } from './nodes/Paragraph.js';
import { Text } from './nodes/Text.js';
import { StarterKit } from './extensions/StarterKit.js';

describe('JSON snapshots', () => {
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
