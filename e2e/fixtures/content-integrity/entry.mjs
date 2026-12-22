import { CharacterCount, Document, Editor, Extension, Selection, StarterKit, generateText, migrateDocument } from '@domternal/core';
import { Emoji, createEmojiSuggestionRenderer } from '@domternal/extension-emoji';
import { Mention, createMentionSuggestionRenderer } from '@domternal/extension-mention';
import { BlockHandle, blockHandlePluginKey, SlashCommand } from '@domternal/extension-block-controls';
import { Plugin, PluginKey } from '@domternal/pm/state';
import * as Y from 'yjs';
import { redo, undo, ySyncPlugin, yUndoPlugin, yUndoPluginKey } from 'y-prosemirror';

const scenario = new URLSearchParams(location.search).get('scenario');
window.__migrateDocument = migrateDocument;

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

function runLifecycle(action) {
  const element = document.getElementById('first');
  let instance;
  let mounted;
  let error = null;
  let destroyCalls = 0;
  let cleanups = 0;
  const earlyStop = Extension.create({
    name: 'earlyStop',
    priority: 1000,
    onBeforeCreate() { if (action === 'stopEarly') this.editor.destroy(); },
  });
  const observer = Extension.create({
    name: 'observeCleanup',
    onBeforeCreate() { if (action === 'stopEarly') mounted = true; },
    onDestroy() { cleanups++; },
  });
  try {
    instance = new Editor({
      element,
      extensions: [StarterKit, earlyStop, observer],
      preset: 'notion',
      onMount({ editor }) {
        instance = editor;
        if (action === 'failMount') throw new Error('Mount failed');
        if (action === 'edit') mounted = editor.commands.insertText('Mounted');
      },
      onCreate() {
        if (action === 'failCreate') throw new Error('Create failed');
      },
      onDestroy() {
        destroyCalls++;
        if (action === 'reenter' && destroyCalls === 1) instance.destroy();
        if (action === 'failDestroy') throw new Error('Destroy failed');
      },
    });
    if (action === 'reenter' || action === 'failDestroy') instance.destroy();
    if (action === 'edit') instance.commands.focus('end');
  } catch (cause) {
    error = cause.message;
  }
  return {
    error,
    mounted,
    destroyCalls,
    cleanups,
    destroyed: instance?.isDestroyed,
    viewDestroyed: instance?.view?.isDestroyed,
    preset: element.classList.contains('dm-notion-mode'),
  };
}

if (scenario === 'lifecycle') {
  window.__runLifecycle = runLifecycle;
} else if (scenario === 'peers') {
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
  let rejectLookup;
  let content = '<p>Keep this draft</p>';
  if (scenario === 'revision') {
    const root = Document.extend({
      addAttributes: () => ({ meta: { default: null, rendered: false } }),
    });
    extensions.splice(0, 1, StarterKit.configure({ document: false }), root);
  } else if (scenario === 'grapheme-limit') {
    extensions.push(CharacterCount.configure({ mode: 'grapheme', limit: 4 }));
    content = '<p>👩🏽‍💻🇭🇷<strong>e</strong>\u0301</p>';
  } else if (scenario === 'large') {
    extensions.push(CharacterCount.configure({ mode: 'grapheme', limit: 100000 }));
    content = '<p>Editor 👩‍💻</p>'.repeat(1000);
  } else if (scenario === 'drag') {
    extensions.push(BlockHandle);
    content = '<p>First</p><p>Second</p>';
  } else if (scenario === 'veto') {
    content = '<ul data-type="taskList"><li data-type="taskItem"><p>Review</p></li></ul>';
  } else if (scenario === 'large-counts') {
    extensions.push(CharacterCount.configure({ wordLimit: 10001, limit: 50004 }));
    content = '<p>co<strong>de</strong> x</p>' + '<p>Test word</p>'.repeat(4999);
  } else if (scenario === 'bulk') {
    content = '<p>Line</p>'.repeat(10000);
  } else if (scenario === 'suggestions' || scenario === 'async') {
    extensions.push(SlashCommand);
    extensions.push(Mention.configure({
      suggestion: {
        char: '@', name: 'user',
        items: ({ query }) => {
          if (scenario === 'async' && query === 'an') {
            return new Promise((_, reject) => { rejectLookup = reject; });
          }
          return [{ id: 'alice', label: 'Alice' }, { id: 'ada', label: 'Ada' }];
        },
        render: createMentionSuggestionRenderer(),
      },
    }));
    extensions.push(Emoji.configure({ suggestion: { render: createEmojiSuggestionRenderer() } }));
    content = '<p></p>';
  } else if (scenario === 'editing' || scenario === 'graphemes') {
    extensions.push(Selection);
    content = scenario === 'editing' ? '<p>abcDEFghi</p>' : '<p>A<strong>c</strong>\u030c🇭🇷👩🏽‍💻B</p>';
  } else if (scenario === 'over-limit' || scenario === 'over-words' || scenario === 'over-size') {
    const limits = {
      'over-limit': { limit: 3 },
      'over-words': { wordLimit: 1 },
      'over-size': { mode: 'nodeSize', limit: 7 },
    };
    extensions.push(CharacterCount.configure(limits[scenario]));
    content = '<p>abc def</p>';
  } else if (scenario === 'selection') {
    extensions.push(Selection);
  } else if (scenario === 'words' || scenario === 'limit') {
    extensions.push(CharacterCount.configure({ wordLimit: scenario === 'limit' ? 1 : 3 }));
    content = '<p>one</p>';
  } else if (scenario === 'mention') {
    extensions.push(Mention);
    content = '<p><span data-type="mention" data-id="bob" data-label="Bob">@Bob</span>team</p>';
  }
  const editor = new Editor({ element: document.getElementById('first'), extensions, content });
  if (scenario === 'veto') {
    editor.registerPlugin(new Plugin({
      filterTransaction: tr => !tr.docChanged && tr.getMeta('domternal:editable') === undefined,
    }));
  }
  let updates = 0;
  editor.on('update', () => { updates++; });
  window.__contentIntegrity = {
    editor,
    rejectLookup: () => rejectLookup(new Error('Offline')),
    rebuildPlugins() {
      const key = new PluginKey('independent');
      editor.registerPlugin(new Plugin({ key }));
      editor.unregisterPlugin(key);
    },
    startDrag() {
      editor.view.dispatch(editor.state.tr.setMeta(blockHandlePluginKey, { hoveredPos: 0 }));
      document.querySelector('.dm-block-handle-drag').dispatchEvent(
        new Event('dragstart', { bubbles: true, cancelable: true }),
      );
    },
    updates: () => updates,
    counts: () => ({
      text: editor.getText(),
      custom: editor.getText({ blockSeparator: ' | ' }),
      generated: generateText(editor.getJSON(), [StarterKit]),
      words: editor.storage.characterCount.words(),
    }),
  };
}
