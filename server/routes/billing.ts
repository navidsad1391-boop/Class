import { hasPermission } from '../../src/utils/permissions.ts';
import { Router } from 'express';
import { db } from '../db.ts';
import { ALL_CATALOG, findPlanForCheckout } from '../plans.ts';
import { optionalAuth, requireAuth, requireStaff, type AuthedRequest } from '../auth.ts';

const router = Router();

router.use(optionalAuth, (req: AuthedRequest, res, next) => {
  if (req.method.toUpperCase() !== 'GET' && !hasPermission(req.user, 'billing_manage')) {
    res.status(403).json({ error: 'خرید و تغییر اشتراک فقط برای سازنده یا مدیر سیستم مجاز است.' });
    return;
  }
  const ed = String(req.headers['x-novara-edition'] || '').toLowerCase();
  if ((ed === 'teacher' || ed === 'student' || ed === 'manager') && req.method.toUpperCase() !== 'GET') {
    res.status(403).json({ error: 'تغییر یا خرید اشتراک فقط از طریق نسخه سازنده مجاز است.' });
    return;
  }
  next();
});

router.get('/plans', (_req, res) => {
  res.json({ catalog: ALL_CATALOG });
});

router.post('/coupons/validate', (req, res) => {
  const { code, amount, target } = req.body || {};
  const clean = String(code || '').trim().toUpperCase();
  if (!clean) {
    res.status(400).json({ error: 'کد تخفیف را وارد کنید.' });
    return;
  }
  const row = db.prepare('SELECT * FROM coupons WHERE code = ? AND active = 1').get(clean) as
    | { id: number; code: string; discount_type: string; discount_value: number; max_uses: number; used_count: number; applies_to: string }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'کد تخفیف معتبر نیست یا غیرفعال شده است.' });
    return;
  }
  if (row.used_count >= row.max_uses) {
    res.status(400).json({ error: 'سقف استفاده از این کد تخفیف به پایان رسیده است.' });
    return;
  }
  if (target && row.applies_to !== 'all' && row.applies_to !== target) {
    res.status(400).json({ error: 'این کد تخفیف برای این نوع خرید قابل اعمال نیست.' });
    return;
  }
  const base = Math.max(0, Number(amount) || 0);
  const discount =
    row.discount_type === 'percent' ? Math.round((base * row.discount_value) / 100) : Math.min(base, row.discount_value);
  res.json({
    valid: true,
    code: row.code,
    discount_type: row.discount_type,
    discount_value: row.discount_value,
    discountAmount: discount,
    finalAmount: Math.max(0, base - discount),
  });
});

router.get('/coupons', requireAuth, (_req, res) => {
  res.json({ coupons: db.prepare('SELECT * FROM coupons ORDER BY id DESC').all() });
});

