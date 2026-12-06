import { useState } from 'react';
import { MessageCircle, X, Send, Headphones, Phone } from 'lucide-react';
import { useBranding } from '../context/BrandingContext';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../utils/api';
import { useToast } from '../context/ToastContext';

interface Msg {
  id: string;
  text: string;
  staff: boolean;
  sender: string;
}

export function SupportWidget() {
  const { settings } = useBranding();
  const { user } = useAuth();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(user?.name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([
    {
      id: 'welcome',
      staff: true,
      sender: `پشتیبانی ${settings.brand_name}`,
      text: `سلام! 👋 پاسخگوی سوالات شما درباره کلاس آنلاین، تعرفه‌ها، ضبط ابری و سرویس‌های سازمانی هستیم (${settings.support_hours}).`,
    },
  ]);

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    const msgText = text.trim();
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, staff: false, sender: user?.name || name || 'شما', text: msgText }]);
    setText('');
    setSending(true);
    try {
      const res = await apiFetch<{ ticket: { ticket_number: string; messages: Array<{ message: string; is_staff: number }> } }>(
        '/api/support/tickets',
        {
          method: 'POST',
          body: JSON.stringify({
            category: 'live_chat',
            subject: `چت آنلاین: ${msgText.slice(0, 40)}`,
            message: msgText,
            sender_name: user?.name || name || 'بازدیدکننده',
            sender_email: user?.email || email || 'guest@navidclass.ir',
          }),
        }
      );
      const reply = res.ticket.messages.find((m) => m.is_staff === 1);
      if (reply) {
        setMessages((prev) => [
          ...prev,
          { id: `s-${Date.now()}`, staff: true, sender: `پشتیبانی ${settings.brand_name}`, text: reply.message },
        ]);
      }
      toast(`پیام با کد ${res.ticket.ticket_number} در پنل پشتیبانی ثبت شد.`, 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="no-print fixed bottom-5 right-5 z-50">
      {open ? (
        <div className="w-[340px] sm:w-[370px] rounded-2xl overflow-hidden shadow-2xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0b1222] flex flex-col">
          <div
            className="p-4 text-white flex items-center justify-between"
            style={{ background: `linear-gradient(135deg, ${settings.accent_color}, ${settings.secondary_color})` }}
          >
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center">
                <Headphones className="w-5 h-5" />
              </div>
              <div>
                <div className="font-bold text-sm">پشتیبانی {settings.brand_name}</div>
                <div className="text-[11px] opacity-90 flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-300 inline-block animate-pulse" />
                  {settings.support_hours}
                </div>
              </div>
            </div>
            <button onClick={() => setOpen(false)} className="p-1.5 rounded-lg hover:bg-white/20 transition cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="px-3.5 py-2 text-[11px] bg-slate-100 dark:bg-white/5 border-b border-slate-200 dark:border-white/10 flex items-center justify-between text-slate-600 dark:text-slate-300">
            <span className="flex items-center gap-1"><Phone className="w-3 h-3 text-cyan-400" /> تلفن پشتیبانی:</span>
            <span dir="ltr" className="font-semibold">{settings.support_phone_1}</span>
          </div>

          <div className="p-3.5 space-y-3 h-64 overflow-y-auto bg-slate-50/70 dark:bg-[#060c18]">
            {messages.map((m) => (
              <div key={m.id} className={`flex flex-col ${m.staff ? 'items-start' : 'items-end'}`}>
                <span className="text-[10px] text-slate-400 mb-1 px-1">{m.sender}</span>
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-6 ${
                    m.staff
                      ? 'bg-white dark:bg-slate-800/90 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-white/10 rounded-tr-sm'
                      : 'text-white rounded-tl-sm'
                  }`}
                  style={!m.staff ? { background: `linear-gradient(135deg, ${settings.accent_color}, ${settings.secondary_color})` } : undefined}
                >
                  {m.text}
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={sendMessage} className="p-3 border-t border-slate-200 dark:border-white/10 space-y-2">
            {!user && (
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="نام شما"
                  className="text-xs px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none focus:border-cyan-500"
                />
                <input
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ایمیل یا موبایل"
                  className="text-xs px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none focus:border-cyan-500"
                />
              </div>
            )}
            <div className="flex gap-2">
              <input
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="سوال خود را بنویسید..."
                className="flex-1 text-xs px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none focus:border-cyan-500"
              />
              <button
                type="submit"
                disabled={sending || !text.trim()}
                className="px-3 py-2 rounded-xl text-white disabled:opacity-50 cursor-pointer"
                style={{ background: settings.accent_color }}
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </form>
        </div>
      ) : (
        <button
          onClick={() => setOpen(true)}
          className="group flex items-center gap-2.5 px-4 py-3 rounded-full text-white shadow-2xl hover:scale-105 transition cursor-pointer"
          style={{
            background: `linear-gradient(135deg, ${settings.accent_color}, ${settings.secondary_color})`,
            boxShadow: `0 12px 30px -6px ${settings.accent_color}66`,
          }}
        >
          <MessageCircle className="w-5 h-5" />
          <span className="text-xs font-bold hidden sm:inline">پشتیبانی آنلاین</span>
        </button>
      )}
    </div>
  );
}
