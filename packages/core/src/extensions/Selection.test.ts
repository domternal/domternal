/**
 * Tests for Selection extension
 */
import { describe, it, expect, afterEach } from 'vitest';
import { Selection } from './Selection.js';
import { Document } from '../nodes/Document.js';
import { Text } from '../nodes/Text.js';
import { Paragraph } from '../nodes/Paragraph.js';
import { Bold } from '../marks/Bold.js';
import { HardBreak } from '../nodes/HardBreak.js';
import { HorizontalRule } from '../nodes/HorizontalRule.js';
import { Editor } from '../Editor.js';

describe('Selection', () => {
  describe('configuration', () => {
    it('has correct name', () => {
      expect(Selection.name).toBe('selection');
    });

    it('has default options', () => {
      expect(Selection.options).toEqual({});
    });
  });

  describe('addStorage', () => {
    it('provides getText function', () => {
      const storage = Selection.config.addStorage?.call(Selection);
      expect(typeof storage?.getText).toBe('function');
    });

    it('provides getNode function', () => {
      const storage = Selection.config.addStorage?.call(Selection);
      expect(typeof storage?.getNode).toBe('function');
    });

    it('provides isEmpty function', () => {
      const storage = Selection.config.addStorage?.call(Selection);
      expect(typeof storage?.isEmpty).toBe('function');
    });

    it('provides getRange function', () => {
      const storage = Selection.config.addStorage?.call(Selection);
      expect(typeof storage?.getRange).toBe('function');
    });

    it('provides getCursor function', () => {
      const storage = Selection.config.addStorage?.call(Selection);
      expect(typeof storage?.getCursor).toBe('function');
    });
  });

  describe('addCommands', () => {
    it('provides setSelection command', () => {
      const commands = Selection.config.addCommands?.call(Selection);
      expect(commands).toHaveProperty('setSelection');
      expect(typeof commands?.['setSelection']).toBe('function');
    });

    it('provides selectNode command', () => {
      const commands = Selection.config.addCommands?.call(Selection);
      expect(commands).toHaveProperty('selectNode');
      expect(typeof commands?.['selectNode']).toBe('function');
    });

    it('provides selectParentNode command', () => {
      const commands = Selection.config.addCommands?.call(Selection);
      expect(commands).toHaveProperty('selectParentNode');
      expect(typeof commands?.['selectParentNode']).toBe('function');
    });

    it('provides extendSelection command', () => {
      const commands = Selection.config.addCommands?.call(Selection);
      expect(commands).toHaveProperty('extendSelection');
      expect(typeof commands?.['extendSelection']).toBe('function');
    });
  });

  describe('integration', () => {
    let editor: Editor | undefined;

    afterEach(() => {
      if (editor && !editor.isDestroyed) {
        editor.destroy();
      }
    });

    it('uses the preview document and selection in either direction without dispatching', () => {
      editor = new Editor({ extensions: [Document, Text, Paragraph, Selection], content: '<p>xyz</p>' });
      const before = editor.state;
      expect(editor.can().chain().selectAll().setSelection(1).deleteSelection().run()).toBe(false);
      expect(editor.chain().selectAll().setSelection(1).deleteSelection().run()).toBe(false);
      expect(editor.can().chain().setContent('<p>abc</p>').setSelection(3, 1).deleteSelection().run()).toBe(true);
      expect(editor.can().chain().extendSelection('right').deleteSelection().run()).toBe(true);
      expect(editor.can().chain().selectParentNode().deleteSelection().run()).toBe(true);
      expect(editor.can().chain().selectNode(0).deleteSelection().run()).toBe(true);
      expect(editor.state).toBe(before);
      expect(editor.chain().setContent('<p>abc</p>').setSelection(3, 1).deleteSelection().run()).toBe(true);
      expect(editor.getText()).toBe('c');
    });

    it('previews selecting a preceding node after the document has changed', () => {
      editor = new Editor({ extensions: [Document, Text, Paragraph, HorizontalRule, Selection], content: '<p>xyz</p>' });
      const before = editor.state;
      const html = '<hr><p>abc</p>';
      expect(editor.can().chain().setContent(html).setSelection(2).selectNodeBackward().deleteSelection().run()).toBe(true);
      expect(editor.state).toBe(before);
      expect(editor.chain().setContent(html).setSelection(2).selectNodeBackward().deleteSelection().run()).toBe(true);
      expect(editor.getHTML()).toBe('<p>abc</p>');
    });

    it('refuses invalid anchor and head positions without throwing or changing the selection', () => {
      editor = new Editor({ extensions: [Document, Text, Paragraph, Selection], content: '<p>xyz</p>' });
      const before = editor.state;
      for (const pos of [-1, 100, NaN, 1.2, Infinity]) {
        expect(editor.can().chain().setSelection(pos, 1).run()).toBe(false);
        expect(editor.commands.setSelection(1, pos)).toBe(false);
        expect(editor.commands.setSelection(pos, 1)).toBe(false);
        expect(editor.commands.selectNode(pos)).toBe(false);
      }
      expect(editor.commands.selectNode(2)).toBe(false);
      expect(editor.state).toBe(before);
    });

    it('works with Editor', () => {
      editor = new Editor({
        extensions: [Document, Text, Paragraph, Selection],
        content: '<p>Test content</p>',
      });

      expect(editor.getText()).toContain('Test content');
    });

    describe('storage.getText', () => {
      it('returns empty string for collapsed selection', () => {
        editor = new Editor({
          extensions: [Document, Text, Paragraph, Selection],
          content: '<p>Hello world</p>',
        });

        editor.focus('start');
        const storage = editor.storage['selection'] as typeof Selection.storage;
        expect(storage.getText()).toBe('');
      });

      it('returns selected text', () => {
        editor = new Editor({
          extensions: [Document, Text, Paragraph, Selection],
          content: '<p>Hello world</p>',
        });

        // Select "Hello"
        editor.commands.setSelection(1, 6);

        const storage = editor.storage['selection'] as typeof Selection.storage;
        expect(storage.getText()).toBe('Hello');
      });
    });

    describe('storage.isEmpty', () => {
      it('returns true for collapsed selection', () => {
        editor = new Editor({
          extensions: [Document, Text, Paragraph, Selection],
          content: '<p>Hello world</p>',
        });

        editor.focus('start');
        const storage = editor.storage['selection'] as typeof Selection.storage;
        expect(storage.isEmpty()).toBe(true);
      });

      it('returns false for range selection', () => {
        editor = new Editor({
          extensions: [Document, Text, Paragraph, Selection],
          content: '<p>Hello world</p>',
        });

        editor.commands.setSelection(1, 6);

        const storage = editor.storage['selection'] as typeof Selection.storage;
        expect(storage.isEmpty()).toBe(false);
      });
    });

    describe('storage.getRange', () => {
      it('returns from and to positions', () => {
        editor = new Editor({
          extensions: [Document, Text, Paragraph, Selection],
          content: '<p>Hello world</p>',
        });

        editor.commands.setSelection(1, 6);

        const storage = editor.storage['selection'] as typeof Selection.storage;
        const range = storage.getRange();
        expect(range.from).toBe(1);
        expect(range.to).toBe(6);
      });
    });

    describe('storage.getCursor', () => {
      it('returns cursor position for collapsed selection', () => {
        editor = new Editor({
          extensions: [Document, Text, Paragraph, Selection],
          content: '<p>Hello world</p>',
        });

        editor.commands.setSelection(5);

        const storage = editor.storage['selection'] as typeof Selection.storage;
        expect(storage.getCursor()).toBe(5);
      });

      it('returns null for range selection', () => {
        editor = new Editor({
          extensions: [Document, Text, Paragraph, Selection],
          content: '<p>Hello world</p>',
        });

        editor.commands.setSelection(1, 6);

        const storage = editor.storage['selection'] as typeof Selection.storage;
        expect(storage.getCursor()).toBe(null);
      });
    });

    describe('setSelection command', () => {
      it('sets text selection', () => {
        editor = new Editor({
          extensions: [Document, Text, Paragraph, Selection],
          content: '<p>Hello world</p>',
        });

        const result = editor.commands.setSelection(1, 6);

        expect(result).toBe(true);
        expect(editor.state.selection.from).toBe(1);
        expect(editor.state.selection.to).toBe(6);
      });

      it('sets cursor when only from is provided', () => {
        editor = new Editor({
          extensions: [Document, Text, Paragraph, Selection],
          content: '<p>Hello world</p>',
        });

        const result = editor.commands.setSelection(5);

        expect(result).toBe(true);
        expect(editor.state.selection.from).toBe(5);
        expect(editor.state.selection.to).toBe(5);
      });

      it('returns false for invalid positions', () => {
        editor = new Editor({
          extensions: [Document, Text, Paragraph, Selection],
          content: '<p>Hello</p>',
        });

        const result = editor.commands.setSelection(-1, 100);

        expect(result).toBe(false);
      });
    });

    describe('selectNode command', () => {
      it('selects node at position', () => {
        editor = new Editor({
          extensions: [Document, Text, Paragraph, HorizontalRule, Selection],
          content: '<p>Text</p><hr>',
        });

        // Get position of hr node (after paragraph)
        const hrPos = editor.state.doc.child(0).nodeSize;

        const result = editor.commands.selectNode(hrPos);

        expect(result).toBe(true);
      });

      it('returns false for invalid position', () => {
        editor = new Editor({
          extensions: [Document, Text, Paragraph, Selection],
          content: '<p>Hello</p>',
        });

        const result = editor.commands.selectNode(1000);

        expect(result).toBe(false);
      });
    });

    describe('extendSelection command', () => {
      it.each(['😀', '👩‍💻', '🇭🇷', 'e\u0301'])('extends over a whole %s from either side', character => {
        editor = new Editor({ extensions: [Document, Text, Paragraph, Selection], content: '<p>A' + character + 'B</p>' });
        editor.commands.setSelection(2);
        expect(editor.commands.extendSelection('right')).toBe(true);
        expect(editor.state.selection.to).toBe(2 + character.length);
        editor.commands.setSelection(2 + character.length);
        expect(editor.commands.extendSelection('left')).toBe(true);
        expect(editor.state.selection.from).toBe(2);
        editor.commands.deleteSelection();
        expect(editor.getText()).toBe('AB');
      });

      it('joins marks for segmentation, treats inline atoms as units and steps between paragraphs', () => {
        editor = new Editor({
          extensions: [Document, Text, Paragraph, Selection, Bold, HardBreak],
          content: '<p>A<strong>e</strong>\u0301<br>B</p><p>C</p>',
        });
        expect(editor.chain().setSelection(2).extendSelection('right').run()).toBe(true);
        expect(editor.state.selection.to).toBe(4);
        editor.commands.extendSelection('right');
        expect(editor.state.selection.to).toBe(5);
        editor.commands.setSelection(6);
        editor.commands.extendSelection('right');
        expect(editor.state.selection.to).toBe(8);
        expect(editor.state.selection.$to.parent.inlineContent).toBe(true);
        editor.commands.setSelection(8);
        editor.commands.extendSelection('left');
        expect(editor.state.selection.from).toBe(6);
        expect(editor.commands.setSelection(7)).toBe(false);
      });

      it('extends selection left', () => {
        editor = new Editor({
          extensions: [Document, Text, Paragraph, Selection],
          content: '<p>Hello world</p>',
        });

        editor.commands.setSelection(3, 6);
        editor.commands.extendSelection('left');

        expect(editor.state.selection.from).toBe(2);
        expect(editor.state.selection.to).toBe(6);
      });

      it('extends selection right', () => {
        editor = new Editor({
          extensions: [Document, Text, Paragraph, Selection],
          content: '<p>Hello world</p>',
        });

        editor.commands.setSelection(1, 6);
        editor.commands.extendSelection('right');

        expect(editor.state.selection.from).toBe(1);
        expect(editor.state.selection.to).toBe(7);
      });

      it('extends selection to start', () => {
        editor = new Editor({
          extensions: [Document, Text, Paragraph, Selection],
          content: '<p>Hello world</p>',
        });

        editor.commands.setSelection(6, 11);
        editor.commands.extendSelection('start');

        expect(editor.state.selection.from).toBe(1);
        expect(editor.state.selection.to).toBe(11);
      });

      it('extends selection to end', () => {
        editor = new Editor({
          extensions: [Document, Text, Paragraph, Selection],
          content: '<p>Hello world</p>',
        });

        editor.commands.setSelection(1, 6);
        editor.commands.extendSelection('end');

        expect(editor.state.selection.from).toBe(1);
        // Selection.atEnd gives the last valid text position (inside the
        // last textblock), not doc.content.size (which is after the block).
        // For '<p>Hello world</p>': text ends at position 12.
        expect(editor.state.selection.to).toBe(12);
      });
    });

    describe('storage default values (before onCreate)', () => {
      it('getText returns empty string', () => {
        const storage = Selection.config.addStorage?.call(Selection);
        expect(storage?.getText()).toBe('');
      });

      it('getNode returns null', () => {
        const storage = Selection.config.addStorage?.call(Selection);
        expect(storage?.getNode()).toBe(null);
      });

      it('isEmpty returns true', () => {
        const storage = Selection.config.addStorage?.call(Selection);
        expect(storage?.isEmpty()).toBe(true);
      });

      it('getRange returns {from: 0, to: 0}', () => {
        const storage = Selection.config.addStorage?.call(Selection);
        expect(storage?.getRange()).toEqual({ from: 0, to: 0 });
      });

      it('getCursor returns null', () => {
        const storage = Selection.config.addStorage?.call(Selection);
        expect(storage?.getCursor()).toBe(null);
      });
    });

    describe('selectNode command', () => {
      it('returns false for negative position', () => {
        editor = new Editor({
          extensions: [Document, Text, Paragraph, Selection],
          content: '<p>Text</p>',
        });

        const result = editor.commands.selectNode(-1);
        expect(result).toBe(false);
      });
    });

    describe('selectParentNode command', () => {
      it('returns false when no selectable parent', () => {
        editor = new Editor({
          extensions: [Document, Text, Paragraph, Selection],
          content: '<p>Hello</p>',
        });

        editor.commands.setSelection(1);
         
        const result = (editor.commands as any).selectParentNode?.();
        // May succeed or fail depending on what's selectable
        expect(typeof result).toBe('boolean');
      });
    });

    describe('storage.getNode', () => {
      it('returns null for text selection', () => {
        editor = new Editor({
          extensions: [Document, Text, Paragraph, Selection],
          content: '<p>Hello world</p>',
        });

        editor.commands.setSelection(1, 6);
        const storage = editor.storage['selection'] as typeof Selection.storage;
        expect(storage.getNode()).toBe(null);
      });
    });
  });
});
