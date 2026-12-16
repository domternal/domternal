import { expect } from '@playwright/test';
import type { Editor, UniqueID } from '@domternal/core';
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

    test('opening and closing a persistent disclosure preserves its document ID', async ({ page }) => {
      const fixture = await page.evaluateHandle(() => {
        const live = (window as unknown as DemoWindow).__DEMO_EDITOR__;
        const EditorClass = live.constructor as typeof Editor;
        const extensions = live.extensionManager.extensions
          .filter(ext => ['doc', 'paragraph', 'text', 'details', 'uniqueID'].includes(ext.name))
          .map(ext => {
            if (ext.name === 'details') return (ext as typeof Details).configure({ persist: true });
            if (ext.name === 'uniqueID') return (ext as typeof UniqueID).configure({ types: ['details'] });
            return ext;
          });
        const element = document.body.appendChild(document.createElement('div'));
        element.id = 'persistent-disclosure';
        element.className = 'dm-editor';
        const editor = new EditorClass({
          element, extensions, content: '<details id="terms"><summary>Terms</summary><p>Body</p></details>',
        });
        return { editor, element };
      });
      try {
        const button = page.locator('#persistent-disclosure [data-type="details"] > button');
        for (const open of [true, false]) {
          await button.click();
          await expect(button).toHaveAttribute('aria-expanded', String(open));
          expect(await fixture.evaluate(({ editor }) => editor.state.doc.child(0).attrs))
            .toMatchObject({ open, id: 'terms' });
        }
      } finally {
        await fixture.evaluate(({ editor, element }) => { editor.destroy(); element.remove(); });
        await fixture.dispose();
      }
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
