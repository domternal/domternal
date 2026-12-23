import { CharacterCount, Editor, StarterKit } from '../../packages/core/dist/index.js';

const byId = id => document.getElementById(id);
const viewport = window.visualViewport;
const status = byId('status');
const editor = new Editor({
  element: byId('editor'),
  content: '<p>Hello</p>',
  extensions: [StarterKit, CharacterCount],
});

function refresh() {
  byId('count').textContent = String(editor.storage.characterCount.words());
  byId('undo').disabled = !editor.can().undo();
  byId('redo').disabled = !editor.can().redo();
  byId('bold').setAttribute('aria-pressed', String(editor.isActive('bold')));
}

function resize() {
  const height = Math.round(viewport?.height ?? innerHeight);
  document.documentElement.style.setProperty('--available', height + 'px');
  byId('size').textContent = Math.round(viewport?.width ?? innerWidth) + ' × ' + height;
}

for (const [id, command] of [['undo', 'undo'], ['redo', 'redo'], ['bold', 'toggleBold']]) {
  const button = byId(id);
  button.onmousedown = event => event.preventDefault();
  button.onclick = () => {
    editor.commands[command]();
    editor.view.focus();
    refresh();
  };
}
const surface = editor.view.dom;
surface.setAttribute('aria-label', 'Test document');
surface.addEventListener('compositionstart', () => { status.textContent = 'Composing'; });
surface.addEventListener('compositionend', () => { status.textContent = 'Committed'; });
surface.addEventListener('focus', () => { status.textContent = 'Editing'; });
surface.addEventListener('blur', () => { status.textContent = 'Ready'; });
surface.addEventListener('pointerdown', event => { byId('input').textContent = event.pointerType; });
editor.on('transaction', refresh);
window.addEventListener('resize', resize);
viewport?.addEventListener('resize', resize);
window.addEventListener('pagehide', event => {
  if (event.persisted) return;
  window.removeEventListener('resize', resize);
  viewport?.removeEventListener('resize', resize);
  editor.destroy();
});
resize();
refresh();
status.textContent = 'Ready';
