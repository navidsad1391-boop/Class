import { useEffect, useState } from 'react';
import { Plus, Trash2, CheckSquare, Square, Calendar, User, X } from 'lucide-react';
import { apiFetch } from '../../utils/api';
import { useToast } from '../../context/ToastContext';
import { toFaDigits } from '../../utils/format';

interface TaskItem {
  id: number;
  title: string;
  description: string;
  status: 'todo' | 'in_progress' | 'review' | 'done';
  priority: 'urgent' | 'high' | 'medium' | 'low';
  assignee_name: string;
  tags: string[];
  checklist: Array<{ text: string; done: boolean }>;
  due_date: string;
}

const COLS: Array<{ id: TaskItem['status']; title: string; dot: string }> = [
  { id: 'todo', title: 'انجام نشده', dot: 'bg-slate-400' },
  { id: 'in_progress', title: 'در حال انجام', dot: 'bg-cyan-400' },
  { id: 'review', title: 'در حال بررسی', dot: 'bg-amber-400' },
  { id: 'done', title: 'تکمیل شده', dot: 'bg-emerald-400' },
];

const PRIORITY_BADGE: Record<string, { label: string; cls: string }> = {
  urgent: { label: 'فوری', cls: 'bg-rose-500/20 text-rose-400' },
  high: { label: 'بالا', cls: 'bg-amber-500/20 text-amber-400' },
  medium: { label: 'متوسط', cls: 'bg-cyan-500/20 text-cyan-400' },
  low: { label: 'عادی', cls: 'bg-slate-500/20 text-slate-400' },
};

