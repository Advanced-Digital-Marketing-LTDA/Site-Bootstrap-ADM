import { readdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import * as fc from 'fast-check';
import { verdict } from '../receivers';
import { visitor } from '../visitors';

const few = { numRuns: 8 };

/** The address of every page in the build. */
const pages = readdirSync('dist/client', { recursive: true, encoding: 'utf8' })
  .map((path) => path.replaceAll('\\', '/'))
  .filter((path) => path.endsWith('.html') && path !== '404.html' && !path.startsWith('admin/'))
  .map((path) => `/${path.replace(/index\.html$/, '')}`);

/** The browser asks Google's script for a token. This one returns the verdict that the stand-in for Google then gives. */
async function openForm(page: Page, token: string) {
  await page.unrouteAll();
  await page.route('https://www.google.com/recaptcha/**', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `window.grecaptcha = { ready: (run) => run(), execute: async () => ${JSON.stringify(token)} };`,
    }),
  );
  await page.goto('/contact/');
  await received(page);
  return {
    fields: [page.locator('[name=name]'), page.locator('[name=email]'), page.locator('[name=message]')],
    send: page.getByRole('button'),
    status: page.getByRole('status'),
  };
}

async function received(page: Page) {
  const address = new URL(page.url());
  const response = await page.request.get(`http://127.0.0.1:${Number(address.port) + 1}/mail`);
  return (await response.json()) as { email: { text: string } }[];
}

const line = (value: string) => value.replace(/\s+/g, ' ').trim();

/** Sends the form with the mouse or the keyboard alone, and waits until the button works again. */
async function send(page: Page, sent: { name: string; email: string; message: string }, token: string, keyboard: boolean) {
  const { fields, send: button, status } = await openForm(page, token);
  const values = [sent.name, sent.email, sent.message].map(line);
  if (keyboard) {
    await expect(async () => {
      await page.keyboard.press('Tab');
      await expect(fields[0]).toBeFocused({ timeout: 100 });
    }).toPass();
    for (const value of values) {
      await page.keyboard.insertText(value);
      await page.keyboard.press('Tab');
    }
    await expect(button).toBeFocused();
    await page.keyboard.press('Enter');
  } else {
    for (const [at, field] of fields.entries()) await field.fill(values[at]);
    await button.click();
  }
  await expect(status).not.toBeEmpty();
  await expect(button).toBeEnabled();
  return {
    values,
    left: await Promise.all(fields.map((field) => field.inputValue())),
    status: await status.innerText(),
    mail: await received(page),
  };
}

const typed = visitor.filter(({ name, message }) => line(name).length >= 2 && line(message).length >= 1);

for (const keyboard of [false, true]) {
  test(`a visitor sends a message with ${keyboard ? 'the keyboard alone' : 'the mouse or a finger'}`, async ({ page }) => {
    await fc.assert(
      fc.property(typed, async (sent) => {
        const { values, left, mail } = await send(page, sent, verdict(0.9), keyboard);
        expect(mail).toHaveLength(1);
        for (const value of values) expect(mail[0].email.text).toContain(value);
        expect(left).toEqual(['', '', '']);
      }),
      few,
    );
  });
}

test('a refused message is kept in the form and never looks sent', async ({ page }) => {
  await fc.assert(
    fc.property(typed, fc.double({ min: 0, max: 0.49, noNaN: true }), async (sent, score) => {
      const refused = await send(page, sent, verdict(score), false);
      expect(refused.mail).toEqual([]);
      expect(refused.left).toEqual(refused.values);
      const accepted = await send(page, sent, verdict(0.9), false);
      expect(accepted.status).not.toBe(refused.status);
    }),
    few,
  );
});

test('every page names itself as canonical, fits the screen and has only working links', async ({ page }) => {
  expect(pages.length).toBeGreaterThan(0);
  const origins = new Set<string>();
  for (const path of [...pages, '/not-a-page']) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(pages.includes(path) ? 200 : 404);
    if (pages.includes(path)) {
      const canonical = new URL((await page.locator('link[rel=canonical]').getAttribute('href')) ?? '');
      expect(canonical.pathname).toBe(path);
      origins.add(canonical.origin);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const links = await page.locator('a[href]').evaluateAll((all) => all.map((link) => (link as HTMLAnchorElement).href));
    for (const link of links.filter((href) => new URL(href).origin === new URL(page.url()).origin)) {
      expect((await page.request.get(link)).status(), link).toBe(200);
    }
  }
  expect(origins.size).toBe(1);
});
