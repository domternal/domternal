import { expect, test, type Page } from '@playwright/test';

type LifecycleAction = 'edit' | 'stopEarly' | 'failMount' | 'failCreate' | 'reenter' | 'failDestroy';

declare global {
  interface Window {
    __runLifecycle(action: LifecycleAction): {
      error: string | null;
      mounted: boolean | undefined;
      destroyCalls: number;
      cleanups: number;
      destroyed: boolean;
      viewDestroyed: boolean | undefined;
      preset: boolean;
    };
  }
}

const fixture = 'http://127.0.0.1:5793/content-integrity/';
const surface = '#first .ProseMirror';

async function open(page: Page, scenario = 'editing', position: number | 'end' = 'end'): Promise<void> {
  await page.goto(`${fixture}?scenario=${scenario}`);
  await page.waitForFunction(() => !!window.__contentIntegrity);
  await page.evaluate(pos => window.__contentIntegrity.editor.commands.focus(pos), position);
  await expect(page.locator(surface)).toBeFocused();
}

async function selectMiddle(page: Page): Promise<void> {
  await page.evaluate(() => window.__contentIntegrity.editor.commands.setSelection(4, 7));
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('DEF');
}

test('mixed and repeated history chains leave both keyboard history events intact', async ({ page }) => {
  await open(page);
  const editor = page.locator(surface);
  // Edits at opposite ends form separate history events even when typed quickly.
  await page.keyboard.type('!');
  await page.evaluate(() => window.__contentIntegrity.editor.commands.setSelection(1));
  await page.keyboard.type('?');
  await expect(editor).toHaveText('?abcDEFghi!');
  expect(await page.evaluate(() => {
    const { editor } = window.__contentIntegrity;
    const before = editor.state;
    const preview = editor.can().chain().insertText('X').undo().run();
    const repeated = editor.can().chain().undo().undo().run();
    const replace = editor.chain().setContent('<p>new</p>').undo().run();
    const insert = editor.chain().undo().insertText('X').run();
    const twice = editor.chain().undo().undo().run();
    return { preview, repeated, replace, insert, twice, unchanged: before === editor.state };
  })).toEqual({ preview: false, repeated: false, replace: false, insert: false, twice: false, unchanged: true });
  await expect(editor).toHaveText('?abcDEFghi!');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(editor).toHaveText('abcDEFghi!');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(editor).toHaveText('abcDEFghi');
  expect(await page.evaluate(() => {
    const { editor } = window.__contentIntegrity;
    const before = editor.state;
    const preview = editor.can().chain().redo().clearContent().run();
    const repeated = editor.can().chain().redo().redo().run();
    const clear = editor.chain().redo().clearContent().run();
    const insert = editor.chain().insertText('X').redo().run();
    const twice = editor.chain().redo().redo().run();
    return { preview, repeated, clear, insert, twice, unchanged: before === editor.state };
  })).toEqual({ preview: false, repeated: false, clear: false, insert: false, twice: false, unchanged: true });
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(editor).toHaveText('abcDEFghi!');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(editor).toHaveText('?abcDEFghi!');
});

for (const scenario of ['over-limit', 'over-words', 'over-size']) {
  test(`keyboard undo restores the ${scenario} draft and blocked growth preserves redo`, async ({ page }) => {
    await open(page, scenario);
    const editor = page.locator(surface);
    await expect(editor).toHaveText('abc def');
    for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('Backspace');
    await expect(editor).toHaveText('abc');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(editor).toHaveText('abc def');
    await page.evaluate(() => {
      const { editor } = window.__contentIntegrity;
      editor.commands.focus('end');
      editor.commands.insertText(' extra');
    });
    await expect(editor).toHaveText('abc def');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(editor).toHaveText('abc');
  });
}

for (const [kind, content] of Object.entries({
  inline: { type: 'text', text: 'Hi' },
  html: '<strong>Hi</strong>',
  blocks: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] }],
})) {
  test(`typing follows ${kind} insertion over a range and over the whole document`, async ({ page }) => {
    await open(page);
    await selectMiddle(page);
    expect(await page.evaluate(value => window.__contentIntegrity.editor.commands.insertContent(value), content)).toBe(true);
    await page.keyboard.type('!');
    await expect(page.locator(surface)).toHaveText('abcHi!ghi');
    expect(await page.evaluate(value => window.__contentIntegrity.editor.chain()
      .selectAll().insertContent(value).run(), content)).toBe(true);
    await page.keyboard.type('?');
    await expect(page.locator(surface)).toHaveText('Hi?');
  });
}

