import { hasPermission } from '../../utils/permissions';
import { useEffect, useState } from 'react';
import { FileText, Tag, Trash2, Plus, Sparkles } from 'lucide-react';
import { apiFetch } from '../../utils/api';
import type { CheckoutSelection, Invoice, OrgSettings } from '../../types';
import { InvoiceModal } from '../../components/InvoiceModal';
import { CheckoutModal } from '../../components/CheckoutModal';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatDateFa, formatToman, toFaDigits } from '../../utils/format';

interface Coupon {
  id: number;
  code: string;
  discount_type: 'percent' | 'fixed';
  discount_value: number;
  max_uses: number;
  used_count: number;
  applies_to: string;
  expires_at: string;
}

export function BillingTab() {
  const { user } = useAuth();
  const { toast } = useToast();
  const isStaff = hasPermission(user, 'billing_manage');

  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [sub, setSub] = useState<OrgSettings | null>(null);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [viewInvoice, setViewInvoice] = useState<Invoice | null>(null);
  const [checkout, setCheckout] = useState<CheckoutSelection | null>(null);
  const [newCoupon, setNewCoupon] = useState({ code: '', discount_type: 'percent', discount_value: 15, max_uses: 100, applies_to: 'all' });

  const load = async () => {
    const [b, c] = await Promise.all([
      apiFetch<{ invoices: Invoice[]; subscription: OrgSettings }>('/api/billing/invoices'),
      apiFetch<{ coupons: Coupon[] }>('/api/billing/coupons'),
    ]);
    setInvoices(b.invoices);
    setSub(b.subscription);
    setCoupons(c.coupons);
  };

  useEffect(() => {
    if (hasPermission(user, 'billing_manage')) load().catch(() => {});
  }, [user?.role]);

  const addCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/billing/coupons', { method: 'POST', body: JSON.stringify(newCoupon) });
      setNewCoupon({ code: '', discount_type: 'percent', discount_value: 15, max_uses: 100, applies_to: 'all' });
      toast('کد تخفیف ایجاد شد!', 'success');
      load();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  if (!hasPermission(user, 'billing_manage')) return <p>خرید و تغییر اشتراک فقط در اختیار سازنده یا مدیر سیستم است.</p>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black">امور مالی، فاکتورها و کدهای تخفیف</h1>
        <p className="text-xs text-slate-500 mt-1">مدیریت اشتراک فعال، ارتقای سریع ظرفیت، دریافت فاکتور رسمی قابل چاپ و ساخت کد تخفیف</p>
      </div>

      {/* Current Subscription + Quick Upgrade */}
      {sub && (
        <div className="p-6 rounded-2xl border border-cyan-500/30 bg-cyan-500/5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="text-[11px] font-bold text-cyan-500 flex items-center gap-1"><Sparkles className="w-3.5 h-3.5" /> اشتراک فعال فعلی</span>
            <h2 className="text-xl font-black">{sub.plan_name}</h2>
            <p className="text-xs text-slate-500">
              ظرفیت همزمان: <b>{toFaDigits(sub.max_concurrent_users)} کاربر</b> • ضبط ابری: <b>{toFaDigits(sub.recording_quota_hours)} ساعت (720p)</b> • اعتبار تا: <b>{formatDateFa(sub.plan_expires_at)}</b>
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <button
              onClick={() => setCheckout({ planId: 'edu-monthly-200', title: 'ماهانه ۲۰۰ کاربره (یک ماهه)', price: 5200000, durationMonths: 1, isMainPlan: true })}
              className="px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-600 text-white font-bold cursor-pointer"
            >
              ارتقا به ۲۰۰ کاربره
            </button>
            <button
              onClick={() => setCheckout({ planId: 'vc-50-50cam', title: 'ویدئو کنفرانس ۵۰ کاربره (۵۰ دوربین)', price: 1250000, isMainPlan: true })}
              className="px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-bold cursor-pointer"
            >
              بسته ۵۰ دوربین (۲۴ ساعته)
            </button>
            <button
              onClick={() => setCheckout({ planId: 'rec-60h', title: 'افزایش ضبط ابری (+۶۰ ساعت)', price: 920000 })}
              className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-white/15 font-bold hover:border-cyan-500 cursor-pointer"
            >
              +۶۰ ساعت ضبط ابری
            </button>
          </div>
        </div>
      )}

      {/* Invoices Table */}
      <div className="p-6 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 space-y-4">
        <h2 className="font-extrabold text-sm">تاریخچه تراکنش‌ها و فاکتورهای رسمی</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right">
            <thead>
              <tr className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                <th className="py-2.5 px-3">شماره فاکتور</th>
                <th className="py-2.5 px-3">شرح</th>
                <th className="py-2.5 px-3">کد رهگیری</th>
                <th className="py-2.5 px-3">تاریخ</th>
                <th className="py-2.5 px-3">مبلغ نهایی</th>
                <th className="py-2.5 px-3">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/5">
              {invoices.map((inv) => (
                <tr key={inv.id}>
                  <td className="py-3 px-3 font-mono font-bold" dir="ltr">{inv.invoice_number}</td>
                  <td className="py-3 px-3 max-w-xs truncate">{inv.items.map((i) => i.title).join(' + ')}</td>
                  <td className="py-3 px-3 font-mono text-slate-500" dir="ltr">{inv.tracking_code}</td>
                  <td className="py-3 px-3 text-slate-500">{formatDateFa(inv.created_at)}</td>
                  <td className="py-3 px-3 font-black text-emerald-500">{formatToman(inv.total_amount)}</td>
                  <td className="py-3 px-3">
                    <button
                      onClick={() => setViewInvoice(inv)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-cyan-500/15 text-cyan-500 hover:bg-cyan-500 hover:text-white font-bold transition cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" /> مشاهده / چاپ
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Discount Coupons */}
      <div className="p-6 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 space-y-4">
        <h2 className="font-extrabold text-sm flex items-center gap-2"><Tag className="w-4 h-4 text-cyan-500" /> کدهای تخفیف (پلن‌ها و دوره‌ها)</h2>

        {isStaff && (
          <form onSubmit={addCoupon} className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
            <input required dir="ltr" placeholder="کد (مثلاً OFF25)" value={newCoupon.code} onChange={(e) => setNewCoupon({ ...newCoupon, code: e.target.value })} className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            <select value={newCoupon.discount_type} onChange={(e) => setNewCoupon({ ...newCoupon, discount_type: e.target.value })} className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 border border-white/10">
              <option value="percent">درصدی (٪)</option>
              <option value="fixed">مبلغ ثابت (تومان)</option>
            </select>
            <input required type="number" min={1} value={newCoupon.discount_value} onChange={(e) => setNewCoupon({ ...newCoupon, discount_value: Number(e.target.value) })} className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            <select value={newCoupon.applies_to} onChange={(e) => setNewCoupon({ ...newCoupon, applies_to: e.target.value })} className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 border border-white/10">
              <option value="all">همه خریدها</option>
              <option value="plans">فقط سرویس‌ها</option>
              <option value="courses">فقط دوره‌ها</option>
            </select>
            <button type="submit" className="col-span-2 sm:col-span-1 py-2 rounded-xl bg-cyan-500 text-white font-bold flex items-center justify-center gap-1 cursor-pointer">
              <Plus className="w-3.5 h-3.5" /> ساخت کد
            </button>
          </form>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          {coupons.map((c) => (
            <div key={c.id} className="p-3.5 rounded-xl border border-dashed border-cyan-500/40 bg-cyan-500/5 flex items-center justify-between">
              <div>
                <div className="font-mono font-black text-sm text-cyan-400" dir="ltr">{c.code}</div>
                <div className="text-[11px] mt-0.5">
                  {c.discount_type === 'percent' ? `${toFaDigits(c.discount_value)}٪ تخفیف` : `${formatToman(c.discount_value)} تخفیف`} • {c.applies_to === 'all' ? 'همه' : c.applies_to === 'courses' ? 'دوره‌ها' : 'سرویس‌ها'}
                </div>
                <div className="text-[10px] text-slate-500">مصرف: {toFaDigits(c.used_count)} / {toFaDigits(c.max_uses)}</div>
              </div>
              {isStaff && (
                <button
                  onClick={async () => {
                    await apiFetch(`/api/billing/coupons/${c.id}`, { method: 'DELETE' });
                    load();
                  }}
                  className="p-1.5 text-rose-400 hover:bg-rose-500/15 rounded-lg cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {viewInvoice && <InvoiceModal invoice={viewInvoice} onClose={() => setViewInvoice(null)} />}
      {checkout && <CheckoutModal selection={checkout} onClose={() => setCheckout(null)} onSuccess={load} />}
    </div>
  );
}
