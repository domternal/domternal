const params = new URLSearchParams(location.search);
const framework = params.get('framework');
const saved = document.querySelector('#saved');
const capture = editor => {
  document.querySelector('#append').onclick = () => editor.commands.focus('end');
  if (params.has('measure')) {
    const read = editor.getHTML.bind(editor);
    let reads = 0;
    editor.getHTML = () => { reads++; return read(); };
    document.querySelector('#append').onclick = () => {
      editor.commands.focus('end');
      reads = 0;
      editor.commands.insertText('!');
      requestAnimationFrame(() => { saved.dataset.reads = String(reads); });
    };
  }
};
const saveTo = id => ({ editor }) => { saved.textContent = `${id}: ${editor.getText()}`; };

if (params.has('transition')) {
  const { createElement: h, lazy, startTransition, Suspense, useState } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { DomternalEditor } = await import('@domternal/react');
  const ready = document.body.appendChild(document.createElement('button'));
  ready.textContent = 'Finish loading';
  ready.disabled = true;
  const WaitForDocument = lazy(() => new Promise(resolve => {
    ready.onclick = () => resolve({ default: () => h('output', { id: 'active' }, 'Second') });
    ready.disabled = false;
  }));
  function App() {
    const [id, open] = useState('First');
    return h(Suspense, { fallback: 'Loading' },
      h('button', { onClick: () => startTransition(() => open('Second')) }, 'Open second'),
      h(DomternalEditor, {
        value: `<p>${id}</p>`, onCreate: capture,
        onChange: html => { saved.textContent = `${id}: ${html}`; },
      }),
      id === 'Second' ? h(WaitForDocument) : h('output', { id: 'active' }, id),
    );
  }
  createRoot(document.querySelector('switch-app')).render(h(App));
} else if (params.has('cleanup')) {
  const { DomternalEditor } = await import('@domternal/vanilla');
  const host = document.querySelector('switch-app');
  const fail = () => { throw new Error('Host failed'); };
  for (const hook of ['onCreate', 'onDestroy']) {
    try {
      const wrapper = new DomternalEditor(host, { [hook]: fail });
      wrapper.destroy();
    } catch (error) {
      saved.textContent += `${hook}: ${error.message}, ${host.childElementCount} views. `;
    }
  }
  new DomternalEditor(host, { content: '<p>Recovered</p>', onCreate: capture });
} else if (params.has('recovery')) {
  const { Bold, CharacterCount } = await import('@domternal/core');
  const limited = [CharacterCount.configure({ limit: 5 })];
  const withBold = [...limited, Bold];
  const marked = { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'D', marks: [{ type: 'bold' }] }] },
  ] };
  const initial = { extensions: limited, content: '<p>A</p>' };
  const error = document.body.appendChild(document.createElement('output'));
  error.id = 'errors';
  const report = () => { error.textContent += '!'; };
  const save = value => { saved.textContent = value; };
  const controls = open => {
    for (const [label, content, extensions] of [
      ['Over limit', '<p>Too long</p>', limited],
      ['Recover', '<p>B</p>', limited],
      ['Load bold', '<p><strong>C</strong></p>', withBold],
      ['Missing mark', marked, limited],
      ['Restore mark', marked, withBold],
      ['Reject bold', '<p>Too long</p>', withBold],
      ['Remove bold', '<p><strong>C</strong></p>', limited],
    ]) {
      const button = document.body.appendChild(document.createElement('button'));
      button.textContent = label;
      button.onclick = () => open({ extensions, content });
    }
  };
  if (framework === 'react') {
    const { createElement: h, useEffect, useState } = await import('react');
    const { createRoot } = await import('react-dom/client');
    const { DomternalEditor } = await import('@domternal/react');
    function App() {
      const [input, open] = useState(initial);
      useEffect(() => { controls(open); }, []);
      return h(DomternalEditor, {
        extensions: input.extensions, value: input.content, onChange: save, onContentError: report,
        onCreate: capture,
      });
    }
    createRoot(document.querySelector('switch-app')).render(h(App));
  } else if (framework === 'vue') {
    const { createApp, h, shallowRef } = await import('vue');
    const { DomternalEditor } = await import('@domternal/vue');
    const input = shallowRef(initial);
    controls(value => { input.value = value; });
    createApp({
      setup: () => () => h(DomternalEditor, {
        extensions: input.value.extensions, modelValue: input.value.content, onCreate: capture,
        onContentError: report, 'onUpdate:modelValue': save,
      }),
    }).mount('switch-app');
  } else if (framework === 'angular') {
    await import('@angular/compiler');
    const { Component, signal, provideZonelessChangeDetection } = await import('@angular/core');
    const { bootstrapApplication } = await import('@angular/platform-browser');
    const { DomternalEditorComponent } = await import('@domternal/angular');
    class App {
      input = signal(initial);
      created = capture;
      rejected = report;
      changed = ({ editor }) => save(editor.getHTML());
      constructor() { controls(value => this.input.set(value)); }
    }
    Component({
      selector: 'switch-app', standalone: true, imports: [DomternalEditorComponent],
      template: `<domternal-editor [extensions]="input().extensions" [content]="input().content"
        (editorCreated)="created($event)" (contentError)="rejected()" (contentUpdated)="changed($event)" />`,
    })(App);
    await bootstrapApplication(App, { providers: [provideZonelessChangeDetection()] });
  } else {
    const { DomternalEditor } = await import('@domternal/vanilla');
    const wrapper = new DomternalEditor(document.querySelector('switch-app'), {
      ...initial, onCreate: capture, onContentError: report, onUpdate: ({ editor }) => save(editor.getHTML()),
    });
    controls(({ content }) => { error.dataset.accepted = String(wrapper.setContent(content)); });
  }
} else if (framework === 'react') {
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
  const { Bold } = await import('@domternal/core');
  const { Component, provideZonelessChangeDetection, signal } = await import('@angular/core');
  const { bootstrapApplication } = await import('@angular/platform-browser');
  const { FormControl, ReactiveFormsModule } = await import('@angular/forms');
  const { DomternalEditorComponent } = await import('@domternal/angular');
  class App {
    extensions = signal([]);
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
    openBold() {
      this.extensions.set([Bold]);
      this.control.setValue('<p><strong>Second</strong></p>');
    }
  }
  Component({
    selector: 'switch-app', standalone: true,
    imports: [ReactiveFormsModule, DomternalEditorComponent],
    template: `<button (click)="toggle()">Format {{format()}}</button>
      <button (mousedown)="$event.preventDefault()" (click)="openBold()">Open bold</button>
      <domternal-editor #editor [extensions]="extensions()" [formControl]="control"
        [outputFormat]="format()" (editorCreated)="created($event)" />
      <output id="focused">{{editor.isFocused()}}</output>`,
  })(App);
  await bootstrapApplication(App, { providers: [provideZonelessChangeDetection()] });
} else {
  throw new Error(`Unexpected framework: ${framework}`);
}
