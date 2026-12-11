import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiFetch, isStaticTransportActive } from '../utils/api';

type Ticket = { id: number; ticket_number: string; user_id?: number; messages: { id: number; sender_name: string; message: string; is_staff: number }[] };
export function SupportWidget() {
  const { user, loading } = useAuth(); const [open, setOpen] = useState(false);
  const [name, setName] = useState(''); const [message, setMessage] = useState(''); const [error, setError] = useState('');
  const [ticket, setTicket] = useState<Ticket | null>(null); const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState(() => localStorage.getItem('nc_support_receipt') || '');
  const local = isStaticTransportActive();
  useEffect(() => {
    if (loading) return;
    const owner = user ? String(user.id) : 'guest';
    const previous = localStorage.getItem('nc_support_owner');
    if (previous && previous !== owner) { setTicket(null); setReceipt(''); localStorage.removeItem('nc_support_receipt'); }
    localStorage.setItem('nc_support_owner', owner);
  }, [loading, user?.id]);
  const load = async () => {
    if (!receipt) return;
    try { const data = await apiFetch<{ tickets: Ticket[] }>('/api/support/tickets', { headers: { 'X-Support-Receipt': receipt } }); setTicket(data.tickets[0] || null); }
    catch (e) { setError((e as Error).message); }
  };
  useEffect(() => { if (!open) return; load(); const timer = setInterval(load, 15000); return () => clearInterval(timer); }, [open, receipt]);
  useEffect(() => { if (user?.name) setName(user.name); }, [user?.name]);
  return <aside dir="rtl" className="fixed bottom-3 right-3 z-[80] no-print">
    {!open ? <button type="button" aria-label="پشتیبانی" onClick={() => setOpen(true)} className="px-3 py-2 rounded-full bg-cyan-700 text-white shadow-lg text-xs">پشتیبانی</button> :
      <section aria-label="گفتگو با پشتیبانی" className="w-[min(360px,calc(100vw-24px))] max-h-[75vh] overflow-auto rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-white border border-slate-300 dark:border-white/20 p-4 shadow-2xl space-y-3 text-sm">
        <header className="flex justify-between"><h2 className="font-bold">پشتیبانی NOVARA</h2><button type="button" aria-label="بستن پشتیبانی" onClick={() => setOpen(false)}>بستن</button></header>
        {local && <p role="note" className="text-xs text-amber-600">اتصال سرور فعال نیست. برای اینکه پیام ابتدا روی سرور ثبت شود، ارسال تا زمان اتصال سرور غیرفعال است.</p>}
        {ticket && <><p className="text-xs">شماره پیگیری: {ticket.ticket_number} · شماره حساب: {ticket.user_id ?? 'مهمان (بدون حساب کاربری)'}</p><div className="space-y-2 max-h-56 overflow-auto">{ticket.messages.map((m) => <p key={m.id} className={`rounded-lg p-2 whitespace-pre-wrap ${m.is_staff ? 'bg-cyan-100 dark:bg-cyan-950' : 'bg-slate-100 dark:bg-white/5'}`}><b>{m.sender_name}{m.is_staff ? ' — پشتیبانی' : ''}</b><br />{m.message}</p>)}</div><button type="button" onClick={load} className="text-cyan-600">بررسی پاسخ</button></>}
        <form aria-label="ارسال پیام پشتیبانی" className="space-y-3" onSubmit={async (event) => {
          event.preventDefault(); if (local || busy) return; setBusy(true); setError('');
          try {
            const data = await apiFetch<{ ticket: Ticket; receipt?: string; storage?: string }>(ticket ? `/api/support/tickets/${ticket.id}/reply` : '/api/support/tickets', { method: 'POST', headers: receipt ? { 'X-Support-Receipt': receipt } : {}, body: JSON.stringify({ sender_name: name, message, subject: 'درخواست پشتیبانی' }) });
            setTicket(data.ticket); setMessage('');
            if (data.receipt) { localStorage.setItem('nc_support_receipt', data.receipt); setReceipt(data.receipt); }
          } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
        }}>
          {!ticket && <label className="block">نام و نام خانوادگی<input className="w-full p-2 rounded-lg border bg-transparent" required maxLength={150} value={name} onChange={(e) => setName(e.target.value)} /></label>}
          <label className="block">پیام شما<textarea required maxLength={10000} className="w-full p-2 rounded-lg border bg-transparent" rows={3} value={message} onChange={(e) => setMessage(e.target.value)} /></label>
          {error && <p role="alert" className="text-rose-500">{error}</p>}
          <button disabled={busy || local} className="bg-cyan-700 disabled:opacity-50 text-white rounded-lg px-4 py-2">{busy ? 'در حال ثبت…' : 'ارسال پیام'}</button>
          {ticket && <button type="button" className="mr-3" onClick={() => { setTicket(null); setReceipt(''); localStorage.removeItem('nc_support_receipt'); }}>درخواست جدید</button>}
        </form>
      </section>}
  </aside>;
}
