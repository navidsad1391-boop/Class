import { hasPermission } from '../../utils/permissions';
import { useAuth } from '../../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { Plus, Send, CheckCircle2, Phone, X } from 'lucide-react';
import { apiFetch, isStaticTransportActive } from '../../utils/api';
import { useBranding } from '../../context/BrandingContext';
import { useToast } from '../../context/ToastContext';
import { formatDateFa } from '../../utils/format';

interface Ticket {
  user_id?: number;
  id: number;
  ticket_number: string;
  sender_name: string;
  category: string;
  subject: string;
  priority: string;
  status: string;
  created_at: string;
  messages: Array<{ id: number; sender_name: string; is_staff: number; message: string; created_at: string }>;
}

interface Lead {
  id: number;
  name: string;
  organization: string;
  phone: string;
  estimated_users: string;
  message: string;
  created_at: string;
}

const CAT_LABELS: Record<string, string> = {
  technical: 'فنی',
  billing: 'مالی و فاکتور',
  large_event: 'رویداد بالای ۱۰۰۰ نفر',
  enterprise: 'سازمانی',
  live_chat: 'چت آنلاین',
};

export function SupportTab() {
  const { user, beginSupportAccess } = useAuth();
  const navigate = useNavigate();
  const { settings } = useBranding();
  const { toast } = useToast();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [reply, setReply] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const [form, setForm] = useState({ subject: '', category: 'technical', priority: 'normal', message: '' });

  const load = async () => {
    const d = await apiFetch<{ tickets?: Ticket[]; leads?: Lead[] }>('/api/support/tickets');
    const safeTickets = (Array.isArray(d.tickets) ? d.tickets : []).map((t) => ({
      ...t,
      messages: Array.isArray(t.messages) ? t.messages : [],
    }));
    setTickets(safeTickets);
    setLeads(Array.isArray(d.leads) ? d.leads : []);
    if (!activeId && safeTickets[0]) setActiveId(safeTickets[0].id);
  };

  useEffect(() => {
    load().catch((e) => toast(e.message, 'error'));
  }, []);

  const createTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isStaticTransportActive()) { toast('برای ثبت پیام روی سرور ابتدا اتصال سرور را فعال کنید.', 'error'); return; }
    const res = await apiFetch<{ ticket: Ticket }>('/api/support/tickets', { method: 'POST', body: JSON.stringify(form) });
    setNewOpen(false);
    setForm({ subject: '', category: 'technical', priority: 'normal', message: '' });
    toast(`تیکت ${res.ticket.ticket_number} ثبت شد.`, 'success');
    await load();
    setActiveId(res.ticket.id);
  };

  const sendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeId || !reply.trim()) return;
    await apiFetch(`/api/support/tickets/${activeId}/reply`, { method: 'POST', body: JSON.stringify({ message: reply }) });
    setReply('');
    load();
  };

  const active = tickets.find((t) => t.id === activeId);

  return (
    <div className="space-y-6">
      {isStaticTransportActive() && <p className="text-amber-600 text-sm">اتصال سرور فعال نیست؛ پیام‌های مشترک پشتیبانی فقط پس از اتصال سرور قابل ارسال و دریافت هستند.</p>}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black">پشتیبانی، تیکت‌ها و هماهنگی رویداد</h1>
          <p className="text-xs text-slate-500 mt-1 flex items-center gap-2">
            <Phone className="w-3.5 h-3.5 text-cyan-500" />
            <span dir="ltr">{settings.support_phone_1}</span> • {settings.support_hours}
          </p>
        </div>
        <button onClick={() => setNewOpen(true)} className="px-4 py-2.5 rounded-xl bg-cyan-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer">
          <Plus className="w-4 h-4" /> ثبت تیکت جدید
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-4 space-y-2">
          {tickets.map((t) => (
            <button
              key={t.id}
              onClick={() => setActiveId(t.id)}
              className={`w-full p-4 rounded-2xl border text-right transition cursor-pointer space-y-1 text-xs ${
                t.id === activeId ? 'border-cyan-500 bg-cyan-500/10' : 'border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-cyan-500 font-bold" dir="ltr">{t.ticket_number}</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${t.status === 'answered' ? 'bg-emerald-500/15 text-emerald-400' : t.status === 'closed' ? 'bg-slate-500/20 text-slate-400' : 'bg-amber-500/15 text-amber-400'}`}>
                  {t.status === 'answered' ? 'پاسخ داده شد' : t.status === 'closed' ? 'بسته' : 'باز'}
                </span>
              </div>
              <div className="font-bold text-sm truncate">{t.subject}</div>
              <div className="text-[10px] text-slate-500">{CAT_LABELS[t.category] || t.category} • {formatDateFa(t.created_at)}</div>
            </button>
          ))}
        </div>

        <div className="lg:col-span-8">
          {active ? (
            <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 overflow-hidden flex flex-col">
              <div className="p-4 border-b border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-extrabold text-sm">{active.subject}</h3>
                  <div className="text-[11px] text-slate-500">{active.sender_name} • شماره حساب: {active.user_id ?? 'مهمان'} • {CAT_LABELS[active.category]}</div>
                </div>
                {hasPermission(user, 'support_access') && hasPermission(user, 'support_view') && active.user_id && <button type="button" className="px-3 py-2 rounded-lg bg-amber-100 text-slate-900" onClick={async () => {
                  if (!confirm('ورود پشتیبانی با ثبت سابقه و فقط برای اصلاح مشخصات حساب انجام شود؟')) return;
                  try { await beginSupportAccess(active.id); navigate('/dashboard/support-account'); } catch (e) { toast((e as Error).message, 'error'); }
                }}>ورود پشتیبانی به حساب</button>}
                {hasPermission(user, 'support_view') && active.status !== 'closed' && (
                  <button
                    onClick={async () => {
                      await apiFetch(`/api/support/tickets/${active.id}/status`, { method: 'PATCH', body: JSON.stringify({ status: 'closed' }) });
                      load();
                    }}
                    className="px-3 py-1 rounded-lg border border-white/15 text-[11px] flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> بستن تیکت
                  </button>
                )}
              </div>
              <div className="p-4 space-y-3 max-h-96 overflow-y-auto text-xs bg-slate-50/70 dark:bg-[#060c18]">
                {active.messages.map((m) => (
                  <div key={m.id} className={`flex flex-col ${m.is_staff ? 'items-start' : 'items-end'}`}>
                    <span className="text-[10px] text-slate-400 mb-1">{m.sender_name} • {formatDateFa(m.created_at)}</span>
                    <div className={`max-w-[85%] p-3 rounded-2xl leading-6 ${m.is_staff ? 'bg-white dark:bg-slate-800 border border-white/10' : 'bg-cyan-600 text-white'}`}>
                      {m.message}
                    </div>
                  </div>
                ))}
              </div>
              {active.status !== 'closed' && (
                <form onSubmit={sendReply} className="p-3 border-t border-slate-200 dark:border-white/10 flex gap-2">
                  <input value={reply} onChange={(e) => setReply(e.target.value)} placeholder="پاسخ خود را بنویسید..." className="flex-1 text-xs px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10 outline-none" />
                  <button type="submit" className="px-4 py-2 rounded-xl bg-cyan-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer">
                    <Send className="w-3.5 h-3.5" /> ارسال
                  </button>
                </form>
              )}
            </div>
          ) : (
            <div className="p-12 text-center text-sm text-slate-500 rounded-2xl border border-dashed border-white/15">تیکتی انتخاب نشده است.</div>
          )}
        </div>
      </div>

      {leads.length > 0 && (
        <div className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 space-y-3 text-xs">
          <h2 className="font-extrabold text-sm">درخواست‌های مشاوره سازمانی (فرم تماس با ما)</h2>
          <div className="divide-y divide-slate-100 dark:divide-white/5">
            {leads.map((l) => (
              <div key={l.id} className="py-3 flex flex-wrap justify-between gap-2">
                <div>
                  <span className="font-bold">{l.name}</span> {l.organization && <span className="text-slate-500">({l.organization})</span>}
                  <p className="text-slate-500 mt-0.5">{l.message}</p>
                </div>
                <div className="text-left text-[11px] text-slate-400">
                  <div dir="ltr" className="text-cyan-400 font-bold">{l.phone}</div>
                  <div>ظرفیت: {l.estimated_users}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {newOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form onSubmit={createTicket} className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0b1222] border border-white/15 p-6 space-y-3 text-xs">
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <h3 className="font-extrabold text-sm">ثبت تیکت پشتیبانی</h3>
              <button type="button" onClick={() => setNewOpen(false)}><X className="w-4 h-4" /></button>
            </div>
            <input required placeholder="موضوع تیکت *" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            <div className="grid grid-cols-2 gap-2">
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 border border-white/10">
                <option value="technical">پشتیبانی فنی</option>
                <option value="billing">امور مالی و فاکتور</option>
                <option value="large_event">اطلاع رویداد بالای ۱۰۰۰ نفر (۲۴h قبل)</option>
                <option value="enterprise">فروش و سرور اختصاصی</option>
              </select>
              <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 border border-white/10">
                <option value="normal">اولویت عادی</option>
                <option value="high">اولویت بالا</option>
                <option value="urgent">فوری</option>
              </select>
            </div>
            <textarea required rows={4} placeholder="توضیحات کامل (برای رویداد بزرگ لینک و زمان دقیق اتاق را بنویسید)..." value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            <button type="submit" className="w-full py-2.5 rounded-xl bg-cyan-500 text-white font-bold cursor-pointer">ارسال تیکت</button>
          </form>
        </div>
      )}
    </div>
  );
}
