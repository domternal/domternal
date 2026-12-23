/**
 * Tests for CharacterCount extension
 *
 * Tests the storage functions and limit enforcement.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { Schema } from '@domternal/pm/model';
import { EditorState } from '@domternal/pm/state';
import { CharacterCount, characterCountPluginKey } from './CharacterCount.js';
import type { CharacterCountStorage } from './CharacterCount.js';
import { Document } from '../nodes/Document.js';
import { Text } from '../nodes/Text.js';
import { Paragraph } from '../nodes/Paragraph.js';
import { HardBreak } from '../nodes/HardBreak.js';
import { generateText } from '../helpers/ssr.js';
import { Bold } from '../marks/Bold.js';
import { Blockquote } from '../nodes/Blockquote.js';
import { Node } from '../Node.js';
import { Editor } from '../Editor.js';

// Create a simple schema for testing
const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: {
      group: 'block',
      content: 'inline*',
      toDOM: () => ['p', 0],
      parseDOM: [{ tag: 'p' }],
    },
    text: { group: 'inline' },
  },
});

// Helper to create editor state with content
function createState(text: string): EditorState {
  const doc = schema.node('doc', null, [
    schema.node('paragraph', null, text ? [schema.text(text)] : []),
  ]);
  return EditorState.create({ schema, doc });
}

describe('CharacterCount', () => {
  it('counts graphemes across marks but never across separate blocks or hard breaks', () => {
    const editor = new Editor({
      extensions: [Document, Paragraph, Text, Bold, HardBreak, CharacterCount.configure({ mode: 'grapheme', limit: 6 })],
      content: '<p>👩‍💻🇭🇷<strong>e</strong>\u0301</p><p>\u0301x<br>\u0301</p>',
    });
    try {
      const storage = editor.storage['characterCount'] as CharacterCountStorage;
      expect(storage.characters()).toBe(6);
      expect(storage.remaining()).toBe(0);
      const before = editor.state.doc;
      editor.view.dispatch(editor.state.tr.insertText('z'));
      expect(editor.state.doc).toBe(before);
      expect(editor.setContent('<p>🇭🇷</p>')).toBe(true);
      expect(storage.remaining()).toBe(5);
    } finally {
      editor.destroy();
    }
  });

  describe('extension creation', () => {
    it('creates extension with default options', () => {
      const ext = CharacterCount;

      expect(ext.name).toBe('characterCount');
      expect(ext.config.addOptions).toBeDefined();
    });

    it('can configure with custom options', () => {
      const ext = CharacterCount.configure({
        limit: 100,
        wordLimit: 20,
        mode: 'nodeSize',
      });

      expect(ext.name).toBe('characterCount');
    });
  });

  describe('plugin creation', () => {
    it('creates no plugin when no limits set', () => {
      const ext = CharacterCount.configure({
        limit: null,
        wordLimit: null,
      });

      // Get plugins from extension
      const plugins = ext.config.addProseMirrorPlugins?.call({
        options: { limit: null, wordLimit: null, mode: 'textSize' },
        editor: null,
        name: 'characterCount',
        storage: {},
      } as never);

      expect(plugins).toHaveLength(0);
    });

    it('creates plugin when character limit set', () => {
      const ext = CharacterCount.configure({
        limit: 100,
      });

      const plugins = ext.config.addProseMirrorPlugins?.call({
        options: { limit: 100, wordLimit: null, mode: 'textSize' },
        editor: null,
        name: 'characterCount',
        storage: {},
      } as never);

      expect(plugins).toHaveLength(1);
    });

    it('creates plugin when word limit set', () => {
      const ext = CharacterCount.configure({
        wordLimit: 50,
      });

      const plugins = ext.config.addProseMirrorPlugins?.call({
        options: { limit: null, wordLimit: 50, mode: 'textSize' },
        editor: null,
        name: 'characterCount',
        storage: {},
      } as never);

      expect(plugins).toHaveLength(1);
    });
  });

  describe('filterTransaction', () => {
    it('allows transaction under character limit', () => {
      const plugins = CharacterCount.configure({ limit: 100 }).config
        .addProseMirrorPlugins?.call({
          options: { limit: 100, wordLimit: null, mode: 'textSize' },
          editor: null,
          name: 'characterCount',
          storage: {},
        } as never);

      const plugin = plugins?.[0];
      expect(plugin).toBeDefined();

      const state = createState('Hello');
      const tr = state.tr.insertText(' world', 6);

      // Get filterTransaction from plugin spec
       
      const filterFn = (plugin as any).spec?.filterTransaction as
        | ((tr: unknown) => boolean)
        | undefined;
      if (filterFn) {
        const result = filterFn(tr);
        expect(result).toBe(true);
      }
    });

    it('blocks transaction exceeding character limit', () => {
      const plugins = CharacterCount.configure({ limit: 10 }).config
        .addProseMirrorPlugins?.call({
          options: { limit: 10, wordLimit: null, mode: 'textSize' },
          editor: null,
          name: 'characterCount',
          storage: {},
        } as never);

      const plugin = plugins?.[0];
      const state = createState('Hello');
      const tr = state.tr.insertText(' world!!!!', 6); // Would exceed 10 chars

       
      const filterFn = (plugin as any).spec?.filterTransaction as
        | ((tr: unknown) => boolean)
        | undefined;
      if (filterFn) {
        const result = filterFn(tr);
        expect(result).toBe(false);
      }
    });

    it('allows non-document-changing transactions', () => {
      const plugins = CharacterCount.configure({ limit: 5 }).config
        .addProseMirrorPlugins?.call({
          options: { limit: 5, wordLimit: null, mode: 'textSize' },
          editor: null,
          name: 'characterCount',
          storage: {},
        } as never);

      const plugin = plugins?.[0];
      const state = createState('Hello');

      // Selection-only transaction
      const tr = state.tr.setSelection(state.selection);

       
      const filterFn = (plugin as any).spec?.filterTransaction as
        | ((tr: unknown) => boolean)
        | undefined;
      if (filterFn) {
        const result = filterFn(tr);
        expect(result).toBe(true);
      }
    });

    it('blocks transaction exceeding word limit', () => {
      const plugins = CharacterCount.configure({ wordLimit: 3 }).config
        .addProseMirrorPlugins?.call({
          options: { limit: null, wordLimit: 3, mode: 'textSize' },
          editor: null,
          name: 'characterCount',
          storage: {},
        } as never);

      const plugin = plugins?.[0];
      const state = createState('one two');
      const tr = state.tr.insertText(' three four', 7); // Would have 4 words

       
      const filterFn = (plugin as any).spec?.filterTransaction as
        | ((tr: unknown) => boolean)
        | undefined;
      if (filterFn) {
        const result = filterFn(tr);
        expect(result).toBe(false);
      }
    });
  });

  describe('storage functions', () => {
    it('initializes storage with placeholder functions', () => {
      const storage = CharacterCount.config.addStorage?.call({
        options: { limit: null, wordLimit: null, mode: 'textSize' },
      } as never);

      expect(storage).toBeDefined();
      expect(typeof storage?.characters).toBe('function');
      expect(typeof storage?.words).toBe('function');
      expect(typeof storage?.percentage).toBe('function');
      expect(typeof storage?.remaining).toBe('function');
      expect(typeof storage?.isLimitExceeded).toBe('function');
    });

    it('storage placeholder functions return defaults', () => {
      const storage = CharacterCount.config.addStorage?.call({
        options: { limit: null, wordLimit: null, mode: 'textSize' },
      } as never);

      expect(storage?.characters()).toBe(0);
      expect(storage?.words()).toBe(0);
      expect(storage?.percentage()).toBe(0);
      expect(storage?.remaining()).toBe(Infinity);
      expect(storage?.wordPercentage()).toBe(0);
      expect(storage?.wordRemaining()).toBe(Infinity);
      expect(storage?.isLimitExceeded()).toBe(false);
    });
  });
});

describe('characterCountPluginKey', () => {
  it('is defined', () => {
    expect(characterCountPluginKey).toBeDefined();
  });
});

describe('CharacterCount integration', () => {
  let editor: Editor | undefined;

  afterEach(() => {
    if (editor && !editor.isDestroyed) editor.destroy();
  });

  it('characters() returns text character count', () => {
    editor = new Editor({
      extensions: [Document, Text, Paragraph, CharacterCount],
      content: '<p>Hello world</p>',
    });
    const storage = editor.storage['characterCount'] as CharacterCountStorage;
    expect(storage.characters()).toBe(11);
  });

  it('words() returns word count', () => {
    editor = new Editor({
      extensions: [Document, Text, Paragraph, CharacterCount],
      content: '<p>Hello world foo</p>',
    });
    const storage = editor.storage['characterCount'] as CharacterCountStorage;
    expect(storage.words()).toBe(3);
  });

  it('words() returns 0 for empty doc', () => {
    editor = new Editor({
      extensions: [Document, Text, Paragraph, CharacterCount],
      content: '<p></p>',
    });
    const storage = editor.storage['characterCount'] as CharacterCountStorage;
    expect(storage.words()).toBe(0);
  });

  it('percentage() returns 0 when no limit', () => {
    editor = new Editor({
      extensions: [Document, Text, Paragraph, CharacterCount],
      content: '<p>Hello</p>',
    });
    const storage = editor.storage['characterCount'] as CharacterCountStorage;
    expect(storage.percentage()).toBe(0);
  });

  it('percentage() returns percentage when limit set', () => {
    editor = new Editor({
      extensions: [Document, Text, Paragraph, CharacterCount.configure({ limit: 20 })],
      content: '<p>Hello</p>',
    });
    const storage = editor.storage['characterCount'] as CharacterCountStorage;
    expect(storage.percentage()).toBe(25);
  });

  it('remaining() returns Infinity when no limit', () => {
    editor = new Editor({
      extensions: [Document, Text, Paragraph, CharacterCount],
      content: '<p>Hello</p>',
    });
    const storage = editor.storage['characterCount'] as CharacterCountStorage;
    expect(storage.remaining()).toBe(Infinity);
  });

  it('remaining() returns remaining chars when limit set', () => {
    editor = new Editor({
      extensions: [Document, Text, Paragraph, CharacterCount.configure({ limit: 10 })],
      content: '<p>Hello</p>',
    });
    const storage = editor.storage['characterCount'] as CharacterCountStorage;
    expect(storage.remaining()).toBe(5);
  });

  it('isLimitExceeded() returns false when under limit', () => {
    editor = new Editor({
      extensions: [Document, Text, Paragraph, CharacterCount.configure({ limit: 100 })],
      content: '<p>Hello</p>',
    });
    const storage = editor.storage['characterCount'] as CharacterCountStorage;
    expect(storage.isLimitExceeded()).toBe(false);
  });

  it('isLimitExceeded() returns false when no limit', () => {
    editor = new Editor({
      extensions: [Document, Text, Paragraph, CharacterCount],
      content: '<p>Hello</p>',
    });
    const storage = editor.storage['characterCount'] as CharacterCountStorage;
    expect(storage.isLimitExceeded()).toBe(false);
  });

  it('nodeSize mode returns doc.nodeSize', () => {
    editor = new Editor({
      extensions: [Document, Text, Paragraph, CharacterCount.configure({ mode: 'nodeSize' })],
      content: '<p>Hi</p>',
    });
    const storage = editor.storage['characterCount'] as CharacterCountStorage;
    // nodeSize includes structural characters
    expect(storage.characters()).toBe(editor.state.doc.nodeSize);
  });

  it('character limit blocks insertion', () => {
    editor = new Editor({
      extensions: [Document, Text, Paragraph, CharacterCount.configure({ limit: 5 })],
      content: '<p>Hello</p>',
    });
    // Try to insert beyond limit - the filterTransaction should block it
    const tr = editor.state.tr.insertText(' world', 6);
    editor.view.dispatch(tr);
    // Content should remain unchanged (blocked by filterTransaction)
    expect(editor.getText()).toBe('Hello');
  });

  it('wordPercentage() returns 0 when no word limit', () => {
    editor = new Editor({
      extensions: [Document, Text, Paragraph, CharacterCount],
      content: '<p>Hello world</p>',
    });
    const storage = editor.storage['characterCount'] as CharacterCountStorage;
    expect(storage.wordPercentage()).toBe(0);
  });

  it('wordPercentage() returns percentage when word limit set', () => {
    editor = new Editor({
      extensions: [Document, Text, Paragraph, CharacterCount.configure({ wordLimit: 10 })],
      content: '<p>Hello world</p>',
    });
    const storage = editor.storage['characterCount'] as CharacterCountStorage;
    expect(storage.wordPercentage()).toBe(20);
  });

  it('wordRemaining() returns Infinity when no word limit', () => {
    editor = new Editor({
      extensions: [Document, Text, Paragraph, CharacterCount],
      content: '<p>Hello world</p>',
    });
    const storage = editor.storage['characterCount'] as CharacterCountStorage;
    expect(storage.wordRemaining()).toBe(Infinity);
  });

  it('wordRemaining() returns remaining words when word limit set', () => {
    editor = new Editor({
      extensions: [Document, Text, Paragraph, CharacterCount.configure({ wordLimit: 5 })],
      content: '<p>Hello world</p>',
    });
    const storage = editor.storage['characterCount'] as CharacterCountStorage;
    expect(storage.wordRemaining()).toBe(3);
  });

  it('word limit blocks insertion', () => {
    editor = new Editor({
      extensions: [Document, Text, Paragraph, CharacterCount.configure({ wordLimit: 2 })],
      content: '<p>hello world</p>',
    });
    // Try to add a third word
    const tr = editor.state.tr.insertText(' extra', 12);
    editor.view.dispatch(tr);
    // Should be blocked
    expect(editor.getText()).toBe('hello world');
  });
});

describe('CharacterCount document boundaries', () => {
  const extensions = [Document, Text, Paragraph, HardBreak];
  let editor: Editor;
  afterEach(() => { editor.destroy(); });

  it('keeps hard breaks in editor and headless plain text and counts words across blocks', () => {
    editor = new Editor({
      extensions: [...extensions, CharacterCount],
      content: '<p>one<br>two</p><p>three</p>',
    });
    const storage = editor.storage['characterCount'] as CharacterCountStorage;
    expect(editor.getText()).toBe('one\ntwo\n\nthree');
    expect(generateText(editor.getJSON(), extensions)).toBe(editor.getText());
    expect(editor.getText({ blockSeparator: ' | ' })).toBe('one\ntwo | three');
    expect(storage.words()).toBe(3);
  });

  it.each(['<p>one</p><p>two</p>', '<p>one<br>two</p>'])('enforces word boundaries in %s', content => {
    editor = new Editor({ extensions: [...extensions, CharacterCount.configure({ wordLimit: 1 })], content: '<p>one</p>' });
    editor.setContent(content);
    expect(editor.getText()).toBe('one');
  });

  it('allows gradual shortening but refuses growth beyond a limit', () => {
    editor = new Editor({ extensions: [...extensions, CharacterCount.configure({ limit: 3 })], content: '<p>abcdef</p>' });
    editor.view.dispatch(editor.state.tr.delete(6, 7));
    expect(editor.getText()).toBe('abcde');
    editor.commands.insertText('x');
    expect(editor.getText()).toBe('abcde');
  });

  it('recounts edited words across marks and preserves boundaries in nested blocks', () => {
    editor = new Editor({
      extensions: [...extensions, Bold, Blockquote, CharacterCount.configure({ wordLimit: 4 })],
      content: '<blockquote><p>co<strong>de</strong></p><p>two</p></blockquote><p>three</p>',
    });
    const storage = editor.storage['characterCount'] as CharacterCountStorage;
    expect(storage.words()).toBe(3);
    expect(storage.characters()).toBe(12);
    const last = editor.state.doc.lastChild;
    editor.view.dispatch(editor.state.tr.insertText(' ', 4));
    expect(editor.state.doc.lastChild).toBe(last);
    expect(storage.words()).toBe(4);
    expect(storage.characters()).toBe(13);
    const accepted = editor.state.doc;
    editor.view.dispatch(editor.state.tr.insertText('another ', 2));
    expect(editor.state.doc).toBe(accepted);
    expect(storage.words()).toBe(4);
  });

  it('respects dynamic custom leaf text on repeated reads of the same block', () => {
    let label = 'first';
    const token = Node.create({
      name: 'token', group: 'inline', inline: true,
      renderHTML: () => ['span'],
      leafText: () => label,
    });
    editor = new Editor({
      extensions: [...extensions, token, CharacterCount],
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'token' }] }] },
    });
    const storage = editor.storage['characterCount'] as CharacterCountStorage;
    expect(storage.words()).toBe(1);
    expect(storage.characters()).toBe(5);
    label = 'next label';
    expect(storage.words()).toBe(2);
    expect(storage.characters()).toBe(10);
  });

  it('reports finite percentages at zero capacity', () => {
    editor = new Editor({ extensions: [...extensions, CharacterCount.configure({ limit: 0, wordLimit: 0 })], content: '<p>one</p>' });
    const storage = editor.storage['characterCount'] as CharacterCountStorage;
    expect(storage.percentage()).toBe(100);
    expect(storage.wordPercentage()).toBe(100);
    editor.clearContent();
    expect(storage.percentage()).toBe(0);
    expect(storage.wordPercentage()).toBe(0);
  });
});
