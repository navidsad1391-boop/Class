import { X, Printer, CheckCircle2 } from 'lucide-react';
import type { Invoice } from '../types';
import { useBranding } from '../context/BrandingContext';
import { formatDateFa, formatToman, toFaDigits } from '../utils/format';

export function InvoiceModal({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
  const { settings } = useBranding();

  return (
    <div className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-2xl bg-white text-slate-900 rounded-2xl shadow-2xl overflow-hidden my-8">
        <div className="no-print flex items-center justify-between px-6 py-4 bg-slate-900 text-white">
          <div className="font-bold text-sm">صورتحساب رسمی الکترونیکی — {invoice.invoice_number}</div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-600 text-xs font-bold cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              چاپ / ذخیره PDF
            </button>
            <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 sm:p-8 space-y-6 text-sm">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
            <div>
              <h2 className="text-xl font-black text-slate-900">{settings.brand_name} ({settings.brand_en})</h2>
              <p className="text-xs text-slate-500 mt-1">{settings.company_name}</p>
              <p className="text-xs text-slate-500">شناسه ملی: {settings.company_national_id}</p>
              <p className="text-xs text-slate-500">{settings.company_address}</p>
            </div>
            <div className="text-left space-y-1 text-xs">
              <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-700 font-bold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                پرداخت شده
              </div>
              <div><span className="text-slate-500">شماره فاکتور:</span> <b dir="ltr">{invoice.invoice_number}</b></div>
              <div><span className="text-slate-500">تاریخ صدور:</span> {formatDateFa(invoice.created_at)}</div>
              <div><span className="text-slate-500">کد رهگیری:</span> <b dir="ltr">{invoice.tracking_code}</b></div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs">
            <div>
              <div className="text-slate-500 mb-1">مشخصات خریدار</div>
              <div className="font-bold text-slate-900 text-sm">{invoice.buyer_name}</div>
              {invoice.buyer_org && <div className="text-slate-600">سازمان: {invoice.buyer_org}</div>}
              <div className="text-slate-600" dir="ltr">{invoice.buyer_email}</div>
            </div>
            <div>
              <div className="text-slate-500 mb-1">روش پرداخت</div>
              <div className="font-semibold text-slate-800">{invoice.payment_method}</div>
              <div className="text-slate-500 mt-1">تلفن پشتیبانی: <span dir="ltr">{settings.support_phone_1}</span></div>
            </div>
          </div>

          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-100 text-slate-700">
                <th className="p-2.5 border border-slate-200 text-right w-12">ردیف</th>
                <th className="p-2.5 border border-slate-200 text-right">شرح سرویس / کالا</th>
                <th className="p-2.5 border border-slate-200 text-center w-16">تعداد</th>
                <th className="p-2.5 border border-slate-200 text-left">مبلغ (تومان)</th>
              </tr>
            </thead>
            <tbody>
              {invoice.items.map((item, idx) => (
                <tr key={idx}>
                  <td className="p-2.5 border border-slate-200 text-center">{toFaDigits(idx + 1)}</td>
                  <td className="p-2.5 border border-slate-200 font-medium">{item.title}</td>
                  <td className="p-2.5 border border-slate-200 text-center">{toFaDigits(item.qty)}</td>
                  <td className="p-2.5 border border-slate-200 text-left font-semibold">{formatToman(item.price)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="flex justify-end">
            <div className="w-full sm:w-72 space-y-2 text-xs bg-slate-50 p-4 rounded-xl border border-slate-200">
              <div className="flex justify-between">
                <span className="text-slate-500">جمع کل:</span>
                <span>{formatToman(invoice.subtotal)}</span>
              </div>
              {invoice.discount_amount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>تخفیف ({invoice.coupon_code}):</span>
                  <span>- {formatToman(invoice.discount_amount)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-500">مالیات بر ارزش افزوده (۱۰٪):</span>
                <span>{formatToman(invoice.tax_amount)}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-slate-300 text-sm font-black text-slate-900">
                <span>مبلغ قابل پرداخت:</span>
                <span>{formatToman(invoice.total_amount)}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-4 border-t border-dashed border-slate-300 text-[11px] text-slate-500">
            <div>این صورتحساب به‌صورت سیستمی صادر شده و دارای اعتبار الکترونیکی در پنل کاربری است.</div>
            <div className="px-3 py-1.5 rounded-lg border-2 border-cyan-600/40 text-cyan-700 font-extrabold rotate-[-4deg]">
              مهر دیجیتال {settings.brand_name}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
