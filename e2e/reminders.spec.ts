import { expect, test } from '@playwright/test';
import { nav, newProfile } from './helpers';

test('Lern-Erinnerung: einschalten, Uhrzeit/Tage übertragen, Test-Miau, ausschalten', async ({ page, context }) => {
  await context.grantPermissions(['notifications']);
  // Push-Dienst des Browsers simulieren (im Test gibt es keinen echten Apple/Google-Push)
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { get: () => true }); // wie vom Home-Bildschirm geöffnet
    // Manche Test-Browser (Chromium-Headless-Shell) haben keine Push-Unterstützung → nachbilden
    const w = window as unknown as Record<string, unknown>;
    if (!('PushManager' in window)) {
      w.PushManager = class PushManager {};
      Object.defineProperty(ServiceWorkerRegistration.prototype, 'pushManager', { get: () => new (w.PushManager as new () => object)() });
    }
    // Erlaubnis immer „erteilt" (Test-Browser in CI melden sonst teils „blockiert")
    w.Notification = { permission: 'granted', requestPermission: async () => 'granted' };
    let sub: unknown = null;
    const fake = { endpoint: 'https://web.push.apple.com/TEST', toJSON: () => ({ endpoint: 'https://web.push.apple.com/TEST', keys: { p256dh: 'BPUB', auth: 'AUTH' } }), unsubscribe: async () => { sub = null; return true; } };
    PushManager.prototype.subscribe = async function () { sub = fake; return fake as unknown as PushSubscription; };
    PushManager.prototype.getSubscription = async function () { return sub as PushSubscription | null; };
  });
  const calls: { path: string; body: Record<string, unknown> }[] = [];
  await page.route('https://push.test/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/push/key') return route.fulfill({ json: { publicKey: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U' } });
    calls.push({ path, body: JSON.parse(route.request().postData() ?? '{}') });
    return route.fulfill({ json: { ok: true } });
  });

  await newProfile(page, 'Lea');
  await nav(page, 'Einstellungen');
  await expect(page.getByText(/(Erinnerungs-Server|Server-Adresse).*nicht eingerichtet/).first()).toBeVisible();
  await page.getByText(/Erweitert: Server-Adresse/).click();
  await page.getByPlaceholder(/workers\.dev/).fill('https://push.test');
  await page.getByRole('button', { name: 'OK' }).click();

  const sw = page.getByRole('switch', { name: 'Lern-Erinnerung' });
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => calls.find((c) => c.path === '/push/subscribe')?.body.time).toBe('18:00');

  await page.locator('#push-time').fill('07:30');
  await page.locator('#push-time').blur();
  await expect.poll(() => calls.filter((c) => c.path === '/push/subscribe').at(-1)?.body.time).toBe('07:30');
  await page.getByRole('button', { name: 'Sa' }).click();
  await expect.poll(() => (calls.filter((c) => c.path === '/push/subscribe').at(-1)?.body.days as number[])?.includes(6)).toBe(false);

  await page.getByText('🐾 Test-Miau senden').click();
  await expect.poll(() => calls.some((c) => c.path === '/push/test')).toBe(true);

  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await expect.poll(() => calls.some((c) => c.path === '/push/unsubscribe')).toBe(true);
});

test('Lern-Erinnerung: im iPhone-Browser Hinweis „Zum Home-Bildschirm“', async ({ page }) => {
  await newProfile(page, 'Ida');
  await nav(page, 'Einstellungen');
  await expect(page.getByText(/Zum Home-Bildschirm/)).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Lern-Erinnerung' })).toBeDisabled();
});
