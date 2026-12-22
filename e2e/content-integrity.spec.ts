import { expect, test, type Page } from '@playwright/test';
import type { CharacterCountStorage, Editor } from '@domternal/core';
import type { MentionStorage } from '@domternal/extension-mention';

interface PeerState {
  text: string;
  shared: string;
  over: boolean;
}

declare global {
  interface Window {
    __contentIntegrity: {
      editor: Editor;
      other: Editor;
      exchange(): void;
      rebuildPlugins: () => void;
      rejectLookup(): void;
      startDrag: () => void;
      peers(): PeerState[];
      updates: () => number;
      counts(): { text: string; custom: string; generated: string; words: number };
    };
  }
}

async function open(page: Page, scenario: string): Promise<void> {
  await page.goto(`http://127.0.0.1:5793/content-integrity/?scenario=${scenario}`);
  await page.waitForFunction(() => !!window.__contentIntegrity);
  await expect(page.locator('#first .ProseMirror')).toBeVisible();
}

async function focus(page: Page, position: 'start' | 'end' | number, other = false): Promise<void> {
  await page.evaluate(({ position, other }) => {
    const fixture = window.__contentIntegrity;
    (other ? fixture.other : fixture.editor).commands.focus(position);
  }, { position, other });
  await expect(page.locator(other ? '#second .ProseMirror' : '#first .ProseMirror')).toBeFocused();
}

test('offline peers retain concurrent edits over a limit through a partial deletion, undo and redo', async ({ page }) => {
  await open(page, 'peers');
  const peers = (): Promise<PeerState[]> => page.evaluate(() => window.__contentIntegrity.peers());
  const exchange = (): Promise<void> => page.evaluate(() => { window.__contentIntegrity.exchange(); });
  const expectBoth = async (text: string): Promise<void> => {
    const expected = { text, shared: expect.stringContaining(text), over: true };
    await expect.poll(peers).toEqual([expected, expected]);
    await expect(page.locator('.ProseMirror')).toHaveText([text, text]);
  };
  await focus(page, 'end');
  await page.keyboard.type('12');
  await focus(page, 'end', true);
  await page.keyboard.type('34');
  await expect.poll(peers).toMatchObject([{ text: 'abc12', over: false }, { text: 'abc34', over: false }]);
  await exchange();
  const merged = (await peers())[0]?.text ?? '';
  expect(merged).toMatch(/^abc(?:1234|3412)$/);
  await expectBoth(merged);

  await focus(page, 'end');
  await page.keyboard.type('x');
  await expectBoth(merged);
  await focus(page, 2);
  await page.keyboard.press('Backspace');
  await expect.poll(peers).toMatchObject([{ text: merged.slice(1) }, { text: merged }]);
  await exchange();
  await expectBoth(merged.slice(1));
  await page.keyboard.press('ControlOrMeta+z');
  await exchange();
  await expectBoth(merged);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await exchange();
  await expectBoth(merged.slice(1));
});

test('typed line and paragraph breaks preserve plain text and separate words', async ({ page }) => {
  await open(page, 'words');
  await focus(page, 'end');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('two');
  await page.keyboard.press('Enter');
  await page.keyboard.type('three');
  await expect(page.locator('.ProseMirror p')).toHaveCount(2);
  await expect(page.locator('.ProseMirror p').first().locator('br')).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => window.__contentIntegrity.counts())).toEqual({
    text: 'one\ntwo\n\nthree', custom: 'one\ntwo | three', generated: 'one\ntwo\n\nthree', words: 3,
  });
});

