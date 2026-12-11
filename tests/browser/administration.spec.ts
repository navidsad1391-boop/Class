import { administrationFixture } from '../fixtures/administration';
import { test, expect, type Locator, type Page } from '@playwright/test';

async function setupFixture(page: Page) {
  await page.goto('/#/auth');
  await page.waitForFunction(() => Boolean(localStorage.getItem('novara_static_db_v1')));
  const raw = await page.evaluate(() => localStorage.getItem('novara_static_db_v1'));
  const fixture = administrationFixture(JSON.parse(raw!));
  await page.evaluate((db) => localStorage.setItem('novara_static_db_v1', JSON.stringify(db)), fixture);
}

async function login(page: Page, role: 'admin' | 'creator' | 'manager' | 'student') {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // No test publishes real class metadata or contacts third-party services.
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return url.hostname === '127.0.0.1' || url.hostname === 'localhost' ? route.continue() : route.abort();
  });
  await setupFixture(page);
  await page.getByPlaceholder('نام کاربری یا ایمیل').fill(role === 'creator' ? 'navid.sad.1391' : `${role}@novara.ir`);
  await page.locator('input[type="password"]').fill(role === 'creator' ? 'test-creator-password' : '123456');
  await page.getByRole('button', { name: 'ورود به حساب', exact: true }).click();
  await expect(page).not.toHaveURL(/#\/auth/);
  return errors;
}

async function typeAndKeepFocus(input: Locator, text: string) {
  await input.scrollIntoViewIfNeeded();
  await input.click();
  await input.evaluate((element) => { element.setAttribute('data-focus-probe', 'original'); });
  // Actual keyboard/input events, not React state injection or only fill().
  await input.pressSequentially(text, { delay: 10 });
  await expect(input).toHaveValue(text);
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute('data-focus-probe', 'original');
}

test('admin package fields keep typed text, composition, and submit the same data', async ({ page }) => {
  const errors = await login(page, 'admin');
  await page.goto('/#/dashboard/admin');
  await page.getByRole('button', { name: 'ساخت پکیج', exact: true }).click();
  const form = page.getByRole('form', { name: 'ساخت پکیج' });
  await typeAndKeepFocus(form.getByLabel('نام پکیج', { exact: true }), 'پکیج آزمایشی abc');
  await typeAndKeepFocus(form.getByLabel('شناسه پکیج'), 'test-package');
  await typeAndKeepFocus(form.getByLabel('قیمت (تومان)'), '۴۵۰۰۰۰');
  await typeAndKeepFocus(form.getByLabel('تعداد کلاس پکیج'), '۳');
  await typeAndKeepFocus(form.getByLabel('دانش‌آموز در کلاس'), '۳۰');
  await typeAndKeepFocus(form.getByLabel('مدت (ماه)'), '۶');
  await typeAndKeepFocus(form.getByLabel('ویژگی‌ها (با ویرگول جدا کنید)'), 'ضبط، تخته');
  await expect(form.getByLabel('نام پکیج', { exact: true })).toHaveValue('پکیج آزمایشی abc');
  await form.getByRole('button', { name: 'ساخت پکیج', exact: true }).click();
  await expect(page.getByRole('region', { name: 'پکیج‌های موجود' })).toContainText('پکیج آزمایشی abc');
  await page.reload();
  await expect(page.getByRole('region', { name: 'پکیج‌های موجود' })).toContainText('پکیج آزمایشی abc');
  expect(errors).toEqual([]);
});

