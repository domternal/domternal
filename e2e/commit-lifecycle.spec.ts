import { expect, test } from '@playwright/test';

for (const scenario of ['editing', 'veto']) {
  test(`effects read the accepted DOM once, including a real plugin veto (${scenario})`, async ({ page }) => {
    await page.goto(`http://127.0.0.1:5793/content-integrity/?scenario=${scenario}`);
    await page.waitForFunction(() => !!window.__contentIntegrity);
    const result = await page.evaluate(() => {
      const { editor, updates } = window.__contentIntegrity;
      const effects: string[] = [];
      const read = (): void => {
        effects.push(`${String(updates())}:${editor.view.dom.textContent}:${editor.getText()}`);
      };
      editor.chain().insertText('abandoned').afterCommit(read);
      if (!editor.can().chain().insertText('preview').afterCommit(read).run()) throw new Error('preview rejected');
      const failed = editor.chain().afterCommit(read).command(() => false).run();
      const chain = editor.chain().afterCommit(read).setContent('<p>Saved</p>');
      const before = effects.length;
      const ran = chain.run();
      const repeated = chain.run();
      return { failed, before, ran, repeated, effects };
    });
    expect(result).toEqual({
      failed: false, before: 0, ran: scenario === 'editing', repeated: false,
      effects: scenario === 'editing' ? ['1:Saved:Saved'] : [],
    });
    await expect(page.locator('#first .ProseMirror')).toHaveText(scenario === 'editing' ? 'Saved' : 'Review');
  });
}
