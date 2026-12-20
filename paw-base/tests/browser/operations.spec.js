import { test, expect } from "@playwright/test";

test("original command center, explicit solo practice, editable mission and animated tools", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /قهرمانِ مأموریت بعدی/ }),
  ).toBeVisible();
  await expect(page.locator("canvas")).toBeVisible();
  await page.locator("#practice").click();
  await expect(page.locator("#connection")).toHaveText("تمرین تک‌نفره");
  await page.locator('[data-role="fire"]').click();
  await page.locator("#team-next").click();
  const title = page.locator("#mission-title");
  await title.pressSequentially("نجات در جنگل", { delay: 20 });
  await expect(title).toBeFocused();
  await expect(title).toHaveValue("نجات در جنگل");
  // Add objects with real scene canvas pointer events.
  const canvas = page.locator("#editor-canvas");
  await canvas.click({ position: { x: 140, y: 180 } });
  await expect(page.locator(".object-row")).toHaveCount(1);
  await page.locator("#object-scale").fill("1.5");
  await page.locator('[data-move="0.3,0"]').click();
  await page.locator("#save-mission").click();
  await page.locator("#alarm").click();
  await expect(page.locator("#alarm-layer")).toBeVisible();
  await page.locator("#alarm-close").click();
  await page.locator('[data-page="field"]').click();
  await page.locator("#arrive").click();
  await expect(page.locator("#arrive")).toContainText("رسیدنت ثبت شد");
  await page.locator('[data-tool="water"]').click();
  await page.locator("#use-tool").click();
  await page.screenshot({
    path: `test-results/practice-${test.info().project.name}.png`,
    fullPage: true,
  });
  expect(errors).toEqual([]);
});
test("two independent devices synchronize group roles, saved mission, alarm, and arrival", async ({
  page,
  browser,
}) => {
  await page.goto("/");
  await page.locator("#create-base").click();
  await page.locator("#player-name").fill("فرمانده تست");
  await page.locator("#base-name").fill("پایگاه مشترک");
  await page.locator("#entry-submit").click();
  await expect(page.locator(".code-card b")).toBeVisible();
  const code = await page.locator(".code-card b").innerText();
  const context = await browser.newContext();
  const member = await context.newPage();
  try {
    await member.goto("http://127.0.0.1:4102");
    await member.locator("#join-base").click();
    await member.locator("#player-name").fill("امدادگر دوم");
    await member.locator("#base-code").fill(code);
    await member.locator("#entry-submit").click();
    await expect(page.locator("#members-list")).toContainText("امدادگر دوم");
    await member.locator('[data-role="sea"]').click();
    await expect(page.locator("#members-list")).toContainText("امدادگر دریا");
    await page.locator("#team-next").click();
    await page.locator("#mission-title").fill("نجات روی پل");
    await page.locator("#mission-desc").fill("همگی با هم کمک می‌کنیم");
    await page.locator("#save-mission").click();
    await page.locator("#alarm").click();
    await expect(member.locator("#alarm-layer")).toBeVisible();
    await member.locator("#alarm-close").click();
    await member.locator("#team-next").click();
    await expect(member.locator("#body h1")).toHaveText("نجات روی پل");
    await member.locator("#arrive").click();
    await page.locator("#alarm-close").click();
    await expect(page.locator("#members-list")).toContainText(
      "به مأموریت رسید",
    );
  } finally {
    await context.close();
  }
});