router.post('/coupons', requireStaff, (req, res) => {
  const { code, discount_type, discount_value, max_uses, applies_to, expires_at } = req.body || {};
  const clean = String(code || '').trim().toUpperCase();
  if (!clean || !discount_value) {
    res.status(400).json({ error: 'کد و مقدار تخفیف الزامی است.' });
    return;
  }
  const dup = db.prepare('SELECT id FROM coupons WHERE code = ?').get(clean);
  if (dup) {
    res.status(409).json({ error: 'این کد تخفیف قبلاً ثبت شده است.' });
    return;
  }
  const id = Number(
    db
      .prepare(
        `INSERT INTO coupons (code, discount_type, discount_value, max_uses, applies_to, expires_at) VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        clean,
        discount_type === 'fixed' ? 'fixed' : 'percent',
        Math.max(1, Number(discount_value)),
        Math.max(1, Number(max_uses) || 100),
        ['all', 'plans', 'courses'].includes(applies_to) ? applies_to : 'all',
        String(expires_at || '2027-12-31')
      ).lastInsertRowid
  );
  res.status(201).json({ coupon: db.prepare('SELECT * FROM coupons WHERE id = ?').get(id) });
});

router.delete('/coupons/:id', requireStaff, (req, res) => {
  db.prepare('DELETE FROM coupons WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

router.post('/checkout', optionalAuth, (req: AuthedRequest, res) => {
  const { planId, durationMonths, addonIds, couponCode, buyerName, buyerEmail, buyerOrg } = req.body || {};
  const main = findPlanForCheckout(String(planId || ''), Number(durationMonths) || 1);
  if (!main) {
    res.status(400).json({ error: 'سرویس انتخاب‌شده معتبر نیست.' });
    return;
  }

  const items: Array<{ title: string; qty: number; price: number }> = [
    { title: main.title, qty: 1, price: main.unitPrice },
  ];
  const purchasedAddons: Array<ReturnType<typeof findPlanForCheckout>> = [];
  if (Array.isArray(addonIds)) {
    for (const aid of addonIds) {
      const a = findPlanForCheckout(String(aid), 1);
      if (a && a.id !== main.id) {
        items.push({ title: a.title, qty: 1, price: a.unitPrice });
        purchasedAddons.push(a);
      }
    }
  }

  const subtotal = items.reduce((s, it) => s + it.price, 0);
  let discountAmount = 0;
  let usedCoupon = '';
  if (couponCode) {
    const clean = String(couponCode).trim().toUpperCase();
    const c = db
      .prepare(`SELECT * FROM coupons WHERE code = ? AND active = 1 AND (applies_to = 'all' OR applies_to = 'plans')`)
      .get(clean) as { id: number; discount_type: string; discount_value: number; max_uses: number; used_count: number } | undefined;
    if (c && c.used_count < c.max_uses) {
      discountAmount =
        c.discount_type === 'percent' ? Math.round((subtotal * c.discount_value) / 100) : Math.min(subtotal, c.discount_value);
      usedCoupon = clean;
      db.prepare('UPDATE coupons SET used_count = used_count + 1 WHERE id = ?').run(c.id);
    }
  }

  const afterDiscount = Math.max(0, subtotal - discountAmount);
  const taxAmount = Math.round(afterDiscount * 0.1); // 10% VAT
  const totalAmount = afterDiscount + taxAmount;

  // Apply subscription updates immediately
  const applyAddon = (addonKey?: string, quotaHours?: number) => {
    if (quotaHours && quotaHours > 0) {
      db.prepare('UPDATE org_settings SET recording_quota_hours = recording_quota_hours + ? WHERE id = 1').run(quotaHours);
    }
    if (addonKey === 'iframe') db.prepare('UPDATE org_settings SET addon_iframe = 1 WHERE id = 1').run();
    if (addonKey === 'custom_domain') db.prepare('UPDATE org_settings SET addon_custom_domain = 1 WHERE id = 1').run();
    if (addonKey === 'whitelabel') db.prepare('UPDATE org_settings SET addon_whitelabel = 1 WHERE id = 1').run();
    if (addonKey === 'exam') db.prepare('UPDATE org_settings SET addon_exam = 1 WHERE id = 1').run();
    if (addonKey === 'bundle') {
      db.prepare('UPDATE org_settings SET addon_iframe = 1, addon_custom_domain = 1, addon_whitelabel = 1 WHERE id = 1').run();
    }
  };

  if (main.users > 0) {
    const exp = new Date(Date.now() + main.durationDays * 24 * 60 * 60 * 1000).toISOString();
    if (main.type === 'video_conference') {
      db.prepare(
        `UPDATE org_settings SET plan_id = ?, plan_name = ?, plan_type = ?, max_concurrent_users = ?, max_cameras_vc = ?, plan_expires_at = ?, updated_at = datetime('now') WHERE id = 1`
      ).run(main.id, main.title, main.type, main.users, main.maxCameras, exp);
    } else {
      db.prepare(
        `UPDATE org_settings SET plan_id = ?, plan_name = ?, plan_type = ?, max_concurrent_users = ?, max_cameras_edu = ?, plan_expires_at = ?, updated_at = datetime('now') WHERE id = 1`
      ).run(main.id, main.title, main.type, main.users, main.maxCameras, exp);
    }
  } else {
    applyAddon(main.addonKey, main.quotaHours);
  }
  for (const a of purchasedAddons) {
    if (a) applyAddon(a.addonKey, a.quotaHours);
  }

  const invNum = `INV-1405-${Math.floor(1100 + Math.random() * 8800)}`;
  const tracking = `NC-${Math.floor(10000000 + Math.random() * 89999999)}`;
  const id = Number(
    db
      .prepare(
        `INSERT INTO invoices (invoice_number, user_id, buyer_name, buyer_email, buyer_org, items_json, subtotal, discount_amount, coupon_code, tax_amount, total_amount, tracking_code, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'paid')`
      )
      .run(
        invNum,
        req.user?.id || null,
        String(buyerName || req.user?.name || 'مشتری NOVARA').trim(),
        String(buyerEmail || req.user?.email || 'client@example.ir').trim(),
        String(buyerOrg || '').trim(),
        JSON.stringify(items),
        subtotal,
        discountAmount,
        usedCoupon,
        taxAmount,
        totalAmount,
        tracking
      ).lastInsertRowid
  );

  const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id) as Record<string, unknown>;
  const settings = db.prepare('SELECT * FROM org_settings WHERE id = 1').get();
  res.status(201).json({
    ok: true,
    invoice: { ...invoice, items: JSON.parse(String(invoice.items_json)) },
    settings,
  });
});

router.get('/invoices', requireAuth, (_req, res) => {
  const rows = db.prepare('SELECT * FROM invoices ORDER BY id DESC').all() as Array<Record<string, unknown>>;
  const settings = db.prepare('SELECT * FROM org_settings WHERE id = 1').get();
  res.json({
    invoices: rows.map((r) => ({ ...r, items: JSON.parse(String(r.items_json || '[]')) })),
    subscription: settings,
  });
});

export default router;
