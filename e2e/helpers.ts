import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { torontoDay } from '../web/src/lib/torontoDate.ts';

export const today = () => torontoDay();

let n = 0;
export const uniqueName = (prefix = 'P') => `${prefix}${Date.now().toString(36).slice(-5)}${++n}`.slice(0, 20);

/** First launch: "Who's playing?" -> add a name -> Home. Returns the profile id. */
export async function createProfile(page: Page, name: string): Promise<string> {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: "Who's playing?" })).toBeVisible();
  await page.getByTestId('new-name').fill(name);
  await page.getByTestId('add-name').click();
  await expect(page.getByTestId('tiles')).toBeVisible();
  return profileId(page);
}

export async function profileId(page: Page): Promise<string> {
  return page.evaluate(() => (JSON.parse(localStorage.getItem('arcade.profile') ?? 'null') as { id: string } | null)?.id ?? '');
}

/** Pick an existing name from the "Who's playing?" list. */
export async function pickProfile(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId(`profile-${name}`)).toBeVisible();
  await page.getByTestId(`profile-${name}`).click();
  await expect(page.getByTestId('tiles')).toBeVisible();
}

export async function finishStub(page: Page): Promise<void> {
  await page.getByTestId('stub-finish').click();
  await expect(page.getByTestId('done-sheet')).toBeVisible();
}

export async function outboxCount(page: Page, id: string): Promise<number> {
  return page.evaluate(
    (pid) =>
      new Promise<number>((res, rej) => {
        const open = indexedDB.open(`arcade:${pid}`);
        open.onerror = () => rej(open.error);
        open.onsuccess = () => {
          const r = open.result.transaction('outbox').objectStore('outbox').count();
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(r.error);
        };
      }),
    id,
  );
}