for (const key of ['Enter', 'Shift+Enter']) {
  test(`word limits reject a replacement and a second word after ${key}`, async ({ page }) => {
    await open(page, 'limit');
    await focus(page, 'end');
    expect(await page.evaluate(() => {
      const { editor, updates } = window.__contentIntegrity;
      const before = editor.state;
      const accepted = editor.setContent('<p>exceeds limit</p>');
      return { accepted, unchanged: before === editor.state, updates: updates() };
    })).toEqual({ accepted: false, unchanged: true, updates: 0 });

    await page.keyboard.press(key);
    const expected = key === 'Enter' ? 'one\n\n' : 'one\n';
    const text = (): Promise<string> => page.evaluate(() => window.__contentIntegrity.counts().text);
    await expect.poll(text).toBe(expected);
    await page.keyboard.type('x');
    await expect(page.locator('.ProseMirror')).toHaveText('one');
    expect(await text()).toBe(expected);
  });
}

test('invalid document roots, nested blocks and empty insertions leave the selected text intact', async ({ page }) => {
  await open(page, 'commands');
  await focus(page, 'start');
  // A native selection can move ahead of the editor's selectionchange handler.
  const selectedText = (): Promise<{ dom: string | undefined; model: string }> => page.evaluate(() => {
    const { doc, selection } = window.__contentIntegrity.editor.state;
    return { dom: window.getSelection()?.toString(), model: doc.textBetween(selection.from, selection.to) };
  });
  for (const prefix of ['K', 'Ke', 'Kee', 'Keep']) {
    await page.keyboard.press('Shift+ArrowRight');
    await expect.poll(selectedText).toEqual({ dom: prefix, model: prefix });
  }
  expect(await page.evaluate(() => {
    const { editor, updates } = window.__contentIntegrity;
    const before = editor.state;
    const text = { type: 'text', text: 'Misplaced' };
    const nested = { type: 'paragraph', content: [{ type: 'paragraph', content: [text] }] };
    return {
      root: editor.setContent(text),
      nested: editor.setContent({ type: 'doc', content: [nested] }),
      block: editor.commands.insertContent(nested),
      empty: editor.commands.insertContent({ type: 'doc', content: [] }),
      unchanged: before === editor.state,
      updates: updates(),
    };
  })).toEqual({ root: false, nested: false, block: false, empty: false, unchanged: true, updates: 0 });
  expect(await selectedText()).toEqual({ dom: 'Keep', model: 'Keep' });
  await page.keyboard.type('Save');
  await expect(page.locator('.ProseMirror')).toHaveText('Save this draft');
});

test('checking a chain uses its pending selection without changing the live editor', async ({ page }) => {
  await open(page, 'commands');
  await focus(page, 3);
  expect(await page.evaluate(() => {
    const { editor, updates } = window.__contentIntegrity;
    const before = editor.state;
    const available = editor.can().chain().selectAll().deleteSelection().run();
    return { available, unchanged: before === editor.state, caret: editor.state.selection.from,
      updates: updates(), undo: editor.can().undo() };
  })).toEqual({ available: true, unchanged: true, caret: 3, updates: 0, undo: false });
  await expect(page.locator('.ProseMirror')).toHaveText('Keep this draft');
  expect(await page.evaluate(() => window.__contentIntegrity.editor.chain().selectAll().deleteSelection().run())).toBe(true);
  await expect(page.locator('.ProseMirror')).toHaveText('');
  expect(await page.evaluate(() => window.__contentIntegrity.updates())).toBe(1);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.locator('.ProseMirror')).toHaveText('Keep this draft');
});

test('a chained insertion and mention deletion undo as one edit at the shifted position', async ({ page }) => {
  await open(page, 'mention');
  await focus(page, 'start');
  const snapshot = (): Promise<{ html: string; ids: string[] }> => page.evaluate(() => {
    const { editor } = window.__contentIntegrity;
    const mentions = editor.storage['mention'] as MentionStorage;
    return { html: editor.getHTML(), ids: mentions.findMentions().map(item => item.id) };
  });
  const original = await snapshot();
  expect(original.ids).toEqual(['bob']);
  expect(await page.evaluate(() => window.__contentIntegrity.editor.chain().insertText('Dear ').deleteMention('bob').run())).toBe(true);
  await expect(page.locator('.ProseMirror')).toHaveText('Dear team');
  expect(await snapshot()).toEqual({ html: '<p>Dear team</p>', ids: [] });
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(snapshot).toEqual(original);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(snapshot).toEqual({ html: '<p>Dear team</p>', ids: [] });
});

