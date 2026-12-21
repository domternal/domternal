import { BulletList, CharacterCount, Document, Editor, Heading, History, ListItem, Paragraph, Text } from '@domternal/core';
import { BlockContextMenu, SlashCommand, SmartPaste } from '@domternal/extension-block-controls';
import { Table, TableCell, TableHeader, TableRow } from '@domternal/extension-table';
import { Image } from '@domternal/extension-image';
import { CellSelection, columnResizingPluginKey } from '@domternal/pm/tables';
import { GapCursor } from '@domternal/pm/gapcursor';
import { NodeSelection, Plugin, TextSelection } from '@domternal/pm/state';

const options = new URLSearchParams(location.search);
if (options.has('theme')) await import('@domternal/theme/css');
const uploads = { started: 0, errors: 0 };
let complete;
const pixel = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
const editor = new Editor({
  element: document.getElementById('editor'),
  extensions: [
    Document, Paragraph, Text, History, Heading, BulletList, ListItem,
    SmartPaste, BlockContextMenu, SlashCommand,
    Table.configure({ resizeBehavior: options.get('resize') ?? 'neighbor', constrainToContainer: false }),
    TableRow, TableHeader, TableCell,
    ...(options.has('limit') ? [CharacterCount.configure({ mode: 'nodeSize', limit: 9 })] : []),
    Image.configure({
      allowBase64: true,
      uploadHandler() {
        uploads.started++;
        return new Promise(resolve => { complete = () => resolve(pixel); });
      },
      onUploadError() { uploads.errors++; },
    }),
  ],
  content: '<p>Hello</p>',
});

const rejectEdits = () => editor.registerPlugin(new Plugin({ filterTransaction: tr => !tr.docChanged }));
if (options.has('reject')) rejectEdits();

window.interactionSafety = {
  editor,
  uploads,
  rejectEdits,
  isResizing() { return Boolean(columnResizingPluginKey.getState(editor.state)?.dragging); },
  selectFirstCell() {
    editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, 2)));
  },
  insertImage() {
    editor.emit('insertImage', { anchorElement: editor.view.dom });
  },
  setImage(alt) {
    editor.setContent(`<img src="${pixel}" width="100" alt="${alt}"><p>Text</p>`, false);
  },
  editAlt() {
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 0)));
    editor.emit('editImage', {});
  },
  selectText(text) {
    let from = -1;
    editor.state.doc.descendants((node, pos) => {
      if (from < 0 && node.isText && node.text.includes(text)) from = pos + node.text.indexOf(text);
    });
    if (from < 0) throw new Error('Text selection not found');
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, from + text.length)));
  },
  pasteImage(atStart) {
    if (atStart) editor.view.dispatch(editor.state.tr.setSelection(new GapCursor(editor.state.doc.resolve(0))));
    const data = new DataTransfer();
    data.items.add(new File(['image'], 'image.png', { type: 'image/png' }));
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    editor.view.dom.dispatchEvent(event);
  },
  finishUpload() { complete(); },
};
