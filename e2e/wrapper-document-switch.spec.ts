import { expect, test, type Page } from '@playwright/test';

const fixture = 'http://127.0.0.1:5793/wrapper-document-switch/';

async function append(page: Page, text: string): Promise<void> {
  await page.getByRole('button', { name: 'Focus end' }).click();
  await expect(page.locator('.ProseMirror')).toBeFocused();
  await page.keyboard.type(text);
}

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
