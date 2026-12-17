import { expect, test, type Page } from '@playwright/test';
import type { Editor } from '@domternal/core';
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
