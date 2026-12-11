import { test, expect, type Locator } from "@playwright/test";

test("production server: create school, enter by identifier from independent device, create class and deliver support", async ({
  page,
  browser,
}) => {
  const suffix = Date.now().toString(36);
  const schoolCode = `school-${suffix}`;
  const classCode = `class-${suffix}`;
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/auth");
  await page.getByPlaceholder("نام کاربری یا ایمیل").fill("navid.sad.1391");
  await page.locator("input[type=password]").fill("browser-server-test-secret");
  await page.getByRole("button", { name: "ورود به حساب", exact: true }).click();
  await expect(page).not.toHaveURL(/\/auth$/);
  await page.goto("/dashboard/schools");
  await page.getByRole("button", { name: "ساخت مدرسه", exact: true }).click();
  const form = page.getByRole("form", { name: "ساخت مدرسه", exact: true });
  for (const [label, value] of [
    ["نام مدرسه", "مدرسه سروری"],
    ["شناسه مدرسه", schoolCode],
    ["تعداد کلاس مجاز", "۲"],
    ["تعداد کل دانش‌آموز", "۳۰"],
    ["نام مدیر مدرسه", "مدیر سروری"],
    ["نام کاربری مدیر", `manager-${suffix}`],
    ["رمز مدیر مدرسه", "manager-test-secret"],
  ]) {
    const input = form.getByLabel(label, { exact: true });
    await input.pressSequentially(value, { delay: 8 });
    await expect(input).toHaveValue(value);
    await expect(input).toBeFocused();
  }
  await form.getByRole("button", { name: "ساخت مدرسه", exact: true }).click();
  await expect(
    page
      .getByTestId("entry-identifier")
      .filter({ hasText: schoolCode })
      .first(),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: /لینک مدرسه/ })).toHaveCount(0);
  const managerContext = await browser.newContext();
  const studentContext = await browser.newContext();
  try {
    const manager = await managerContext.newPage();
    manager.on("pageerror", (e) => errors.push(e.message));
    await manager.goto("http://127.0.0.1:5176/manager-gate");
    const gate = manager.getByRole("form", { name: "ورود مدیر مدرسه" });
    await gate.getByLabel("شناسه مدرسه", { exact: true }).fill(schoolCode);
    await gate
      .getByLabel("نام کاربری مدیر", { exact: true })
      .fill(`manager-${suffix}`);
    await gate
      .getByLabel("رمز مدیر مدرسه", { exact: true })
      .fill("manager-test-secret");
    await gate
      .getByRole("button", { name: "ورود به مدرسه", exact: true })
      .click();
    await expect(
      manager.getByRole("region", { name: "مدارس", exact: true }),
    ).toContainText("مدرسه سروری");
    await expect(
      manager.getByRole("button", { name: "ساخت مدرسه", exact: true }),
    ).toHaveCount(0);
    await manager
      .getByRole("button", { name: "ساخت کلاس مدرسه", exact: true })
      .click();
    const cls = manager.getByRole("form", {
      name: "ساخت کلاس مدرسه",
      exact: true,
    });
    for (const [label, value] of [
      ["عنوان کلاس مدرسه", "کلاس سروری مستقل"],
      ["شناسه کلاس مدرسه", classCode],
      ["نام معلم کلاس", "معلم سروری"],
      ["نام کاربری معلم کلاس", "test-teacher"],
      ["رمز معلم کلاس", "teacher-test-secret"],
      ["ظرفیت کلاس", "۳۰"],
    ])
      await cls.getByLabel(label, { exact: true }).fill(value);
    await cls
      .getByRole("button", { name: "ساخت کلاس مدرسه", exact: true })
      .click();
    await expect(
      manager.getByTestId("entry-identifier").filter({ hasText: classCode }),
    ).toBeVisible();
    await expect(
      manager.getByRole("link", { name: "لینک کلاس", exact: true }),
    ).toHaveCount(0);
    await manager
      .getByRole("button", { name: "پشتیبانی", exact: true })
      .click();
    const support = manager.getByRole("region", { name: "گفتگو با پشتیبانی" });
    await support.getByLabel("پیام شما").fill(`پیام مشترک ${suffix}`);
    await support
      .getByRole("button", { name: "ارسال پیام", exact: true })
      .click();
    await expect(support).toContainText("شماره پیگیری:");
    const student = await studentContext.newPage();
    student.on("pageerror", (e) => errors.push(e.message));
    await student.goto("http://127.0.0.1:5176/student-gate");
    await student.locator("input").fill(classCode);
    await student.getByRole("button", { name: /ورود به کلاس/ }).click();
    await expect(
      student.getByRole("heading", { name: "کلاس سروری مستقل", exact: true }),
    ).toBeVisible();
    expect(
      await student.evaluate(() => localStorage.getItem("novara_static_db_v1")),
    ).toBeNull();
    await page.goto("/dashboard/support");
    await expect(
      page.getByText(`پیام مشترک ${suffix}`, { exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByText(`پیام مشترک ${suffix}`, { exact: true }),
    ).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await managerContext.close();
    await studentContext.close();
  }
});
