import { expect } from '@playwright/test';
import type { Editor } from '@domternal/core';
import { test } from './fixtures.js';
import { demoTargets } from './targets.js';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

for (const target of demoTargets) {
  test(`${target.name} undo cancels an image paste before the file read finishes`, async ({ page }) => {
    await page.goto(target.baseURL + '/?paste-cleanup=off');
    await page.waitForFunction(() => Boolean((window as unknown as Record<string, unknown>)['__DEMO_EDITOR__']));
    await page.evaluate(() => {
      const editor = (window as unknown as Record<string, unknown>)['__DEMO_EDITOR__'] as Editor;
      editor.setContent('<p>Hello</p>', false);
      editor.commands.focus(2);
    });
    await expect(page.locator('.dm-editor .ProseMirror')).toBeFocused();
    for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowRight');
    // Browser selectionchange may reach the editor after the last keyup.
    await expect.poll(() => page.evaluate(() => {
      const editor = (window as unknown as Record<string, unknown>)['__DEMO_EDITOR__'] as Editor;
      const { selection, doc } = editor.state;
      return doc.textBetween(selection.from, selection.to);
    })).toBe('ell');

    const result = await page.evaluate(async data => {
      const editor = (window as unknown as Record<string, unknown>)['__DEMO_EDITOR__'] as Editor;
      const image = new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], 'shot.png', { type: 'image/png' });
      const clipboard = new DataTransfer();
      clipboard.items.add(image);
      const event = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: clipboard });

      // Observe the real reader and issue Undo in the same task as the paste.
      const Reader = window.FileReader;
      const reads: Promise<void>[] = [];
      window.FileReader = class extends Reader {
        override readAsDataURL(file: Blob): void {
          reads.push(new Promise(resolve => {
            this.addEventListener('loadend', () => { resolve(); }, { once: true });
          }));
          super.readAsDataURL(file);
        }
      };
      try {
        editor.view.dom.dispatchEvent(event);
        const partial = editor.state.doc.textContent;
        const pending = editor.view.dom.querySelectorAll('.domternal-image-uploading').length;
        const undone = editor.commands.undo();
        await Promise.all(reads);
        return {
          partial, pending, undone, reads: reads.length, restored: editor.state.doc.textContent,
          images: editor.view.dom.querySelectorAll('img').length, redo: editor.can().redo(),
        };
      } finally {
        window.FileReader = Reader;
      }
    }, png);
    expect(result).toEqual({ partial: 'Ho', pending: 1, undone: true, reads: 1, restored: 'Hello', images: 0, redo: true });
  });
}
