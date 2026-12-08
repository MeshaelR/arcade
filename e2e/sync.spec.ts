import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import { ELEMENTS, N } from '../games/alchemy/data.ts';
import { combine, initialState } from '../games/alchemy/engine.ts';
import { createProfile, newDevice, pickProfile, profileId, saveOnServer, uniqueName } from './helpers';

const id = (i: number) => ELEMENTS[i]!.id;
const el = (page: Page, i: number) => page.getByTestId(`el-${id(i)}`);
const progress = (page: Page) => page.getByTestId('progress');

/** Pairs of the four starting elements that each make something new, with distinct results. */
function baseDiscoveries(): { a: number; b: number; result: number }[] {
  const out: { a: number; b: number; result: number }[] = [];
  for (let a = 0; a < 4; a++) {
    for (let b = a; b < 4; b++) {
      const r = combine(initialState(), a, b);
      if (r.outcome.kind !== 'new') continue;
      const result = r.outcome.recipe.result;
      if (!out.some((o) => o.result === result)) out.push({ a, b, result });
    }
  }
  return out;
}

async function discover(page: Page, m: { a: number; b: number }, count: number) {
  await el(page, m.a).click();
  await el(page, m.b).click();
  await page.waitForFunction((want) => document.querySelector('[data-testid="progress"]')?.textContent?.trim().startsWith(want), `${count}/${N}`, { polling: 30, timeout: 8000 });
}

test('a stale device that makes one discovery and leaves does not erase what the other device found', async ({ browser }) => {
  const moves = baseDiscoveries();
  expect(moves.length).toBeGreaterThanOrEqual(3);
  const name = uniqueName('Syn');
  const ctxA = await newDevice(browser);
  const ctxB = await newDevice(browser);
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  await a.emulateMedia({ reducedMotion: 'reduce' });
  await b.emulateMedia({ reducedMotion: 'reduce' });
  const pid = await createProfile(a, name);
  await pickProfile(b, name);

  // both open the sandbox at 4/120; B stays there while A finds two things and they sync
  await a.goto('/play/alchemy');
  await b.goto('/play/alchemy');
  await expect(progress(a)).toHaveText(/^4\/120/);
  await expect(progress(b)).toHaveText(/^4\/120/);
  await discover(a, moves[0]!, 5);
  await discover(a, moves[1]!, 6);
  const found = async () => ((await saveOnServer(a, pid, 'alchemy:sandbox'))?.state as { found: number[] } | undefined)?.found?.length ?? 0;
  await expect.poll(found, { timeout: 15_000 }).toBe(6);

  // B, still showing 4/120, makes one discovery of its own and leaves inside the 2 s debounce (pagehide)
  await discover(b, moves[2]!, 5);
  await b.goto('about:blank');
  await a.waitForTimeout(1500); // a stray keepalive PUT would have landed by now
  expect(await found()).toBe(6);

  // B comes back: it pulls, merges and pushes the union (A's two plus its own), and A sees all three
  await b.goto('/play/alchemy');
  await expect(progress(b)).toHaveText(/^7\/120/, { timeout: 15_000 });
  await expect.poll(found, { timeout: 15_000 }).toBe(7);
  await a.reload();
  await expect(progress(a)).toHaveText(/^7\/120/, { timeout: 15_000 });
  expect(await profileId(a)).toBe(pid);
  await ctxA.close();
  await ctxB.close();
});
