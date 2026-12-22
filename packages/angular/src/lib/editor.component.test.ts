import '@angular/compiler';
import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Bold, CharacterCount, Editor, Extension, Link, ListItem, OrderedList, type AnyExtension, type Content, type ContentDiagnosticProps, type JSONContent } from '@domternal/core';
import { Plugin } from '@domternal/pm/state';
import { DEFAULT_EXTENSIONS, DomternalEditorComponent } from './editor.component.js';

TestBed.initTestEnvironment(BrowserTestingModule, platformBrowserTesting());

const extensions = [OrderedList, ListItem];

/** JSON the current editor wrote, with a list marker this version does not know. */
function storedDocument(text = 'One'): JSONContent {
  const scratch = new Editor({
    extensions: [...DEFAULT_EXTENSIONS, ...extensions],
    content: `<ol><li><p>${text}</p></li></ol><p>tail</p>`,
  });
  const json = scratch.getJSON();
  scratch.destroy();
  const list = json.content?.[0];
  if (!list) throw new Error('The scratch document has no list.');
  list.attrs = { ...list.attrs, listStyleType: 'bogus' };
  return json;
}

/** Stores an unknown marker the way a bound collaborative document does: without validation or history. */
function holdUnknownMarker(editor: Editor): void {
  const tr = editor.state.tr.setMeta('addToHistory', false);
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'orderedList') tr.setNodeAttribute(pos, 'listStyleType', 'bogus');
  });
  editor.view.dispatch(tr);
}

/** JSON an editor that allows ftp: links wrote: a link the default Link refuses, inside a sentence. */
function storedLinkDocument(tail = 'tail'): JSONContent {
  const scratch = new Editor({
    extensions: [...DEFAULT_EXTENSIONS, Link.configure({ protocols: ['https:', 'ftp:'] })],
    content: `<p>see <a href="ftp://files.example/f">the file</a> now</p><p>${tail}</p>`,
  });
  const json = scratch.getJSON();
  scratch.destroy();
  return json;
}

type Report = Omit<ContentDiagnosticProps, 'editor'> & { editor: Editor };

/** Records what the editor component reports, as an application template would bind it. */
class Recorder {
  readonly extensions = extensions;
  readonly created: Editor[] = [];
  readonly reports: unknown[] = [];
  readonly sources: string[] = [];
  readonly errors: unknown[] = [];

  report({ editor, source, total, diagnostics }: Report): void {
    this.sources.push(source);
    this.reports.push({
      source, total, diagnostics, created: this.created.length,
      marker: editor.getJSON().content?.[0]?.attrs?.['listStyleType'],
    });
  }

  error({ editor, error, content }: { editor: Editor; error: Error; content: unknown }): void {
    this.errors.push({ rejected: content, isError: error instanceof Error, empty: editor.isEmpty, created: this.created.length });
  }

  get editor(): Editor {
    const editor = this.created.at(-1);
    if (!editor) throw new Error('Expected a live editor.');
    return editor;
  }
}

const outputs = `(editorCreated)="created.push($event)" (contentDiagnostic)="report($event)" (contentError)="error($event)"`;

class ContentHost extends Recorder {
  readonly content = signal<Content>(storedDocument());
}
Component({
  selector: 'content-host',
  imports: [DomternalEditorComponent],
  template: `<domternal-editor [extensions]="extensions" outputFormat="json" [content]="content()" ${outputs} />`,
})(ContentHost);

class FormHost extends Recorder {
  readonly control = new FormControl<Content>(storedDocument(), { nonNullable: true });
}
Component({
  selector: 'form-host',
  imports: [ReactiveFormsModule, DomternalEditorComponent],
  template: `<domternal-editor [extensions]="extensions" outputFormat="json" [formControl]="control" ${outputs} />`,
})(FormHost);

class LinkContentHost extends Recorder {
  readonly linkExtensions = [Link];
  readonly content = signal<Content>(storedLinkDocument());
}
Component({
  selector: 'link-content-host',
  imports: [DomternalEditorComponent],
  template: `<domternal-editor [extensions]="linkExtensions" outputFormat="json" [content]="content()" ${outputs} />`,
})(LinkContentHost);

