import { useEffect, useRef, useState } from 'react';
import { Plus, Play, Clock, Award, Trash2, CheckCircle2, FileText, X, Printer } from 'lucide-react';
import { apiFetch } from '../../utils/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatDateFa, formatDuration, toFaDigits } from '../../utils/format';

interface ExamSummary {
  id: number;
  title: string;
  description: string;
  creator_name: string;
  duration_minutes: number;
  pass_score: number;
  questions_count: number;
  max_score: number;
  attempts_count: number;
  status: string;
}

interface Question {
  id: number;
  q_type: 'mcq' | 'tf' | 'essay';
  prompt: string;
  options: string[];
  correct_answer?: string;
  points: number;
}

interface Attempt {
  id: number;
  exam_id: number;
  user_name: string;
  answers_json: string;
  essay_scores_json: string;
  auto_score: number;
  manual_score: number;
  total_score: number;
  max_score: number;
  status: string;
  submitted_at: string;
}

export function ExamsTab() {
  const { user } = useAuth();
  const { toast } = useToast();
  const isStaff = user?.role === 'admin' || user?.role === 'operator';

  const [exams, setExams] = useState<ExamSummary[]>([]);
  const [myAttempts, setMyAttempts] = useState<Attempt[]>([]);

  // Take exam state
  const [taking, setTaking] = useState<{ exam: ExamSummary; questions: Question[] } | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const answersRef = useRef<Record<string, string>>({});
  const submittingRef = useRef(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [resultModal, setResultModal] = useState<{ attempt: Attempt; title: string; passScore: number } | null>(null);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  // Results & grading modal
  const [grading, setGrading] = useState<{ exam: ExamSummary; questions: Question[]; attempts: Attempt[] } | null>(null);
  const [essayScores, setEssayScores] = useState<Record<number, Record<string, number>>>({});

  // Create exam modal
  const [builderOpen, setBuilderOpen] = useState(false);
  const [newExam, setNewExam] = useState({ title: '', description: '', duration_minutes: 15, pass_score: 50, shuffle_questions: false });
  const [newQs, setNewQs] = useState<Array<{ q_type: 'mcq' | 'tf' | 'essay'; prompt: string; options: string[]; correct_answer: string; points: number }>>([
    { q_type: 'mcq', prompt: '', options: ['', '', '', ''], correct_answer: '0', points: 5 },
  ]);

  const load = async () => {
    const d = await apiFetch<{ exams?: ExamSummary[]; myAttempts?: Attempt[] }>('/api/exams');
    setExams(Array.isArray(d.exams) ? d.exams : []);
    setMyAttempts(Array.isArray(d.myAttempts) ? d.myAttempts : []);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  // Countdown timer when taking exam
  useEffect(() => {
    if (!taking) return;
    submittingRef.current = false;
    const t = setInterval(() => {
      setSecondsLeft((s) => {
        if (s <= 1) {
          clearInterval(t);
          void submitExam(answersRef.current);
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [taking]);

  const startExam = async (exam: ExamSummary) => {
    const d = await apiFetch<{ questions: Question[] }>(`/api/exams/${exam.id}`);
    setAnswers({});
    answersRef.current = {};
    submittingRef.current = false;
    setSecondsLeft(exam.duration_minutes * 60);
    setTaking({ exam, questions: d.questions });
  };

  const submitExam = async (overrideAnswers?: Record<string, string>) => {
    if (!taking || submittingRef.current) return;
    submittingRef.current = true;
    try {
      const payload = overrideAnswers ?? answersRef.current;
      const res = await apiFetch<{ attempt: Attempt; hasEssay: boolean }>(`/api/exams/${taking.exam.id}/submit`, {
        method: 'POST',
        body: JSON.stringify({ answers: payload }),
      });
      setResultModal({ attempt: res.attempt, title: taking.exam.title, passScore: taking.exam.pass_score });
      setTaking(null);
      toast(res.hasEssay ? 'آزمون ثبت شد! سوالات تستی تصحیح شدند و تشریحی در انتظار مدرس است.' : 'آزمون تصحیح شد!', 'success');
      load();
    } catch (err) {
      submittingRef.current = false;
      toast((err as Error).message, 'error');
    }
  };

  const openGrading = async (exam: ExamSummary) => {
    const d = await apiFetch<{ questions: Question[]; attempts: Attempt[] }>(`/api/exams/${exam.id}`);
    const init: Record<number, Record<string, number>> = {};
    d.attempts.forEach((a) => {
      init[a.id] = JSON.parse(a.essay_scores_json || '{}');
    });
    setEssayScores(init);
    setGrading({ exam, questions: d.questions, attempts: d.attempts });
  };

  const saveGrade = async (attemptId: number) => {
    try {
      const res = await apiFetch<{ attempt: Attempt }>(`/api/exams/attempts/${attemptId}/grade`, {
        method: 'POST',
        body: JSON.stringify({ essay_scores: essayScores[attemptId] || {} }),
      });
      setGrading((prev) =>
        prev ? { ...prev, attempts: prev.attempts.map((a) => (a.id === attemptId ? res.attempt : a)) } : null
      );
      toast('نمره تشریحی و کارنامه نهایی ذخیره شد!', 'success');
      load();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const createExam = async (e: React.FormEvent) => {
    e.preventDefault();
    const validQs = newQs.filter((q) => q.prompt.trim());
    if (validQs.length === 0) {
      toast('حداقل یک سوال وارد کنید.', 'error');
      return;
    }
    try {
      await apiFetch('/api/exams', { method: 'POST', body: JSON.stringify({ ...newExam, questions: validQs }) });
      setBuilderOpen(false);
      setNewExam({ title: '', description: '', duration_minutes: 15, pass_score: 50, shuffle_questions: false });
      setNewQs([{ q_type: 'mcq', prompt: '', options: ['', '', '', ''], correct_answer: '0', points: 5 }]);
      toast('آزمون جدید منتشر شد!', 'success');
      load();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black">سرویس آزمون آنلاین</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            ساخت و برگزاری آزمون‌های تستی، صحیح/غلط و تشریحی با تایمر معکوس، تصحیح خودکار و کارنامه قابل چاپ
          </p>
        </div>
        {isStaff && (
          <button
            onClick={() => setBuilderOpen(true)}
            className="px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> ساخت آزمون جدید
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {exams.map((ex) => {
          const myLast = myAttempts.find((a) => a.exam_id === ex.id);
          return (
            <div key={ex.id} className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400">منتشر شده</span>
                  <span className="text-[11px] text-slate-500 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-cyan-500" /> {toFaDigits(ex.duration_minutes)} دقیقه
                  </span>
                </div>
                <h3 className="font-extrabold text-base mt-2">{ex.title}</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{ex.description}</p>
                <div className="flex flex-wrap gap-3 mt-3 text-[11px] text-slate-500">
                  <span>تعداد سوال: <b>{toFaDigits(ex.questions_count)}</b></span>
                  <span>بارم کل: <b>{toFaDigits(ex.max_score)}</b></span>
                  <span>حد نصاب: <b>{toFaDigits(ex.pass_score)}٪</b></span>
                  <span>شرکت‌کنندگان: <b>{toFaDigits(ex.attempts_count)}</b></span>
                </div>
                {myLast && (
                  <div className="mt-3 p-2.5 rounded-xl bg-cyan-500/10 border border-cyan-500/25 text-xs flex items-center justify-between">
                    <span>آخرین نمره شما: <b className="text-cyan-400">{toFaDigits(myLast.total_score)} / {toFaDigits(myLast.max_score)}</b></span>
                    <button
                      onClick={() => setResultModal({ attempt: myLast, title: ex.title, passScore: ex.pass_score })}
                      className="text-[11px] text-cyan-400 underline cursor-pointer"
                    >
                      مشاهده کارنامه
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-white/10 text-xs">
                <button
                  onClick={() => startExam(ex)}
                  className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-600 text-white font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" /> شرکت در آزمون
                </button>
                <div className="flex items-center gap-1.5">
                  {isStaff && (
                    <>
                      <button
                        onClick={() => openGrading(ex)}
                        className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 font-bold flex items-center gap-1 hover:border-cyan-500 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" /> نتایج و تصحیح
                      </button>
                      <button
                        onClick={async () => {
                          if (!confirm('آزمون حذف شود؟')) return;
                          await apiFetch(`/api/exams/${ex.id}`, { method: 'DELETE' });
                          load();
                        }}
                        className="p-2 rounded-xl text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Take Exam Modal */}
      {taking && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#0b1222] border border-cyan-500/30 overflow-hidden my-6">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h3 className="font-extrabold text-sm">{taking.exam.title}</h3>
                <div className="text-[11px] text-slate-400">
                  پاسخ‌داده‌شده: {toFaDigits(Object.keys(answers).length)} از {toFaDigits(taking.questions.length)}
                </div>
              </div>
              <div className={`px-3 py-1.5 rounded-xl font-mono text-sm font-black ${secondsLeft < 60 ? 'bg-rose-600' : 'bg-cyan-500/20 text-cyan-300'}`} dir="ltr">
                ⏱ {formatDuration(secondsLeft)}
              </div>
            </div>
            <div className="p-6 space-y-5 max-h-[68vh] overflow-y-auto text-sm">
              {taking.questions.map((q, idx) => (
                <div key={q.id} className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.025] space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-bold">{toFaDigits(idx + 1)}. {q.prompt}</span>
                    <span className="text-[11px] px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-400 shrink-0">{toFaDigits(q.points)} نمره</span>
                  </div>
                  {q.q_type === 'essay' ? (
                    <textarea
                      rows={3}
                      value={answers[String(q.id)] || ''}
                      onChange={(e) => setAnswers({ ...answers, [String(q.id)]: e.target.value })}
                      placeholder="پاسخ تشریحی خود را بنویسید..."
                      className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-black/30 border border-slate-200 dark:border-white/10 outline-none focus:border-cyan-500"
                    />
                  ) : (
                    <div className="space-y-1.5 text-xs">
                      {q.options.map((opt, oi) => {
                        const checked = answers[String(q.id)] === String(oi);
                        return (
                          <button
                            type="button"
                            key={oi}
                            onClick={() => setAnswers({ ...answers, [String(q.id)]: String(oi) })}
                            className={`w-full text-right px-3.5 py-2.5 rounded-xl border transition cursor-pointer ${
                              checked ? 'border-cyan-500 bg-cyan-500/15 font-bold' : 'border-slate-200 dark:border-white/10 hover:border-cyan-500/40'
                            }`}
                          >
                            {toFaDigits(oi + 1)}) {opt}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
            <div className="px-6 py-4 border-t border-slate-200 dark:border-white/10 flex justify-between">
              <button onClick={() => confirm('آزمون لغو شود؟') && setTaking(null)} className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-white/10 text-xs cursor-pointer">
                انصراف
              </button>
              <button onClick={() => void submitExam()} className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer">
                ثبت نهایی و دریافت کارنامه
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Printable Report Card */}
      {resultModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white text-slate-900 p-7 text-center space-y-4 border-4 border-double border-cyan-500 shadow-2xl">
            <Award className="w-14 h-14 text-amber-500 mx-auto" />
            <h3 className="text-xl font-black">کارنامه آزمون آنلاین</h3>
            <p className="text-xs text-slate-500">{resultModal.title}</p>
            <div className="p-4 rounded-xl bg-slate-100 space-y-1">
              <div className="text-xs text-slate-500">آزمون‌دهنده: <b className="text-slate-900">{resultModal.attempt.user_name}</b></div>
              <div className="text-3xl font-black text-cyan-600 pt-1">
                {toFaDigits(resultModal.attempt.total_score)} / {toFaDigits(resultModal.attempt.max_score)}
              </div>
              <div className="text-xs font-bold">
                {Math.round((resultModal.attempt.total_score / Math.max(1, resultModal.attempt.max_score)) * 100) >= resultModal.passScore
                  ? '✅ قبول شده'
                  : resultModal.attempt.status === 'submitted'
                  ? '⏳ در انتظار تصحیح سوال تشریحی'
                  : 'نیاز به تلاش بیشتر'}
              </div>
            </div>
            <div className="no-print flex gap-2 justify-center pt-2">
              <button onClick={() => window.print()} className="px-4 py-2 rounded-xl bg-cyan-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer">
                <Printer className="w-3.5 h-3.5" /> چاپ کارنامه
              </button>
              <button onClick={() => setResultModal(null)} className="px-4 py-2 rounded-xl bg-slate-200 text-xs font-bold cursor-pointer">بستن</button>
            </div>
          </div>
        </div>
      )}

      {/* Grading Modal */}
      {grading && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-3xl rounded-2xl bg-white dark:bg-[#0b1222] border border-white/15 p-6 space-y-4 text-xs my-6 max-h-[88vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/10 pb-3">
              <h3 className="font-extrabold text-sm">نتایج و تصحیح تشریحی — {grading.exam.title}</h3>
              <button onClick={() => setGrading(null)} className="p-1 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {grading.attempts.length === 0 ? (
              <div className="py-8 text-center text-slate-500">هنوز کسی در این آزمون شرکت نکرده است.</div>
            ) : (
              grading.attempts.map((a) => {
                const ans = JSON.parse(a.answers_json || '{}');
                const essays = grading.questions.filter((q) => q.q_type === 'essay');
                return (
                  <div key={a.id} className="p-4 rounded-xl border border-slate-200 dark:border-white/10 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-sm">{a.user_name}</span>
                        <span className="mr-2 text-slate-500">{formatDateFa(a.submitted_at)}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-400 font-bold">
                          جمع: {toFaDigits(a.total_score)} / {toFaDigits(a.max_score)}
                        </span>
                        <span className={`px-2 py-0.5 rounded ${a.status === 'graded' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'}`}>
                          {a.status === 'graded' ? 'تصحیح شده' : 'نیاز به تصحیح'}
                        </span>
                      </div>
                    </div>
                    {essays.map((eq) => (
                      <div key={eq.id} className="p-3 rounded-lg bg-slate-100 dark:bg-white/5 space-y-1.5">
                        <div className="font-semibold">{eq.prompt} (بارم: {toFaDigits(eq.points)})</div>
                        <p className="text-slate-600 dark:text-slate-300 bg-white dark:bg-black/30 p-2 rounded">
                          {ans[String(eq.id)] || '— بدون پاسخ —'}
                        </p>
                        <div className="flex items-center gap-2">
                          <label>نمره تشریحی:</label>
                          <input
                            type="number"
                            min={0}
                            max={eq.points}
                            step={0.5}
                            value={essayScores[a.id]?.[String(eq.id)] ?? 0}
                            onChange={(e) =>
                              setEssayScores((prev) => ({
                                ...prev,
                                [a.id]: { ...(prev[a.id] || {}), [String(eq.id)]: Number(e.target.value) },
                              }))
                            }
                            className="w-20 px-2 py-1 rounded bg-white dark:bg-slate-900 border border-white/15"
                          />
                        </div>
                      </div>
                    ))}
                    {essays.length > 0 && (
                      <button
                        onClick={() => saveGrade(a.id)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> ثبت نمره نهایی
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Exam Builder Modal */}
      {builderOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form onSubmit={createExam} className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#0b1222] border border-white/15 p-6 space-y-4 text-xs my-6 max-h-[88vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/10 pb-3">
              <h3 className="font-extrabold text-base">آزمون‌ساز آنلاین</h3>
              <button type="button" onClick={() => setBuilderOpen(false)} className="p-1 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input required placeholder="عنوان آزمون *" value={newExam.title} onChange={(e) => setNewExam({ ...newExam, title: e.target.value })} className="sm:col-span-3 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none" />
              <input placeholder="توضیحات" value={newExam.description} onChange={(e) => setNewExam({ ...newExam, description: e.target.value })} className="sm:col-span-3 px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none" />
              <div>
                <label className="text-slate-500">مدت (دقیقه)</label>
                <input type="number" min={1} value={newExam.duration_minutes} onChange={(e) => setNewExam({ ...newExam, duration_minutes: Number(e.target.value) })} className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10" />
              </div>
              <div>
                <label className="text-slate-500">حد نصاب قبولی (٪)</label>
                <input type="number" min={0} max={100} value={newExam.pass_score} onChange={(e) => setNewExam({ ...newExam, pass_score: Number(e.target.value) })} className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10" />
              </div>
            </div>

            <div className="space-y-3 pt-2">
              {newQs.map((q, qi) => (
                <div key={qi} className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">سوال {toFaDigits(qi + 1)}</span>
                    <div className="flex items-center gap-2">
                      <select
                        value={q.q_type}
                        onChange={(e) => {
                          const t = e.target.value as 'mcq' | 'tf' | 'essay';
                          setNewQs(newQs.map((x, i) => (i === qi ? { ...x, q_type: t, options: t === 'tf' ? ['صحیح', 'غلط'] : ['', '', '', ''] } : x)));
                        }}
                        className="px-2 py-1 rounded bg-white dark:bg-slate-900 border border-white/15"
                      >
                        <option value="mcq">چندگزینه‌ای</option>
                        <option value="tf">صحیح / غلط</option>
                        <option value="essay">تشریحی</option>
                      </select>
                      <input type="number" min={1} value={q.points} onChange={(e) => setNewQs(newQs.map((x, i) => (i === qi ? { ...x, points: Number(e.target.value) } : x)))} className="w-16 px-2 py-1 rounded bg-white dark:bg-slate-900 border border-white/15" title="بارم" />
                      {newQs.length > 1 && (
                        <button type="button" onClick={() => setNewQs(newQs.filter((_, i) => i !== qi))} className="text-rose-400 cursor-pointer"><X className="w-4 h-4" /></button>
                      )}
                    </div>
                  </div>
                  <input required placeholder="متن سوال..." value={q.prompt} onChange={(e) => setNewQs(newQs.map((x, i) => (i === qi ? { ...x, prompt: e.target.value } : x)))} className="w-full px-3 py-2 rounded-lg bg-white dark:bg-black/30 border border-slate-200 dark:border-white/10" />
                  {q.q_type === 'mcq' && (
                    <div className="grid grid-cols-2 gap-2">
                      {q.options.map((o, oi) => (
                        <div key={oi} className="flex items-center gap-1.5">
                          <input type="radio" name={`ans-${qi}`} checked={q.correct_answer === String(oi)} onChange={() => setNewQs(newQs.map((x, i) => (i === qi ? { ...x, correct_answer: String(oi) } : x)))} />
                          <input placeholder={`گزینه ${toFaDigits(oi + 1)}`} value={o} onChange={(e) => setNewQs(newQs.map((x, i) => (i === qi ? { ...x, options: x.options.map((v, vi) => (vi === oi ? e.target.value : v)) } : x)))} className="flex-1 px-2 py-1.5 rounded bg-white dark:bg-black/30 border border-slate-200 dark:border-white/10" />
                        </div>
                      ))}
                    </div>
                  )}
                  {q.q_type === 'tf' && (
                    <div className="flex gap-4">
                      {['صحیح', 'غلط'].map((lbl, oi) => (
                        <label key={lbl} className="flex items-center gap-1.5 cursor-pointer">
                          <input type="radio" name={`ans-${qi}`} checked={q.correct_answer === String(oi)} onChange={() => setNewQs(newQs.map((x, i) => (i === qi ? { ...x, correct_answer: String(oi) } : x)))} />
                          {lbl}
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              <button
                type="button"
                onClick={() => setNewQs([...newQs, { q_type: 'mcq', prompt: '', options: ['', '', '', ''], correct_answer: '0', points: 5 }])}
                className="w-full py-2 rounded-xl border border-dashed border-cyan-500/40 text-cyan-400 font-bold cursor-pointer"
              >
                + افزودن سوال جدید
              </button>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-white/10">
              <button type="button" onClick={() => setBuilderOpen(false)} className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-white/10 cursor-pointer">لغو</button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-cyan-500 text-white font-bold cursor-pointer">انتشار آزمون</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
