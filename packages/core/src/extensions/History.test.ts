import { describe, it, expect, afterEach } from 'vitest';
import { CharacterCount } from './CharacterCount.js';
import { History } from './History.js';
import { Document } from '../nodes/Document.js';
import { Text } from '../nodes/Text.js';
import { Paragraph } from '../nodes/Paragraph.js';
import { Editor } from '../Editor.js';

const extensions = [Document, Text, Paragraph, History];

describe('History', () => {
  let editor: Editor | undefined;

  afterEach(() => {
    if (editor && !editor.isDestroyed) editor.destroy();
  });

  describe('configuration', () => {
    it('has correct name', () => {
      expect(History.name).toBe('history');
    });

    it('is an extension type', () => {
      expect(History.type).toBe('extension');
    });

    it('has default options', () => {
      const opts = History.config.addOptions?.call(History);
      expect(opts).toEqual({ depth: 100, newGroupDelay: 500 });
    });

    it('can configure depth', () => {
      const custom = History.configure({ depth: 50 });
      expect(custom.options.depth).toBe(50);
    });

    it('can configure newGroupDelay', () => {
      const custom = History.configure({ newGroupDelay: 1000 });
      expect(custom.options.newGroupDelay).toBe(1000);
    });
  });

  describe('addCommands', () => {
    it('provides undo and redo commands', () => {
      const commands = History.config.addCommands?.call(History);
      expect(commands).toHaveProperty('undo');
      expect(commands).toHaveProperty('redo');
    });
  });

  describe('addKeyboardShortcuts', () => {
    it('provides Mod-z, Mod-Shift-z, and Mod-y shortcuts', () => {
      const shortcuts = History.config.addKeyboardShortcuts?.call(History);
      expect(shortcuts).toHaveProperty('Mod-z');
      expect(shortcuts).toHaveProperty('Mod-Shift-z');
      expect(shortcuts).toHaveProperty('Mod-y');
    });

    it('shortcuts return false when no editor', () => {
       
      const shortcuts = History.config.addKeyboardShortcuts?.call({
        ...History, editor: undefined,
       
      }) as Record<string, any> | undefined;
      expect(shortcuts?.['Mod-z']({ editor: null })).toBe(false);
      expect(shortcuts?.['Mod-Shift-z']({ editor: null })).toBe(false);
      expect(shortcuts?.['Mod-y']({ editor: null })).toBe(false);
    });
  });

  describe('addProseMirrorPlugins', () => {
    it('returns history plugin', () => {
      const plugins = History.config.addProseMirrorPlugins?.call(History);
      expect(plugins).toHaveLength(1);
    });
  });

  describe('integration', () => {
    it('refuses mixed edits or repeated history actions atomically in preview and execution', () => {
      editor = new Editor({ extensions, content: '<p>draft</p>' });
      editor.view.dispatch(editor.state.tr.insertText(' D', 6));
      const before = editor.state;
      expect(editor.can().chain().insertText('123').undo().run()).toBe(false);
      expect(editor.can().chain().undo().insertText('123').run()).toBe(false);
      expect(editor.can().chain().undo().undo().run()).toBe(false);
      const replace = editor.chain().setContent('<p>another file</p>').undo();
      expect(replace.run()).toBe(false);
      expect(replace.getFailure()?.command).toBe('undo');
      expect(editor.chain().clearContent().undo().run()).toBe(false);
      expect(editor.chain().undo().undo().run()).toBe(false);
      expect(editor.chain().undo().insertText('123').run()).toBe(false);
      expect(editor.state).toBe(before);
      expect(editor.can().chain().selectAll().undo().run()).toBe(true);
      expect(editor.chain().selectAll().undo().run()).toBe(true);
      expect(editor.getText()).toBe('draft');
      expect(editor.can().chain().redo().clearContent().run()).toBe(false);
      expect(editor.chain().redo().clearContent().run()).toBe(false);
      expect(editor.chain().insertText('X').redo().run()).toBe(false);
      expect(editor.chain().redo().run()).toBe(true);
      expect(editor.getText()).toBe('draft D');
    });

    it.each([{ limit: 3 }, { wordLimit: 1 }, { mode: 'nodeSize' as const, limit: 7 }])(
      'undo restores an over-limit document without allowing new growth: %j', options => {
        editor = new Editor({
          extensions: [...extensions, CharacterCount.configure(options)],
          content: '<p>abc def</p>',
        });
        editor.view.dispatch(editor.state.tr.delete(4, 8));
        expect(editor.getText()).toBe('abc');
        expect(editor.commands.undo()).toBe(true);
        expect(editor.getText()).toBe('abc def');
        editor.view.dispatch(editor.state.tr.insertText(' extra', 8));
        expect(editor.getText()).toBe('abc def');
        expect(editor.commands.redo()).toBe(true);
        expect(editor.getText()).toBe('abc');
      },
    );

    it('registers history plugin', () => {
      editor = new Editor({ extensions, content: '<p>test</p>' });
      expect(editor.state.plugins.length).toBeGreaterThan(0);
    });

    it('undo reverts inserted text', () => {
      editor = new Editor({ extensions, content: '<p>hello</p>' });
      editor.view.dispatch(editor.state.tr.insertText(' world', 6));
      expect(editor.getText()).toContain('hello world');
      editor.commands.undo();
      expect(editor.getText()).toBe('hello');
    });

    it('redo restores undone changes', () => {
      editor = new Editor({ extensions, content: '<p>hello</p>' });
      editor.view.dispatch(editor.state.tr.insertText(' world', 6));
      editor.commands.undo();
      editor.commands.redo();
      expect(editor.getText()).toContain('hello world');
    });

    it('undo returns false when nothing to undo', () => {
      editor = new Editor({ extensions, content: '<p>hello</p>' });
      expect(editor.commands.undo()).toBe(false);
    });

    it('redo returns false when nothing to redo', () => {
      editor = new Editor({ extensions, content: '<p>hello</p>' });
      expect(editor.commands.redo()).toBe(false);
    });

    it('undo reverts text deletion', () => {
      editor = new Editor({ extensions, content: '<p>hello world</p>' });
      editor.view.dispatch(editor.state.tr.delete(6, 12));
      expect(editor.getText()).toBe('hello');
      editor.commands.undo();
      expect(editor.getText()).toContain('hello world');
    });
  });
});
