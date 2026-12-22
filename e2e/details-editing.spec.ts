import { expect } from '@playwright/test';
import type { Editor, UniqueID } from '@domternal/core';
import type { Details } from '@domternal/extension-details';
import type { Plugin, Selection, TextSelection } from '@domternal/pm/state';
import type {} from '@domternal/extension-table';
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

    test('audit: toggle unwraps the selected disclosure and undo restores it', async ({ page }) => {
      const result = await page.evaluate(() => {
        const editor = (window as unknown as DemoWindow).__DEMO_EDITOR__;
        editor.setContent('<details><summary>Title</summary><p>Body</p></details><p></p>', false);
        const before = editor.state.doc;
        const SelectionBase = Object.getPrototypeOf(editor.state.selection.constructor) as typeof Selection;
        editor.view.dispatch(editor.state.tr.setSelection(SelectionBase.fromJSON(before, { type: 'node', anchor: 0 })));
        const toggled = editor.commands.toggleDetails();
        editor.state.doc.check();
        const contents = [editor.state.doc.child(0), editor.state.doc.child(1)].map(node => [node.type.name, node.textContent]);
        const restored = editor.commands.undo() && editor.state.doc.eq(before);
        return { toggled, contents, restored };
      });
      expect(result).toEqual({ toggled: true, contents: [['paragraph', 'Title'], ['paragraph', 'Body']], restored: true });
      await expect(page.locator(target.editorSelector).locator('summary')).toHaveText('Title');
    });

    test('audit: a rejected disclosure edit leaves the content hidden and aria-expanded false', async ({ page }) => {
      const states = await page.evaluate(() => {
        const live = (window as unknown as DemoWindow).__DEMO_EDITOR__;
        const EditorClass = live.constructor as typeof Editor;
        const PluginClass = live.state.plugins[0]!.constructor as typeof Plugin;
        const extensions = live.extensionManager.extensions
          .filter(ext => ['doc', 'paragraph', 'text', 'details'].includes(ext.name))
          .map(ext => ext.name === 'details' ? (ext as typeof Details).configure({ persist: true }) : ext);
        const element = document.body.appendChild(document.createElement('div'));
        const editor = new EditorClass({
          element, extensions, content: '<details><summary>Title</summary><p>Body</p></details>',
        });
        try {
          editor.registerPlugin(new PluginClass({ filterTransaction: tr => !tr.docChanged }));
          const button = element.querySelector('button')!;
          const snapshot = (): { open: unknown; aria: string | null; hidden: boolean | undefined } => ({
            open: editor.state.doc.child(0).attrs['open'],
            aria: button.getAttribute('aria-expanded'),
            hidden: element.querySelector('[data-details-content]')?.hasAttribute('hidden'),
          });
          button.click();
          const click = snapshot();
          editor.commands.focus(2);
          editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
          return [click, snapshot()];
        } finally {
          editor.destroy();
          element.remove();
        }
      });
      expect(states).toEqual([
        { open: false, aria: 'false', hidden: true },
        { open: false, aria: 'false', hidden: true },
      ]);
    });

    test('integrity: wrap selected list items, reload the document, then type after unwrapping', async ({ page }) => {
      const wrapped = await page.evaluate(() => {
        const editor = (window as unknown as DemoWindow).__DEMO_EDITOR__;
        editor.setContent('<ol start="7"><li>A</li><li>B</li><li>C</li><li>D</li></ol>', false);
        editor.commands.focus(8);
        const Text = editor.state.selection.constructor as typeof TextSelection;
        editor.view.dispatch(editor.state.tr.setSelection(Text.create(editor.state.doc, 8, 14)));
        const wrapped = editor.commands.toggleDetails();
        editor.state.doc.check();
        const restored = editor.setContent(editor.getJSON(), false);
        const doc = editor.state.doc;
        editor.commands.focus(doc.child(0).nodeSize + 2);
        return {
          wrapped, restored, starts: [doc.child(0), doc.child(1).child(1).child(0), doc.child(2)]
            .map(list => list.attrs['start']),
          summary: editor.state.selection.$from.parent.type.name,
        };
      });
      expect(wrapped).toEqual({ wrapped: true, restored: true, starts: [7, 8, 10], summary: 'detailsSummary' });
      const root = page.locator(target.editorSelector);
      await expect(root.locator('[data-details-content] li')).toHaveText(['B', 'C']);
      await expect(root).toBeFocused();
      await page.keyboard.press('Backspace');
      await expect(root.locator('summary')).toHaveCount(0);
      await page.keyboard.type('X');
      await expect(root.locator('li')).toHaveText(['A', 'XB', 'C', 'D']);
    });

    test('integrity: reject text spanning cells but toggle each cell in a cell selection', async ({ page }) => {
      const result = await page.evaluate(() => {
        const editor = (window as unknown as DemoWindow).__DEMO_EDITOR__;
        editor.setContent('<table><tr><td>A</td><td>B</td></tr></table><p></p>', false);
        editor.commands.focus(4);
        const Text = editor.state.selection.constructor as typeof TextSelection;
        editor.view.dispatch(editor.state.tr.setSelection(Text.create(editor.state.doc, 4, 10)));
        const before = editor.state.doc;
        const attempts = [editor.can().setDetails(), editor.commands.setDetails(),
          editor.can().toggleDetails(), editor.commands.toggleDetails()];
        const unchanged = editor.state.doc.eq(before);
        editor.commands.setCellSelection({ anchorCell: 2, headCell: 7 });
        const wrapped = editor.commands.toggleDetails();
        editor.state.doc.check();
        const titles = editor.view.dom.querySelectorAll('td summary').length;
        const row = editor.state.doc.child(0).child(0);
        editor.commands.setCellSelection({ anchorCell: 2, headCell: 2 + row.child(0).nodeSize });
        const unwrapped = editor.commands.toggleDetails();
        editor.state.doc.check();
        return { attempts, unchanged, wrapped, titles, unwrapped, restored: editor.state.doc.eq(before) };
      });
      expect(result).toEqual({
        attempts: [false, false, false, false], unchanged: true, wrapped: true, titles: 2,
        unwrapped: true, restored: true,
      });
      await expect(page.locator(target.editorSelector).locator('td')).toHaveText(['A', 'B']);
    });

    test('integrity: Enter exits the final empty paragraph even with a generated ID', async ({ page }) => {
      await page.evaluate(() => {
        const editor = (window as unknown as DemoWindow).__DEMO_EDITOR__;
        editor.setContent('<details><summary>Title</summary><p>Body</p><p></p></details>', false);
      });
      const root = page.locator(target.editorSelector);
      await root.locator('[data-type="details"] > button').click();
      await expect(root.locator('[data-details-content]')).toBeVisible();
      const id = await page.evaluate(() => {
        const editor = (window as unknown as DemoWindow).__DEMO_EDITOR__;
        const disclosure = editor.state.doc.child(0);
        editor.commands.focus(disclosure.nodeSize - 3);
        return disclosure.child(1).child(1).attrs['id'];
      });
      expect(id).toBeTruthy();
      await expect(root).toBeFocused();
      await page.keyboard.press('Enter');
      await page.keyboard.type('Outside');
      await expect(root.locator('[data-details-content] p')).toHaveText(['Body']);
      await expect(root.locator('[data-type="details"] + p')).toHaveText('Outside');
    });

    test('integrity: immediate edits preserve the latest disclosure state and aria-expanded', async ({ page }) => {
      const states = await page.evaluate(async () => {
        const live = (window as unknown as DemoWindow).__DEMO_EDITOR__;
        const EditorClass = live.constructor as typeof Editor;
        const extensions = live.extensionManager.extensions
          .filter(ext => ['doc', 'paragraph', 'text', 'details'].includes(ext.name))
          .map(ext => ext.name === 'details' ? (ext as typeof Details).configure({ persist: true }) : ext);
        const element = document.body.appendChild(document.createElement('div'));
        const editor = new EditorClass({ element, extensions, content: '<p></p>' });
        try {
          const snapshots = [];
          for (const close of [true, false]) {
            editor.setContent('<p></p>', false);
            editor.setContent('<details open><summary>Title</summary><p>Body</p></details>', false);
            editor.commands.focus(2);
            if (close) editor.commands.closeDetails();
            else editor.commands.insertText('New ');
            await new Promise(resolve => setTimeout(resolve, 0));
            snapshots.push({
              open: editor.state.doc.child(0).attrs['open'],
              aria: element.querySelector('button')?.getAttribute('aria-expanded'),
              expanded: element.querySelector('[data-type="details"]')?.classList.contains('is-open'),
              hidden: element.querySelector('[data-details-content]')?.hasAttribute('hidden'),
            });
          }
          return snapshots;
        } finally {
          editor.destroy();
          element.remove();
        }
      });
      expect(states).toEqual([
        { open: false, aria: 'false', expanded: false, hidden: true },
        { open: true, aria: 'true', expanded: true, hidden: false },
      ]);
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
