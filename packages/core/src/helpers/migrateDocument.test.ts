import { afterEach, describe, expect, it, vi } from 'vitest';
import { Editor } from '../Editor.js';
import { Document } from '../nodes/Document.js';
import { Paragraph } from '../nodes/Paragraph.js';
import { Heading } from '../nodes/Heading.js';
import { Text } from '../nodes/Text.js';
import { Bold } from '../marks/Bold.js';
import type { JSONContent } from '../types/Content.js';
import { DocumentMigrationError, migrateDocument } from './migrateDocument.js';

let editor: Editor;
function setup(): Editor {
  editor = new Editor({
    extensions: [Document, Paragraph, Heading, Text, Bold],
    content: '<p>Live</p>',
  });
  return editor;
}
afterEach(() => { editor.destroy(); });

describe('versioned documents', () => {
  it('runs ordered steps on detached data, validates once and is idempotent', () => {
    const ed = setup();
    const input = {
      version: 0,
      doc: { type: 'doc', content: [{ type: 'title', content: [{ type: 'text', text: 'Notes' }] }] },
    };
    const steps = {
      0: (doc: JSONContent): JSONContent => { doc.content![0]!.type = 'heading'; return doc; },
      1: (doc: JSONContent): JSONContent => { doc.content![0]!.attrs = { level: 2 }; return doc; },
    };
    const migrated = migrateDocument(input, ed.schema, { targetVersion: 2, steps });
    expect(input.doc.content[0]?.type).toBe('title');
    expect(ed.getText()).toBe('Live');
    expect(migrated.version).toBe(2);
    expect(migrateDocument(migrated, ed.schema, { targetVersion: 2, steps })).toEqual(migrated);
    expect(ed.setContent(migrated.doc, false)).toBe(true);
    expect(ed.getHTML()).toContain('<h2>Notes</h2>');
    migrated.doc.content![0]!.attrs!['level'] = 1;
    expect(ed.getHTML()).toContain('<h2>Notes</h2>');
  });

  it('checks the complete path before calling any code and refuses future documents', () => {
    const ed = setup();
    const step = vi.fn((doc: JSONContent) => doc);
    const load = (version: number): JSONContent => {
      return migrateDocument({ version, doc: ed.getJSON() }, ed.schema, { targetVersion: 2, steps: { 0: step } }).doc;
    };
    expect(() => load(0)).toThrow(expect.objectContaining({ code: 'missing-step', version: 1 }));
    expect(() => load(3)).toThrow(expect.objectContaining({ code: 'future-version' }));
    for (const invalid of [-1, 0.1, NaN, Infinity]) expect(() => load(invalid)).toThrow(DocumentMigrationError);
    expect(step).not.toHaveBeenCalled();
  });

  it('reports the failing revision and keeps the original snapshot intact', () => {
    const ed = setup();
    const input = { version: 1, doc: ed.getJSON() };
    const cause = new Error('converter failed');
    expect(() => migrateDocument(input, ed.schema, {
      targetVersion: 2, steps: { 1: doc => { doc.content = []; throw cause; } },
    })).toThrow(expect.objectContaining({ version: 1, code: 'step-failed', cause }));
    expect(input.doc).toEqual(ed.getJSON());
  });

  it.each<JSONContent>([
    { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'A', marks: [{ type: ['bold'] as unknown as string }] },
    ] }] },
    { type: 'paragraph' },
    { type: 'doc', marks: [{ type: 'bold' }], content: [{ type: 'paragraph' }] },
    { type: 'doc', content: [{ type: 'unknown' }] },
    { type: 'doc', content: [{ type: 'paragraph', attrs: { indentFromFuture: 1 } }] },
    { type: 'doc', content: [{ type: 'heading', attrs: { level: 99 } }] },
    { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'A', marks: [{ type: 'bold', attrs: { custom: true } }] },
    ] }] },
    { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'A', marks: [{ type: 'unknown' }] },
    ] }] },
  ])('refuses a lossy schema conversion %#', doc => {
    const ed = setup();
    expect(() => migrateDocument({ version: 2, doc }, ed.schema, { targetVersion: 2 }))
      .toThrow(expect.objectContaining({ code: 'incompatible-document' }));
    expect(ed.getText()).toBe('Live');
  });
});
