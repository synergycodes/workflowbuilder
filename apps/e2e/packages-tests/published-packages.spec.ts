import { type Page, expect, test } from '@playwright/test';

// Computed colours: `rgb(…)` is opaque, `rgba(…)` carries an alpha below 1.
const OPAQUE = /^rgb\(/;

function palette(page: Page) {
  // The innermost element that holds both the palette's title and its footer is the panel itself.
  return page
    .locator('div', { has: page.getByText('Nodes Library') })
    .filter({ has: page.getByRole('combobox', { name: 'Region' }) })
    .last();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('dialog', { name: 'Select a template' }).getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Open palette' }).click();
  await expect(page.getByRole('combobox', { name: 'Region' })).toBeVisible();
});

test('a popup of the separately installed UI library opens in the editor, styled', async ({ page }) => {
  await page.getByRole('combobox', { name: 'Region' }).click();

  const editorPopups = page.locator('.workflow-builder-root.wb-portal');
  await expect(editorPopups.getByRole('listbox')).toBeVisible();
  await expect(editorPopups.getByRole('option', { name: 'United States' })).toBeVisible();
  await expect(page.getByRole('listbox')).toHaveCSS('background-color', OPAQUE);
});

test('the side panels are opaque', async ({ page }) => {
  await expect.soft(page.getByRole('region', { name: 'Properties' })).toHaveCSS('background-color', OPAQUE);
  await expect.soft(palette(page)).toHaveCSS('background-color', OPAQUE);
});

test('an SDK rule wins over a host rule without an id', async ({ page }) => {
  // host.css lays every region out in a row; the panel's own rule stacks its content in a column.
  await expect(page.getByRole('region', { name: 'Properties' })).toHaveCSS('flex-direction', 'column');
});