class LinkFormHost extends Recorder {
  readonly linkExtensions = [Link];
  readonly control = new FormControl<Content>(storedLinkDocument(), { nonNullable: true });
}
Component({
  selector: 'link-form-host',
  imports: [ReactiveFormsModule, DomternalEditorComponent],
  template: `<domternal-editor [extensions]="linkExtensions" outputFormat="json" [formControl]="control" ${outputs} />`,
})(LinkFormHost);

class EditableFormHost extends Recorder {
  readonly editable = signal(true);
  readonly key = signal<string | undefined>(undefined);
  readonly editorExtensions = signal<AnyExtension[]>(extensions);
  readonly control = new FormControl<Content>('<p>text</p>', { nonNullable: true });
}
Component({
  selector: 'editable-form-host',
  imports: [ReactiveFormsModule, DomternalEditorComponent],
  template: `<domternal-editor [extensions]="editorExtensions()" [editable]="editable()" [documentKey]="key()" [formControl]="control" ${outputs} />`,
})(EditableFormHost);

class NgModelHost extends Recorder {
  value: Content = '<p>text</p>';
  readonly disabled = signal(true);
}
Component({
  selector: 'ng-model-host',
  imports: [FormsModule, DomternalEditorComponent],
  template: `<domternal-editor [(ngModel)]="value" [disabled]="disabled()" ${outputs} />`,
})(NgModelHost);

function editorComponent(fixture: ComponentFixture<unknown>): DomternalEditorComponent {
  return fixture.debugElement.query(By.directive(DomternalEditorComponent)).componentInstance as DomternalEditorComponent;
}

beforeEach(() => {
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
});

afterEach(() => {
  TestBed.resetTestingModule();
});

const modelPaths = [
  { path: '[content]', host: ContentHost, send: (host: Recorder, value: JSONContent) => { (host as ContentHost).content.set(value); } },
  { path: 'writeValue', host: FormHost, send: (host: Recorder, value: JSONContent) => { (host as FormHost).control.setValue(value); } },
];

