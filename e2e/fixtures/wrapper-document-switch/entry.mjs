const params = new URLSearchParams(location.search);
const framework = params.get('framework');
const saved = document.querySelector('#saved');
const large = params.get('large');
const keyed = params.has('keyed');
const initialContent = '<p>First</p>'.repeat(large ? 1000 : 1);
const capture = editor => {
  document.querySelector('#append').onclick = () => editor.commands.focus('end');
  if (params.has('measure') || large) {
    const read = editor.getHTML.bind(editor);
    const readJSON = editor.getJSON.bind(editor);
    let reads = 0;
    let jsonReads = 0;
    editor.getHTML = () => { reads++; return read(); };
    editor.getJSON = () => { jsonReads++; return readJSON(); };
    document.querySelector('#append').onclick = () => {
      editor.commands.focus('end');
      reads = jsonReads = 0;
      editor.commands.insertText('!');
      requestAnimationFrame(() => {
        saved.dataset.reads = String(reads);
        saved.dataset.jsonReads = String(jsonReads);
      });
    };
  }
};
const saveTo = id => ({ editor }) => { saved.textContent = `${id}: ${editor.getText()}`; };
const saveOutput = value => { saved.textContent = typeof value === 'string' ? value : JSON.stringify(value); };

if (params.has('owners')) {
  const { Bold, Document, Editor, Node, Paragraph, Text } = await import('@domternal/core');
  const widget = renderer => Node.create({
    name: 'widget', group: 'block', atom: true,
    renderHTML: () => ['section'],
    parseHTML: () => [{ tag: 'section' }],
    addNodeView: () => renderer,
  });
  const host = document.querySelector('switch-app');
  const content = '<section></section><p>Draft</p>';
  if (framework === 'react') {
    const { createElement: h } = await import('react');
    const { ReactNodeViewRenderer } = await import('@domternal/react');
    const renderer = ReactNodeViewRenderer(({ deleteNode }) => h('button', { onClick: deleteNode }, 'Delete'),
      { contentDOMElement: null });
    const extensions = [Document, Paragraph, Text, widget(renderer)];
    const create = () => new Editor({ element: host.appendChild(document.createElement('div')), extensions });
    const first = create();
    const second = create();
    // Both editors must already exist when the first node view is mounted.
    first.setContent(content);
    second.setContent(content);
    document.querySelector('#append').textContent = 'Destroy editors';
    document.querySelector('#append').onclick = () => { first.destroy(); second.destroy(); };
  } else {
    const { createApp, h, inject, provide, ref } = await import('vue');
    const { DomternalEditor, VueNodeViewRenderer, useCurrentEditor } = await import('@domternal/vue');
    const Widget = widget(VueNodeViewRenderer({
      inheritAttrs: false,
      setup() {
        const owner = inject('owner');
        const { editor } = useCurrentEditor();
        return () => h('button', { onClick: () => editor.value.setContent('<p>Changed</p>') }, owner);
      },
    }, { contentDOMElement: null }));
    const extended = ref(false);
    const Owner = {
      props: ['name'],
      setup(props) {
        provide('owner', props.name);
        return () => h(DomternalEditor, { content, extensions: extended.value ? [Widget, Bold] : [Widget] });
      },
    };
    createApp({
      render: () => [
        h('button', { onClick: () => { extended.value = true; } }, extended.value ? 'Rebuilt' : 'Rebuild'),
        h(Owner, { name: 'One' }), h(Owner, { name: 'Two' }),
      ],
    }).mount(host);
  }
} else if (params.has('suspend')) {
  const { createElement: h, lazy, Suspense, useState } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { DomternalEditor } = await import('@domternal/react');
  const { Link, LinkPopover } = await import('@domternal/core');
  const Gate = lazy(() => new Promise(() => { /* Keep this render suspended. */ }));
  function App() {
    const [stage, setStage] = useState(0);
    return h('section', null,
      h('button', { onClick: () => setStage(stage + 1) }, stage === 0 ? 'Replace' : 'Close'),
      stage < 2 && h(Suspense, { key: stage, fallback: 'Loading' },
        h(DomternalEditor, { immediatelyRender: true, extensions: [Link, LinkPopover], content: initialContent },
          stage === 0 ? h(Gate) : null)),
    );
  }
  createRoot(document.querySelector('switch-app')).render(h(App));
} else if (params.has('transition')) {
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
  const { Domternal, DomternalEditor } = await import('@domternal/react');
  function App() {
    const [id, open] = useState('First');
    const [value, setValue] = useState(initialContent);
    if (large) return h(DomternalEditor, { content: initialContent, onCreate: capture, outputFormat: large, onChange: saveOutput });
    if (keyed) return h('section', null,
      h('button', { onClick: () => open('Second') }, 'Open second'),
      h('output', { id: 'active' }, id),
      h(DomternalEditor, { documentKey: id, value, onCreate: capture, onUpdate: saveTo(id), onChange: setValue }),
    );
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
      if (large) return () => h(DomternalEditor, {
        content: initialContent, onCreate: capture, outputFormat: large, 'onUpdate:modelValue': saveOutput,
      });
      const model = ref(initialContent);
      const open = () => { id.value = 'Second'; if (!keyed) model.value = '<p>Second</p>'; };
      return () => h('section', [
        h('button', { onClick: open }, 'Open second'),
        h('output', { id: 'active' }, id.value),
        h(DomternalEditor, {
          documentKey: keyed ? id.value : undefined,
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
    format = signal(large ?? 'html');
    control = new FormControl(initialContent, { nonNullable: true });
    created = capture;
    constructor() {
      this.control.valueChanges.subscribe(saveOutput);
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
