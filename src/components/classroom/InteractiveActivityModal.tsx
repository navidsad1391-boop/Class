import { useState, useMemo, useEffect } from 'react';
import {
  BarChart3,
  HelpCircle,
  ClipboardList,
  Plus,
  Trash2,
  Send,
  X,
  CheckCircle2,
  Lock,
  Download,
  RefreshCw,
  Star,
  Sparkles,
  Users,
  Eye,
  StopCircle,
} from 'lucide-react';
import type {
  ActivityField,
  ActivityFieldType,
  ActivityType,
  LiveActivity,
} from '../../types';
import { toFaDigits } from '../../utils/format';

export function activityTypeMeta(type: ActivityType) {
  switch (type) {
    case 'poll':
      return {
        label: 'نظرسنجی',
        icon: BarChart3,
        badge: 'bg-cyan-500/20 text-cyan-300 border-cyan-400/40',
        grad: 'from-cyan-600/25 via-sky-500/10 to-transparent',
      };
    case 'question':
      return {
        label: 'سوال / آزمونک',
        icon: HelpCircle,
        badge: 'bg-violet-500/20 text-violet-300 border-violet-400/40',
        grad: 'from-violet-600/25 via-fuchsia-500/10 to-transparent',
      };
    case 'form':
      return {
        label: 'فرم / پرسشنامه',
        icon: ClipboardList,
        badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40',
        grad: 'from-emerald-600/25 via-teal-500/10 to-transparent',
      };
  }
}

