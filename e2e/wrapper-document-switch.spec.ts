import { expect, test, type Page } from '@playwright/test';

const fixture = 'http://127.0.0.1:5793/wrapper-document-switch/';

async function append(page: Page, text: string): Promise<void> {
  await page.getByRole('button', { name: 'Focus end' }).click();
  await expect(page.locator('.ProseMirror')).toBeFocused();
  await page.keyboard.type(text);
}

test('react: a suspended replacement cannot take over the visible draft save handler', async ({ page }) => {
  await page.goto(`${fixture}?framework=react&transition`);
  const load = page.getByRole('button', { name: 'Finish loading' });
  const active = page.locator('#active');
  const saved = page.locator('#saved');
  await page.getByRole('button', { name: 'Open second' }).click();
  await expect(load).toBeEnabled();
  await expect(active).toHaveText('First');
  await append(page, '!');
  await expect(saved).toHaveText('First: <p>First!</p>');
  await load.click();
  await expect(active).toHaveText('Second');
  await expect(page.locator('.ProseMirror')).toHaveText('Second');
  await append(page, '?');
  await expect(saved).toHaveText('Second: <p>Second?</p>');
});

test('angular: a simultaneous form and extension change preserves formatting and resets focus', async ({ page }) => {
  await page.goto(`${fixture}?framework=angular`);
  const focus = page.locator('#focused');
  await expect(page.locator('.ProseMirror')).toHaveText('First');
  await append(page, '!');
  await expect(focus).toHaveText('true');
  await page.getByRole('button', { name: 'Open bold' }).click();
  await expect(page.locator('.ProseMirror strong')).toHaveText('Second');
  await expect(focus).toHaveText('false');
  await append(page, '?');
  await expect(page.locator('#saved')).toHaveText('<p><strong>Second?</strong></p>');
});

test('vanilla: throwing lifecycle hooks release the editor host for a replacement', async ({ page }) => {
  await page.goto(`${fixture}?framework=vanilla&cleanup`);
  await expect(page.locator('#saved')).toHaveText('onCreate: Host failed, 0 views. onDestroy: Host failed, 0 views.');
  await append(page, '!');
  await expect(page.locator('.ProseMirror')).toHaveText('Recovered!');
});

for (const framework of ['react', 'vue']) {
  test(`${framework}: one HTML serialization feeds both state and the save handler`, async ({ page }) => {
    await page.goto(`${fixture}?framework=${framework}&recovery&measure`);
    await expect(page.locator('.ProseMirror')).toHaveText('A');
    await page.getByRole('button', { name: 'Focus end' }).click();
    await expect(page.locator('#saved')).toHaveText('<p>A!</p>');
    await expect(page.locator('#saved')).toHaveAttribute('data-reads', '1');
  });
}

for (const framework of ['react', 'vue', 'angular', 'vanilla']) {
  test(`${framework}: a rejected write preserves the draft and allows recovery`, async ({ page }) => {
    await page.goto(`${fixture}?framework=${framework}&recovery`);
    const editor = page.locator('.ProseMirror');
    const errors = page.locator('#errors');
    const saved = page.locator('#saved');
    await expect(editor).toHaveText('A');
    await append(page, '!');
    await expect(saved).toHaveText('<p>A!</p>');
    await page.getByRole('button', { name: 'Over limit' }).click();
    await expect(errors).toHaveText('!');
    if (framework === 'vanilla') {
      await expect(errors).toHaveAttribute('data-accepted', 'false');
    } else {
      await expect(editor).toHaveAttribute('contenteditable', 'false');
      await editor.click();
      await page.keyboard.type('x');
    }
    await expect(editor).toHaveText('A!');
    await expect(saved).toHaveText('<p>A!</p>');
    await page.getByRole('button', { name: 'Recover' }).click();
    await expect(editor).toHaveText('B');
    await expect(editor).toHaveAttribute('contenteditable', 'true');
    await append(page, '?');
    await expect(saved).toHaveText('<p>B?</p>');
    if (framework === 'vanilla') {
      await expect(errors).toHaveAttribute('data-accepted', 'true');
      return;
    }
    await page.getByRole('button', { name: 'Load bold' }).click();
    await expect(editor.locator('strong')).toHaveText('C');
    await append(page, '!');
    await page.getByRole('button', { name: 'Remove bold' }).click();
    await expect(errors).toHaveText('!!');
    await expect(editor).toHaveText('C!');
    await expect(editor).toHaveAttribute('contenteditable', 'true');
    await expect(editor.locator('strong')).toContainText('C');
  });
}