test('malformed JSON and arrays containing document roots preserve the live selection', async ({ page }) => {
  await open(page);
  await selectMiddle(page);
  expect(await page.evaluate(() => {
    const { editor, updates } = window.__contentIntegrity;
    const before = editor.state;
    const text = { type: 'text', text: 'Lost' };
    const malformed = [{ type: 'paragraph', text: 'Lost' }, { ...text, content: [text] }];
    const set = malformed.map(node => editor.setContent({ type: 'doc', content: [node] }));
    const inputs = [...malformed, [{ type: 'doc', content: [] }], [text, { type: 'doc' }]];
    const preview = inputs.map(value => editor.can().insertContent(value));
    const insert = inputs.map(value => editor.commands.insertContent(value));
    return { set, preview, insert, unchanged: before === editor.state, updates: updates() };
  })).toEqual({
    set: [false, false], preview: [false, false, false, false], insert: [false, false, false, false],
    unchanged: true, updates: 0,
  });
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('DEF');
  await page.keyboard.type('X');
  await expect(page.locator(surface)).toHaveText('abcXghi');
});

for (const range of [false, true]) {
  test(`mark previews match execution at a ${range ? 'range' : 'caret'} without leaking marks`, async ({ page }) => {
    await open(page, 'editing', 4);
    if (range) await selectMiddle(page);
    expect(await page.evaluate(() => {
      const { editor, updates } = window.__contentIntegrity;
      const before = editor.state;
      const toggle = editor.can().chain().toggleCode().toggleBold().run();
      const set = editor.can().chain().setMark('code').setMark('bold').run();
      const allowed = editor.can().chain().setMark('code').unsetMark('code').toggleBold().run();
      const run = editor.chain().toggleCode().toggleBold().run();
      return { toggle, set, allowed, run, unchanged: editor.state === before, updates: updates() };
    })).toEqual({ toggle: false, set: false, allowed: true, run: false, unchanged: true, updates: 0 });
    expect(await page.evaluate(() => window.__contentIntegrity.editor.chain()
      .setMark('code').unsetMark('code').toggleBold().run())).toBe(true);
    if (!range) await page.keyboard.type('X');
    await expect(page.locator(`${surface} strong`)).toHaveText(range ? 'DEF' : 'X');
    await expect(page.locator(`${surface} code`)).toHaveCount(0);
  });
}

for (const direction of ['left', 'right'] as const) {
  test(`extending ${direction} selects whole graphemes across formatting boundaries`, async ({ page }) => {
    const clusters = ['c\u030c', '🇭🇷', '👩🏽‍💻'];
    const right = direction === 'right';
    await open(page, 'graphemes', right ? 2 : 2 + clusters.join('').length);
    await expect(page.locator(`${surface} strong`)).toHaveText('c');
    let expected = '';
    for (const cluster of right ? clusters : clusters.reverse()) {
      expected = right ? expected + cluster : cluster + expected;
      const actual = await page.evaluate(side => {
        const { editor } = window.__contentIntegrity;
        editor.commands.extendSelection(side);
        const { doc, selection } = editor.state;
        return { model: doc.textBetween(selection.from, selection.to), dom: window.getSelection()?.toString() };
      }, direction);
      expect(actual).toEqual({ model: expected, dom: expected });
    }
    await page.keyboard.press('Backspace');
    await expect(page.locator(surface)).toHaveText('AB');
  });
}

for (const [action, message] of [
  ['stopEarly', null], ['failMount', 'Mount failed'], ['failCreate', 'Create failed'],
  ['reenter', null], ['failDestroy', 'Destroy failed'],
] as const) {
  test(`${action} releases the host for a new editor with commands available during mount`, async ({ page }) => {
    await page.goto(`${fixture}?scenario=lifecycle`);
    await page.waitForFunction(() => typeof window.__runLifecycle === 'function');
    const result = await page.evaluate(kind => window.__runLifecycle(kind), action);
    expect(result).toMatchObject({ error: message, cleanups: 1, destroyed: true, preset: false });
    if (action === 'stopEarly') {
      expect(result.mounted).toBeUndefined();
      expect(result.viewDestroyed).toBeUndefined();
    } else {
      expect(result.viewDestroyed).toBe(true);
    }
    if (action === 'reenter' || action === 'failDestroy') expect(result.destroyCalls).toBe(1);
    await expect(page.locator('#first')).toBeEmpty();
    expect(await page.evaluate(() => window.__runLifecycle('edit'))).toMatchObject({
      error: null, mounted: true, destroyed: false, viewDestroyed: false, preset: true,
    });
    await expect(page.locator(surface)).toHaveText('Mounted');
    await expect(page.locator(surface)).toBeFocused();
    await page.keyboard.type('!');
    await expect(page.locator(surface)).toHaveText('Mounted!');
  });
}