test('creator forms are independent; school draft survives other updates and creates a school', async ({ page }) => {
  const errors = await login(page, 'creator');
  await page.goto('/#/dashboard/schools');
  await page.getByRole('button', { name: 'ساخت مدرسه', exact: true }).click();
  const form = page.getByRole('form', { name: 'ساخت مدرسه', exact: true });
  for (const [label, value] of [
    ['نام مدرسه', 'مدرسه نوین abc'], ['شناسه مدرسه', 'new-school'], ['تعداد کلاس مجاز', '۳'],
    ['تعداد کل دانش‌آموز', '۹۰'], ['نام مدیر مدرسه', 'مدیر آزمایشی'], ['نام کاربری مدیر', 'school-test@example.test'], ['رمز مدیر مدرسه', 'pass-test-123'],
  ]) await typeAndKeepFocus(form.getByLabel(label, { exact: true }), value);
  await page.getByRole('button', { name: 'ساخت کلاس تکی', exact: true }).click();
  const standalone = page.getByRole('form', { name: 'ساخت کلاس تکی', exact: true });
  await typeAndKeepFocus(standalone.getByLabel('عنوان کلاس', { exact: true }), 'کلاس مستقل');
  await page.getByRole('region', { name: 'حساب معلم', exact: true }).getByRole('button', { name: 'ساخت حساب معلم', exact: true }).click();
  await expect(form.getByLabel('نام مدرسه', { exact: true })).toHaveValue('مدرسه نوین abc');
  await expect(standalone.getByLabel('عنوان کلاس', { exact: true })).toHaveValue('کلاس مستقل');
  await form.getByRole('button', { name: 'ساخت مدرسه', exact: true }).click();
  await expect(page.getByRole('region', { name: 'مدارس', exact: true })).toContainText('مدرسه نوین abc');
  await expect(page.getByTestId('entry-identifier').filter({hasText:'new-school'}).first()).toBeVisible();
  await expect(page.getByRole('link', {name:/لینک مدرسه/})).toHaveCount(0);
  await expect(standalone.getByLabel('عنوان کلاس', { exact: true })).toHaveValue('کلاس مستقل');
  await expect(page.getByRole('button', { name: 'ساخت کلاس مدرسه', exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('failed validation and cancel/reopen do not erase a typed draft', async ({ page }) => {
  const errors = await login(page, 'admin');
  await page.goto('/#/dashboard/admin');
  await page.getByRole('button', { name: 'ساخت پکیج', exact: true }).click();
  const form = page.getByRole('form', { name: 'ساخت پکیج' });
  for (const [label, value] of [['نام پکیج', 'حفظ نوشته'], ['شناسه پکیج', 'keep-draft'], ['قیمت (تومان)', 'اشتباه'], ['تعداد کلاس پکیج', '۱'], ['دانش‌آموز در کلاس', '۳۰'], ['مدت (ماه)', '۱']]) {
    await form.getByLabel(label, { exact: true }).fill(value);
  }
  await form.getByRole('button', { name: 'ساخت پکیج', exact: true }).click();
  await expect(form.getByRole('alert')).toContainText('قیمت');
  await expect(form.getByLabel('نام پکیج', { exact: true })).toHaveValue('حفظ نوشته');
  await form.getByRole('button', { name: 'لغو', exact: true }).click();
  await page.getByRole('button', { name: 'ساخت پکیج', exact: true }).click();
  await expect(form.getByLabel('نام پکیج', { exact: true })).toHaveValue('حفظ نوشته');
  expect(errors).toEqual([]);
});

test('manager uses the same working account form without creator controls', async ({ page }) => {
  const errors = await login(page, 'manager');
  await page.goto('/#/dashboard/manager');
  await expect(page.getByRole('button', { name: 'ساخت مدرسه', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'ساخت کلاس تکی', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'ساخت حساب معلم', exact: true }).click();
  const form = page.getByRole('form', { name: 'ساخت حساب معلم' });
  await typeAndKeepFocus(form.getByLabel('نام معلم', { exact: true }), 'معلم جدید');
  await typeAndKeepFocus(form.getByLabel('ایمیل معلم', { exact: true }), 'new-teacher@example.test');
  await typeAndKeepFocus(form.getByLabel('رمز معلم', { exact: true }), 'secret-test');
  await form.getByRole('button', { name: 'ساخت حساب معلم', exact: true }).click();
  await expect(page.getByRole('region', { name: 'حساب‌های موجود' })).toContainText('معلم جدید');
  expect(errors).toEqual([]);
});

test('Persian IME composition keeps the same school input and focus', async ({ page, context }) => {
  const errors = await login(page, 'creator');
  await page.goto('/#/dashboard/schools');
  await page.getByRole('button', { name: 'ساخت مدرسه', exact: true }).click();
  const input = page.getByRole('form', { name: 'ساخت مدرسه', exact: true }).getByLabel('نام مدرسه', { exact: true });
  await input.click();
  const session = await context.newCDPSession(page);
  await session.send('Input.imeSetComposition', { text: 'مدر', selectionStart: 3, selectionEnd: 3 });
  await expect(input).toHaveValue('مدر');
  await session.send('Input.insertText', { text: 'مدرسه' });
  await expect(input).toHaveValue('مدرسه');
  await expect(input).toBeFocused();
  expect(errors).toEqual([]);
});

test('room editor uses the same controlled field and still accepts Persian typing', async ({ page }) => {
  const errors = await login(page, 'creator');
  await page.goto('/#/dashboard/rooms');
  await page.getByRole('button', { name: 'ساخت اتاق جدید', exact: true }).click();
  await typeAndKeepFocus(page.getByLabel('عنوان اتاق *', { exact: true }), 'اتاق آزمایشی abc');
  expect(errors).toEqual([]);
});

test('admin manual capacity editor accepts Persian digits without browser prompts', async ({ page }) => {
  const errors = await login(page, 'admin');
  await page.goto('/#/dashboard/admin');
  await page.getByRole('button', { name: 'تنظیم ظرفیت', exact: true }).first().click();
  const form = page.getByRole('form', { name: 'تنظیم ظرفیت' });
  await typeAndKeepFocus(form.getByLabel('حداکثر کلاس', { exact: true }), '۱۰');
  await typeAndKeepFocus(form.getByLabel('حداکثر دانش‌آموز', { exact: true }), '۳۰۰');
  await form.getByRole('button', { name: 'تنظیم ظرفیت', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('ظرفیت ذخیره شد.');
  expect(errors).toEqual([]);
});

test.describe('real manager APK edition routing', () => {
  test.use({ userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7; wv) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36 NavidClassAndroid/2.1.10 NavidClassEdition/manager' });
  test('school gate authenticates the assigned manager, not a classroom teacher', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await setupFixture(page);
    await page.goto('/#/manager-gate?school=manager-school');
    const form = page.getByRole('form', { name: 'ورود مدیر مدرسه' });
    await expect(form.getByLabel('شناسه مدرسه')).toHaveValue('manager-school');
    await typeAndKeepFocus(form.getByLabel('نام کاربری مدیر', { exact: true }), 'manager@novara.ir');
    await typeAndKeepFocus(form.getByLabel('رمز مدیر مدرسه', { exact: true }), '123456');
    await form.getByRole('button', { name: 'ورود به مدرسه', exact: true }).click();
    await expect(page.getByRole('region', { name: 'مدارس', exact: true })).toContainText('manager-school');
    await expect(page.getByRole('button', { name: 'ساخت مدرسه', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'ساخت کلاس تکی', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'خرید / تمدید بسته', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'ویرایش مدرسه و ورود مدیر', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'ساخت حساب معلم', exact: true })).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test('regression: package name no longer snaps back to empty after each keystroke', async ({ page }) => {
  await login(page, 'admin');
  await page.goto('/#/dashboard/admin');
  // Works against the old UI as well: it failed here with actual value "".
  await page.getByRole('button', { name: /^(افزودن پکیج|ساخت پکیج)$/ }).click();
  const name = page.locator('form input').first();
  await name.pressSequentially('abc');
  await expect(name).toHaveValue('abc');
});

test('standalone class accepts all fields and returns a persistent link', async ({ page }) => {
  const errors = await login(page, 'creator');
  await page.goto('/#/dashboard/schools');
  await page.getByRole('button', { name: 'ساخت کلاس تکی', exact: true }).click();
  const form = page.getByRole('form', { name: 'ساخت کلاس تکی', exact: true });
  await typeAndKeepFocus(form.getByLabel('عنوان کلاس', { exact: true }), 'کلاس ریاضی abc');
  await typeAndKeepFocus(form.getByLabel('شناسه کلاس', { exact: true }), 'typed-room');
  await form.getByLabel('معلم', { exact: true }).selectOption({ label: 'معلم آزمایشی' });
  await typeAndKeepFocus(form.getByLabel('رمز ورود معلم به کلاس', { exact: true }), 'class-pass');
  await typeAndKeepFocus(form.getByLabel('تعداد دانش‌آموز', { exact: true }), '۲۵');
  await form.getByRole('button', { name: 'ساخت کلاس تکی', exact: true }).click();
  await expect(page.getByTestId('entry-identifier').filter({hasText:'typed-room'})).toBeVisible({timeout:15000});
  expect(errors).toEqual([]);
});

test('legacy encrypted handoff remains compatible; new UI shares identifiers only', async ({ page, browser }) => {
  const errors = await login(page, 'creator');
  await page.goto('/#/dashboard/schools');
  await page.getByRole('button', { name: 'ساخت مدرسه', exact: true }).click();
  const form = page.getByRole('form', { name: 'ساخت مدرسه', exact: true });
  for (const [label, value] of [
    ['نام مدرسه', 'مدرسه مستقل'], ['شناسه مدرسه', 'separate-school'], ['تعداد کلاس مجاز', '۲'], ['تعداد کل دانش‌آموز', '۶۰'],
    ['نام مدیر مدرسه', 'مدیر مستقل'], ['نام کاربری مدیر', 'separate-manager@example.test'], ['رمز مدیر مدرسه', 'manager-secret-xyz'],
  ]) await form.getByLabel(label, { exact: true }).fill(value);
  await form.getByRole('button', { name: 'ساخت مدرسه', exact: true }).click();
  await expect(page.getByTestId('entry-identifier').filter({hasText:'separate-school'}).first()).toBeVisible();
  const schoolLink = await page.evaluate(() => {const s=JSON.parse(localStorage.getItem('novara_static_db_v1')!).schools.find((s:any)=>s.slug==='separate-school');return `${location.origin}/#/manager-gate?school=${s.slug}&invite=${encodeURIComponent(s.invite_code)}`;});
  expect(schoolLink).toContain('/manager-gate?school=separate-school&invite=');
  expect(schoolLink).not.toContain('manager-secret-xyz');
  const managerContext = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Linux; Android 13; wv) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36 NavidClassEdition/manager',
  });
  const guestContext = await browser.newContext();
  for (const context of [managerContext, guestContext]) await context.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  try {
    const manager = await managerContext.newPage();
    manager.on('pageerror', (error) => errors.push(error.message));
    await manager.goto('http://127.0.0.1:5175/#/manager-gate');
    const gate = manager.getByRole('form', { name: 'ورود مدیر مدرسه' });
    await gate.getByLabel('شناسه مدرسه').fill(schoolLink!);
    await gate.getByLabel('نام کاربری مدیر', { exact: true }).fill('separate-manager@example.test');
    await gate.getByLabel('رمز مدیر مدرسه', { exact: true }).fill('wrong-password');
    await gate.getByRole('button', { name: 'ورود به مدرسه', exact: true }).click();
    await expect(gate.getByRole('alert')).toContainText('رمز');
    await gate.getByLabel('رمز مدیر مدرسه', { exact: true }).fill('manager-secret-xyz');
    await gate.getByRole('button', { name: 'ورود به مدرسه', exact: true }).click();
    await expect(manager.getByRole('region', { name: 'مدارس', exact: true })).toContainText('مدرسه مستقل');
    await manager.getByRole('button', { name: 'ساخت کلاس مدرسه', exact: true }).click();
    const classroom = manager.getByRole('form', { name: 'ساخت کلاس مدرسه', exact: true });
    await expect(classroom.getByRole('combobox')).toHaveCount(0);
    for (const [label, value] of [['عنوان کلاس مدرسه', 'ریاضی هفتم مستقل'], ['شناسه کلاس مدرسه', 'separate-math'], ['نام معلم کلاس', 'معلم ریاضی'], ['نام کاربری معلم کلاس', 'math-teacher'], ['رمز معلم کلاس', 'math-pass-xyz'], ['ظرفیت کلاس', '۳۰']]) {
      await typeAndKeepFocus(classroom.getByLabel(label, { exact: true }), value);
    }
    await classroom.getByRole('button', { name: 'ساخت کلاس مدرسه', exact: true }).click();
    await expect(manager.getByTestId('entry-identifier').filter({hasText:'separate-math'})).toBeVisible({timeout:15000});
    const target = await manager.evaluate(() => {const r=JSON.parse(localStorage.getItem('novara_static_db_v1')!).rooms.find((r:any)=>r.slug==='separate-math');return `${location.origin}/#/c/${r.slug}?c=${encodeURIComponent(r.share_code)}`;});
    expect(target).toContain('/c/separate-math?c=');
    const guest = await guestContext.newPage();
    guest.on('pageerror', (error) => errors.push(error.message));
    await guest.goto(target!);
    await expect(guest.getByRole('heading', { name: 'ریاضی هفتم مستقل', exact: true })).toBeVisible();
    await expect(guest.getByRole('heading', { name: 'اتاق یافت نشد', exact: true })).toHaveCount(0);
    await expect(guest.getByText('مدرسه مستقل', { exact: false })).toBeVisible();
    await expect(manager.getByRole('button', { name: 'خرید / تمدید بسته', exact: true })).toHaveCount(0);
    await manager.getByRole('button', { name: 'تغییر ظرفیت شرکت‌کنندگان کلاس', exact: true }).click();
    const allocation = manager.getByRole('form', { name: 'تغییر ظرفیت شرکت‌کنندگان کلاس', exact: true });
    await allocation.getByLabel('ظرفیت شرکت‌کنندگان کلاس', { exact: true }).fill('۶۱');
    await allocation.getByRole('button', { name: 'تغییر ظرفیت شرکت‌کنندگان کلاس', exact: true }).click();
    await expect(allocation.getByRole('alert')).toContainText('ظرفیت کل');
    await expect(allocation.getByLabel('ظرفیت شرکت‌کنندگان کلاس', { exact: true })).toHaveValue('۶۱');
    await allocation.getByLabel('ظرفیت شرکت‌کنندگان کلاس', { exact: true }).fill('۳۵');
    await allocation.getByRole('button', { name: 'تغییر ظرفیت شرکت‌کنندگان کلاس', exact: true }).click();
    await expect(manager.getByRole('region', { name: 'کلاس‌های مدرسه', exact: true })).toContainText('۳۵ نفر');
    // Reset the forgotten manager password in creator storage; send only the new link.
    const schoolCard = page.getByRole('region', { name: 'مدارس', exact: true }).locator('article').filter({ has: page.getByText('separate-school', { exact: true }) });
    await schoolCard.getByRole('button', { name: 'ویرایش مدرسه و ورود مدیر', exact: true }).click();
    const edit = schoolCard.getByRole('form', { name: 'ویرایش مدرسه و ورود مدیر', exact: true });
    await edit.getByLabel('نام مدرسه', { exact: true }).fill('مدرسه مستقل ویرایش‌شده');
    await edit.getByLabel('نام کاربری مدیر', { exact: true }).fill('reset-manager');
    await edit.getByLabel('رمز جدید مدیر (اختیاری)', { exact: true }).fill('reset-manager-secret');
    await edit.getByRole('button', { name: 'ویرایش مدرسه و ورود مدیر', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'اطلاعات مدرسه ذخیره شد' })).toBeVisible();
    const updatedLink = await page.evaluate(() => {const s=JSON.parse(localStorage.getItem('novara_static_db_v1')!).schools.find((s:any)=>s.slug==='separate-school');return `${location.origin}/#/manager-gate?school=${s.slug}&invite=${encodeURIComponent(s.invite_code)}`;});
    await manager.getByRole('button', { name: 'خروج', exact: true }).click();
    await manager.goto(updatedLink!);
    const updatedGate = manager.getByRole('form', { name: 'ورود مدیر مدرسه' });
    await updatedGate.getByLabel('نام کاربری مدیر', { exact: true }).fill('reset-manager');
    await updatedGate.getByLabel('رمز مدیر مدرسه', { exact: true }).fill('reset-manager-secret');
    await updatedGate.getByRole('button', { name: 'ورود به مدرسه', exact: true }).click();
    await expect(manager.getByRole('region', { name: 'مدارس', exact: true })).toContainText('مدرسه مستقل ویرایش‌شده');
    await expect(manager.getByRole('region', { name: 'کلاس‌های مدرسه', exact: true })).toContainText('ریاضی هفتم مستقل');
    await expect(manager.getByRole('region', { name: 'کلاس‌های مدرسه', exact: true })).toContainText('۳۵ نفر');
    expect(errors).toEqual([]);
  } finally { await managerContext.close(); await guestContext.close(); }
});

test('system admin sees creation controls and can create a school without switching accounts', async ({ page }) => {
  const errors = await login(page, 'admin');
  await page.goto('/#/dashboard/schools');
  await expect(page.getByRole('button', { name: 'ساخت کلاس تکی', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'ساخت مدرسه', exact: true }).click();
  const form = page.getByRole('form', { name: 'ساخت مدرسه', exact: true });
  for (const [label, value] of [
    ['نام مدرسه', 'مدرسه مدیر سیستم'], ['شناسه مدرسه', 'admin-school'], ['تعداد کلاس مجاز', '۲'], ['تعداد کل دانش‌آموز', '۶۰'],
    ['نام مدیر مدرسه', 'مدیر مدرسه جدید'], ['نام کاربری مدیر', 'admin-created-manager@example.test'], ['رمز مدیر مدرسه', 'new-manager-secret'],
  ]) await typeAndKeepFocus(form.getByLabel(label, { exact: true }), value);
  await form.getByRole('button', { name: 'ساخت مدرسه', exact: true }).click();
  await expect(page.getByRole('region', { name: 'مدارس', exact: true })).toContainText('مدرسه مدیر سیستم');
  await expect(page.getByTestId('entry-identifier').filter({hasText:'admin-school'}).first()).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'ساخت مدرسه', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('school edit keeps typing stable, resets forgotten credentials and persists changed limits', async ({ page }) => {
  const errors = await login(page, 'admin');
  await page.goto('/#/dashboard/schools');
  // Select by the seeded slug so this test does not rely on display-name spelling.
  const school = page.getByRole('region', { name: 'مدارس', exact: true }).locator('article').filter({ has: page.getByText('manager-school', { exact: true }) });
  await school.getByRole('button', { name: 'ویرایش مدرسه و ورود مدیر', exact: true }).click();
  const form = school.getByRole('form', { name: 'ویرایش مدرسه و ورود مدیر', exact: true });
  for (const [label, value] of [['نام مدرسه', 'مدرسه اصلاح‌شده'], ['شناسه مدرسه', 'edited-school'], ['تعداد کلاس مجاز', '۴'], ['ظرفیت کل دانش‌آموزان مدرسه', '۱۲۰'], ['نام مدیر مدرسه', 'مدیر اصلاح‌شده'], ['نام کاربری مدیر', 'edited-manager'], ['رمز جدید مدیر (اختیاری)', 'reset-secret-123']]) {
    const input = form.getByLabel(label, { exact: true });
    await input.fill('');
    await typeAndKeepFocus(input, value);
  }
  await form.getByRole('button', { name: 'ویرایش مدرسه و ورود مدیر', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('اطلاعات مدرسه ذخیره شد');
  await page.reload();
  const updated = page.getByRole('region', { name: 'مدارس', exact: true }).locator('article').filter({ has: page.getByText('edited-school', { exact: true }) });
  await expect(updated).toContainText('مدرسه اصلاح‌شده');
  await updated.getByRole('button', { name: 'ویرایش مدرسه و ورود مدیر', exact: true }).click();
  await expect(updated.getByLabel('نام کاربری مدیر', { exact: true })).toHaveValue('edited-manager@school.ir');
  await expect(updated.getByLabel('رمز جدید مدیر (اختیاری)', { exact: true })).toHaveValue('');
  await expect(updated.getByLabel('تعداد کلاس مجاز', { exact: true })).toHaveValue('4');
  expect(errors).toEqual([]);
});

test('public login has no sample accounts or exposed creator credentials; support is easy to find', async ({ page }) => {
  const errors:string[]=[]; page.on('pageerror',(e)=>errors.push(e.message));
  await page.goto('/#/auth');
  await expect(page.getByPlaceholder('نام کاربری یا ایمیل')).toHaveValue('');
  await expect(page.locator('input[type="password"]')).toHaveValue('');
  await expect(page.getByText('ورود سریع با حساب‌های دمو', { exact:false })).toHaveCount(0);
  await expect(page.getByText('استاد سارا احمدی', { exact:false })).toHaveCount(0);
  await expect(page.getByText('navid.sad.1391', { exact:false })).toHaveCount(0);
  await page.getByRole('button',{name:'پشتیبانی',exact:true}).click();
  const form=page.getByRole('form',{name:'ارسال پیام پشتیبانی'});
  await typeAndKeepFocus(form.getByLabel('نام و نام خانوادگی'),'نام خانوادگی واقعی');
  await typeAndKeepFocus(form.getByLabel('پیام شما'),'نیاز به راهنمایی دارم');
  await expect(form.getByRole('button',{name:'ارسال پیام',exact:true})).toBeDisabled();
  await expect(page.getByRole('note')).toContainText('اتصال سرور فعال نیست');
  expect(errors).toEqual([]);
});

test('creator creates an admin with explicit grants and can revoke them without form remounts', async ({page})=>{
 const errors=await login(page,'creator'); await page.goto('/#/dashboard/platform');
 const form=page.getByRole('form',{name:'ساخت ادمین برنامه'});
 await typeAndKeepFocus(form.getByLabel('نام و نام خانوادگی'),'ادمین پشتیبانی واقعی');
 await typeAndKeepFocus(form.getByLabel('نام کاربری ادمین'),'browser-support-admin');
 await typeAndKeepFocus(form.getByLabel('رمز ادمین',{exact:true}),'browser-support-secret');
 await form.getByLabel('مشاهده و پاسخ پشتیبانی',{exact:true}).check();
 await form.getByRole('button',{name:'ساخت ادمین',exact:true}).click();
 const existing=page.getByRole('form',{name:'دسترسی‌های ادمین پشتیبانی واقعی'});
 await expect(existing).toBeVisible();
 await expect(existing.getByLabel('مشاهده و پاسخ پشتیبانی',{exact:true})).toBeChecked();
 await expect(existing.getByLabel('ورود پشتیبانی به حساب کاربران',{exact:true})).not.toBeChecked();
 await existing.getByLabel('مشاهده و پاسخ پشتیبانی',{exact:true}).uncheck();
 await existing.getByRole('button',{name:'ذخیره دسترسی‌ها',exact:true}).click();
 await page.reload();
 await expect(existing.getByLabel('مشاهده و پاسخ پشتیبانی',{exact:true})).not.toBeChecked();
 expect(errors).toEqual([]);
});

test('support account correction is explicit, audited and returns to the creator account', async({page})=>{
 const errors=await login(page,'student');
 // Explicit local fixture for the support UI. Server persistence is tested separately against real HTTP/SQLite.
 await page.evaluate(()=>{
   const db=JSON.parse(localStorage.getItem('novara_static_db_v1')!);
   db.tickets.push({id:151,user_id:3,ticket_number:'TK-UI-151',sender_name:'دانش‌آموز آزمایشی',subject:'اصلاح مشخصات',category:'technical',status:'open',created_at:new Date().toISOString(),messages:[{id:152,sender_name:'دانش‌آموز آزمایشی',message:'لطفاً مشخصات را اصلاح کنید',is_staff:0,created_at:new Date().toISOString()}]});
   db.nextId=153;localStorage.setItem('novara_static_db_v1',JSON.stringify(db));
 });
 await login(page,'creator'); await page.goto('/#/dashboard/support');
 await expect(page.getByText('دانش‌آموز آزمایشی • شماره حساب: 3', {exact:false})).toBeVisible();
 page.once('dialog',(dialog)=>dialog.accept());
 await page.getByRole('button',{name:'ورود پشتیبانی به حساب',exact:true}).click();
 const profile=page.getByRole('form',{name:'اصلاح حساب در نشست پشتیبانی'});
 await expect(profile).toBeVisible();
 const name=profile.getByLabel('نام و نام خانوادگی'); await name.fill(''); await typeAndKeepFocus(name,'نام کاربر اصلاح‌شده');
 await profile.getByRole('button',{name:'ذخیره اصلاحات حساب'}).click();
 await expect(profile.getByRole('status')).toContainText('با ثبت سابقه');
 await page.getByRole('button',{name:'پایان پشتیبانی و بازگشت به حساب خودم'}).click();
 await expect(page).toHaveURL(/dashboard\/support/);
 const snapshot=await page.evaluate(()=>JSON.parse(localStorage.getItem('novara_static_db_v1')!));
 expect(snapshot.users.find((u:any)=>u.id===3).name).toBe('نام کاربر اصلاح‌شده');
 expect(snapshot.audit.some((entry:any)=>entry.actor_id===1&&entry.target_id===3&&entry.action==='PUT /api/auth/me')).toBeTruthy();
 expect(errors).toEqual([]);
});
