import { expect, test } from '@playwright/test';

for (const framework of ['react', 'angular', 'vue', 'vanilla']) {
  test(`${framework}: custom controls preserve editable content, undo and HTML without leaving live callbacks`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:5793/custom-blocks/?framework=${framework}`);
    const control = page.getByRole('button', { name: 'Approved' });
    const body = page.locator('[data-node-view-content]');
    await expect(control).toHaveAttribute('aria-pressed', 'false');
    await expect(body).toHaveText('Draft');
    await page.locator('#sync').click();
    await control.focus();
    await page.keyboard.press('Space');
    await expect(control).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#undo').click();
    await expect(control).toHaveAttribute('aria-pressed', 'false');
    await control.click();
    await expect(control).toHaveAttribute('aria-pressed', 'true');
    await body.click();
    await page.keyboard.type('X');
    await expect(body).toContainText('X');
    const text = await body.textContent();
    await page.locator('#lock').click();
    await expect(control).toBeDisabled();
    await page.locator('#lock').click();
    await expect(control).toBeEnabled();
    await page.locator('#reload').click();
    await expect(page.locator('#html')).toContainText('data-dm-attr-approved="true"');
    await expect(page.locator('#html')).not.toContainText('button');
    await expect(control).toHaveAttribute('aria-pressed', 'true');
    await expect(body).toHaveText(text ?? '');
    await page.locator('#sync').click();
    await page.locator('#remove').click();
    await expect(control).toHaveCount(0);
    await expect(page.locator('.ProseMirror')).toHaveText('After');
    await page.locator('#undo').click();
    await expect(control).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#late').click();
    await expect(page.locator('#result')).toHaveText('false');
    await expect(control).toHaveAttribute('aria-pressed', 'true');
    await expect(body).toHaveText(text ?? '');
    expect(errors).toEqual([]);
  });
}
