import '@domternal/theme';
import { Editor, StarterKit, Extension } from '@domternal/core';
import { mountVirtualPreview, mountEditorInspector } from '@domternal/core/tools';
import { Plugin } from '@domternal/pm/state';

const audit = Extension.create({
  name: 'dispatchProbe',
  addProseMirrorPlugins() {
    return [new Plugin({
      filterTransaction: tr => !tr.getMeta('veto'),
      appendTransaction: (transactions, _, state) =>
        transactions.some(tr => tr.getMeta('append')) ? state.tr.insertText('!') : null,
    })];
  },
});
const editor = new Editor({
  element: document.querySelector('#editor'), extensions: [StarterKit, audit],
  content: '<p>Private text</p><p>Second paragraph</p>',
});
document.querySelector('.dm-toolbar-button').onclick = () => editor.commands.toggleBold();
const inspector = mountEditorInspector(editor, document.querySelector('#inspector'), {
  label: 'Editor inspector', pause: 'Pause', clear: 'Clear history', history: 'Transactions · latest first',
});
let preview;
const snapshot = document.querySelector('#snapshot');
const open = (count = 8000, full = false) => {
  const doc = editor.state.schema.nodeFromJSON({
    type: 'doc', content: Array.from({ length: count }, (_, i) => i === 1 ? {
      type: 'taskList', content: [true, false].map(checked => ({
        type: 'taskItem', attrs: { checked }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Task' }] }],
      })),
    } : ({
      type: i % 45 ? 'paragraph' : 'heading',
      attrs: i % 45 ? undefined : { level: 2 },
      content: [{ type: 'text', text: 'Row ' + i + ' ' + 'Project plan and deliverables. '.repeat(1 + i % 8) }],
    })),
  });
  preview?.destroy();
  const start = performance.now();
  preview = mountVirtualPreview(snapshot, doc, { label: 'Snapshot', showAllLabel: 'Show full document' });
  if (full) preview.showAll();
  const height = snapshot.querySelector('.dm-virtual-preview').scrollHeight;
  return { height, duration: performance.now() - start };
};
window.tools = {
  open,
  jump: i => preview.scrollToBlock(i),
  close: () => preview.destroy(),
  dispatch: meta => editor.view.dispatch(editor.state.tr.insertText('x').setMeta(meta, true)),
  dispose: () => inspector.destroy(),
  destroy: () => editor.destroy(),
};