test('explicit selection chains preview both collapsed and reversed ranges on the next document', async ({ page }) => {
  await open(page, 'selection');
  await focus(page, 3);
  const results = await page.evaluate(() => {
    const { editor, updates } = window.__contentIntegrity;
    const before = editor.state;
    const collapsed = editor.can().chain().selectAll().setSelection(1).deleteSelection().run();
    const invalid = editor.can().chain().setSelection(99, 1).run();
    const html = '<hr><p>abc</p>';
    const reversed = editor.can().chain().setContent(html).setSelection(4, 2).deleteSelection().run();
    const previous = editor.can().chain().setContent(html).setSelection(2).selectNodeBackward().deleteSelection().run();
    return { collapsed, invalid, reversed, previous, unchanged: before === editor.state, updates: updates() };
  });
  expect(results).toEqual({ collapsed: false, invalid: false, reversed: true, previous: true, unchanged: true, updates: 0 });
  await expect(page.locator('.ProseMirror')).toHaveText('Keep this draft');
  expect(await page.evaluate(() => window.__contentIntegrity.editor.chain()
    .setContent('<hr><p>abc</p>').setSelection(4, 2).deleteSelection().run())).toBe(true);
  await expect(page.locator('.ProseMirror hr')).toHaveCount(1);
  await expect(page.locator('.ProseMirror p')).toHaveText('c');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.locator('.ProseMirror')).toHaveText('Keep this draft');
});

