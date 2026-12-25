import type { Page } from 'playwright-core';

/** Chooses a command as a person does. Its name may be followed by a note and its keys. */
export async function menu(page: Page, of: string, name: string): Promise<void> {
  await page.getByRole('menuitem', { name: of, exact: true }).click();
  await page.getByRole('menu', { name: of }).getByRole('menuitem').filter({ has: page.getByText(name, { exact: true }) }).click();
}
/** Opens a scene from the start page. Unsaved edits bring a question first. */
export async function openScene(page: Page, title: string): Promise<void> {
  await menu(page, 'File', 'Start page');
  await page.locator('.welcome').getByRole('button', { name: new RegExp(`^${title}`) }).click();
}
