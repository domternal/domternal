import { describe, it, expect, afterEach } from 'vitest';
import { TextSelection } from '@domternal/pm/state';
import { Editor } from '../Editor.js';
import { Document } from '../nodes/Document.js';
import { Text } from '../nodes/Text.js';
import { Paragraph } from '../nodes/Paragraph.js';
import { Heading } from '../nodes/Heading.js';
import { Bold } from '../marks/Bold.js';
import { StarterKit } from '../extensions/StarterKit.js';
import type { Content, JSONContent } from '../types/index.js';

const extensions = [Document, Text, Paragraph, Heading, Bold];

function setSelection(editor: Editor, from: number, to?: number): void {
  const tr = editor.state.tr.setSelection(
    TextSelection.create(editor.state.doc, from, to ?? from)
  );
  editor.view.dispatch(tr);
}

describe('contentCommands', () => {
  let editor: Editor | undefined;

  afterEach(() => {
    if (editor && !editor.isDestroyed) {
      editor.view.dom.remove();
      editor.destroy();
    }
  });

  describe('JSON validation', () => {
    const text = { type: 'text', text: 'Misplaced' };
    const nested = { type: 'paragraph', content: [{ type: 'paragraph', content: [text] }] };
    const invalid = { type: 'doc', content: [nested] };

    it.each([text, { type: 'paragraph', content: [text] }, invalid])('rejects invalid documents without changing the selection: %j', content => {
      editor = new Editor({ extensions, content: '<p>Keep this</p>' });
      setSelection(editor, 1, 5);
      const before = editor.state;
      expect(editor.can().setContent(content)).toBe(false);
      expect(editor.setContent(content)).toBe(false);
      expect(editor.state).toBe(before);
    });

    it('reports invalid initial documents and recovers with an editable document', () => {
      const errors: Error[] = [];
      editor = new Editor({ extensions, content: invalid, onContentError: ({ error }) => errors.push(error) });
      expect(errors).toHaveLength(1);
      expect(editor.getHTML()).toBe('<p></p>');
      expect(editor.commands.insertText('New')).toBe(true);
      expect(editor.getText()).toBe('New');
    });

    it('checks raw JSON before conversion can discard misplaced text or nested content', () => {
      editor = new Editor({ extensions, content: '<p>Keep this</p>' });
      setSelection(editor, 1, 5);
      const before = editor.state;
      for (const node of [{ type: 'paragraph', text: 'Lost' }, { ...text, content: [text] }, { type: 'paragraph', content: false }]) {
        const bad = { type: 'doc', content: [node] } as Content;
        expect(editor.setContent(bad)).toBe(false);
        expect(editor.commands.insertContent(node as Content)).toBe(false);
      }
      for (const bad of [[{ type: 'doc', content: [] }], [text, { type: 'doc' }], '']) {
        expect(editor.can().insertContent(bad)).toBe(false);
        expect(editor.commands.insertContent(bad)).toBe(false);
      }
      expect(editor.state).toBe(before);
    });

    it('does not replace a selection with an invalid fragment or an empty document', () => {
      editor = new Editor({ extensions, content: '<p>Keep this</p>' });
      setSelection(editor, 1, 5);
      const before = editor.state;
      for (const fragment of [invalid, nested, [text, nested], { type: 'doc', content: [] }, { type: 'doc' }]) {
        expect(editor.can().insertContent(fragment)).toBe(false);
        expect(editor.commands.insertContent(fragment)).toBe(false);
        expect(editor.state).toBe(before);
      }
      expect(editor.commands.insertContent(text)).toBe(true);
      expect(editor.getText()).toBe('Misplaced this');
    });
  });

  describe('setContent', () => {
    it('replaces document with HTML string', () => {
      editor = new Editor({ extensions, content: '<p>Old</p>' });
      editor.commands.setContent('<p>New content</p>');
      expect(editor.getHTML()).toBe('<p>New content</p>');
    });

    it('replaces document with JSON content', () => {
      editor = new Editor({ extensions, content: '<p>Old</p>' });
      editor.commands.setContent({
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'JSON' }] }],
      });
      expect(editor.getHTML()).toBe('<p>JSON</p>');
    });

    it('can set empty content', () => {
      editor = new Editor({ extensions, content: '<p>Hello</p>' });
      editor.commands.setContent('<p></p>');
      expect(editor.state.doc.textContent).toBe('');
    });
  });

  describe('clearContent', () => {
    it('clears all content to empty state', () => {
      editor = new Editor({ extensions, content: '<p>Hello <strong>World</strong></p>' });
      editor.commands.clearContent();
      expect(editor.state.doc.textContent).toBe('');
      expect(editor.state.doc.childCount).toBe(1); // empty paragraph
    });
  });

  describe('insertText', () => {
    it('keeps literal snippet characters inline and inherits the selected formatting', () => {
      editor = new Editor({ extensions, content: '<p><strong>before replace after</strong></p>' });
      document.body.appendChild(editor.view.dom);
      setSelection(editor, 8, 15);
      expect(editor.chain().focus().insertText('<b>&amp;\nnext</b>').run()).toBe(true);
      expect(editor.getJSON()).toEqual({ type: 'doc', content: [{ type: 'paragraph', content: [{
        type: 'text', text: 'before <b>&amp;\nnext</b> after', marks: [{ type: 'bold' }],
      }] }] });
      const html = document.createElement('div');
      html.innerHTML = editor.getHTML();
      expect(html.querySelectorAll('p')).toHaveLength(1);
      expect(html.querySelector('b')).toBeNull();
      expect(html.querySelector('strong')?.textContent).toBe('before <b>&amp;\nnext</b> after');
    });

    it('treats an empty snippet at a cursor as a no-op and deletes a selected range', () => {
      editor = new Editor({ extensions, content: '<p>abc</p>' });
      setSelection(editor, 2);
      editor.commands.insertText('');
      expect(editor.getHTML()).toBe('<p>abc</p>');
      setSelection(editor, 2, 3);
      editor.commands.insertText('');
      expect(editor.getHTML()).toBe('<p>ac</p>');
    });

    it('inserts text at cursor', () => {
      editor = new Editor({ extensions, content: '<p>Hello</p>' });
      setSelection(editor, 6); // after "Hello"
      editor.commands.insertText(' World');
      expect(editor.getHTML()).toBe('<p>Hello World</p>');
    });

    it('replaces selected text', () => {
      editor = new Editor({ extensions, content: '<p>Hello World</p>' });
      setSelection(editor, 1, 6); // "Hello"
      editor.commands.insertText('Hi');
      expect(editor.getHTML()).toBe('<p>Hi World</p>');
    });

    it('inserts at beginning', () => {
      editor = new Editor({ extensions, content: '<p>World</p>' });
      setSelection(editor, 1);
      editor.commands.insertText('Hello ');
      expect(editor.getHTML()).toBe('<p>Hello World</p>');
    });
  });

  describe('insertContent', () => {
    it.each([
      ['X', '<p>a</p><p>X</p><p>b</p>'],
      ['<strong>X &amp; Y</strong>', '<p>a</p><p><strong>X &amp; Y</strong></p><p>b</p>'],
      ['<h2>Heading</h2><p>Body</p>', '<p>a</p><h2>Heading</h2><p>Body</p><p>b</p>'],
    ])('retains document parsing for %s between text characters', (content, html) => {
      editor = new Editor({ extensions, content: '<p>ab</p>' });
      setSelection(editor, 2);
      editor.commands.insertContent(content);
      expect(editor.getHTML()).toBe(html);
    });

    it.each<[string, Content]>([
      ['text', { type: 'text', text: 'Hi' }],
      ['html', '<strong>Hi</strong>'],
      ['blocks', [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] }]],
    ])('places the caret after replacing a selection with %s', (_kind, content) => {
      editor = new Editor({ extensions, content: '<p>abcDEFghi</p>' });
      setSelection(editor, 4, 7);
      expect(editor.commands.insertContent(content)).toBe(true);
      expect(editor.state.selection.empty).toBe(true);
      editor.commands.insertText('!');
      expect(editor.state.doc.textContent).toBe('abcHi!ghi');
      expect(editor.chain().selectAll().insertContent(content).insertText('!').run()).toBe(true);
      expect(editor.state.doc.textContent).toBe('Hi!');
    });

    it.each(['<!-- empty -->', '<img src="unsupported.png">', '<style>p { color: red }</style>'])(
      'keeps the selection if HTML has no insertable content: %s', html => {
        editor = new Editor({ extensions, content: '<p>Keep this draft</p>' });
        setSelection(editor, 1, 5);
        const before = editor.state;
        expect(editor.can().insertContent(html)).toBe(false);
        expect(editor.commands.insertContent(html)).toBe(false);
        expect(editor.chain().insertContent(html).run()).toBe(false);
        expect(editor.state).toBe(before);
        expect(editor.commands.insertContent('<p></p>')).toBe(true);
        expect(editor.getText()).not.toContain('Keep');
      },
    );

    it('inserts HTML content', () => {
      editor = new Editor({ extensions, content: '<p>Before</p>' });
      setSelection(editor, 7); // after "Before"
      editor.commands.insertContent('<p>After</p>');
      const text = editor.state.doc.textContent;
      expect(text).toContain('After');
    });

    it('inserts JSON node', () => {
      editor = new Editor({ extensions, content: '<p>Text</p>' });
      setSelection(editor, 5);
      editor.commands.insertContent({
        type: 'paragraph',
        content: [{ type: 'text', text: 'Inserted' }],
      });
      expect(editor.state.doc.textContent).toContain('Inserted');
    });

    it('returns false for invalid content', () => {
      editor = new Editor({ extensions, content: '<p>Text</p>' });
      const result = editor.commands.insertContent(42 as any);
      expect(result).toBe(false);
    });

    const headingFirstList = (): JSONContent => ({ type: 'bulletList', content: [{ type: 'listItem', content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Title' }] },
    ] }] });
    it.each<[string, () => Content]>([
      ['a node', headingFirstList],
      ['an array', () => [headingFirstList()]],
      ['a document', () => ({ type: 'doc', content: [headingFirstList()] })],
    ])('starts an inserted list item that starts with a heading with an empty paragraph, given %s', (_form, content) => {
      editor = new Editor({ extensions: [StarterKit], content: '<p>Text</p>' });
      setSelection(editor, 5);
      expect(editor.commands.insertContent(content())).toBe(true);
      expect(() => { editor?.state.doc.check(); }).not.toThrow();
      // StarterKit's TrailingNode keeps a paragraph after the list that ends the document.
      expect(editor.getHTML()).toBe('<p>Text</p><ul><li><p></p><h2>Title</h2></li></ul><p></p>');
    });
  });
});
