import { expect, test } from '@playwright/test';

declare global {
  interface Window {
    tools: {
      open(count?: number, full?: boolean): { duration: number; height: number };
      jump(index: number): void;
      close(): void;
      dispatch(meta: string): void;
      dispose(): void;
      destroy(): void;
    };
  }
}

test.beforeEach(async ({ page }) => {
  await page.goto('http://127.0.0.1:5793/editor-tools/');
  await expect(page.locator('#editor .ProseMirror')).toHaveText('Private textSecond paragraph');
});

test('a large preview bounds the DOM, follows resizes and leaves the live editor untouched', async ({ page }) => {
  await page.evaluate(() => window.tools.open());
  const preview = page.getByRole('region', { name: 'Snapshot' });
  const blocks = preview.locator('[data-dm-block-index]');
  await expect(blocks.first()).toContainText('Row 0 ');
  const tasks = preview.getByRole('checkbox');
  await expect(tasks).toHaveCount(2);
  await expect(tasks.first()).toBeDisabled();
  await expect(tasks.first()).toBeChecked();
  await expect(tasks.last()).toBeDisabled();
  await expect(tasks.last()).not.toBeChecked();
  expect(await blocks.count()).toBeLessThan(80);
  const target = preview.locator('[data-dm-block-index="4232"]');
  await page.evaluate(() => { window.tools.jump(4232); });
  await expect(target).toBeInViewport();
  await page.setViewportSize({ width: 390, height: 900 });
  await expect(target).toBeInViewport();
  await page.evaluate(() => { window.tools.jump(7999); });
  await expect(preview.locator('[data-dm-block-index="7999"]')).toBeInViewport();
  await preview.evaluate(element => { element.scrollTop = 0; });
  await expect(blocks.first()).toContainText('Row 0 ');
  expect(await blocks.count()).toBeLessThan(80);
  const editor = page.locator('#editor .ProseMirror');
  await editor.click();
  await page.keyboard.type('edited');
  await expect(editor).toContainText('edited');
  await expect(preview).not.toContainText('edited');
  await page.getByRole('button', { name: 'Show full document' }).press('Enter');
  await expect(blocks).toHaveCount(8000);
  await expect(tasks.first()).toBeChecked();
  await expect(tasks.last()).toBeDisabled();
  await expect(preview).toBeFocused();
  await page.evaluate(() => { window.tools.close(); window.tools.close(); });
  await expect(preview).toHaveCount(0);
  await expect(editor).toContainText('edited');
});

test('print preparation materializes all blocks and does not leave a clipped page', async ({ page }) => {
  await page.evaluate(() => { window.tools.open(200); window.tools.jump(110); });
  await expect(page.locator('[data-dm-block-index="110"]')).toBeInViewport();
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  const preview = page.getByRole('region', { name: 'Snapshot' });
  await expect(preview.locator('[data-dm-block-index]')).toHaveCount(200);
  expect(await preview.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(preview).toHaveCSS('overflow', 'auto');
  await expect(page.locator('[data-dm-block-index="110"]')).toBeInViewport();
  await expect(preview.locator('[data-dm-block-index]')).toHaveCount(200);
});

test('inspector tracks accepted roots, appended steps and selection without document text', async ({ page }) => {
  const panel = page.getByRole('region', { name: 'Editor inspector' });
  const tree = panel.locator('pre').first();
  const history = panel.locator('pre').last();
  await expect(tree).toContainText('doc / paragraph');
  await expect(panel).not.toContainText('Private text');
  await page.evaluate(() => { window.tools.dispatch('veto'); });
  await expect(history).not.toContainText('#1');
  await page.evaluate(() => { window.tools.dispatch('append'); });
  await expect(history).toContainText('#1  content · steps 2 · appended 1');
  await page.locator('#editor p').last().click();
  await expect(tree).toContainText('1 earlier blocks');
  await expect(history).toContainText('selection');
  const pause = panel.getByRole('button', { name: 'Pause' });
  await pause.press('Space');
  await expect(pause).toHaveAttribute('aria-pressed', 'true');
  const previous = await history.innerText();
  await page.evaluate(() => { window.tools.dispatch('append'); });
  await expect(history).toHaveText(previous);
  await pause.click();
  await page.evaluate(() => { for (let i = 0; i < 55; i++) window.tools.dispatch('accepted'); });
  expect((await history.innerText()).split('\n')).toHaveLength(51);
  await panel.getByRole('button', { name: 'Clear history' }).click();
  await expect(history).not.toContainText('steps');
  await page.evaluate(() => { window.tools.destroy(); });
  await expect(panel).toHaveCount(0);
});

test('detaching the inspector leaves editing and history alive', async ({ page }) => {
  await page.evaluate(() => { window.tools.dispose(); window.tools.dispose(); });
  await expect(page.locator('.dm-inspector')).toHaveCount(0);
  await page.evaluate(() => { window.tools.dispatch('append'); });
  await expect(page.locator('#editor .ProseMirror')).toContainText('x!');
});

test('scoped themes follow light and dark mode without changing neighbors or print', async ({ page }) => {
  const editor = page.locator('#editor');
  const control = page.locator('#control');
  const demo = page.locator('#demo');
  const button = page.getByRole('button', { name: 'Bold' });
  await button.evaluate(el => { el.classList.add('dm-toolbar-button--active'); });
  const original = await control.evaluate(el => getComputedStyle(el).borderRadius);
  await expect(editor).toHaveCSS('border-bottom-left-radius', '17px');
  await expect(editor).toHaveCSS('border-top-left-radius', '0px');
  await expect(button).toHaveCSS('height', '44px');
  await expect(button).toHaveCSS('color', 'rgb(101, 84, 192)');
  await demo.evaluate(el => { el.setAttribute('class', 'dm-theme-dark'); el.setAttribute('data-dm-density', 'compact'); });
  await expect(button).toHaveCSS('height', '28px');
  await expect(button).toHaveCSS('color', 'rgb(198, 181, 255)');
  await demo.evaluate(el => { el.setAttribute('class', 'dm-theme-auto'); });
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(button).toHaveCSS('color', 'rgb(198, 181, 255)');
  await expect(control).toHaveCSS('border-radius', original);
  await page.emulateMedia({ media: 'print' });
  await expect(editor).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(editor).toHaveCSS('color-scheme', 'light');
  expect(await editor.evaluate(el => getComputedStyle(el).getPropertyValue('--dm-accent').trim())).toBe('#2563eb');
});
