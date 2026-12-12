import { test, expect } from '@playwright/test';

test('host-pinned bundle keeps API/support on its HTTPS origin, ignoring URL/storage overrides', async ({ page }) => {
  const configured = process.env.VITE_SERVER_URL;
  if (!configured) throw new Error('Build and run this test with VITE_SERVER_URL set. No live server is contacted.');
  const origin = new URL(configured).origin;
  const metadata = await (await page.request.get('/bundle-info.json')).json();
  expect(metadata.serverOrigin).toBe(origin);
  const requests: { url: string; method: string; body: any }[] = [];
  const errors: string[] = [];
  let ticketSaved = false;
  const ticket = { id: 1, ticket_number: 'MOCK-1', messages: [{ id: 1, sender_name: 'کاربر آزمون', message: 'پیام آزمون مسیر', is_staff: 0 }] };
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('nc_server_url', 'https://unused.invalid'));
  // This is a routing test, not a certificate/connectivity test. All external traffic is intercepted.
  await page.route('**/*', async route => {
    const request = route.request(); const url = new URL(request.url());
    if (url.origin === 'http://127.0.0.1:5177') { await route.continue(); return; }
    if (url.pathname.startsWith('/api/')) {
      requests.push({ url: request.url(), method: request.method(), body: request.postDataJSON() });
      expect(url.origin).toBe(origin);
      const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Authorization,Content-Type,X-Support-Receipt,X-NOVARA-Edition' };
      if (request.method() === 'OPTIONS') { await route.fulfill({ status: 204, headers }); return; }
      if (url.pathname === '/api/support/tickets' && request.method() === 'POST') ticketSaved = true;
      const body = url.pathname === '/api/support/tickets' && request.method() === 'POST'
        ? { storage: 'server', receipt: 'mock-receipt-not-a-secret', ticket }
        : url.pathname === '/api/support/tickets' ? { tickets: ticketSaved ? [ticket] : [] } : {};
      await route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify(body) }); return;
    }
    await route.abort();
  });
  await page.goto('/?server=off#/auth');
  await page.getByRole('button', { name: 'پشتیبانی', exact: true }).click();
  const panel = page.getByRole('region', { name: 'گفتگو با پشتیبانی' });
  await expect(panel.getByRole('note')).toHaveCount(0);
  await panel.getByLabel('نام و نام خانوادگی', { exact: true }).fill('کاربر آزمون');
  await panel.getByLabel('پیام شما').fill('پیام آزمون مسیر');
  await expect(panel.getByRole('button', { name: 'ارسال پیام', exact: true })).toBeEnabled();
  await panel.getByRole('button', { name: 'ارسال پیام', exact: true }).click();
  await expect(panel).toContainText('شماره پیگیری: MOCK-1');
  expect(requests.some(r => r.method === 'POST' && r.url === `${origin}/api/support/tickets`)).toBe(true);
  await page.goto('/?server=https://unused.invalid#/auth');
  await expect(page.getByPlaceholder('نام کاربری یا ایمیل')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('novara_static_db_v1'))).toBeNull();
  expect(errors).toEqual([]);
});