for (const framework of ['react', 'vue', 'angular']) {
  test(`${framework}: restoring the schema retries the pending document`, async ({ page }) => {
    await page.goto(`${fixture}?framework=${framework}&recovery`);
    const editor = page.locator('.ProseMirror');
    await expect(editor).toHaveText('A');
    await page.getByRole('button', { name: 'Load bold' }).click();
    await expect(editor.locator('strong')).toHaveText('C');
    await page.getByRole('button', { name: 'Missing mark' }).click();
    await expect(editor).toHaveAttribute('contenteditable', 'false');
    await expect(editor.locator('strong')).toHaveText('C');
    await page.getByRole('button', { name: 'Restore mark' }).click();
    await expect(editor.locator('strong')).toHaveText('D');
    await expect(editor).toHaveAttribute('contenteditable', 'true');
    await expect(page.locator('#errors')).toHaveText('!');
    await expect(page.locator('#saved')).toBeEmpty();
    await append(page, '!');
    await expect(editor).toHaveText('D!');
    await expect(page.locator('#saved')).toContainText('D');
  });
}

test('vue: returning to a draft with an incompatible schema leaves the original editor usable', async ({ page }) => {
  await page.goto(`${fixture}?framework=vue&recovery`);
  const editor = page.locator('.ProseMirror');
  await expect(editor).toHaveText('A');
  await page.getByRole('button', { name: 'Load bold' }).click();
  await expect(editor.locator('strong')).toHaveText('C');
  await page.getByRole('button', { name: 'Reject bold' }).click();
  await expect(editor).toHaveAttribute('contenteditable', 'false');
  await page.getByRole('button', { name: 'Remove bold' }).click();
  await expect(page.locator('#errors')).toHaveText('!!');
  await expect(editor).toHaveAttribute('contenteditable', 'true');
  await append(page, '!');
  await expect(editor).toHaveText('C!');
  await expect(page.locator('#saved')).toContainText('!');
});

for (const framework of ['react', 'vue']) {
  test(`${framework}: the next edit uses both the new document and its save handler`, async ({ page }) => {
    await page.goto(`${fixture}?framework=${framework}`);
    const editor = page.locator('.ProseMirror');
    const saved = page.locator('#saved');
    await expect(editor).toHaveText('First');
    await append(page, '!');
    await expect(saved).toHaveText('First: First!');
    await page.getByRole('button', { name: 'Open second' }).click();
    await expect(editor).toHaveText('Second');
    await expect(saved).toHaveText('First: First!');
    await append(page, '?');
    await expect(editor).toHaveText('Second?');
    await expect(saved).toHaveText('Second: Second?');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(editor).toHaveText('Second');
    await expect(saved).toHaveText('Second: Second');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(editor).toHaveText('Second');
    await expect(saved).toHaveText('Second: Second');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(saved).toHaveText('Second: Second?');
  });
}

test('angular: changing the form output format retains edits in both directions', async ({ page }) => {
  await page.goto(`${fixture}?framework=angular`);
  const editor = page.locator('.ProseMirror');
  const saved = page.locator('#saved');
  await expect(editor).toHaveText('First');
  await append(page, '!');
  await expect(saved).toHaveText('<p>First!</p>');
  await page.getByRole('button', { name: 'Format html' }).click();
  await expect(page.getByRole('button', { name: 'Format json' })).toBeVisible();
  await expect(editor).toHaveText('First!');
  await expect(saved).toHaveText('<p>First!</p>');
  await append(page, '?');
  const json = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'First!?' }] }] });
  await expect(saved).toHaveText(json);
  await page.getByRole('button', { name: 'Format json' }).click();
  await expect(page.getByRole('button', { name: 'Format html' })).toBeVisible();
  await expect(editor).toHaveText('First!?');
  await expect(saved).toHaveText(json);
  await append(page, '.');
  await expect(saved).toHaveText('<p>First!?.</p>');
});
