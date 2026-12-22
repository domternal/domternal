import { expect } from '@playwright/test';
import type {} from './fixtures/tutorial-menus/main.js';
import { test } from './fixtures.js';
import { selectTextPrefix } from './menu-selection.js';
import { demoTargets } from './targets.js';
import { openDemo, setContent } from './tutorial-menu-helpers.js';

test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

for (const target of demoTargets) {
  test.describe(`audit: touch menus [${target.name}]`, () => {
    test('a tap formats the selected text after a viewport change', async ({ page }) => {
      await openDemo(page, target, true);
      await setContent(page, '<p>Review draft</p>');
      await selectTextPrefix(page, target.editorSelector, 6);
      const menu = page.locator('.dm-bubble-menu[data-show]');
      await expect(menu).toBeVisible();
      await page.setViewportSize({ width: 844, height: 390 });
      const bold = menu.locator('[aria-label="Bold"]');
      await expect(bold).toBeInViewport();
      await bold.tap();
      await expect(page.locator(`${target.editorSelector} strong`)).toHaveText('Review');
      await expect(page.locator(target.editorSelector)).toHaveText('Review draft');
    });

    test('a compact slash menu inserts a heading when the viewport shrinks', async ({ page }) => {
      await openDemo(page, target, true);
      await setContent(page, '<p></p>');
      const editor = page.locator(target.editorSelector);
      await editor.tap();
      await page.keyboard.type('/heading');
      const menu = page.locator('.dm-slash-command-menu');
      await expect(menu).toBeVisible();
      await page.setViewportSize({ width: 390, height: 470 });
      const item = menu.getByRole('menuitem', { name: 'Heading 1', exact: true });
      await expect(item).toBeInViewport();
      await item.tap();
      await expect(menu).toHaveCount(0);
      await expect(editor.locator('h1')).toHaveCount(1);
      await page.keyboard.type('Title');
      await expect(editor.locator('h1')).toHaveText('Title');
    });
  });
}

test('audit: floating insert action remains reachable after rotating the viewport', async ({ page }) => {
  await page.goto('http://127.0.0.1:5793/tutorial-menus/');
  await page.waitForFunction(() => Boolean(window.__TUTORIAL_MENUS__));
  await page.evaluate(() => {
    const fixture = window.__TUTORIAL_MENUS__;
    fixture.seed({ type: 'doc', content: [{ type: 'paragraph' }] }, 1);
    fixture.openFloating();
  });
  const action = page.locator('.dm-floating-menu[data-show] [data-floating-menu-item="custom"]');
  await expect(action).toBeVisible();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(action).toBeInViewport();
  await action.tap();
  await expect(page.locator('#editor .ProseMirror')).toHaveText('custom');
});