test.describe('integrity: document and interaction boundaries', () => {
  test('keyboard undo and redo never cross a silent document switch', async ({ page }) => {
    await open(page, 'editing');
    await focus(page, 'end');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('First');
    const doc = page.locator('.ProseMirror');
    await expect(doc).toHaveText('First');
    await page.evaluate(() => { window.__contentIntegrity.editor.setContent('<p>Second</p>', false); });
    await focus(page, 'end');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(doc).toHaveText('Second');
    await page.keyboard.type('!');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(doc).toHaveText('Second');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(doc).toHaveText('Second!');
    await page.evaluate(() => { window.__contentIntegrity.editor.clearContent(false); });
    await page.keyboard.press('ControlOrMeta+z');
    await expect(doc).toHaveText('');
  });

  test('root and mark snapshots cannot mutate the editor or its history', async ({ page }) => {
    await open(page, 'revision');
    const result = await page.evaluate(() => {
      const { editor } = window.__contentIntegrity;
      editor.setContent({
        type: 'doc', attrs: { meta: { revision: ['B'] } },
        content: [{ type: 'paragraph', content: [{
          type: 'text', text: 'Next', marks: [{ type: 'link', attrs: { href: '/next' } }],
        }] }],
      });
      const snapshot = editor.getJSON();
      const equal = editor.holdsJSONContent(snapshot);
      (snapshot.attrs!['meta'] as { revision: string[] }).revision[0] = 'external';
      snapshot.content![0]!.content![0]!.marks![0]!.attrs!['href'] = '/external';
      const changed = editor.holdsJSONContent(snapshot);
      editor.commands.undo();
      const original = editor.state.doc.attrs['meta'] as unknown;
      editor.commands.redo();
      editor.state.doc.check();
      return { equal, changed, original, meta: editor.getJSON().attrs!['meta'] };
    });
    expect(result).toEqual({ equal: true, changed: false, original: null, meta: { revision: ['B'] } });
    await expect(page.locator('.ProseMirror a')).toHaveAttribute('href', '/next');
  });

  test('ignored HTML, stale chains and second runs cannot overwrite text', async ({ page }) => {
    await open(page, 'editing');
    expect(await page.evaluate(() => {
      const { editor } = window.__contentIntegrity;
      editor.commands.setSelection(1, 4);
      const ignored = editor.commands.insertContent('<!-- ignored -->');
      const stale = editor.chain().insertText('old');
      const live = editor.chain().insertText('new');
      const applied = live.run();
      return { ignored, applied, twice: live.run(), stale: stale.run() };
    })).toEqual({ ignored: false, applied: true, twice: false, stale: false });
    await expect(page.locator('.ProseMirror')).toHaveText('newDEFghi');
  });

  test('a moved selection and composition Enter cannot redirect a pending link', async ({ page }) => {
    await open(page, 'editing');
    await page.evaluate(() => {
      const { editor } = window.__contentIntegrity;
      editor.commands.setSelection(1, 4);
      editor.emit('linkEdit', {});
      editor.view.dispatch(editor.state.tr.insertText('New ', 1));
      editor.commands.setSelection(8, 11);
    });
    const input = page.locator('.dm-link-popover-input');
    await input.fill('https://example.com');
    await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
    await input.dispatchEvent('keydown', { key: 'Enter', keyCode: 229 });
    await expect(input).toBeVisible();
    await expect(page.locator('.ProseMirror a')).toHaveCount(0);
    await input.press('Enter');
    await expect(page.locator('.ProseMirror a')).toHaveText('abc');
    await page.evaluate(() => {
      const { editor } = window.__contentIntegrity;
      editor.emit('linkEdit', {});
      editor.setEditable(false);
    });
    await expect(input).toBeHidden();
    await expect(page.locator('.dm-link-pending')).toHaveCount(0);
  });

  test('existing tasks follow the editable state without rewriting the document', async ({ page }) => {
    await open(page, 'editing');
    await page.evaluate(() => {
      const { editor } = window.__contentIntegrity;
      editor.setContent('<ul data-type="taskList"><li data-type="taskItem"><p>Review</p></li></ul>', false);
      editor.setEditable(false);
    });
    const checkbox = page.locator('.ProseMirror input[type="checkbox"]');
    await expect(checkbox).toBeDisabled();
    await page.evaluate(() => { window.__contentIntegrity.editor.setEditable(true); });
    await expect(checkbox).toBeEnabled();
    await checkbox.check();
    await expect(page.locator('li[data-type="taskItem"]')).toHaveAttribute('data-checked', 'true');
    expect(await page.evaluate(() => window.__contentIntegrity.updates())).toBe(1);
  });

  for (const [kind, query] of [['emoji', ':smil'], ['mention', '@ali']] as const) {
    test(`IME confirmation and locking never accept the ${kind} suggestion`, async ({ page }) => {
      await open(page, 'suggestions');
      await focus(page, 'end');
      await page.keyboard.type(query);
      const list = page.locator(`.dm-${kind}-suggestion`);
      await expect(list).toBeVisible();
      const editor = page.locator('.ProseMirror');
      await editor.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
      await editor.dispatchEvent('keydown', { key: 'Enter', keyCode: 229 });
      await expect(editor.locator('p')).toHaveCount(1);
      await expect(editor).toHaveText(query);
      await expect(list).toBeVisible();
      await page.evaluate(() => { window.__contentIntegrity.editor.setEditable(false); });
      await expect(list).toBeHidden();
      await expect(editor).toHaveText(query);
    });
  }

  test('user-visible characters count across marks and rejected switches preserve redo', async ({ page }) => {
    await open(page, 'grapheme-limit');
    await focus(page, 'end');
    await page.keyboard.type('xy');
    const doc = page.locator('.ProseMirror');
    await expect(doc).toHaveText('👩🏽‍💻🇭🇷e\u0301x');
    await page.keyboard.press('ControlOrMeta+z');
    expect(await page.evaluate(() => window.__contentIntegrity.editor.setContent('<p>12345</p>', false))).toBe(false);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(doc).toHaveText('👩🏽‍💻🇭🇷e\u0301x');
  });

  test('one edit in a large document only segments the changed block', async ({ page }) => {
    await open(page, 'large');
    const result = await page.evaluate(() => {
      const { editor } = window.__contentIntegrity;
      const counts = editor.storage['characterCount'] as CharacterCountStorage;
      const before = counts.characters();
      const descriptor = Object.getOwnPropertyDescriptor(Intl.Segmenter.prototype, 'segment')!;
      const original = descriptor.value as Intl.Segmenter['segment'];
      let calls = 0;
      try {
        Intl.Segmenter.prototype.segment = function (text: string) {
          calls++;
          return original.call(this, text);
        };
        editor.view.dispatch(editor.state.tr.insertText('x', 1));
        const after = counts.characters();
        counts.remaining();
        counts.percentage();
        return { before, after, calls };
      } finally {
        Object.defineProperty(Intl.Segmenter.prototype, 'segment', descriptor);
      }
    });
    expect(result).toEqual({ before: 8000, after: 8001, calls: 1 });
  });
});

