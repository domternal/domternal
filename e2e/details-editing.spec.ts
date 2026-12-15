import { expect } from '@playwright/test';
import type { Editor } from '@domternal/core';
import type { Details } from '@domternal/extension-details';
import { test } from './fixtures.js';
import { demoTargets } from './targets.js';

interface DemoWindow {
  __DEMO_EDITOR__: Editor;
}

for (const target of demoTargets) {
  test.describe(`${target.name} - details editing`, () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(target.baseURL);
      await page.locator(target.notionToggle).click();
      await page.locator(target.editorSelector).waitFor();
      await page.waitForFunction(() => {
        const editor = (window as unknown as Partial<DemoWindow>).__DEMO_EDITOR__;
        return editor && !editor.isDestroyed && editor.view.dom.isConnected;
      });
    });

    test('Backspace in a summary removes one grapheme and undo restores it', async ({ page }) => {
      const title = 'Project c\u030c🇭🇷👩🏽‍💻';
      await page.evaluate((text) => {
        const editor = (window as unknown as DemoWindow).__DEMO_EDITOR__;
        editor.setContent(`<details><summary>${text}</summary><p>Body</p></details>`, false);
        editor.commands.focus(2 + text.length);
      }, title);
      const editor = page.locator(target.editorSelector);
      const summary = editor.locator('summary');
      await expect(editor).toBeFocused();
      await page.keyboard.press('Backspace');
      await expect.poll(() => summary.textContent()).toBe('Project c\u030c🇭🇷');
      await page.keyboard.press('ControlOrMeta+z');
      await expect.poll(() => summary.textContent()).toBe(title);
      for (const remaining of ['Project c\u030c🇭🇷', 'Project c\u030c', 'Project ']) {
        await page.keyboard.press('Backspace');
        await expect.poll(() => summary.textContent()).toBe(remaining);
      }
      await expect(editor.locator('[data-details-content] p')).toHaveText('Body');
    });

    test('a chain wraps and opens a persistent disclosure in one undo step', async ({ page }) => {
      const result = await page.evaluate(async () => {
        // The demos keep disclosures local. Mount the persistent variant with the same editor.
        const live = (window as unknown as DemoWindow).__DEMO_EDITOR__;
        const EditorClass = live.constructor as typeof Editor;
        const extensions = live.extensionManager.extensions
          .filter(ext => ['doc', 'paragraph', 'text', 'history', 'details'].includes(ext.name))
          .map(ext => ext.name === 'details' ? (ext as typeof Details).configure({ persist: true }) : ext);
        const element = document.body.appendChild(document.createElement('div'));
        const editor = new EditorClass({ element, extensions, content: '<p>Body</p>' });
        try {
          const wrapped = editor.chain().focus().setDetails().openDetails().run();
          await new Promise(resolve => setTimeout(resolve, 0));
          const open = editor.state.doc.firstChild?.attrs['open'];
          const visible = element.querySelector('[data-details-content]:not([hidden])')?.textContent;
          const undone = editor.commands.undo();
          return { wrapped, open, visible, undone, restored: editor.getHTML() };
        } finally {
          editor.destroy();
          element.remove();
        }
      });
      expect(result).toEqual({ wrapped: true, open: true, visible: 'Body', undone: true, restored: '<p>Body</p>' });
    });
  });
}
