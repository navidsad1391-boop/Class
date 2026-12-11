import { hasPermission } from '../utils/permissions';
import { useState } from 'react';
import { X, Tag, ShieldCheck, CreditCard, Check, Loader2, Sparkles } from 'lucide-react';
import type { CheckoutSelection, Invoice, OrgSettings } from '../types';
import { apiFetch } from '../utils/api';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import { useToast } from '../context/ToastContext';
import { formatToman } from '../utils/format';
import { InvoiceModal } from './InvoiceModal';

const OPTIONAL_ADDONS = [
  { id: 'rec-20h', title: 'ضبط ابری ۲۰ ساعته (720p)', price: 380000 },
  { id: 'addon-iframe', title: 'بسته یکپارچه‌سازی iFrame', price: 450000 },
  { id: 'addon-domain', title: 'دامنه اختصاصی + SSL', price: 650000 },
  { id: 'addon-whitelabel', title: 'برندینگ و White-Label', price: 890000 },
];

export function CheckoutModal({
  selection,
  onClose,
  onSuccess,
}: {
  selection: CheckoutSelection;
  onClose: () => void;
  onSuccess?: () => void;
}) {
  const { user } = useAuth();
  const { settings, setSettings } = useBranding();
  const { toast } = useToast();

  const [selectedAddons, setSelectedAddons] = useState<string[]>([]);
  const [buyerName, setBuyerName] = useState(user?.name || '');
  const [buyerEmail, setBuyerEmail] = useState(user?.email || '');
  const [buyerOrg, setBuyerOrg] = useState('');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discountAmount: number } | null>(null);
  const [paying, setPaying] = useState(false);
  const [invoice, setInvoice] = useState<Invoice | null>(null);

  const addonsTotal = selectedAddons.reduce(
    (sum, id) => sum + (OPTIONAL_ADDONS.find((a) => a.id === id)?.price || 0),
    0
  );
  const subtotal = selection.price + addonsTotal;
  const discount = appliedCoupon ? Math.min(subtotal, appliedCoupon.discountAmount) : 0;
  const afterDiscount = subtotal - discount;
  const tax = Math.round(afterDiscount * 0.1);
  const total = afterDiscount + tax;

  const toggleAddon = (id: string) => {
    setSelectedAddons((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    setAppliedCoupon(null);
  };

  const applyCoupon = async () => {
    if (!couponInput.trim()) return;
    try {
      const res = await apiFetch<{ valid: boolean; code: string; discountAmount: number }>('/api/billing/coupons/validate', {
        method: 'POST',
        body: JSON.stringify({ code: couponInput.trim(), amount: subtotal, target: 'plans' }),
      });
      setAppliedCoupon({ code: res.code, discountAmount: res.discountAmount });
      toast(`کد تخفیف ${res.code} با موفقیت اعمال شد!`, 'success');
    } catch (err) {
      setAppliedCoupon(null);
      toast((err as Error).message, 'error');
    }
  };

  const handlePay = async () => {
    setPaying(true);
    try {
      await new Promise((r) => setTimeout(r, 900));
      const res = await apiFetch<{ ok: boolean; invoice: Invoice; settings: OrgSettings }>('/api/billing/checkout', {
        method: 'POST',
        body: JSON.stringify({
          planId: selection.planId,
          durationMonths: selection.durationMonths || 1,
          addonIds: selectedAddons,
          couponCode: appliedCoupon?.code || '',
          buyerName: buyerName || 'مشتری NOVARA',
          buyerEmail: buyerEmail || 'client@novara.ir',
          buyerOrg,
        }),
      });
      if (res.settings) setSettings(res.settings);
      setInvoice(res.invoice);
      toast('پرداخت با موفقیت انجام شد و سرویس فوراً فعال گردید!', 'success');
      onSuccess?.();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setPaying(false);
    }
  };

  if (!hasPermission(user, 'billing_manage')) return <div role="dialog" aria-label="دسترسی اشتراک" className="fixed inset-0 z-[90] bg-black/75 flex items-center justify-center p-4"><div className="rounded-2xl bg-white dark:bg-slate-900 p-6 space-y-4"><p>خرید و تغییر اشتراک فقط در اختیار سازنده یا مدیر سیستم است.</p><button type="button" onClick={onClose}>بستن</button></div></div>;

  if (invoice) {
    return <InvoiceModal invoice={invoice} onClose={onClose} />;
  }

  return (
    <div className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0b1222] shadow-2xl overflow-hidden my-6">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-white/10">
          <div>
            <h3 className="font-extrabold text-base text-slate-900 dark:text-white">تکمیل خرید و فعال‌سازی آنی</h3>
            <p className="text-xs text-slate-500 mt-0.5">درگاه پرداخت شبیه‌سازی‌شده برای تست کامل صدور فاکتور و ارتقای پلن</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[78vh] overflow-y-auto">
          <div className="p-4 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-between gap-3">
            <div>
              <div className="text-xs text-cyan-600 dark:text-cyan-300 font-semibold">سرویس انتخابی</div>
              <div className="font-extrabold text-slate-900 dark:text-white mt-0.5">{selection.title}</div>
              {selection.subtitle && <div className="text-xs text-slate-500 dark:text-slate-400">{selection.subtitle}</div>}
            </div>
            <div className="font-black text-cyan-600 dark:text-cyan-300 whitespace-nowrap">{formatToman(selection.price)}</div>
          </div>

          {selection.isMainPlan && (
            <div>
              <div className="text-xs font-bold text-slate-700 dark:text-slate-200 mb-2.5 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                بسته‌های جانبی اختیاری (در صورت نیاز انتخاب کنید)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {OPTIONAL_ADDONS.map((a) => {
                  const checked = selectedAddons.includes(a.id);
                  return (
                    <button
                      type="button"
                      key={a.id}
                      onClick={() => toggleAddon(a.id)}
                      className={`p-3 rounded-xl border text-right text-xs transition flex items-start gap-2.5 cursor-pointer ${
                        checked
                          ? 'border-cyan-500 bg-cyan-500/10 text-slate-900 dark:text-white'
                          : 'border-slate-200 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/25 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <span
                        className={`w-4 h-4 rounded flex items-center justify-center shrink-0 mt-0.5 border ${
                          checked ? 'bg-cyan-500 border-cyan-500 text-white' : 'border-slate-400'
                        }`}
                      >
                        {checked && <Check className="w-3 h-3" />}
                      </span>
                      <span className="flex-1">
                        <span className="block font-semibold">{a.title}</span>
                        <span className="text-[11px] text-cyan-500 font-bold">+{formatToman(a.price)}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-slate-500 mb-1">نام خریدار / نماینده</label>
              <input
                value={buyerName}
                onChange={(e) => setBuyerName(e.target.value)}
                placeholder="نام و نام خانوادگی پرداخت‌کننده"
                className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none focus:border-cyan-500"
              />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">ایمیل صدور فاکتور</label>
              <input
                value={buyerEmail}
                onChange={(e) => setBuyerEmail(e.target.value)}
                dir="ltr"
                placeholder="name@company.ir"
                className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none focus:border-cyan-500"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-slate-500 mb-1">نام سازمان / آموزشگاه (اختیاری)</label>
              <input
                value={buyerOrg}
                onChange={(e) => setBuyerOrg(e.target.value)}
                placeholder="مثلاً: آکادمی فناوری نوید"
                className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-500 mb-1">
              کد تخفیف (کدهای آماده: <code className="text-cyan-400">NAVID20</code> یا <code className="text-cyan-400">WELCOME10</code>)
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Tag className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value)}
                  dir="ltr"
                  placeholder="NAVID20"
                  className="w-full pr-9 pl-3 py-2 rounded-xl text-xs bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none focus:border-cyan-500"
                />
              </div>
              <button
                type="button"
                onClick={applyCoupon}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-200 dark:bg-white/10 hover:bg-cyan-500 hover:text-white transition cursor-pointer"
              >
                اعمال کد
              </button>
            </div>
          </div>

          <div className="rounded-xl p-4 bg-slate-100 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">جمع سرویس‌ها:</span>
              <span className="font-semibold">{formatToman(subtotal)}</span>
            </div>
            {discount > 0 && (
              <div className="flex justify-between text-emerald-500 font-semibold">
                <span>تخفیف ({appliedCoupon?.code}):</span>
                <span>- {formatToman(discount)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-slate-500">مالیات بر ارزش افزوده (۱۰٪):</span>
              <span>{formatToman(tax)}</span>
            </div>
            <div className="flex justify-between pt-2 border-t border-slate-300 dark:border-white/10 text-base font-black text-slate-900 dark:text-white">
              <span>مبلغ نهایی:</span>
              <span className="text-cyan-500">{formatToman(total)}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-emerald-600 dark:text-emerald-400">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            دارای ضمانت بازگشت وجه و صدور فوری فاکتور رسمی در بخش امور مالی پنل
          </div>

          <button
            onClick={handlePay}
            disabled={paying}
            className="w-full py-3.5 rounded-xl text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-xl transition hover:opacity-95 disabled:opacity-60 cursor-pointer"
            style={{ background: `linear-gradient(135deg, ${settings.accent_color}, ${settings.secondary_color})` }}
          >
            {paying ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                در حال پردازش پرداخت و فعال‌سازی سرویس...
              </>
            ) : (
              <>
                <CreditCard className="w-4 h-4" />
                پرداخت آنلاین و دریافت فاکتور رسمی
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