test.describe('audit: input, selection and popup ownership', () => {
  test('mutating supplied JSON never changes stored data and clear restores root defaults', async ({ page }) => {
    await open(page, 'revision');
    const result = await page.evaluate(() => {
      const { editor } = window.__contentIntegrity;
      const meta = { names: ['original'] };
      editor.setContent({ type: 'doc', attrs: { meta }, content: [{ type: 'paragraph' }] }, false);
      meta.names[0] = 'external';
      const original = editor.getJSON().attrs!['meta'] as unknown;
      editor.clearContent();
      const cleared = editor.getJSON().attrs!['meta'] as unknown;
      editor.commands.undo();
      const restored = editor.getJSON().attrs!['meta'] as unknown;
      editor.clearContent(false);
      return { original, cleared, restored, canUndo: editor.can().undo() };
    });
    const meta = { names: ['original'] };
    expect(result).toEqual({ original: meta, cleared: null, restored: meta, canUndo: false });
  });

  test('rejected edits restore the browser checkbox and a filtered lock still takes effect', async ({ page }) => {
    await open(page, 'veto');
    const editor = page.locator('.ProseMirror');
    const box = editor.getByRole('checkbox');
    await box.click();
    await expect(box).not.toBeChecked();
    await page.evaluate(() => { window.__contentIntegrity.editor.setEditable(false); });
    await expect(editor).toHaveAttribute('contenteditable', 'false');
    await expect(box).toBeDisabled();
    await page.evaluate(() => { window.__contentIntegrity.editor.setEditable(true); });
    await expect(box).toBeEnabled();
    await expect(editor).toHaveText('Review');
    expect(await page.evaluate(() => window.__contentIntegrity.updates())).toBe(0);
  });

  test('a draft survives plugin changes but is discarded when its text is replaced', async ({ page }) => {
    await open(page, 'editing');
    await page.evaluate(() => {
      const { editor } = window.__contentIntegrity;
      editor.commands.setSelection(1, 4);
      editor.emit('linkEdit', {});
    });
    const input = page.locator('.dm-link-popover-input');
    await input.fill('example.com');
    await page.evaluate(() => { window.__contentIntegrity.rebuildPlugins(); });
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('example.com');
    await expect(page.locator('.dm-link-pending')).toHaveText('abc');
    await page.evaluate(() => {
      const { editor } = window.__contentIntegrity;
      editor.view.dispatch(editor.state.tr.insertText('New', 1, 4));
    });
    await expect(input).toBeHidden();
    await expect(page.locator('.dm-link-pending')).toHaveCount(0);
    await expect(page.locator('.ProseMirror a')).toHaveCount(0);
  });

  test('pending and rejected mention queries never accept the old result', async ({ page }) => {
    await open(page, 'async');
    await focus(page, 'start');
    await page.keyboard.type('@a');
    const list = page.getByRole('listbox');
    await expect(list).toBeVisible();
    await page.keyboard.type('n');
    await expect(list).toHaveCount(0);
    await page.evaluate(() => { window.__contentIntegrity.rejectLookup(); });
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-type="mention"]')).toHaveCount(0);
    await expect(page.locator('.ProseMirror')).toHaveText('@an');
    await page.keyboard.type('@a');
    await expect(list).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-type="mention"]')).toHaveCount(1);
  });

  for (const [name, query] of [['mention', '@'], ['emoji', ':sm'], ['slash', '/']] as const) {
    test(`the editor announces the active ${name} result and restores focus attributes on Escape`, async ({ page }) => {
      await open(page, 'suggestions');
      await focus(page, 'end');
      await page.keyboard.type(query);
      const editor = page.locator('.ProseMirror');
      const list = page.getByRole(name === 'slash' ? 'menu' : 'listbox');
      const selected = list.locator(name === 'slash' ? '[data-selected]' : '[aria-selected="true"]');
      await expect(selected).toBeVisible();
      await expect(editor).toHaveAttribute('aria-controls', (await list.getAttribute('id'))!);
      const first = await selected.getAttribute('id');
      await expect(editor).toHaveAttribute('aria-activedescendant', first!);
      await page.keyboard.press('ArrowDown');
      await expect(selected).not.toHaveAttribute('id', first!);
      await expect(editor).toHaveAttribute('aria-activedescendant', (await selected.getAttribute('id'))!);
      await expect(editor).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(list).toHaveCount(0);
      await expect(editor).not.toHaveAttribute('aria-activedescendant');
      await expect(editor).not.toHaveAttribute('aria-controls');
    });
  }

  for (const action of ['switch', 'edit', 'lock', 'rebuild', 'destroy']) {
    test(`a queued drag cannot install a stale selection after ${action}`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      await open(page, 'drag');
      const state = await page.evaluate(async operation => {
        const { editor, startDrag, rebuildPlugins } = window.__contentIntegrity;
        const view = editor.view;
        startDrag();
        const started = Boolean(view.dragging);
        if (operation === 'switch') editor.setContent('<p>Next</p>', false);
        if (operation === 'edit') view.dispatch(editor.state.tr.insertText('!', 9));
        if (operation === 'lock') editor.setEditable(false);
        if (operation === 'rebuild') rebuildPlugins();
        if (operation === 'destroy') editor.destroy();
        await new Promise(resolve => setTimeout(resolve, 0));
        return { started, dragging: Boolean(view.dragging), text: view.state.doc.textContent };
      }, action);
      expect(state).toEqual({
        started: true, dragging: false, text: action === 'switch' ? 'Next' : action === 'edit' ? 'FirstS!econd' : 'FirstSecond',
      });
      expect(errors).toEqual([]);
      await expect(page.locator('.dm-block-handle-dragging')).toHaveCount(0);
    });
  }

  test('a local edit and undo keep distant paragraphs intact in a large document', async ({ page }) => {
    await open(page, 'bulk');
    const result = await page.evaluate(() => {
      const { editor, updates } = window.__contentIntegrity;
      const { doc } = editor.state;
      const last = editor.view.dom.lastElementChild;
      editor.view.dispatch(editor.state.tr.insertText('!', 1));
      const local = editor.state.doc.lastChild === doc.lastChild && editor.view.dom.lastElementChild === last;
      const first = editor.state.doc.firstChild?.textContent;
      editor.commands.undo();
      return { count: doc.childCount, local, first, restored: editor.state.doc.eq(doc), updates: updates() };
    });
    expect(result).toEqual({ count: 10000, local: true, first: '!Line', restored: true, updates: 2 });
  });
});
