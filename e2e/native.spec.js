/* Tests for the ANDROID APP behavior. We cannot start a phone here, so each test
   pretends to be the Capacitor shell: before the page loads we create a fake
   window.Capacitor with the same shape the real one has (isNativePlatform and
   Capacitor.Plugins.{Filesystem, Share, App}). What this proves: our code calls the
   plugins correctly. What it cannot prove: that the real plugins work on a real phone. */
import { test, expect } from '@playwright/test';
import { addRecord, go, openApp } from './helpers.js';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.__native = { written: [], shared: [], listeners: {}, exited: false, cancelShare: false };
    window.Capacitor = {
      isNativePlatform: () => true,
      Plugins: {
        Filesystem: { writeFile: async (options) => { window.__native.written.push(options); return { uri: `file:///cache/${options.path}` }; } },
        Share: { share: async (options) => { window.__native.shared.push(options); if (window.__native.cancelShare) throw new Error('Share canceled'); } },
        App: { addListener: (name, fn) => { window.__native.listeners[name] = fn; }, exitApp: () => { window.__native.exited = true; } },
      },
    };
  });
});

const native = (page) => page.evaluate(() => window.__native);

test('the app knows it is native: no Install button, no service worker', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('html')).toHaveAttribute('data-native', 'true');
  await page.evaluate(() => {              // even if a browser-style install event fired...
    const event = new Event('beforeinstallprompt'); event.prompt = async () => {}; event.userChoice = Promise.resolve({});
    window.dispatchEvent(event);
  });
  await expect(page.locator('.topbar .install-btn')).toBeHidden();
  await expect(page.locator('html')).not.toHaveAttribute('data-installable', 'true'); // not just hidden by CSS: never marked installable
  await go(page, 'data');
  await expect(page.locator('.install-card')).toBeHidden();
  await page.waitForTimeout(500);
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
});

test('JSON backup is written to the cache folder and handed to the share sheet', async ({ page }) => {
  await openApp(page);
  await addRecord(page, { type: 'income', amount: 1000, note: 'Allowance' });
  await go(page, 'data');
  await expect(page.locator('body')).toContainText('Last backup: never');
  await page.getByRole('button', { name: 'Export backup' }).click();
  await expect(page.locator('#toast')).toHaveText('Backup saved');

  const { written, shared } = await native(page);
  expect(written).toHaveLength(1);
  expect(written[0].path).toMatch(/^pitalaan-backup-\d{4}-\d{2}-\d{2}\.json$/);
  expect(written[0].directory).toBe('CACHE');
  const backup = JSON.parse(Buffer.from(written[0].data, 'base64').toString('utf8')); // data is base64 text
  expect(backup.app).toBe('spending-tracker');
  expect(backup.transactions).toHaveLength(1);
  expect(shared).toHaveLength(1);
  expect(shared[0].url).toBe(`file:///cache/${written[0].path}`);
  await expect(page.locator('body')).not.toContainText('Last backup: never');
});

test('closing the share sheet does not count as a backup', async ({ page }) => {
  await openApp(page);
  await addRecord(page, { amount: 50 });
  await go(page, 'data');
  await page.evaluate(() => { window.__native.cancelShare = true; });
  await page.getByRole('button', { name: 'Export backup' }).click();
  await expect.poll(async () => (await native(page)).shared.length).toBe(1);
  await expect(page.locator('#toast')).not.toHaveText('Backup saved');
  await expect(page.locator('body')).toContainText('Last backup: never');
});

test('CSV and Excel exports also go through the share sheet', async ({ page }) => {
  await openApp(page);
  await addRecord(page, { type: 'income', amount: 100 });
  await go(page, 'data');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  await page.getByRole('button', { name: 'Export Excel' }).click();
  await expect.poll(async () => (await native(page)).shared.length).toBe(2);
  const { written } = await native(page);
  expect(written[0].path).toMatch(/\.csv$/);
  expect(Buffer.from(written[0].data, 'base64').toString('utf8')).toContain('Date,Type,Category,Note,Amount');
  expect(written[1].path).toMatch(/\.xlsx$/);
  expect(Buffer.from(written[1].data, 'base64').subarray(0, 2).toString()).toBe('PK'); // a ZIP file, as .xlsx must be
});

test('the phone Back button: closes the form, then goes back, then exits', async ({ page }) => {
  await openApp(page);
  const pressBack = (canGoBack) => page.evaluate((c) => window.__native.listeners.backButton({ canGoBack: c }), canGoBack);

  await page.locator('.fab').click();
  await expect(page.locator('#txDialog')).toBeVisible();
  await pressBack(false);
  await expect(page.locator('#txDialog')).toBeHidden();
  expect(await page.evaluate(() => window.__native.exited)).toBe(false);

  await go(page, 'budget');
  await expect(page).toHaveURL(/#\/budget$/);
  await pressBack(true);
  await expect(page).not.toHaveURL(/#\/budget$/);

  await pressBack(false);
  expect(await page.evaluate(() => window.__native.exited)).toBe(true);
});
