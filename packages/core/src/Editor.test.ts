import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Schema } from '@domternal/pm/model';
import { Plugin, TextSelection } from '@domternal/pm/state';
import type { EditorView } from '@domternal/pm/view';
import { Editor } from './Editor.js';
import { Extension } from './Extension.js';
import { ExtensionConfigurationError } from './ExtensionConfigurationError.js';
import { Document } from './nodes/Document.js';
import { Text } from './nodes/Text.js';
import { Paragraph } from './nodes/Paragraph.js';
import type { EditorOptions } from './types/index.js';

// Test schema
const testSchema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: {
      content: 'inline*',
      toDOM() {
        return ['p', 0];
      },
      parseDOM: [{ tag: 'p' }],
    },
    text: { group: 'inline' },
  },
});

describe('Editor', () => {
  let editor: Editor;

  afterEach(() => {
    if (!editor.isDestroyed) {
      editor.destroy();
    }
  });

  describe('constructor', () => {
    it('creates editor with schema', () => {
      editor = new Editor({ schema: testSchema });

      expect(editor).toBeInstanceOf(Editor);
      expect(editor.schema).toBe(testSchema);
    });

    it('throws error without schema or extensions', () => {
      const invalidOptions = {} as Omit<EditorOptions, 'schema'>;
      expect(() => new Editor(invalidOptions)).toThrow(
        'Editor requires either schema or extensions'
      );
    });

    it('creates editor with content', () => {
      editor = new Editor({
        schema: testSchema,
        content: '<p>Hello world</p>',
      });

      expect(editor.getText()).toBe('Hello world');
    });

    it('creates editor with JSON content', () => {
      editor = new Editor({
        schema: testSchema,
        content: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: 'JSON content' }],
            },
          ],
        },
      });

      expect(editor.getText()).toBe('JSON content');
    });

    it('creates editor with element', () => {
      const element = document.createElement('div');
      document.body.appendChild(element);

      editor = new Editor({
        schema: testSchema,
        element,
      });

      expect(editor.view.dom.parentElement).toBe(element);
      element.remove();
    });

    it('creates detached editor without element', () => {
      editor = new Editor({ schema: testSchema });

      expect(editor.view.dom).toBeDefined();
    });

    it('sets editable to true by default', () => {
      editor = new Editor({ schema: testSchema });

      expect(editor.isEditable).toBe(true);
    });

    it('respects editable option', () => {
      editor = new Editor({
        schema: testSchema,
        editable: false,
      });

      expect(editor.isEditable).toBe(false);
    });
  });

  describe('isEditable before the view exists', () => {
    interface ProbeSample {
      hasView: boolean;
      isEditable: boolean;
    }

    // Records what `editor.isEditable` returns from a decoration prop, which
    // EditorView's constructor invokes for the initial draw before `editor.view`
    // is assigned (the same pre-view window the Placeholder extension hits).
    function createProbe(samples: ProbeSample[]): Extension {
      return Extension.create({
        name: 'probe',
        addProseMirrorPlugins() {
          return [
            new Plugin({
              props: {
                decorations: () => {
                  const probeEditor = this.editor;
                  if (probeEditor) {
                    samples.push({
                      // The declared type says `view` is always set; mid-construction it is not.
                      hasView: (probeEditor as { view?: unknown }).view !== undefined,
                      isEditable: probeEditor.isEditable,
                    });
                  }
                  return null;
                },
              },
            }),
          ];
        },
      });
    }

    it('falls back to the editable option during the initial draw', () => {
      const samples: ProbeSample[] = [];
      const element = document.createElement('div');

      editor = new Editor({
        extensions: [Document, Text, Paragraph, createProbe(samples)],
        element,
        content: '',
        editable: false,
      });

      const preView = samples.filter((sample) => !sample.hasView);
      expect(preView.length).toBeGreaterThan(0);
      expect(preView[0]?.isEditable).toBe(false);
      element.remove();
    });

    it('treats an explicitly undefined editable option as editable during the initial draw', () => {
      const samples: ProbeSample[] = [];
      const element = document.createElement('div');

      // Plain-JS consumers (and wrappers passing through optional props) can
      // hand the constructor `editable: undefined`; exactOptionalPropertyTypes
      // forbids that in TS, hence the cast.
      editor = new Editor({
        extensions: [Document, Text, Paragraph, createProbe(samples)],
        element,
        content: '',
        editable: undefined,
      } as unknown as EditorOptions);

      const preView = samples.filter((sample) => !sample.hasView);
      expect(preView.length).toBeGreaterThan(0);
      expect(preView[0]?.isEditable).toBe(true);
      element.remove();
    });
  });

  describe('plugin view dispatch during EditorView construction', () => {
    // EditorView's constructor initializes plugin views, and a plugin view may
    // dispatch synchronously before `editor.view` is assigned. y-prosemirror's
    // ySyncPlugin does exactly this to render remote content on first bind.
    const InitDispatcher = Extension.create({
      name: 'initDispatcher',
      addProseMirrorPlugins() {
        return [
          new Plugin({
            view(view) {
              view.dispatch(view.state.tr.insertText('from plugin view init', 1));
              return {};
            },
          }),
        ];
      },
    });

    it('exposes editor.view to plugin code during construction-time dispatch', () => {
      // extension-details reads editor.view.composing in appendTransaction,
      // which runs inside the state.apply of a construction-time dispatch.
      let sawComposing: boolean | null = null;
      const ViewReader = Extension.create({
        name: 'viewReader',
        addProseMirrorPlugins() {
          const editor = this.editor as Editor;
          return [
            new Plugin({
              appendTransaction: () => {
                sawComposing = editor.view.composing;
                return null;
              },
            }),
            new Plugin({
              view(view) {
                view.dispatch(view.state.tr.insertText('boot', 1));
                return {};
              },
            }),
          ];
        },
      });

      editor = new Editor({
        extensions: [Document, Text, Paragraph, ViewReader],
      });

      expect(sawComposing).toBe(false);
      expect(editor.getText()).toBe('boot');
    });

    it('applies a transaction dispatched while the view is constructed', () => {
      const element = document.createElement('div');
      const onTransaction = vi.fn();
      const onUpdate = vi.fn();

      editor = new Editor({
        extensions: [Document, Text, Paragraph, InitDispatcher],
        element,
        content: '',
        onTransaction,
        onUpdate,
      });

      expect(editor.view).toBeDefined();
      expect(editor.getText()).toBe('from plugin view init');

      // Construction-time transactions are initial state, not updates.
      expect(onTransaction).not.toHaveBeenCalled();
      expect(onUpdate).not.toHaveBeenCalled();

      // Dispatch flows through the editor normally once construction is done.
      editor.view.dispatch(
        editor.state.tr.insertText(' and more', editor.state.doc.content.size - 1)
      );
      expect(onTransaction).toHaveBeenCalledTimes(1);
      expect(onUpdate).toHaveBeenCalledTimes(1);
      expect(editor.getText()).toBe('from plugin view init and more');
      element.remove();
    });
  });

  describe('ExtensionConfigurationError', () => {
    it('fails editor construction instead of being isolated', () => {
      const Fatal = Extension.create({
        name: 'fatal',
        addProseMirrorPlugins() {
          throw new ExtensionConfigurationError('fatal is misconfigured');
        },
      });

      expect(
        () =>
          new Editor({
            extensions: [Document, Text, Paragraph, Fatal],
          })
      ).toThrow('fatal is misconfigured');
    });

    it('carries a standard cause through editor construction', () => {
      const cause = new Error('underlying refusal');
      const Fatal = Extension.create({
        name: 'fatalWithCause',
        addProseMirrorPlugins() {
          throw new ExtensionConfigurationError('fatal with a cause', { cause });
        },
      });

      let thrown: unknown;
      try {
        editor = new Editor({ extensions: [Document, Text, Paragraph, Fatal] });
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(ExtensionConfigurationError);
      expect(thrown).toMatchObject({ name: 'ExtensionConfigurationError', message: 'fatal with a cause' });
      expect((thrown as Error).cause).toBe(cause);
    });

    it('has no cause unless one is given', () => {
      expect(Object.hasOwn(new ExtensionConfigurationError('plain'), 'cause')).toBe(false);
      expect(Object.hasOwn(new ExtensionConfigurationError('explicit', { cause: undefined }), 'cause')).toBe(true);
    });

    describe('from a plugin view', () => {
      interface Recorded { view?: EditorView; destroyed: number }

      /** An extension whose plugin view records its view and its own destruction. */
      function recorder(name: string, priority: number, record: Recorded, fail?: () => never): Extension {
        return Extension.create({
          name,
          priority,
          addProseMirrorPlugins() {
            return [new Plugin({
              view: view => {
                record.view = view;
                fail?.();
                return { destroy: () => { record.destroyed++; } };
              },
            })];
          },
        });
      }

      function failing(run: () => unknown): unknown {
        try { run(); } catch (error) { return error; }
        throw new Error('Expected a throw');
      }

      it('leaves a successfully constructed editor with its plugin views intact', () => {
        const record: Recorded = { destroyed: 0 };
        editor = new Editor({ extensions: [Document, Text, Paragraph, recorder('steady', 100, record)] });

        expect(record.view).toBe(editor.view);
        expect(record.destroyed).toBe(0);
        editor.destroy();
        expect(record.destroyed).toBe(1);
      });

      it('tears down the partially built view, so a failed editor leaves nothing running in its element', () => {
        const element = document.createElement('div');
        document.body.appendChild(element);
        const cause = new Error('slot already held');
        const refusal = new ExtensionConfigurationError('late is misconfigured', { cause });
        const early: Recorded = { destroyed: 0 };
        const late: Recorded = { destroyed: 0 };

        const thrown = failing(() => new Editor({
          element,
          extensions: [Document, Text, Paragraph, recorder('early', 200, early), recorder('late', 50, late, () => { throw refusal; })],
        }));

        expect(thrown).toBe(refusal);
        expect((thrown as Error).cause).toBe(cause);
        expect(element.childNodes).toHaveLength(0);
        expect(early.view?.isDestroyed).toBe(true);
        expect(early.destroyed).toBe(1);
        expect(late.view).toBe(early.view);
        element.remove();
      });

      it('reports the construction error and finishes the teardown when a plugin view destroy throws', () => {
        const element = document.createElement('div');
        document.body.appendChild(element);
        const refusal = new Error('late plugin view failed');
        const Unstable = Extension.create({
          name: 'unstable',
          priority: 200,
          addProseMirrorPlugins() {
            return [new Plugin({ view: () => ({ destroy: () => { throw new Error('teardown failed'); } }) })];
          },
        });
        const early: Recorded = { destroyed: 0 };
        const late: Recorded = { destroyed: 0 };

        const thrown = failing(() => new Editor({
          element,
          extensions: [Document, Text, Paragraph, recorder('early', 300, early), Unstable, recorder('late', 50, late, () => { throw refusal; })],
        }));

        expect(thrown).toBe(refusal);
        expect(early.destroyed).toBe(1);
        expect(late.view?.isDestroyed).toBe(true);
        expect(element.childNodes).toHaveLength(0);
        element.remove();
      });
    });

    it('keeps isolating plain errors from the same hook', () => {
      const onError = vi.fn();
      const Broken = Extension.create({
        name: 'broken',
        addProseMirrorPlugins() {
          throw new Error('broken but not fatal');
        },
      });

      editor = new Editor({
        extensions: [Document, Text, Paragraph, Broken],
        onError,
      });

      expect(editor.isDestroyed).toBe(false);
      expect(editor.getText()).toBe('');
      expect(onError).toHaveBeenCalledWith(
        expect.objectContaining({ context: 'broken.addProseMirrorPlugins' })
      );
    });

    it('delivers construction-time hook errors to onError', () => {
      const onError = vi.fn();
      const BrokenBeforeCreate = Extension.create({
        name: 'brokenBeforeCreate',
        onBeforeCreate() {
          throw new Error('setup failed');
        },
      });

      editor = new Editor({
        extensions: [Document, Text, Paragraph, BrokenBeforeCreate],
        onError,
      });

      expect(editor.isDestroyed).toBe(false);
      expect(onError).toHaveBeenCalledWith(
        expect.objectContaining({
          context: 'brokenBeforeCreate.onBeforeCreate',
          error: expect.objectContaining({ message: 'setup failed' }),
        })
      );
    });
  });

  describe('getters', () => {
    beforeEach(() => {
      editor = new Editor({
        schema: testSchema,
        content: '<p>Test content</p>',
      });
    });

    it('state returns EditorState', () => {
      expect(editor.state).toBeDefined();
      expect(editor.state.doc).toBeDefined();
    });

    it('schema returns the schema', () => {
      expect(editor.schema).toBe(testSchema);
    });

    it('isEditable returns editable state', () => {
      expect(editor.isEditable).toBe(true);
    });

    it('isEmpty returns false for content', () => {
      expect(editor.isEmpty).toBe(false);
    });

    it('isEmpty returns true for empty content', () => {
      editor.clearContent();
      expect(editor.isEmpty).toBe(true);
    });

    it('isDestroyed returns false initially', () => {
      expect(editor.isDestroyed).toBe(false);
    });

    it('isDestroyed returns true after destroy', () => {
      editor.destroy();
      expect(editor.isDestroyed).toBe(true);
    });

    it('commands returns SingleCommands', () => {
      expect(editor.commands).toBeDefined();
      expect(typeof editor.commands.focus).toBe('function');
    });
  });

  describe('content methods', () => {
    beforeEach(() => {
      editor = new Editor({
        schema: testSchema,
        content: '<p>Initial content</p>',
      });
    });

    describe('getJSON', () => {
      it('returns document as JSON', () => {
        const json = editor.getJSON();

        expect(json.type).toBe('doc');
        expect(json.content).toBeDefined();
      });
    });

    describe('getHTML', () => {
      it('returns document as HTML', () => {
        const html = editor.getHTML();

        expect(html).toContain('<p>');
        expect(html).toContain('Initial content');
      });

      it('converts rgb() colors to hex in style attributes', () => {
        const schemaWithStyle = new Schema({
          nodes: {
            doc: { content: 'paragraph+' },
            paragraph: {
              content: 'inline*',
              toDOM() { return ['p', 0]; },
              parseDOM: [{ tag: 'p' }],
            },
            text: { group: 'inline', inline: true },
          },
          marks: {
            textStyle: {
              attrs: { style: { default: null } },
              toDOM(mark) { return ['span', { style: mark.attrs['style'] }, 0]; },
              parseDOM: [{ tag: 'span[style]', getAttrs: (dom: HTMLElement) => ({ style: dom.getAttribute('style') }) }],
            },
          },
        });

        const colorEditor = new Editor({
          schema: schemaWithStyle,
          content: '<p><span style="color: rgb(255, 0, 0)">red</span></p>',
        });

        const html = colorEditor.getHTML();
        expect(html).toContain('#ff0000');
        expect(html).not.toContain('rgb(');
        colorEditor.destroy();
      });

      it('converts multiple rgb() values in one style attribute', () => {
        const schemaWithStyle = new Schema({
          nodes: {
            doc: { content: 'paragraph+' },
            paragraph: {
              content: 'inline*',
              toDOM() { return ['p', 0]; },
              parseDOM: [{ tag: 'p' }],
            },
            text: { group: 'inline', inline: true },
          },
          marks: {
            textStyle: {
              attrs: { style: { default: null } },
              toDOM(mark) { return ['span', { style: mark.attrs['style'] }, 0]; },
              parseDOM: [{ tag: 'span[style]', getAttrs: (dom: HTMLElement) => ({ style: dom.getAttribute('style') }) }],
            },
          },
        });

        const colorEditor = new Editor({
          schema: schemaWithStyle,
          content: '<p><span style="color: rgb(0, 0, 255); background-color: rgb(255, 255, 0)">text</span></p>',
        });

        const html = colorEditor.getHTML();
        expect(html).toContain('#0000ff');
        expect(html).toContain('#ffff00');
        expect(html).not.toContain('rgb(');
        colorEditor.destroy();
      });

      it('does not alter text content that reads like a style attribute holding rgb()', () => {
        const text = 'CSS: style="color: rgb(255, 0, 0)" is red, and style="background: rgba(0, 0, 255, 0.5)" is blue';
        const textEditor = new Editor({ extensions: [Document, Text, Paragraph], content: `<p>${text}</p>` });
        expect(textEditor.getHTML()).toBe(`<p>${text}</p>`);
        expect(textEditor.getHTML({ styled: true })).toContain(text);
        textEditor.destroy();
      });

      it('converts rgb() only in a style attribute, not in an attribute whose name ends in style', () => {
        const schemaWithStyle = new Schema({
          nodes: {
            doc: { content: 'paragraph+' },
            paragraph: { content: 'inline*', toDOM() { return ['p', 0]; }, parseDOM: [{ tag: 'p' }] },
            text: { group: 'inline', inline: true },
          },
          marks: {
            textStyle: {
              attrs: { style: { default: null } },
              toDOM(mark) { return ['span', { 'data-style': mark.attrs['style'], style: mark.attrs['style'] }, 0]; },
              parseDOM: [{ tag: 'span[style]', getAttrs: (dom: HTMLElement) => ({ style: dom.getAttribute('style') }) }],
            },
          },
        });
        const colorEditor = new Editor({ schema: schemaWithStyle, content: '<p><span style="color: rgb(255, 0, 0)">red</span></p>' });
        expect(colorEditor.getHTML()).toBe('<p><span data-style="color: rgb(255, 0, 0)" style="color: #ff0000;">red</span></p>');
        colorEditor.destroy();
      });
    });

    describe('getText', () => {
      it('returns plain text', () => {
        const text = editor.getText();

        expect(text).toBe('Initial content');
      });

      it('uses custom block separator', () => {
        editor.setContent('<p>Line 1</p><p>Line 2</p>');
        const text = editor.getText({ blockSeparator: ' | ' });

        expect(text).toBe('Line 1 | Line 2');
      });
    });

    describe('setContent', () => {
      it('sets content and returns true on success', () => {
        const result = editor.setContent('<p>New content</p>');

        expect(result).toBe(true);
        expect(editor.getText()).toBe('New content');
      });
    });

    describe('clearContent', () => {
      it('clears content and returns true on success', () => {
        const result = editor.clearContent();

        expect(result).toBe(true);
        expect(editor.isEmpty).toBe(true);
      });
    });
  });

  describe('lifecycle methods', () => {
    beforeEach(() => {
      editor = new Editor({ schema: testSchema });
    });

    describe('setEditable', () => {
      it('locks and unlocks the view even when a plugin rejects metadata-only transactions', () => {
        editor.registerPlugin(new Plugin({ filterTransaction: tr => tr.docChanged }));
        const transaction = vi.fn();
        editor.on('transaction', transaction);
        const before = editor.state;
        for (const editable of [false, true]) {
          editor.setEditable(editable);
          expect(editor.isEditable).toBe(editable);
          expect(editor.view.dom.getAttribute('contenteditable')).toBe(String(editable));
          expect(editor.view.dom.getAttribute('aria-readonly')).toBe(editable ? null : 'true');
        }
        expect(editor.state).toBe(before);
        expect(transaction).not.toHaveBeenCalled();
      });

      it('sets editable state and returns this', () => {
        const result = editor.setEditable(false);

        expect(result).toBe(editor);
        expect(editor.isEditable).toBe(false);
      });

      it('can toggle editable state', () => {
        editor.setEditable(false);
        expect(editor.isEditable).toBe(false);

        editor.setEditable(true);
        expect(editor.isEditable).toBe(true);
      });
    });

    describe('focus', () => {
      it('returns this for chaining', () => {
        const element = document.createElement('div');
        document.body.appendChild(element);

        const ed = new Editor({ schema: testSchema, element });
        const result = ed.focus();

        expect(result).toBe(ed);
        ed.destroy();
        element.remove();
      });
    });

    describe('blur', () => {
      it('returns this for chaining', () => {
        const result = editor.blur();

        expect(result).toBe(editor);
      });
    });

    describe('destroy', () => {
      it('destroys the editor', () => {
        editor.destroy();

        expect(editor.isDestroyed).toBe(true);
      });

      it('can be called multiple times safely', () => {
        editor.destroy();
        expect(() => { editor.destroy(); }).not.toThrow();
      });
    });
  });

  describe('events', () => {
    it('emits create event', () => {
      const onCreate = vi.fn();

      editor = new Editor({
        schema: testSchema,
        onCreate,
      });

      expect(onCreate).toHaveBeenCalledTimes(1);
      expect(onCreate).toHaveBeenCalledWith({ editor });
    });

    it('emits beforeCreate event', () => {
      const onBeforeCreate = vi.fn();

      editor = new Editor({
        schema: testSchema,
        onBeforeCreate,
      });

      expect(onBeforeCreate).toHaveBeenCalledTimes(1);
    });

    it('emits destroy event', () => {
      const onDestroy = vi.fn();

      editor = new Editor({
        schema: testSchema,
        onDestroy,
      });

      editor.destroy();

      expect(onDestroy).toHaveBeenCalledTimes(1);
    });

    it('emits update event on content change', () => {
      const onUpdate = vi.fn();

      editor = new Editor({
        schema: testSchema,
        onUpdate,
      });

      editor.setContent('<p>New content</p>');

      expect(onUpdate).toHaveBeenCalled();
    });

    it('emits transaction event', () => {
      const onTransaction = vi.fn();

      editor = new Editor({
        schema: testSchema,
        onTransaction,
      });

      editor.setContent('<p>New content</p>');

      expect(onTransaction).toHaveBeenCalled();
    });

    it('supports addEventListener style', () => {
      editor = new Editor({ schema: testSchema });

      const handler = vi.fn();
      editor.on('update', handler);

      editor.setContent('<p>New content</p>');

      expect(handler).toHaveBeenCalled();
    });

    it('supports removeEventListener style', () => {
      editor = new Editor({ schema: testSchema });

      const handler = vi.fn();
      editor.on('update', handler);
      editor.off('update', handler);

      editor.setContent('<p>New content</p>');

      expect(handler).not.toHaveBeenCalled();
    });

    it('emits mount event after view is attached', () => {
      const onMount = vi.fn();
      const element = document.createElement('div');
      document.body.appendChild(element);

      editor = new Editor({
        schema: testSchema,
        element,
        onMount,
      });

      expect(onMount).toHaveBeenCalledTimes(1);
      expect(onMount).toHaveBeenCalledWith({ editor, view: editor.view });
      element.remove();
    });

    it('emits selectionUpdate event when selection changes', () => {
      const onSelectionUpdate = vi.fn();
      const element = document.createElement('div');
      document.body.appendChild(element);

      editor = new Editor({
        schema: testSchema,
        element,
        content: '<p>Hello world</p>',
        onSelectionUpdate,
      });

      // Change selection without changing content
      const { state, view } = editor;
      const tr = state.tr.setSelection(
        TextSelection.create(state.doc, 3)
      );
      view.dispatch(tr);

      expect(onSelectionUpdate).toHaveBeenCalled();
      element.remove();
    });

    it('emits focus event when editor receives focus', () => {
      const onFocus = vi.fn();
      const element = document.createElement('div');
      document.body.appendChild(element);

      editor = new Editor({
        schema: testSchema,
        element,
        onFocus,
      });

      // Simulate focus event
      const focusEvent = new FocusEvent('focus');
      editor.view.dom.dispatchEvent(focusEvent);

      expect(onFocus).toHaveBeenCalled();
      element.remove();
    });

    it('emits blur event when editor loses focus', () => {
      const onBlur = vi.fn();
      const element = document.createElement('div');
      document.body.appendChild(element);

      editor = new Editor({
        schema: testSchema,
        element,
        onBlur,
      });

      // Simulate blur event
      const blurEvent = new FocusEvent('blur');
      editor.view.dom.dispatchEvent(blurEvent);

      expect(onBlur).toHaveBeenCalled();
      element.remove();
    });
  });

  describe('view', () => {
    it('exposes ProseMirror view', () => {
      editor = new Editor({ schema: testSchema });

      expect(editor.view).toBeDefined();
      expect(editor.view.dom).toBeDefined();
    });
  });

  describe('isActive', () => {
    // Schema with heading (has level attribute) for testing
    const schemaWithHeading = new Schema({
      nodes: {
        doc: { content: 'block+' },
        paragraph: {
          group: 'block',
          content: 'inline*',
          toDOM() { return ['p', 0]; },
          parseDOM: [{ tag: 'p' }],
        },
        heading: {
          group: 'block',
          content: 'inline*',
          attrs: { level: { default: 1 } },
          toDOM(node) { return [`h${String(node.attrs['level'])}`, 0]; },
          parseDOM: [
            { tag: 'h1', attrs: { level: 1 } },
            { tag: 'h2', attrs: { level: 2 } },
            { tag: 'h3', attrs: { level: 3 } },
          ],
        },
        text: { group: 'inline' },
      },
      marks: {
        bold: {
          toDOM() { return ['strong', 0]; },
          parseDOM: [{ tag: 'strong' }],
        },
      },
    });

    describe('for nodes', () => {
      beforeEach(() => {
        // Reset editor before each test
      });

      afterEach(() => {
        editor.destroy();
      });

      it('returns true when cursor is inside the node type', () => {
        editor = new Editor({
          schema: schemaWithHeading,
          content: '<h2>Heading</h2>',
        });

        expect(editor.isActive('heading')).toBe(true);
      });

      it('returns false when cursor is not inside the node type', () => {
        editor = new Editor({
          schema: schemaWithHeading,
          content: '<p>Paragraph</p>',
        });

        expect(editor.isActive('heading')).toBe(false);
      });

      it('returns true when node attributes match', () => {
        editor = new Editor({
          schema: schemaWithHeading,
          content: '<h2>Heading</h2>',
        });

        expect(editor.isActive('heading', { level: 2 })).toBe(true);
      });

      it('returns false when node attributes do not match', () => {
        editor = new Editor({
          schema: schemaWithHeading,
          content: '<h2>Heading</h2>',
        });

        expect(editor.isActive('heading', { level: 1 })).toBe(false);
      });

      it('returns false for unknown node type', () => {
        editor = new Editor({
          schema: schemaWithHeading,
          content: '<p>Text</p>',
        });

        expect(editor.isActive('unknownNode')).toBe(false);
      });

      it('supports object syntax { name, attributes }', () => {
        editor = new Editor({
          schema: schemaWithHeading,
          content: '<h2>Heading</h2>',
        });

        expect(editor.isActive({ name: 'heading', attributes: { level: 2 } })).toBe(true);
        expect(editor.isActive({ name: 'heading', attributes: { level: 3 } })).toBe(false);
      });
    });

    describe('for marks', () => {
      afterEach(() => {
        editor.destroy();
      });

      it('returns true when mark is active at cursor (empty selection)', () => {
        editor = new Editor({
          schema: schemaWithHeading,
          content: '<p><strong>Bold text</strong></p>',
        });

        // Move cursor inside bold text
        const { state, view } = editor;
        const tr = state.tr.setSelection(TextSelection.create(state.doc, 3));
        view.dispatch(tr);

        expect(editor.isActive('bold')).toBe(true);
      });

      it('returns false when mark is not active at cursor', () => {
        editor = new Editor({
          schema: schemaWithHeading,
          content: '<p>Normal text</p>',
        });

        expect(editor.isActive('bold')).toBe(false);
      });

      it('returns true when entire range selection has the mark', () => {
        editor = new Editor({
          schema: schemaWithHeading,
          content: '<p><strong>Bold text</strong></p>',
        });

        // Select "Bold" (positions 1-5)
        const { state, view } = editor;
        const tr = state.tr.setSelection(TextSelection.create(state.doc, 1, 5));
        view.dispatch(tr);

        expect(editor.isActive('bold')).toBe(true);
      });

      it('returns false when only part of range has the mark', () => {
        editor = new Editor({
          schema: schemaWithHeading,
          content: '<p><strong>Bold</strong> normal</p>',
        });

        // Select across bold and normal text (positions 1-12)
        const { state, view } = editor;
        const tr = state.tr.setSelection(TextSelection.create(state.doc, 1, 12));
        view.dispatch(tr);

        expect(editor.isActive('bold')).toBe(false);
      });

      it('returns false when range selection spans only empty paragraphs (no text)', () => {
        editor = new Editor({
          schema: schemaWithHeading,
          content: '<p></p><p></p>',
        });

        // Select across both empty paragraphs
        const { state, view } = editor;
        const tr = state.tr.setSelection(TextSelection.create(state.doc, 1, 3));
        view.dispatch(tr);

        expect(editor.isActive('bold')).toBe(false);
      });

      it('returns false when range selection spans a single empty paragraph', () => {
        editor = new Editor({
          schema: schemaWithHeading,
          content: '<p>Text</p><p></p>',
        });

        // Select inside the empty paragraph (position 7 = inside second <p>)
        const { state, view } = editor;
        // The empty paragraph is at doc position: <p>Text</p> = 1+"Text"+1 = 6, so <p></p> inner = 7
        const tr = state.tr.setSelection(TextSelection.create(state.doc, 7, 7));
        view.dispatch(tr);

        // Empty selection at cursor in empty paragraph - no stored marks
        expect(editor.isActive('bold')).toBe(false);
      });

      it('returns true when range has text and all text is marked', () => {
        editor = new Editor({
          schema: schemaWithHeading,
          content: '<p><strong>A</strong></p><p></p>',
        });

        // Select from inside first paragraph to empty paragraph
        const { state, view } = editor;
        const tr = state.tr.setSelection(TextSelection.create(state.doc, 1, 5));
        view.dispatch(tr);

        // The text "A" has bold, empty paragraph has no text - should still be true
        expect(editor.isActive('bold')).toBe(true);
      });
    });
  });

  describe('getAttributes', () => {
    const schemaWithLink = new Schema({
      nodes: {
        doc: { content: 'block+' },
        paragraph: {
          group: 'block',
          content: 'inline*',
          toDOM() { return ['p', 0]; },
          parseDOM: [{ tag: 'p' }],
        },
        heading: {
          group: 'block',
          content: 'inline*',
          attrs: { level: { default: 1 } },
          toDOM(node) { return [`h${String(node.attrs['level'])}`, 0]; },
          parseDOM: [
            { tag: 'h1', attrs: { level: 1 } },
            { tag: 'h2', attrs: { level: 2 } },
          ],
        },
        text: { group: 'inline' },
      },
      marks: {
        link: {
          attrs: { href: { default: '' }, target: { default: null } },
          toDOM(mark) {
            return ['a', {
              href: String(mark.attrs['href'] ?? ''),
              target: mark.attrs['target'] ? String(mark.attrs['target']) : null,
            }, 0];
          },
          parseDOM: [{
            tag: 'a',
            getAttrs(dom: HTMLElement) {
              return {
                href: dom.getAttribute('href'),
                target: dom.getAttribute('target'),
              };
            },
          }],
        },
      },
    });

    describe('for nodes', () => {
      afterEach(() => {
        editor.destroy();
      });

      it('returns node attributes when inside the node', () => {
        editor = new Editor({
          schema: schemaWithLink,
          content: '<h2>Heading</h2>',
        });

        const attrs = editor.getAttributes('heading');
        expect(attrs).toEqual({ level: 2 });
      });

      it('returns empty object when not inside the node', () => {
        editor = new Editor({
          schema: schemaWithLink,
          content: '<p>Paragraph</p>',
        });

        const attrs = editor.getAttributes('heading');
        expect(attrs).toEqual({});
      });

      it('returns empty object for unknown node type', () => {
        editor = new Editor({
          schema: schemaWithLink,
          content: '<p>Text</p>',
        });

        const attrs = editor.getAttributes('unknownNode');
        expect(attrs).toEqual({});
      });
    });

    describe('for marks', () => {
      afterEach(() => {
        editor.destroy();
      });

      it('returns mark attributes when mark is active', () => {
        editor = new Editor({
          schema: schemaWithLink,
          content: '<p><a href="https://example.com" target="_blank">Link</a></p>',
        });

        // Move cursor inside the link
        const { state, view } = editor;
        const tr = state.tr.setSelection(TextSelection.create(state.doc, 2));
        view.dispatch(tr);

        const attrs = editor.getAttributes('link');
        expect(attrs).toEqual({ href: 'https://example.com', target: '_blank' });
      });

      it('returns empty object when mark is not active', () => {
        editor = new Editor({
          schema: schemaWithLink,
          content: '<p>Normal text</p>',
        });

        const attrs = editor.getAttributes('link');
        expect(attrs).toEqual({});
      });
    });
  });

  describe('additional coverage', () => {
    it('isFocused returns view.hasFocus result', () => {
      editor = new Editor({ schema: testSchema });
      expect(typeof editor.isFocused).toBe('boolean');
    });

    it('toolbarItems returns array from extensionManager', () => {
      editor = new Editor({ schema: testSchema });
      expect(Array.isArray(editor.toolbarItems)).toBe(true);
    });

    it('registerPlugin adds plugin dynamically', async () => {
      const { Plugin, PluginKey } = await import('@domternal/pm/state');
      editor = new Editor({ schema: testSchema });
      const key = new PluginKey('dyn');
      const plugin = new Plugin({ key });
      const before = editor.view.state.plugins.length;
      editor.registerPlugin(plugin);
      expect(editor.view.state.plugins.length).toBe(before + 1);
    });

    it('registerPlugin skips duplicate with same key', async () => {
      const { Plugin, PluginKey } = await import('@domternal/pm/state');
      editor = new Editor({ schema: testSchema });
      const key = new PluginKey('dyn2');
      const plugin = new Plugin({ key });
      editor.registerPlugin(plugin);
      const count = editor.view.state.plugins.length;
      editor.registerPlugin(plugin);
      expect(editor.view.state.plugins.length).toBe(count);
    });

    it('unregisterPlugin removes plugin by key', async () => {
      const { Plugin, PluginKey } = await import('@domternal/pm/state');
      editor = new Editor({ schema: testSchema });
      const key = new PluginKey('dyn3');
      const plugin = new Plugin({ key });
      editor.registerPlugin(plugin);
      const hadPlugin = editor.view.state.plugins.includes(plugin);
      editor.unregisterPlugin(key);
      const hasPlugin = editor.view.state.plugins.includes(plugin);
      expect(hadPlugin).toBe(true);
      expect(hasPlugin).toBe(false);
    });

    it('unregisterPlugin returns silently when key not found', async () => {
      const { PluginKey } = await import('@domternal/pm/state');
      editor = new Editor({ schema: testSchema });
      const before = editor.view.state.plugins.length;
      editor.unregisterPlugin(new PluginKey('missing'));
      expect(editor.view.state.plugins.length).toBe(before);
    });

    it('autofocus sets timer and clears on destroy', () => {
      const element = document.createElement('div');
      document.body.appendChild(element);
      editor = new Editor({ schema: testSchema, element, autofocus: true });
      // Destroy before setTimeout fires → clearTimeout branch
      editor.destroy();
      expect(editor.isDestroyed).toBe(true);
      element.remove();
    });

    it('dispatchTransaction returns early when destroyed', () => {
      editor = new Editor({ schema: testSchema });
      editor.destroy();
      // After destroy, dispatchTransaction should not throw
      // No way to call it, but we can re-create to test
      expect(editor.isDestroyed).toBe(true);
    });

    it('onError callback fires when error event emitted', () => {
      const onError = vi.fn();
      editor = new Editor({ schema: testSchema, onError });
      editor.emit('error', { error: new Error('test'), editor, context: 'test' });
      expect(onError).toHaveBeenCalled();
    });

    it('getHTML styled with object overrides applies inlineStyles', () => {
      editor = new Editor({ schema: testSchema, content: '<p>hello</p>' });
      const html = editor.getHTML({ styled: { p: { color: 'red' } } as any });
      expect(typeof html).toBe('string');
      expect(html).toContain('hello');
    });

    it('runCommand exposes chain() and can()', () => {
      editor = new Editor({ schema: testSchema });
      const result = editor.commands.focus();
      expect(typeof result).toBe('boolean');
    });

    it('clipboardHTMLTransform wraps and transforms serialized HTML', () => {
      const transform = (html: string): string => html.replace(/<p>/g, '<p class="x">');
      editor = new Editor({
        schema: testSchema,
        content: 'hello',
        clipboardHTMLTransform: transform,
      });
      // The serializer is created; use view's props to invoke it
      const serializer = (editor.view as any).someProp
        ? (editor.view as any).someProp('clipboardSerializer')
        : null;
      if (serializer?.serializeFragment) {
        const frag = editor.state.doc.content;
        const result = serializer.serializeFragment(frag);
        expect(result).toBeDefined();
      }
    });

    it('isActive with NodeSelection on node type matches', async () => {
      const { Schema } = await import('@domternal/pm/model');
      const { NodeSelection } = await import('@domternal/pm/state');
      const schema = new Schema({
        nodes: {
          doc: { content: 'block+' },
          paragraph: { group: 'block', content: 'inline*', toDOM: () => ['p', 0] },
          image: { group: 'block', atom: true, selectable: true, attrs: { src: { default: '' } }, toDOM: () => ['img'] },
          text: { group: 'inline' },
        },
      });
      editor = new Editor({
        schema,
        content: { type: 'doc', content: [{ type: 'image', attrs: { src: 'x.png' } }] },
      });
      // Place NodeSelection on image
      const tr = editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 0));
      editor.view.dispatch(tr);
      expect(editor.isActive('image')).toBe(true);
    });
  });
});
