import { defineBlock } from '@domternal/core';

const host = document.querySelector('custom-blocks');
const content = '<div data-dm-block="review">Draft</div><p>After</p>';
const initial = { name: 'review', attributes: { approved: false } };
let current;
let previous;
const capture = view => { current = view; };
const toggle = view => view.updateAttributes({ approved: !view.attrs.approved });
const controls = view => ({
  type: 'button',
  'aria-pressed': String(view.attrs.approved),
  disabled: !view.editable,
  onClick: () => toggle(view),
});

const ready = editor => {
  const button = (id, action) => { document.getElementById(id).onclick = action; };
  button('lock', () => editor.setEditable(!editor.isEditable));
  button('undo', () => editor.commands.undo());
  button('sync', () => editor.setContent(editor.getHTML(), false));
  button('remove', () => { previous = current; current.deleteNode(); });
  button('late', () => { document.querySelector('#result').textContent = String(toggle(previous)); });
  button('reload', () => {
    const html = editor.getHTML();
    document.querySelector('#html').textContent = html;
    editor.setContent('<p>Empty</p>', false);
    editor.setContent(html, false);
  });
};

const framework = new URLSearchParams(location.search).get('framework');
if (framework === 'react') {
  const { createElement: h } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { DomternalEditor, ReactBlockView } = await import('@domternal/react');
  const view = ReactBlockView(({ view }) => {
    capture(view);
    return h('button', controls(view), 'Approved');
  });
  const extensions = [defineBlock({ ...initial, view })];
  createRoot(host).render(h(DomternalEditor, { extensions, content, onCreate: ready }));
} else if (framework === 'vue') {
  const { createApp, h } = await import('vue');
  const { DomternalEditor, VueBlockView } = await import('@domternal/vue');
  const view = VueBlockView({
    props: ['view'],
    render() {
      capture(this.view);
      return h('button', controls(this.view), 'Approved');
    },
  });
  const extensions = [defineBlock({ ...initial, view })];
  createApp({ render: () => h(DomternalEditor, { extensions, content, onCreate: ready }) }).mount(host);
} else if (framework === 'angular') {
  await import('@angular/compiler');
  const { Component, EnvironmentInjector, inject, provideZonelessChangeDetection } = await import('@angular/core');
  const { bootstrapApplication } = await import('@angular/platform-browser');
  const { DomternalEditorComponent, AngularBlockView } = await import('@domternal/angular');
  class Approve {
    toggle = toggle;
    ngOnChanges() { capture(this.view); }
  }
  Component({
    selector: 'approve-review', standalone: true, inputs: ['view'],
    template: `<button type="button" [disabled]="!view.editable" [attr.aria-pressed]="view.attrs.approved"
      (click)="toggle(view)">Approved</button>`,
  })(Approve);
  class App {
    extensions = [defineBlock({ ...initial, view: AngularBlockView(Approve, inject(EnvironmentInjector)) })];
    content = content;
    ready = ready;
  }
  Component({
    selector: 'custom-blocks', standalone: true, imports: [DomternalEditorComponent],
    template: `<domternal-editor [extensions]="extensions" [content]="content" (editorCreated)="ready($event)" />`,
  })(App);
  await bootstrapApplication(App, { providers: [provideZonelessChangeDetection()] });
} else if (framework === 'vanilla') {
  const { DomternalEditor } = await import('@domternal/vanilla');
  const view = (host, initial) => {
    const button = host.appendChild(document.createElement('button'));
    button.textContent = 'Approved';
    button.type = 'button';
    const update = view => {
      capture(view);
      button.setAttribute('aria-pressed', String(view.attrs.approved));
      button.disabled = !view.editable;
      button.onclick = () => toggle(view);
    };
    update(initial);
    return { update, destroy() { button.onclick = null; } };
  };
  new DomternalEditor(host, { extensions: [defineBlock({ ...initial, view })], content, onCreate: ready });
} else {
  throw new Error('Choose a supported integration');
}