export function TasksTab() {
  const { toast } = useToast();
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    title: '',
    description: '',
    status: 'todo' as TaskItem['status'],
    priority: 'medium' as TaskItem['priority'],
    assignee_name: 'نوید صادقی',
    tagsText: 'آموزش',
    due_date: '۱۴۰۵/۰۹/۲۵',
    checklistText: '',
  });

  const load = async () => {
    const d = await apiFetch<{ tasks?: TaskItem[] }>('/api/tasks');
    setTasks(
      (Array.isArray(d.tasks) ? d.tasks : []).map((t) => ({
        ...t,
        tags: Array.isArray(t.tags) ? t.tags : [],
        checklist: Array.isArray(t.checklist) ? t.checklist : [],
      }))
    );
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const moveTask = async (id: number, status: TaskItem['status']) => {
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, status } : t)));
    await apiFetch(`/api/tasks/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
  };

  const toggleCheck = async (t: TaskItem, idx: number) => {
    const next = t.checklist.map((c, i) => (i === idx ? { ...c, done: !c.done } : c));
    setTasks((prev) => prev.map((x) => (x.id === t.id ? { ...x, checklist: next } : x)));
    await apiFetch(`/api/tasks/${t.id}`, { method: 'PATCH', body: JSON.stringify({ checklist: next }) });
  };

  const createTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const tags = form.tagsText.split(/[،,]/).map((s) => s.trim()).filter(Boolean);
    const checklist = form.checklistText.split('\n').map((s) => s.trim()).filter(Boolean).map((text) => ({ text, done: false }));
    await apiFetch('/api/tasks', {
      method: 'POST',
      body: JSON.stringify({
        title: form.title,
        description: form.description,
        status: form.status,
        priority: form.priority,
        assignee_name: form.assignee_name,
        due_date: form.due_date,
        tags,
        checklist,
      }),
    });
    setModalOpen(false);
    setForm({ title: '', description: '', status: 'todo', priority: 'medium', assignee_name: 'نوید صادقی', tagsText: '', due_date: '', checklistText: '' });
    toast('تسک جدید اضافه شد!', 'success');
    load();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black">تسک منیجمنت (Kanban)</h1>
          <p className="text-xs text-slate-500 mt-1">مدیریت کارهای تیم آموزشی و سازمانی با کشیدن و رها کردن (Drag & Drop)</p>
        </div>
        <button
          onClick={() => setModalOpen(true)}
          className="px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" /> تسک جدید
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
        {COLS.map((col) => {
          const colTasks = tasks.filter((t) => t.status === col.id);
          return (
            <div
              key={col.id}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (draggingId !== null) {
                  moveTask(draggingId, col.id);
                  setDraggingId(null);
                }
              }}
              className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-100/80 dark:bg-[#081020] p-3 space-y-3 min-h-[380px]"
            >
              <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-2 font-extrabold text-xs">
                  <span className={`w-2.5 h-2.5 rounded-full ${col.dot}`} />
                  {col.title}
                </div>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-white dark:bg-white/10 font-bold">
                  {toFaDigits(colTasks.length)}
                </span>
              </div>

              {colTasks.map((t) => {
                const pr = PRIORITY_BADGE[t.priority] || PRIORITY_BADGE.medium;
                return (
                  <div
                    key={t.id}
                    draggable
                    onDragStart={() => setDraggingId(t.id)}
                    className="p-3.5 rounded-xl bg-white dark:bg-[#0d1629] border border-slate-200 dark:border-white/10 shadow-xs space-y-2.5 cursor-grab active:cursor-grabbing text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${pr.cls}`}>{pr.label}</span>
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/tasks/${t.id}`, { method: 'DELETE' });
                          load();
                        }}
                        className="text-slate-400 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="font-bold text-sm leading-5">{t.title}</div>
                    {t.description && <p className="text-[11px] text-slate-500 leading-5">{t.description}</p>}

                    {t.checklist.length > 0 && (
                      <div className="space-y-1 pt-1">
                        {t.checklist.map((c, idx) => (
                          <button
                            key={idx}
                            onClick={() => toggleCheck(t, idx)}
                            className="w-full text-right flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer"
                          >
                            {c.done ? <CheckSquare className="w-3.5 h-3.5 text-emerald-500 shrink-0" /> : <Square className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                            <span className={c.done ? 'line-through opacity-60' : ''}>{c.text}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {t.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {t.tags.map((tg) => (
                          <span key={tg} className="text-[10px] px-2 py-0.5 rounded bg-slate-100 dark:bg-white/5 text-slate-500">#{tg}</span>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center justify-between text-[10px] text-slate-500 pt-2 border-t border-slate-100 dark:border-white/10">
                      <span className="flex items-center gap-1"><User className="w-3 h-3" /> {t.assignee_name}</span>
                      {t.due_date && <span className="flex items-center gap-1"><Calendar className="w-3 h-3" /> {t.due_date}</span>}
                    </div>

                    <select
                      value={t.status}
                      onChange={(e) => moveTask(t.id, e.target.value as TaskItem['status'])}
                      className="w-full text-[10px] px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-white/10 outline-none"
                    >
                      {COLS.map((c) => <option key={c.id} value={c.id}>انتقال به: {c.title}</option>)}
                    </select>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form onSubmit={createTask} className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0b1222] border border-white/15 p-6 space-y-3 text-xs">
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <h3 className="font-extrabold text-sm">ایجاد تسک جدید</h3>
              <button type="button" onClick={() => setModalOpen(false)}><X className="w-4 h-4" /></button>
            </div>
            <input required placeholder="عنوان تسک *" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            <textarea rows={2} placeholder="توضیحات" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            <div className="grid grid-cols-2 gap-2">
              <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as TaskItem['priority'] })} className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 border border-white/10">
                <option value="urgent">اولویت: فوری</option>
                <option value="high">اولویت: بالا</option>
                <option value="medium">اولویت: متوسط</option>
                <option value="low">اولویت: عادی</option>
              </select>
              <input placeholder="مسئول انجام" value={form.assignee_name} onChange={(e) => setForm({ ...form, assignee_name: e.target.value })} className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input placeholder="برچسب‌ها (با ویرگول)" value={form.tagsText} onChange={(e) => setForm({ ...form, tagsText: e.target.value })} className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
              <input placeholder="سررسید (۱۴۰۵/۰۹/۲۵)" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            </div>
            <textarea rows={3} placeholder="چک‌لیست (هر مورد در یک خط)" value={form.checklistText} onChange={(e) => setForm({ ...form, checklistText: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            <button type="submit" className="w-full py-2.5 rounded-xl bg-cyan-500 text-white font-bold cursor-pointer">ثبت تسک</button>
          </form>
        </div>
      )}
    </div>
  );
}
