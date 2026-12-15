const framework = new URLSearchParams(location.search).get('framework');
const saved = document.querySelector('#saved');
const capture = editor => {
  document.querySelector('#append').onclick = () => editor.commands.focus('end');
};
const saveTo = id => ({ editor }) => { saved.textContent = `${id}: ${editor.getText()}`; };

if (framework === 'react') {
  const { createElement: h, useState } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { Domternal } = await import('@domternal/react');
  function App() {
    const [id, open] = useState('First');
    return h('section', null,
      h('button', { onClick: () => open('Second') }, 'Open second'),
      h(Domternal, { deps: [id], content: `<p>${id}</p>`, onCreate: capture, onUpdate: saveTo(id) },
        h(Domternal.Content)),
    );
  }
  createRoot(document.querySelector('switch-app')).render(h(App));
} else if (framework === 'vue') {
  const { createApp, h, ref } = await import('vue');
  const { DomternalEditor } = await import('@domternal/vue');
  createApp({
    setup() {
      const id = ref('First');
      const model = ref('<p>First</p>');
      const open = () => { id.value = 'Second'; model.value = '<p>Second</p>'; };
      return () => h('section', [
        h('button', { onClick: open }, 'Open second'),
        h(DomternalEditor, {
          modelValue: model.value, onCreate: capture, onUpdate: saveTo(id.value),
          'onUpdate:modelValue': value => { model.value = value; },
        }),
      ]);
    },
  }).mount('switch-app');
} else if (framework === 'angular') {
  await import('@angular/compiler');
  const { Component, provideZonelessChangeDetection, signal } = await import('@angular/core');
  const { bootstrapApplication } = await import('@angular/platform-browser');
  const { FormControl, ReactiveFormsModule } = await import('@angular/forms');
  const { DomternalEditorComponent } = await import('@domternal/angular');
  class App {
    format = signal('html');
    control = new FormControl('<p>First</p>', { nonNullable: true });
    created = capture;
    constructor() {
      this.control.valueChanges.subscribe(value => {
        saved.textContent = typeof value === 'string' ? value : JSON.stringify(value);
      });
    }
    toggle() {
      this.format.update(current => current === 'html' ? 'json' : 'html');
    }
  }
  Component({
    selector: 'switch-app', standalone: true,
    imports: [ReactiveFormsModule, DomternalEditorComponent],
    template: `<button (click)="toggle()">Format {{format()}}</button>
      <domternal-editor [formControl]="control" [outputFormat]="format()" (editorCreated)="created($event)" />`,
  })(App);
  await bootstrapApplication(App, { providers: [provideZonelessChangeDetection()] });
} else {
  throw new Error(`Unexpected framework: ${framework}`);
}