function makeFieldId() {
  return `f_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

/* ============================================================================
 * 1. STUDENT ON-SCREEN POPUP OVERLAY (pops up automatically on screen!)
 * ========================================================================== */
interface StudentOverlayProps {
  activity: LiveActivity;
  selfSocketId: string;
  pendingCount: number;
  onSubmit: (activityId: string, answers: Record<string, string | string[]>) => void;
  onDismiss: () => void;
}

export function StudentActivityOverlay({
  activity,
  selfSocketId,
  pendingCount,
  onSubmit,
  onDismiss,
}: StudentOverlayProps) {
  const existingSub = activity.submissions[selfSocketId];
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setAnswers(existingSub?.answers ? { ...existingSub.answers } : {});
    setErrorMsg('');
  }, [activity.id, activity.pushNonce]);

  const meta = activityTypeMeta(activity.type);
  const Icon = meta.icon;
  const totalSubs = Object.keys(activity.submissions || {}).length;
  const mustAnswerFirst = activity.required && activity.active && !existingSub;

  const setSingle = (fid: string, val: string) => {
    setAnswers((prev) => ({ ...prev, [fid]: val }));
    setErrorMsg('');
  };

  const toggleMulti = (fid: string, opt: string) => {
    setAnswers((prev) => {
      const cur = Array.isArray(prev[fid]) ? (prev[fid] as string[]) : [];
      const next = cur.includes(opt) ? cur.filter((x) => x !== opt) : [...cur, opt];
      return { ...prev, [fid]: next };
    });
    setErrorMsg('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    for (const f of activity.fields) {
      if (f.required === false) continue;
      const v = answers[f.id];
      const empty =
        v === undefined ||
        (typeof v === 'string' && !v.trim()) ||
        (Array.isArray(v) && v.length === 0);
      if (empty) {
        setErrorMsg(`لطفاً به «${f.label}» پاسخ دهید.`);
        return;
      }
    }
    onSubmit(activity.id, answers);
  };

  const computeChoiceCounts = (f: ActivityField) => {
    const opts = f.type === 'yesno' ? ['بله', 'خیر'] : f.type === 'rating' ? ['1', '2', '3', '4', '5'] : f.options || [];
    const counts: Record<string, number> = {};
    for (const o of opts) counts[o] = 0;
    for (const sub of Object.values(activity.submissions || {})) {
      const v = sub.answers?.[f.id];
      if (Array.isArray(v)) {
        for (const item of v) if (item in counts) counts[item]++;
      } else if (typeof v === 'string' && v in counts) {
        counts[v]++;
      }
    }
    return { opts, counts };
  };

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-[70] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
    >
      <div className="w-full max-w-lg rounded-3xl bg-[#0b1324] border border-cyan-400/40 shadow-[0_24px_80px_rgba(0,0,0,0.75)] overflow-hidden my-auto animate-[fadeIn_0.2s_ease-out]">
        {/* Header */}
        <div className={`p-4 sm:p-5 bg-gradient-to-l ${meta.grad} border-b border-white/10 flex items-start justify-between gap-3`}>
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-black border ${meta.badge}`}>
                <Icon className="w-3.5 h-3.5" />
                {meta.label} از طرف {activity.createdBy}
              </span>
              {mustAnswerFirst && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-500/20 text-amber-200 border border-amber-400/40">
                  <Lock className="w-3 h-3" /> پاسخ دهید تا وارد/ادامه دهید
                </span>
              )}
              {pendingCount > 1 && (
                <span className="text-[10px] text-slate-300 font-bold">
                  ({toFaDigits(pendingCount)} مورد فعال)
                </span>
              )}
            </div>
            <h2 className="text-base sm:text-lg font-black text-white leading-snug">
              {activity.title}
            </h2>
            {activity.description && (
              <p className="text-xs text-slate-300 leading-relaxed">{activity.description}</p>
            )}
          </div>
          {!mustAnswerFirst && (
            <button
              type="button"
              onClick={onDismiss}
              title="بستن و ادامه کلاس"
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Body */}
        {existingSub ? (
          <div className="p-4 sm:p-5 space-y-4 max-h-[68vh] overflow-y-auto">
            <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/40 flex items-center gap-3">
              <CheckCircle2 className="w-7 h-7 text-emerald-400 shrink-0" />
              <div className="text-xs space-y-0.5">
                <div className="font-black text-emerald-200 text-sm">پاسخ شما با موفقیت ثبت شد!</div>
                <div className="text-emerald-100/80">
                  مجموع پاسخ‌دهندگان تا این لحظه: <b>{toFaDigits(totalSubs)} نفر</b>
                </div>
                {typeof existingSub.totalGradable === 'number' && existingSub.totalGradable > 0 && (
                  <div className="text-cyan-200 font-bold mt-1">
                    نتیجه آزمونک: {toFaDigits(existingSub.score || 0)} از {toFaDigits(existingSub.totalGradable)} صحیح
                  </div>
                )}
              </div>
            </div>

            {activity.showResults && (
              <div className="space-y-3">
                {activity.fields.map((f) => {
                  const isChoice = f.type === 'single' || f.type === 'multi' || f.type === 'yesno' || f.type === 'rating';
                  const myAns = existingSub.answers[f.id];
                  if (!isChoice) {
                    return (
                      <div key={f.id} className="p-3 rounded-xl bg-white/[0.04] border border-white/10 text-xs">
                        <div className="font-bold text-slate-300 mb-1">{f.label}</div>
                        <div className="text-cyan-200">پاسخ شما: {String(myAns || '—')}</div>
                      </div>
                    );
                  }
                  const { opts, counts } = computeChoiceCounts(f);
                  return (
                    <div key={f.id} className="p-3 rounded-xl bg-white/[0.04] border border-white/10 space-y-2 text-xs">
                      <div className="font-bold text-white">{f.label}</div>
                      {opts.map((opt) => {
                        const c = counts[opt] || 0;
                        const pct = totalSubs > 0 ? Math.round((c / totalSubs) * 100) : 0;
                        const picked = Array.isArray(myAns) ? myAns.includes(opt) : myAns === opt;
                        const isCorrect = f.correctOption && f.correctOption === opt;
                        return (
                          <div key={opt} className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className={`font-bold flex items-center gap-1 ${isCorrect ? 'text-emerald-300' : picked ? 'text-cyan-300' : 'text-slate-300'}`}>
                                {f.type === 'rating' ? `${toFaDigits(opt)} ⭐` : opt}
                                {picked && <span className="text-[9px] px-1.5 rounded bg-cyan-500/25 text-cyan-200">انتخاب شما</span>}
                                {isCorrect && <span className="text-[9px] px-1.5 rounded bg-emerald-500/25 text-emerald-200">پاسخ صحیح</span>}
                              </span>
                              <span className="text-slate-400">{toFaDigits(pct)}٪ ({toFaDigits(c)})</span>
                            </div>
                            <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-500 ${isCorrect ? 'bg-emerald-500' : picked ? 'bg-cyan-500' : 'bg-slate-500'}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              onClick={onDismiss}
              className="w-full py-3 rounded-2xl bg-gradient-to-l from-cyan-500 to-emerald-500 hover:brightness-110 text-slate-950 font-black text-sm shadow-lg cursor-pointer"
            >
              شروع و ادامه کلاس
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4 max-h-[68vh] overflow-y-auto">
            {activity.fields.map((f, idx) => {
              const val = answers[f.id];
              return (
                <div key={f.id} className="space-y-2">
                  <label className="block text-xs sm:text-sm font-extrabold text-slate-100">
                    {activity.fields.length > 1 && (
                      <span className="text-cyan-400 ml-1">{toFaDigits(idx + 1)}.</span>
                    )}
                    {f.label}
                    {f.required !== false && <span className="text-rose-400 mr-1">*</span>}
                  </label>

                  {f.type === 'single' && (
                    <div className="space-y-1.5">
                      {(f.options || []).map((opt) => {
                        const selected = val === opt;
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setSingle(f.id, opt)}
                            className={`w-full text-right px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm font-bold flex items-center justify-between gap-2 transition cursor-pointer ${
                              selected
                                ? 'bg-cyan-500/25 border-cyan-400 text-white shadow'
                                : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/10 text-slate-200'
                            }`}
                          >
                            <span>{opt}</span>
                            <span
                              className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                selected ? 'border-cyan-300 bg-cyan-400' : 'border-slate-500'
                              }`}
                            >
                              {selected && <span className="w-1.5 h-1.5 rounded-full bg-slate-950" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {f.type === 'multi' && (
                    <div className="space-y-1.5">
                      {(f.options || []).map((opt) => {
                        const selected = Array.isArray(val) && val.includes(opt);
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => toggleMulti(f.id, opt)}
                            className={`w-full text-right px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm font-bold flex items-center justify-between gap-2 transition cursor-pointer ${
                              selected
                                ? 'bg-violet-500/25 border-violet-400 text-white'
                                : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/10 text-slate-200'
                            }`}
                          >
                            <span>{opt}</span>
                            <span
                              className={`w-4 h-4 rounded border-2 flex items-center justify-center text-[10px] shrink-0 ${
                                selected ? 'border-violet-300 bg-violet-400 text-slate-950 font-black' : 'border-slate-500'
                              }`}
                            >
                              {selected ? '✓' : ''}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {f.type === 'yesno' && (
                    <div className="grid grid-cols-2 gap-2.5">
                      {(['بله', 'خیر'] as const).map((opt) => {
                        const selected = val === opt;
                        const activeCls =
                          opt === 'بله'
                            ? 'bg-emerald-500/25 border-emerald-400 text-emerald-100'
                            : 'bg-rose-500/25 border-rose-400 text-rose-100';
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setSingle(f.id, opt)}
                            className={`py-3 rounded-xl border font-black text-sm cursor-pointer transition ${
                              selected ? activeCls : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/10 text-slate-200'
                            }`}
                          >
                            {opt === 'بله' ? '✅ بله' : '❌ خیر'}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {f.type === 'rating' && (
                    <div className="grid grid-cols-5 gap-2">
                      {['1', '2', '3', '4', '5'].map((n) => {
                        const selected = val === n;
                        return (
                          <button
                            key={n}
                            type="button"
                            onClick={() => setSingle(f.id, n)}
                            className={`py-2.5 rounded-xl border font-black text-xs flex flex-col items-center gap-0.5 cursor-pointer transition ${
                              selected
                                ? 'bg-amber-500/30 border-amber-400 text-amber-200 scale-105'
                                : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/10 text-slate-300'
                            }`}
                          >
                            <Star className={`w-4 h-4 ${selected ? 'fill-amber-400 text-amber-300' : 'text-slate-400'}`} />
                            <span>{toFaDigits(n)}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {f.type === 'text' && (
                    <input
                      type="text"
                      value={typeof val === 'string' ? val : ''}
                      onChange={(e) => setSingle(f.id, e.target.value)}
                      placeholder={f.placeholder || 'پاسخ خود را بنویسید...'}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.06] border border-white/15 focus:border-cyan-400 text-sm text-white outline-none"
                    />
                  )}

                  {f.type === 'number' && (
                    <input
                      type="number"
                      value={typeof val === 'string' ? val : ''}
                      onChange={(e) => setSingle(f.id, e.target.value)}
                      placeholder={f.placeholder || 'عدد را وارد کنید...'}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.06] border border-white/15 focus:border-cyan-400 text-sm text-white outline-none"
                    />
                  )}

                  {f.type === 'textarea' && (
                    <textarea
                      rows={3}
                      value={typeof val === 'string' ? val : ''}
                      onChange={(e) => setSingle(f.id, e.target.value)}
                      placeholder={f.placeholder || 'توضیح یا پاسخ کامل خود را بنویسید...'}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.06] border border-white/15 focus:border-cyan-400 text-sm text-white outline-none resize-none"
                    />
                  )}
                </div>
              );
            })}

            {errorMsg && (
              <div className="px-3 py-2 rounded-xl bg-rose-500/20 border border-rose-400/40 text-rose-200 text-xs font-bold">
                {errorMsg}
              </div>
            )}

            <div className="pt-1 flex items-center gap-2">
              <button
                type="submit"
                disabled={!activity.active}
                className="flex-1 py-3 rounded-2xl bg-gradient-to-l from-cyan-500 to-sky-500 hover:brightness-110 text-slate-950 font-black text-sm flex items-center justify-center gap-2 shadow-lg disabled:opacity-40 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                {activity.required ? 'ثبت پاسخ و شروع / ادامه کلاس' : 'ثبت پاسخ'}
              </button>
              {!mustAnswerFirst && (
                <button
                  type="button"
                  onClick={onDismiss}
                  className="px-4 py-3 rounded-2xl bg-white/10 hover:bg-white/15 text-slate-200 text-xs font-bold cursor-pointer"
                >
                  بعداً
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
 * 2. TEACHER ACTIVITY STUDIO MODAL (create & view live results + CSV!)
 * ========================================================================== */
interface TeacherStudioProps {
  activities: LiveActivity[];
  studentCount: number;
  initialTab?: 'create' | 'results';
  initialType?: ActivityType;
  onCreate: (payload: {
    type: ActivityType;
    title: string;
    description?: string;
    fields: ActivityField[];
    required: boolean;
    showResults: boolean;
  }) => void;
  onCloseActivity: (id: string) => void;
  onRepushActivity: (id: string) => void;
  onClose: () => void;
}

export function TeacherActivityStudioModal({
  activities,
  studentCount,
  initialTab = 'create',
  initialType = 'poll',
  onCreate,
  onCloseActivity,
  onRepushActivity,
  onClose,
}: TeacherStudioProps) {
  const [tab, setTab] = useState<'create' | 'results'>(initialTab);
  const [type, setType] = useState<ActivityType>(initialType);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [required, setRequired] = useState(true);
  const [showResults, setShowResults] = useState(true);
  const [fields, setFields] = useState<ActivityField[]>([
    {
      id: makeFieldId(),
      label: 'میزان یادگیری و کیفیت کلاس تا این لحظه چطور بود؟',
      type: 'single',
      options: ['عالی بود', 'خوب بود', 'نیاز به توضیح بیشتر دارم'],
      required: true,
    },
  ]);
  const [selectedActivityId, setSelectedActivityId] = useState<string>(activities[0]?.id || '');

  const selectedActivity = useMemo(
    () => activities.find((a) => a.id === selectedActivityId) || activities[0] || null,
    [activities, selectedActivityId]
  );

  const applyTemplate = (tpl: 'poll' | 'yesno' | 'quiz' | 'essay' | 'checkin') => {
    if (tpl === 'poll') {
      setType('poll');
      setTitle('نظرسنجی سریع کلاس');
      setDescription('لطفاً گزینه مورد نظر خود را انتخاب کنید.');
      setShowResults(true);
      setFields([
        {
          id: makeFieldId(),
          label: 'آماده شروع مبحث جدید هستید؟',
          type: 'single',
          options: ['بله، کاملاً آماده‌ام', 'چند دقیقه مرور کنیم', 'سوال دارم'],
          required: true,
        },
      ]);
    } else if (tpl === 'yesno') {
      setType('poll');
      setTitle('تأیید سریع صدا و تصویر');
      setDescription('');
      setShowResults(true);
      setFields([
        { id: makeFieldId(), label: 'آیا صدا و تصویر مدرس را واضح دریافت می‌کنید؟', type: 'yesno', required: true },
      ]);
    } else if (tpl === 'quiz') {
      setType('question');
      setTitle('سوال تستی سریع');
      setDescription('گزینه صحیح را انتخاب کرده و ثبت بزنید.');
      setShowResults(true);
      setFields([
        {
          id: makeFieldId(),
          label: 'متن سوال را اینجا بنویسید...',
          type: 'single',
          options: ['گزینه ۱', 'گزینه ۲', 'گزینه ۳', 'گزینه ۴'],
          correctOption: 'گزینه ۱',
          required: true,
        },
      ]);
    } else if (tpl === 'essay') {
      setType('question');
      setTitle('سوال تشریحی کلاسی');
      setDescription('پاسخ خود را کوتاه و دقیق بنویسید.');
      setShowResults(false);
      setFields([
        {
          id: makeFieldId(),
          label: 'پاسخ سوال مدرس را وارد کنید:',
          type: 'textarea',
          placeholder: 'پاسخ خود را اینجا تایپ کنید...',
          required: true,
        },
      ]);
    } else if (tpl === 'checkin') {
      setType('form');
      setTitle('فرم ورود و حضور و غیاب کلاس');
      setDescription('پیش از شروع تدریس لطفاً اطلاعات زیر را تکمیل کنید.');
      setShowResults(false);
      setRequired(true);
      setFields([
        { id: makeFieldId(), label: 'نام و نام خانوادگی کامل', type: 'text', placeholder: 'مثلاً علی رضایی', required: true },
        { id: makeFieldId(), label: 'شماره دانش‌آموزی / کد کلاس', type: 'text', placeholder: 'اختیاری یا شماره کلاس', required: false },
        { id: makeFieldId(), label: 'آیا تکلیف جلسه قبل را انجام داده‌اید؟', type: 'yesno', required: true },
        { id: makeFieldId(), label: 'میزان آمادگی شما از ۱ تا ۵', type: 'rating', required: true },
      ]);
    }
  };

  const addField = (ft: ActivityFieldType) => {
    const base: ActivityField = {
      id: makeFieldId(),
      label:
        ft === 'yesno'
          ? 'سوال بله / خیر'
          : ft === 'rating'
            ? 'امتیاز از ۱ تا ۵'
            : ft === 'single' || ft === 'multi'
              ? 'سوال چندگزینه‌ای'
              : 'عنوان فیلد جدید',
      type: ft,
      required: true,
      ...(ft === 'single' || ft === 'multi' ? { options: ['گزینه ۱', 'گزینه ۲'] } : {}),
    };
    setFields((prev) => [...prev, base]);
  };

  const updateField = (fid: string, patch: Partial<ActivityField>) => {
    setFields((prev) => prev.map((f) => (f.id === fid ? { ...f, ...patch } : f)));
  };

  const handlePublish = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedFields = fields
      .map((f) => ({
        ...f,
        label: f.label.trim(),
        options:
          f.type === 'single' || f.type === 'multi'
            ? (f.options || []).map((o) => o.trim()).filter(Boolean)
            : undefined,
      }))
      .filter((f) => f.label && (f.type !== 'single' && f.type !== 'multi' ? true : (f.options?.length || 0) >= 2));
    if (!cleanedFields.length) return;
    const finalTitle = title.trim() || cleanedFields[0].label.slice(0, 70);
    onCreate({
      type,
      title: finalTitle,
      description: description.trim() || undefined,
      fields: cleanedFields,
      required,
      showResults,
    });
    setTab('results');
  };

  const exportCsv = (act: LiveActivity) => {
    const subs = Object.values(act.submissions || {});
    const header = ['نام شرکت‌کننده', 'زمان ثبت', ...act.fields.map((f) => f.label)];
    const rows = subs.map((s) => [
      s.userName,
      s.submittedAt,
      ...act.fields.map((f) => {
        const v = s.answers[f.id];
        return Array.isArray(v) ? v.join(' | ') : String(v ?? '');
      }),
    ]);
    const csv = '\uFEFF' + [header, ...rows].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `navidclass-${act.type}-${act.id}.csv`;
    a.click();
  };

  return (
    <div dir="rtl" className="fixed inset-0 z-[65] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-3xl bg-[#0b1324] border border-white/15 shadow-2xl overflow-hidden">
        {/* Top bar */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-white/10 bg-slate-900/90 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-cyan-400" />
            <div>
              <h2 className="text-sm sm:text-base font-black text-white">ارسال نظرسنجی، سوال و فرم روی صفحه</h2>
              <p className="text-[11px] text-slate-400">بلافاصله به‌صورت پنجره روی صفحه همه دانش‌آموزان باز می‌شود</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/5 hover:bg-white/15 text-slate-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode switch */}
        <div className="grid grid-cols-2 gap-1.5 p-2 bg-black/30 border-b border-white/10 text-xs font-bold">
          <button
            type="button"
            onClick={() => setTab('create')}
            className={`py-2 rounded-xl flex items-center justify-center gap-1.5 cursor-pointer ${
              tab === 'create' ? 'bg-cyan-500 text-slate-950 font-black' : 'text-slate-300 hover:bg-white/5'
            }`}
          >
            <Plus className="w-4 h-4" /> ساخت و ارسال جدید
          </button>
          <button
            type="button"
            onClick={() => setTab('results')}
            className={`py-2 rounded-xl flex items-center justify-center gap-1.5 cursor-pointer ${
              tab === 'results' ? 'bg-cyan-500 text-slate-950 font-black' : 'text-slate-300 hover:bg-white/5'
            }`}
          >
            <Eye className="w-4 h-4" /> نتایج زنده ({toFaDigits(activities.length)})
          </button>
        </div>

        {/* CREATE TAB */}
        {tab === 'create' && (
          <form onSubmit={handlePublish} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs">
            {/* Quick templates */}
            <div className="space-y-1.5">
              <div className="text-[11px] text-slate-400 font-bold">قالب‌های آماده ۱-کلیکی:</div>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" onClick={() => applyTemplate('checkin')} className="px-2.5 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-200 font-bold cursor-pointer">
                  📋 فرم ورود و حضور
                </button>
                <button type="button" onClick={() => applyTemplate('poll')} className="px-2.5 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-200 font-bold cursor-pointer">
                  📊 نظرسنجی گزینه‌ای
                </button>
                <button type="button" onClick={() => applyTemplate('yesno')} className="px-2.5 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-200 font-bold cursor-pointer">
                  ✅ بله / خیر سریع
                </button>
                <button type="button" onClick={() => applyTemplate('quiz')} className="px-2.5 py-1.5 rounded-xl bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/35 text-violet-200 font-bold cursor-pointer">
                  ❓ سوال تستی (با پاسخ صحیح)
                </button>
                <button type="button" onClick={() => applyTemplate('essay')} className="px-2.5 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-200 font-bold cursor-pointer">
                  ✍️ سوال تشریحی
                </button>
              </div>
            </div>

            {/* Type selector */}
            <div className="grid grid-cols-3 gap-2">
              {(['poll', 'question', 'form'] as ActivityType[]).map((t) => {
                const m = activityTypeMeta(t);
                const Ic = m.icon;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setType(t)}
                    className={`py-2 px-2.5 rounded-xl border font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                      type === t ? m.badge : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    <Ic className="w-3.5 h-3.5" /> {m.label}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-300 font-bold mb-1">عنوان</label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="مثلاً فرم حضور / نظرسنجی شروع کلاس"
                  className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/15 focus:border-cyan-400 text-white outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-300 font-bold mb-1">توضیح کوتاه (اختیاری)</label>
                <input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="مثلاً لطفاً قبل از شروع درس پاسخ دهید"
                  className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/15 focus:border-cyan-400 text-white outline-none"
                />
              </div>
            </div>

            {/* Fields list */}
            <div className="space-y-3">
              {fields.map((f, i) => (
                <div key={f.id} className="p-3 rounded-2xl bg-white/[0.04] border border-white/10 space-y-2.5">
                  <div className="flex items-center gap-2">
                    <span className="text-cyan-400 font-black">{toFaDigits(i + 1)}.</span>
                    <input
                      value={f.label}
                      onChange={(e) => updateField(f.id, { label: e.target.value })}
                      placeholder="متن سوال یا عنوان فیلد..."
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-white outline-none focus:border-cyan-400"
                    />
                    <select
                      value={f.type}
                      onChange={(e) => {
                        const nt = e.target.value as ActivityFieldType;
                        updateField(f.id, {
                          type: nt,
                          options: nt === 'single' || nt === 'multi' ? f.options?.length ? f.options : ['گزینه ۱', 'گزینه ۲'] : undefined,
                          correctOption: undefined,
                        });
                      }}
                      className="px-2 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-slate-200 text-[11px] outline-none"
                    >
                      <option value="single">تک‌گزینه‌ای</option>
                      <option value="multi">چندانتخابی</option>
                      <option value="yesno">بله / خیر</option>
                      <option value="rating">امتیاز ۱ تا ۵</option>
                      <option value="text">متن کوتاه</option>
                      <option value="textarea">متن بلند (تشریحی)</option>
                      <option value="number">عددی</option>
                    </select>
                    {fields.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setFields((prev) => prev.filter((x) => x.id !== f.id))}
                        className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {(f.type === 'single' || f.type === 'multi') && (
                    <div className="space-y-1.5 pr-4">
                      {(f.options || []).map((opt, oi) => (
                        <div key={oi} className="flex items-center gap-1.5">
                          <input
                            value={opt}
                            onChange={(e) => {
                              const next = [...(f.options || [])];
                              const old = next[oi];
                              next[oi] = e.target.value;
                              updateField(f.id, {
                                options: next,
                                correctOption: f.correctOption === old ? e.target.value : f.correctOption,
                              });
                            }}
                            placeholder={`گزینه ${toFaDigits(oi + 1)}`}
                            className="flex-1 px-2.5 py-1 rounded-lg bg-slate-950/70 border border-white/10 text-white text-[11px] outline-none focus:border-cyan-400"
                          />
                          {type === 'question' && f.type === 'single' && (
                            <button
                              type="button"
                              onClick={() => updateField(f.id, { correctOption: f.correctOption === opt ? undefined : opt })}
                              title="انتخاب به‌عنوان پاسخ صحیح"
                              className={`px-2 py-1 rounded-lg text-[10px] font-bold border cursor-pointer ${
                                f.correctOption === opt
                                  ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                                  : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                              }`}
                            >
                              {f.correctOption === opt ? '✓ صحیح' : 'صحیح؟'}
                            </button>
                          )}
                          {(f.options?.length || 0) > 2 && (
                            <button
                              type="button"
                              onClick={() =>
                                updateField(f.id, { options: (f.options || []).filter((_, idx) => idx !== oi) })
                              }
                              className="p-1 text-slate-400 hover:text-rose-400 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() =>
                          updateField(f.id, {
                            options: [...(f.options || []), `گزینه ${toFaDigits((f.options?.length || 0) + 1)}`],
                          })
                        }
                        className="text-[11px] text-cyan-300 hover:text-cyan-200 font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" /> افزودن گزینه
                      </button>
                    </div>
                  )}

                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={f.required !== false}
                      onChange={(e) => updateField(f.id, { required: e.target.checked })}
                      className="accent-cyan-400"
                    />
                    پاسخ به این سوال اجباری باشد
                  </label>
                </div>
              ))}

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-400">افزودن سوال/فیلد:</span>
                <button type="button" onClick={() => addField('single')} className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-[11px] cursor-pointer">+ گزینه‌ای</button>
                <button type="button" onClick={() => addField('text')} className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-[11px] cursor-pointer">+ متنی</button>
                <button type="button" onClick={() => addField('yesno')} className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-[11px] cursor-pointer">+ بله/خیر</button>
                <button type="button" onClick={() => addField('rating')} className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-[11px] cursor-pointer">+ امتیاز</button>
                <button type="button" onClick={() => addField('textarea')} className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-[11px] cursor-pointer">+ تشریحی</button>
              </div>
            </div>

            {/* Behavior toggles */}
            <div className="p-3 rounded-2xl bg-cyan-500/10 border border-cyan-500/25 space-y-2">
              <label className="flex items-center gap-2 cursor-pointer font-bold text-cyan-100">
                <input
                  type="checkbox"
                  checked={required}
                  onChange={(e) => setRequired(e.target.checked)}
                  className="w-4 h-4 accent-cyan-400"
                />
                <span>الزامی روی صفحه دانش‌آموز (تا جواب ندهد پنجره بسته نشود — مناسب قبل/بعد شروع کلاس)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-slate-200">
                <input
                  type="checkbox"
                  checked={showResults}
                  onChange={(e) => setShowResults(e.target.checked)}
                  className="w-4 h-4 accent-cyan-400"
                />
                <span>نمایش نمودار نتایج زنده به دانش‌آموز پس از ثبت پاسخ</span>
              </label>
            </div>

            <button
              type="submit"
              className="w-full py-3 rounded-2xl bg-gradient-to-l from-cyan-500 to-emerald-500 hover:brightness-110 text-slate-950 font-black text-sm flex items-center justify-center gap-2 shadow-xl cursor-pointer"
            >
              <Send className="w-4 h-4" />
              ارسال فوری روی صفحه همه دانش‌آموزان
            </button>
          </form>
        )}

        {/* RESULTS TAB */}
        {tab === 'results' && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs">
            {activities.length === 0 ? (
              <div className="text-center py-12 text-slate-400 space-y-2">
                <ClipboardList className="w-10 h-10 mx-auto text-slate-600" />
                <div>هنوز نظرسنجی، سوال یا فرمی ارسال نشده است.</div>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                  {activities.map((a) => {
                    const cnt = Object.keys(a.submissions || {}).length;
                    const active = selectedActivity?.id === a.id;
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => setSelectedActivityId(a.id)}
                        className={`px-3 py-1.5 rounded-xl border shrink-0 font-bold flex items-center gap-1.5 cursor-pointer ${
                          active
                            ? 'bg-cyan-500/20 border-cyan-400 text-white'
                            : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        <span className={`w-2 h-2 rounded-full ${a.active ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'}`} />
                        <span className="max-w-[140px] truncate">{a.title}</span>
                        <span className="text-[10px] text-cyan-300">({toFaDigits(cnt)})</span>
                      </button>
                    );
                  })}
                </div>

                {selectedActivity && (() => {
                  const subs = Object.values(selectedActivity.submissions || {});
                  const total = subs.length;
                  const meta = activityTypeMeta(selectedActivity.type);
                  return (
                    <div className="space-y-4">
                      <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${meta.badge}`}>
                              {meta.label}
                            </span>
                            <span className="text-sm font-black text-white">{selectedActivity.title}</span>
                          </div>
                          <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-2">
                            <span className="flex items-center gap-1 text-emerald-300 font-bold">
                              <Users className="w-3.5 h-3.5" />
                              {toFaDigits(total)} از {toFaDigits(Math.max(studentCount, total))} دانش‌آموز پاسخ دادند
                            </span>
                            <span>• {selectedActivity.active ? 'در حال دریافت پاسخ' : 'بسته‌شده'}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {selectedActivity.active && (
                            <>
                              <button
                                type="button"
                                onClick={() => onRepushActivity(selectedActivity.id)}
                                className="px-2.5 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-400/35 font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <RefreshCw className="w-3.5 h-3.5" /> ارسال مجدد روی صفحه
                              </button>
                              <button
                                type="button"
                                onClick={() => onCloseActivity(selectedActivity.id)}
                                className="px-2.5 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-400/35 font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <StopCircle className="w-3.5 h-3.5" /> بستن
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => exportCsv(selectedActivity)}
                            disabled={total === 0}
                            className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" /> CSV
                          </button>
                        </div>
                      </div>

                      {/* Aggregate charts */}
                      {selectedActivity.fields
                        .filter((f) => f.type === 'single' || f.type === 'multi' || f.type === 'yesno' || f.type === 'rating')
                        .map((f) => {
                          const opts =
                            f.type === 'yesno'
                              ? ['بله', 'خیر']
                              : f.type === 'rating'
                                ? ['1', '2', '3', '4', '5']
                                : f.options || [];
                          return (
                            <div key={f.id} className="p-3 rounded-2xl bg-slate-900/70 border border-white/10 space-y-2">
                              <div className="font-bold text-white">{f.label}</div>
                              {opts.map((o) => {
                                const c = subs.filter((s) => {
                                  const v = s.answers[f.id];
                                  return Array.isArray(v) ? v.includes(o) : v === o;
                                }).length;
                                const pct = total > 0 ? Math.round((c / total) * 100) : 0;
                                const isCorr = f.correctOption === o;
                                return (
                                  <div key={o} className="space-y-1">
                                    <div className="flex justify-between text-[11px]">
                                      <span className={isCorr ? 'text-emerald-300 font-bold' : 'text-slate-200'}>
                                        {f.type === 'rating' ? `${toFaDigits(o)} ⭐` : o} {isCorr ? '✓ (صحیح)' : ''}
                                      </span>
                                      <span className="text-slate-400">
                                        {toFaDigits(pct)}٪ ({toFaDigits(c)} نفر)
                                      </span>
                                    </div>
                                    <div className="h-2.5 rounded-full bg-slate-800 overflow-hidden">
                                      <div
                                        className={`h-full rounded-full ${isCorr ? 'bg-emerald-500' : 'bg-cyan-500'}`}
                                        style={{ width: `${pct}%` }}
                                      />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          );
                        })}

                      {/* Individual responses table */}
                      <div className="space-y-2">
                        <div className="font-bold text-slate-300">پاسخ‌های فردی ({toFaDigits(total)}):</div>
                        {subs.length === 0 ? (
                          <div className="text-center py-6 rounded-2xl bg-white/[0.02] border border-dashed border-white/10 text-slate-500">
                            در انتظار ثبت پاسخ دانش‌آموزان...
                          </div>
                        ) : (
                          <div className="overflow-x-auto rounded-2xl border border-white/10">
                            <table className="w-full text-[11px] text-right">
                              <thead className="bg-slate-900 text-slate-300">
                                <tr>
                                  <th className="px-3 py-2 font-bold">نام</th>
                                  {selectedActivity.fields.map((f) => (
                                    <th key={f.id} className="px-3 py-2 font-bold max-w-[160px] truncate">{f.label}</th>
                                  ))}
                                  <th className="px-3 py-2 font-bold">نمره</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-white/10 bg-white/[0.02]">
                                {subs.map((s) => (
                                  <tr key={s.socketId}>
                                    <td className="px-3 py-2 font-bold text-white whitespace-nowrap">{s.userName}</td>
                                    {selectedActivity.fields.map((f) => {
                                      const v = s.answers[f.id];
                                      return (
                                        <td key={f.id} className="px-3 py-2 text-slate-200 max-w-[200px] break-words">
                                          {Array.isArray(v) ? v.join('، ') : f.type === 'rating' && v ? `${toFaDigits(String(v))} ⭐` : String(v || '—')}
                                        </td>
                                      );
                                    })}
                                    <td className="px-3 py-2 text-emerald-300 font-bold whitespace-nowrap">
                                      {s.totalGradable ? `${toFaDigits(s.score || 0)}/${toFaDigits(s.totalGradable)}` : '—'}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