describe('DomternalEditorComponent content reports', () => {
  it('unlocks an unsaved draft and keeps undo when returning from a vetoed key switch', async () => {
    const guard = Extension.create({
      name: 'guard', addProseMirrorPlugins: () => [new Plugin({
        filterTransaction: tr => !tr.getMeta('domternal:replaceDocument'),
      })],
    });
    const fixture = TestBed.createComponent(DomternalEditorComponent);
    const rejected = vi.fn();
    fixture.componentInstance.contentError.subscribe(rejected);
    fixture.componentRef.setInput('extensions', [guard]);
    fixture.componentRef.setInput('content', '<p>A</p>');
    fixture.componentRef.setInput('documentKey', 'one');
    await fixture.whenStable();
    const first = fixture.componentInstance.editor;
    if (!first) throw new Error('Expected a live editor.');
    first.commands.insertText('New ');
    fixture.componentRef.setInput('documentKey', 'two');
    await fixture.whenStable();
    expect(first.isEditable).toBe(false);
    fixture.componentRef.setInput('documentKey', 'one');
    await fixture.whenStable();
    expect(first.isEditable).toBe(true);
    expect(first.getText()).toBe('New A');
    expect(first.can().undo()).toBe(true);
    expect(rejected).toHaveBeenCalledOnce();
  });

  it('keeps form edits and undo across equivalent extension arrays until the document key changes', async () => {
    const fixture = TestBed.createComponent(EditableFormHost);
    const host = fixture.componentInstance;
    host.key.set('one');
    await fixture.whenStable();
    const first = host.editor;
    first.commands.insertText('New ');
    const current = host.control.value;
    host.editorExtensions.set([...extensions]);
    await fixture.whenStable();
    expect(host.editor).toBe(first);
    expect(first.can().undo()).toBe(true);
    host.key.set('two');
    await fixture.whenStable();
    expect(host.editor).toBe(first);
    expect(first.getHTML()).toBe(current);
    expect(host.control.value).toBe(current);
    expect(first.can().undo()).toBe(false);
    expect(first.can().redo()).toBe(false);
  });

  it.each([true, false])('keeps equal inputs isolated across keys, legacy peer=%s', async legacy => {
    const fixture = TestBed.createComponent(DomternalEditorComponent);
    const ref = fixture.componentRef;
    ref.setInput('documentKey', 1);
    ref.setInput('content', '<p>Draft</p>');
    await fixture.whenStable();
    const first = fixture.componentInstance.editor;
    if (!first) throw new Error('Expected a live editor.');
    first.clearContent();
    ref.setInput('content', '<p></p>');
    await fixture.whenStable();
    expect(first.can().undo()).toBe(true);
    if (legacy) Object.defineProperty(first, 'holdsJSONContent', { value: undefined });
    ref.setInput('documentKey', 2);
    await fixture.whenStable();
    expect(first.isDestroyed).toBe(legacy);
    expect(fixture.componentInstance.editor?.can().undo()).toBe(false);
    expect(fixture.componentInstance.editor?.can().redo()).toBe(false);
  });

  it('drops snapshots when the application destroys the public editor during an update', async () => {
    const fixture = TestBed.createComponent(EditableFormHost);
    await fixture.whenStable();
    const component = editorComponent(fixture);
    const destroyed = vi.fn();
    component.editorDestroyed.subscribe(destroyed);
    component.contentUpdated.subscribe(({ editor }) => { editor.destroy(); });
    const first = fixture.componentInstance.editor;
    expect(component.htmlContent()).toBe('<p>text</p>');
    first.commands.insertText('Late ');
    expect(component.editor).toBeNull();
    expect(component.htmlContent()).toBe('');
    expect(component.jsonContent()).toBeNull();
    expect(component.isEmpty()).toBe(true);
    expect(fixture.componentInstance.control.value).toBe('<p>text</p>');
    fixture.destroy();
    expect(destroyed).toHaveBeenCalledOnce();
  });

  it('parses a form write with the extensions bound during the same change detection cycle', async () => {
    const fixture = TestBed.createComponent(EditableFormHost);
    await fixture.whenStable();
    const host = fixture.componentInstance;
    host.editorExtensions.set([Bold]);
    host.control.setValue('<p><strong>A</strong></p>');
    await fixture.whenStable();
    expect(host.editor.getHTML()).toBe(host.control.value);
    expect(host.control.pristine).toBe(true);
    host.editor.view.dispatch(host.editor.state.tr.insertText('!', 2));
    expect(host.control.value).toBe('<p><strong>A!</strong></p>');
  });

  it('preserves local edits made after a form write while waiting for the new extensions', async () => {
    const fixture = TestBed.createComponent(EditableFormHost);
    await fixture.whenStable();
    const host = fixture.componentInstance;
    host.editorExtensions.set([Bold]);
    host.control.setValue('<p>A</p>');
    host.editor.view.dispatch(host.editor.state.tr.insertText('!', 2));
    await fixture.whenStable();
    expect(host.editor.getHTML()).toBe('<p>A!</p>');
  });

  it('does not reapply a past form write on a later extension change', async () => {
    const fixture = TestBed.createComponent(EditableFormHost);
    await fixture.whenStable();
    const host = fixture.componentInstance;
    host.control.setValue('<p><strong>A</strong></p>');
    await fixture.whenStable();
    expect(host.editor.getHTML()).toBe('<p>A</p>');
    host.editorExtensions.set([Bold]);
    await fixture.whenStable();
    expect(host.editor.getHTML()).toBe('<p>A</p>');
  });

  it('reports an invalid write once even if another form write preceded it in the same tick', async () => {
    const fixture = TestBed.createComponent(EditableFormHost);
    await fixture.whenStable();
    const host = fixture.componentInstance;
    host.control.setValue('<p>A</p>');
    host.control.setValue({ type: 'text', text: 'Invalid' });
    await fixture.whenStable();
    expect(host.errors).toHaveLength(1);
    expect(host.editor.isEditable).toBe(false);
  });

  it('clears the old focus signal when recreating the editor', async () => {
    const fixture = TestBed.createComponent(EditableFormHost);
    await fixture.whenStable();
    const host = fixture.componentInstance;
    const component = editorComponent(fixture);
    host.editor.commands.focus('end');
    expect(component.isFocused()).toBe(true);
    host.editorExtensions.set([Bold]);
    await fixture.whenStable();
    expect(host.editor.isFocused).toBe(false);
    expect(component.isFocused()).toBe(false);
  });

  it('retries a rejected document when the original extension list returns', async () => {
    const fixture = TestBed.createComponent(DomternalEditorComponent);
    const extensions = [Bold];
    const ref = fixture.componentRef;
    ref.setInput('extensions', extensions);
    ref.setInput('content', '<p>A</p>');
    await fixture.whenStable();
    const editor = fixture.componentInstance.editor;
    if (!editor) throw new Error('Expected a live editor.');
    ref.setInput('extensions', []);
    ref.setInput('content', { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'B', marks: [{ type: 'bold' }] }] },
    ] });
    await fixture.whenStable();
    expect(editor.getText()).toBe('A');
    expect(editor.isEditable).toBe(false);
    ref.setInput('extensions', extensions);
    await fixture.whenStable();
    expect(fixture.componentInstance.editor).toBe(editor);
    expect(editor.getHTML()).toBe('<p><strong>B</strong></p>');
    expect(editor.isEditable).toBe(true);
  });

  it('uses the new schema for simultaneous inputs and retains the draft on incompatible changes', async () => {
    const fixture = TestBed.createComponent(DomternalEditorComponent);
    const component = fixture.componentInstance;
    const errors: unknown[] = [];
    component.contentError.subscribe(({ content }) => { errors.push(content); });
    fixture.componentRef.setInput('content', '<p>First</p>');
    await fixture.whenStable();
    fixture.componentRef.setInput('extensions', [Bold]);
    fixture.componentRef.setInput('content', { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'B', marks: [{ type: 'bold' }] }] },
    ] });
    fixture.componentRef.setInput('outputFormat', 'json');
    await fixture.whenStable();
    const editor = component.editor;
    if (!editor) throw new Error('Expected a live editor.');
    expect(editor.getHTML()).toBe('<p><strong>B</strong></p>');
    editor.view.dispatch(editor.state.tr.insertText('!', 2));
    const before = editor.state;
    fixture.componentRef.setInput('extensions', []);
    await fixture.whenStable();
    expect(component.editor).toBe(editor);
    expect(editor.state).toBe(before);
    expect(errors).toEqual([editor.getJSON()]);
    fixture.componentRef.setInput('content', '<p>Next</p>');
    await fixture.whenStable();
    expect(editor.isDestroyed).toBe(true);
    expect(component.htmlContent()).toBe('<p>Next</p>');
  });

  it('blocks stale form edits after a veto and recovers when the replacement is accepted', async () => {
    const fixture = TestBed.createComponent(EditableFormHost);
    const host = fixture.componentInstance;
    host.editorExtensions.set([CharacterCount.configure({ limit: 5 })]);
    await fixture.whenStable();
    host.control.setValue('<p>Too long</p>');
    expect(host.errors).toHaveLength(1);
    expect(host.editor.isEditable).toBe(false);
    expect(host.editor.getText()).toBe('text');
    host.editor.view.dispatch(host.editor.state.tr.insertText('!', 5));
    expect(host.control.value).toBe('<p>Too long</p>');
    host.control.setValue('<p>B</p>');
    expect(host.editor.isEditable).toBe(true);
    host.editor.view.dispatch(host.editor.state.tr.insertText('!', 2));
    expect(host.control.value).toBe('<p>B!</p>');
  });

  it('emits the initial report once the editor is ready, before editorCreated, then later reports', async () => {
    const fixture = TestBed.createComponent(ContentHost);
    await fixture.whenStable();
    const host = fixture.componentInstance;
    expect(host.reports).toEqual([{
      source: 'content',
      total: 1,
      diagnostics: [{ code: 'unknown-list-marker', nodeType: 'orderedList', attribute: 'listStyleType', path: [0], value: 'bogus' }],
      created: 0,
      marker: null,
    }]);

    host.editor.commands.setContent(storedDocument());
    expect(host.reports).toHaveLength(2);
    expect(host.reports[1]).toMatchObject({ source: 'setContent', total: 1, created: 1 });
  });

  it('emits contentError for initial content the schema rejects', async () => {
    const content = { type: 'doc', content: [{ type: 'missingNode' }] };
    const fixture = TestBed.createComponent(ContentHost);
    fixture.componentInstance.content.set(content);
    await fixture.whenStable();
    expect(fixture.componentInstance.errors).toEqual([{ rejected: content, isError: true, empty: true, created: 0 }]);
  });

  it.each([...modelPaths, { ...modelPaths[1]!, path: 'legacy writeValue' }])('keeps the document and selection when $path passes an equal JSON value with an unknown marker again', async ({ host: type, send, path }) => {
    const fixture = TestBed.createComponent<Recorder>(type);
    await fixture.whenStable();
    const host = fixture.componentInstance;
    const editor = host.editor;
    if (path === 'legacy writeValue') Object.defineProperty(editor, 'holdsJSONContent', { value: undefined });
    const doc = editor.state.doc;
    const selection = editor.state.selection;
    // Replacing the document would move the selection to its end.
    expect(selection.from).toBeLessThan(doc.content.size - 2);
    const control = host instanceof FormHost ? host.control : null;

    const { type: nodeType, ...fields } = storedDocument();
    send(host, { ...fields, type: nodeType });
    await fixture.whenStable();
    expect(editor.state.doc).toBe(doc);
    expect(editor.state.selection.eq(selection)).toBe(true);
    expect(host.sources).toEqual(['content']);
    expect(control?.dirty ?? false).toBe(false);

    // A genuine change still reaches the editor.
    send(host, storedDocument('Two'));
    await fixture.whenStable();
    expect(editor.getText()).toBe('Two\n\ntail');
    expect(host.sources).toEqual(['content', 'setContent']);
    expect(control?.dirty ?? false).toBe(false);
    expect(host.created).toHaveLength(1);
  });

  it.each([
    { path: '[content]', host: LinkContentHost, send: (host: Recorder, value: JSONContent) => { (host as LinkContentHost).content.set(value); } },
    { path: 'writeValue', host: LinkFormHost, send: (host: Recorder, value: JSONContent) => { (host as LinkFormHost).control.setValue(value); } },
  ])('keeps the document and selection when $path passes an equal JSON value holding a link the Link refuses again', async ({ host: type, send }) => {
    const fixture = TestBed.createComponent<Recorder>(type);
    await fixture.whenStable();
    const host = fixture.componentInstance;
    const editor = host.editor;
    expect(editor.getText()).toBe('see the file now\n\ntail');
    const doc = editor.state.doc;
    const selection = editor.state.selection;
    // Replacing the document would move the selection to its end.
    expect(selection.from).toBeLessThan(doc.content.size - 2);
    const control = host instanceof LinkFormHost ? host.control : null;

    // A new object with the same content, as a model write of an unchanged value produces.
    send(host, storedLinkDocument());
    await fixture.whenStable();
    expect(editor.state.doc).toBe(doc);
    expect(editor.state.selection.eq(selection)).toBe(true);
    expect(host.sources).toEqual(['content']);
    expect(control?.dirty ?? false).toBe(false);

    // A genuine change still reaches the editor.
    send(host, storedLinkDocument('other'));
    await fixture.whenStable();
    expect(editor.getText()).toBe('see the file now\n\nother');
    expect(host.sources).toEqual(['content', 'setContent']);
    expect(host.created).toHaveLength(1);
  });

  it.each(modelPaths)('keeps a document that holds an unknown marker when $path echoes its JSON back', async ({ host: type, send }) => {
    const fixture = TestBed.createComponent<Recorder>(type);
    await fixture.whenStable();
    const host = fixture.componentInstance;
    const editor = host.editor;
    holdUnknownMarker(editor);
    await fixture.whenStable();
    const doc = editor.state.doc;
    const selection = editor.state.selection;
    const sources = [...host.sources];

    // The document's own JSON, as a model round trip hands it back.
    send(host, editor.getJSON());
    await fixture.whenStable();
    expect(editor.state.doc).toBe(doc);
    expect(editor.state.selection.eq(selection)).toBe(true);
    expect(editor.getJSON().content?.[0]?.attrs?.['listStyleType']).toBe('bogus');
    expect(host.sources).toEqual(sources);
  });
});

