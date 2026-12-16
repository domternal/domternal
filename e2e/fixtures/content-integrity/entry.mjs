import { CharacterCount, Editor, Extension, Selection, StarterKit, generateText } from '@domternal/core';
import { Mention } from '@domternal/extension-mention';
import * as Y from 'yjs';
import { redo, undo, ySyncPlugin, yUndoPlugin, yUndoPluginKey } from 'y-prosemirror';

const scenario = new URLSearchParams(location.search).get('scenario');

function peer(id) {
  const doc = new Y.Doc();
  const fragment = doc.getXmlFragment('default');
  const sync = Extension.create({
    name: 'sync',
    addProseMirrorPlugins: () => [ySyncPlugin(fragment), yUndoPlugin()],
    addKeyboardShortcuts() {
      return {
        'Mod-z': () => undo(this.editor.state),
        'Mod-Shift-z': () => redo(this.editor.state),
      };
    },
  });
  const editor = new Editor({
    element: document.getElementById(id),
    extensions: [StarterKit.configure({ history: false }), CharacterCount.configure({ limit: 5 }), sync],
  });
  const history = yUndoPluginKey.getState(editor.state).undoManager;
  return { editor, doc, fragment, history };
}

function send(from, to) {
  Y.applyUpdate(to.doc, Y.encodeStateAsUpdate(from.doc, Y.encodeStateVector(to.doc)), 'remote');
}

if (scenario === 'peers') {
  const first = peer('first');
  const second = peer('second');
  first.editor.setContent('<p>abc</p>');
  send(first, second);
  first.history.clear();
  second.history.clear();
  // There is no provider. Each editor receives its peer's edits only on exchange.
  window.__contentIntegrity = {
    editor: first.editor,
    other: second.editor,
    exchange() {
      send(first, second);
      send(second, first);
      // Separate offline typing from the next deletion regardless of test speed.
      first.history.stopCapturing();
      second.history.stopCapturing();
    },
    peers: () => [first, second].map(({ editor, fragment }) => ({
      text: editor.getText(),
      shared: fragment.toString(),
      over: editor.storage.characterCount.isLimitExceeded(),
    })),
  };
} else {
  const extensions = [StarterKit];
  let content = '<p>Keep this draft</p>';
  if (scenario === 'selection') {
    extensions.push(Selection);
  } else if (scenario === 'words' || scenario === 'limit') {
    extensions.push(CharacterCount.configure({ wordLimit: scenario === 'limit' ? 1 : 3 }));
    content = '<p>one</p>';
  } else if (scenario === 'mention') {
    extensions.push(Mention);
    content = '<p><span data-type="mention" data-id="bob" data-label="Bob">@Bob</span>team</p>';
  }
  const editor = new Editor({ element: document.getElementById('first'), extensions, content });
  let updates = 0;
  editor.on('update', () => { updates++; });
  window.__contentIntegrity = {
    editor,
    updates: () => updates,
    counts: () => ({
      text: editor.getText(),
      custom: editor.getText({ blockSeparator: ' | ' }),
      generated: generateText(editor.getJSON(), [StarterKit]),
      words: editor.storage.characterCount.words(),
    }),
  };
}
