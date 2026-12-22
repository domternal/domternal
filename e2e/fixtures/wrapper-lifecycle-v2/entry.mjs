import { Link, LinkPopover } from '@domternal/core';

const framework = new URLSearchParams(location.search).get('framework');
const host = document.querySelector('wrapper-fixture');
const byId = id => document.getElementById(id);
const extensions = [Link, LinkPopover];
const content = '<p>Draft</p>';
let first;
let previous;
let created = 0;
let released = 0;
const retired = [];
window.retiredEditors = () => ({
  observed: retired.length,
  alive: retired.filter(ref => ref.deref() !== undefined).length,
});

function showHistory() {
  byId('undo').textContent = String(first.can().undo());
}

function track(editor) {
  // The late-write probe intentionally holds the last instance. Only measure
  // older instances, after that strong reference is replaced.
  if (previous) retired.push(new WeakRef(previous));
  previous = first;
  first = editor;
  byId('retired').textContent = '';
  byId('created').textContent = String(++created);
  editor.on('transaction', showHistory);
  showHistory();
}

function release() {
  byId('released').textContent = String(++released);
}

byId('dispose').onclick = () => {
  first.destroy();
  first.destroy();
  byId('listeners').textContent = String(first.eventNames().length);
};
byId('edit').onclick = () => first.commands.insertText('New ');
byId('probe').onclick = () => {
  // Hold a retired instance just as a late server response might do.
  const released = previous && previous !== first && previous.isDestroyed
    && previous.view.isDestroyed && !previous.view.dom.isConnected
    && previous.eventNames().length === 0;
  byId('retired').textContent = released && !previous.setContent('<p>Late</p>') ? 'released' : 'active';
};

// Rebinding a fresh array with the same extension instances must preserve the
// current editor. A different file key must still clear local history.
if (framework === 'react') {
  const { createElement: h, useState } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { DomternalEditor } = await import('@domternal/react');
  const root = createRoot(host);
  let generation = 0;
  let switchFile;
  function EditorPair() {
    const [file, switchTo] = useState(1);
    const [value, save] = useState(content);
    switchFile = () => switchTo(file + 1);
    return h('section', null,
      h(DomternalEditor, {
        documentKey: file, value, extensions: [...extensions], onChange: save, onCreate: track, onDestroy: release,
      }),
      h(DomternalEditor, { content: '<p>Sibling</p>', extensions }),
    );
  }
  byId('switch').onclick = () => switchFile();
  byId('remount').onclick = () => root.render(h(EditorPair, { key: ++generation }));
  root.render(h(EditorPair));
} else if (framework === 'vue') {
  const { createApp, h, ref } = await import('vue');
  const { DomternalEditor } = await import('@domternal/vue');
  const generation = ref(0);
  const file = ref(1);
  const model = ref(content);
  byId('switch').onclick = () => { file.value++; };
  byId('remount').onclick = () => { generation.value++; model.value = content; };
  createApp({
    render: () => h('section', { key: generation.value }, [
      h(DomternalEditor, {
        documentKey: file.value, modelValue: model.value, extensions: [...extensions],
        'onUpdate:modelValue': value => { model.value = value; }, onCreate: track, onDestroy: release,
      }),
      h(DomternalEditor, { content: '<p>Sibling</p>', extensions }),
    ]),
  }).mount(host);
} else if (framework === 'angular') {
  await import('@angular/compiler');
  const { Component, provideZonelessChangeDetection, signal } = await import('@angular/core');
  const { bootstrapApplication } = await import('@angular/platform-browser');
  const { DomternalEditorComponent } = await import('@domternal/angular');
  class Pair {
    generations = signal([0]);
    file = signal(1);
    draft = signal(content);
    extensions = signal(extensions);
    track = track;
    release = release;
    save({ editor }) {
      this.draft.set(editor.getHTML());
      this.extensions.set([...extensions]);
    }
    constructor() {
      byId('switch').onclick = () => this.file.update(key => key + 1);
      byId('remount').onclick = () => {
        this.draft.set(content);
        this.generations.update(([id]) => [id + 1]);
      };
    }
  }
  Component({
    selector: 'wrapper-fixture', standalone: true, imports: [DomternalEditorComponent],
    template: `@for (id of generations(); track id) {
      <domternal-editor [content]="draft()" [documentKey]="file()" [extensions]="extensions()"
        (editorCreated)="track($event)" (editorDestroyed)="release()" (contentUpdated)="save($event)" />
      <domternal-editor content="<p>Sibling</p>" [extensions]="extensions()" />
    }`,
  })(Pair);
  await bootstrapApplication(Pair, { providers: [provideZonelessChangeDetection()] });
} else if (framework === 'vanilla') {
  const { DomternalEditor } = await import('@domternal/vanilla');
  let active;
  let sibling;
  const mount = () => {
    active?.destroy();
    sibling?.destroy();
    host.replaceChildren();
    active = new DomternalEditor(host.appendChild(document.createElement('div')), {
      content, extensions, onCreate: track, onDestroy: release,
    });
    sibling = new DomternalEditor(host.appendChild(document.createElement('div')), {
      content: '<p>Sibling</p>', extensions,
    });
  };
  byId('switch').onclick = () => active.setContent(active.htmlContent);
  byId('remount').onclick = mount;
  mount();
} else {
  throw new Error('Choose a supported integration');
}