describe('DomternalEditorComponent editable state', () => {
  it('starts read-only when the bound control is already disabled', async () => {
    const fixture = TestBed.createComponent(EditableFormHost);
    const host = fixture.componentInstance;
    host.control.disable();
    await fixture.whenStable();
    const component = editorComponent(fixture);
    expect(host.editor.isEditable).toBe(false);
    expect(component.isEditable()).toBe(false);

    // enable() reaches the editor at once, before change detection runs.
    host.control.enable();
    expect(host.editor.isEditable).toBe(true);
    expect(component.isEditable()).toBe(true);
  });

  it('starts read-only when ngModel is bound with disabled', async () => {
    const fixture = TestBed.createComponent(NgModelHost);
    const host = fixture.componentInstance;
    await fixture.whenStable();
    expect(host.editor.isEditable).toBe(false);
    expect(editorComponent(fixture).isEditable()).toBe(false);

    host.disabled.set(false);
    await fixture.whenStable();
    expect(host.editor.isEditable).toBe(true);
    expect(editorComponent(fixture).isEditable()).toBe(true);
  });

  it('lets the editable input and the form decide in the order they change', async () => {
    const fixture = TestBed.createComponent(EditableFormHost);
    const host = fixture.componentInstance;
    await fixture.whenStable();
    const component = editorComponent(fixture);
    const state = (): boolean[] => [host.editor.isEditable, component.isEditable()];
    expect(state()).toEqual([true, true]);

    host.editable.set(false);
    await fixture.whenStable();
    expect(state()).toEqual([false, false]);
    // enable() after the input unlocks the editor, as it did before.
    host.control.disable();
    host.control.enable();
    await fixture.whenStable();
    expect(state()).toEqual([true, true]);

    // An input change after disable() decides in turn.
    host.control.disable();
    await fixture.whenStable();
    expect(state()).toEqual([false, false]);
    host.editable.set(true);
    await fixture.whenStable();
    expect(state()).toEqual([true, true]);

    // A repeated disable() still counts as the latest change.
    host.control.disable();
    await fixture.whenStable();
    expect(state()).toEqual([false, false]);
  });

  it('keeps [editable]="false" when Angular reports the enabled control it binds', async () => {
    const fixture = TestBed.createComponent(EditableFormHost);
    const host = fixture.componentInstance;
    host.editable.set(false);
    await fixture.whenStable();
    expect(host.editor.isEditable).toBe(false);
    expect(editorComponent(fixture).isEditable()).toBe(false);

    // Once the editor exists, enable() unlocks it, as it did before.
    host.control.enable();
    expect(host.editor.isEditable).toBe(true);
    expect(editorComponent(fixture).isEditable()).toBe(true);
  });

  it('keeps a disabled form read-only when changed extensions recreate the editor', async () => {
    const fixture = TestBed.createComponent(EditableFormHost);
    const host = fixture.componentInstance;
    await fixture.whenStable();
    host.control.disable();
    host.editorExtensions.set([...extensions, Bold]);
    await fixture.whenStable();
    expect(host.created).toHaveLength(2);
    expect(host.editor.isEditable).toBe(false);
    expect(editorComponent(fixture).isEditable()).toBe(false);
  });

  it('applies each change of the editable state to the editor once', async () => {
    const fixture = TestBed.createComponent(EditableFormHost);
    const host = fixture.componentInstance;
    await fixture.whenStable();
    // setEditable dispatches a transaction, so a repeated call is not free.
    const setEditable = vi.spyOn(host.editor, 'setEditable');

    // Each step applies once: setDisabledState at once and the effect after it.
    host.control.disable();
    await fixture.whenStable();
    host.control.enable();
    await fixture.whenStable();
    host.editable.set(false);
    await fixture.whenStable();
    // disable() of an editor the input already made read-only applies nothing.
    host.control.disable();
    await fixture.whenStable();
    host.editable.set(true);
    await fixture.whenStable();
    expect(setEditable.mock.calls).toEqual([[false], [true], [false], [true]]);
  });
});
