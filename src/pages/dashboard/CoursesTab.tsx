import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, BookOpen, Users, Upload, CheckCircle2, Tag, Video, MessageSquare, ArrowRight, X, Download } from 'lucide-react';
import { apiFetch } from '../../utils/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatDateFa, formatToman, toFaDigits } from '../../utils/format';

interface Course {
  id: number;
  title: string;
  subtitle: string;
  description: string;
  instructor_name: string;
  category: string;
  price: number;
  cover_gradient: string;
  lessons_count?: number;
  students_count: number;
  room_slug?: string;
  enrolled?: boolean;
}

interface Lesson {
  id: number;
  lesson_number: number;
  title: string;
  content: string;
  assignment_prompt: string;
  duration_label: string;
}

interface Submission {
  id: number;
  lesson_id: number;
  user_name: string;
  note: string;
  file_url: string;
  file_name: string;
  feedback_text: string;
  feedback_video_url: string;
  feedback_file_name: string;
  grade: string;
  status: string;
  submitted_at: string;
}

export function CoursesTab() {
  const { user } = useAuth();
  const { toast } = useToast();
  const isStaff = user?.role === 'admin' || user?.role === 'operator';

  const [courses, setCourses] = useState<Course[]>([]);
  const [selected, setSelected] = useState<{ course: Course; lessons: Lesson[]; submissions: Submission[] } | null>(null);
  const [coupon, setCoupon] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [newCourse, setNewCourse] = useState({ title: '', subtitle: '', description: '', category: 'فناوری', price: 0 });
  const [newLesson, setNewLesson] = useState({ title: '', content: '', assignment_prompt: '', duration_label: '۴۵ دقیقه' });

  const [subNote, setSubNote] = useState<Record<number, string>>({});
  const [subFile, setSubFile] = useState<Record<number, File | null>>({});
  const [reviewForm, setReviewForm] = useState<Record<number, { feedback_text: string; grade: string; file: File | null }>>({});

  const loadList = async () => {
    const d = await apiFetch<{ courses: Course[] }>('/api/courses');
    setCourses(d.courses);
  };

  const openCourse = async (id: number) => {
    const d = await apiFetch<{ course: Course; lessons: Lesson[]; submissions: Submission[] }>(`/api/courses/${id}`);
    setSelected(d);
  };

  useEffect(() => {
    loadList().catch(() => {});
  }, []);

  const enroll = async () => {
    if (!selected) return;
    try {
      const r = await apiFetch<{ paidAmount: number; discount: number }>(`/api/courses/${selected.course.id}/enroll`, {
        method: 'POST',
        body: JSON.stringify({ coupon_code: coupon }),
      });
      toast(
        r.discount > 0
          ? `عضویت در دوره با ${formatToman(r.discount)} تخفیف انجام شد!`
          : 'عضویت شما در دوره با موفقیت ثبت شد!',
        'success'
      );
      openCourse(selected.course.id);
      loadList();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const submitAssignment = async (lessonId: number) => {
    if (!selected) return;
    const fd = new FormData();
    fd.append('note', subNote[lessonId] || '');
    if (subFile[lessonId]) fd.append('file', subFile[lessonId]!);
    try {
      await apiFetch(`/api/courses/${selected.course.id}/lessons/${lessonId}/submit`, { method: 'POST', body: fd });
      toast('تکلیف شما برای تصحیح مدرس ارسال شد!', 'success');
      setSubNote({ ...subNote, [lessonId]: '' });
      setSubFile({ ...subFile, [lessonId]: null });
      openCourse(selected.course.id);
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const reviewSub = async (subId: number) => {
    const rf = reviewForm[subId];
    if (!rf) return;
    const fd = new FormData();
    fd.append('feedback_text', rf.feedback_text || '');
    fd.append('grade', rf.grade || '');
    fd.append('status', 'reviewed');
    if (rf.file) fd.append('file', rf.file);
    try {
      await apiFetch(`/api/courses/submissions/${subId}/review`, { method: 'POST', body: fd });
      toast('بازخورد و فایل تصحیح برای هنرجو ارسال شد!', 'success');
      if (selected) openCourse(selected.course.id);
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  if (selected) {
    const { course, lessons, submissions } = selected;
    return (
      <div className="space-y-6">
        <button onClick={() => setSelected(null)} className="text-xs font-bold text-cyan-500 flex items-center gap-1 cursor-pointer hover:underline">
          <ArrowRight className="w-4 h-4" /> بازگشت به فهرست دوره‌ها
        </button>

        <div className={`rounded-3xl p-7 text-white bg-gradient-to-l ${course.cover_gradient} shadow-2xl flex flex-col lg:flex-row justify-between gap-6`}>
          <div className="space-y-2 max-w-2xl">
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-white/20">{course.category}</span>
            <h1 className="text-2xl sm:text-3xl font-black">{course.title}</h1>
            <p className="text-sm text-white/85 leading-7">{course.description}</p>
            <div className="flex flex-wrap gap-4 text-xs text-white/80 pt-2">
              <span>مدرس: <b>{course.instructor_name}</b></span>
              <span>درس‌ها: <b>{toFaDigits(lessons.length)}</b></span>
              <span>هنرجویان: <b>{toFaDigits(course.students_count)}</b></span>
            </div>
          </div>

          <div className="w-full lg:w-72 p-4 rounded-2xl bg-black/35 backdrop-blur-md border border-white/15 space-y-3 self-start">
            <div className="text-xl font-black">{formatToman(course.price)}</div>
            {course.enrolled || isStaff ? (
              <div className="space-y-2">
                <div className="text-xs text-emerald-300 font-bold flex items-center gap-1">
                  <CheckCircle2 className="w-4 h-4" /> {isStaff ? 'دسترسی مدرس / مدیر' : 'شما عضو این دوره هستید'}
                </div>
                {course.room_slug && (
                  <Link to={`/room/${course.room_slug}`} className="w-full py-2 rounded-xl bg-cyan-500 text-white text-xs font-bold flex items-center justify-center gap-1.5">
                    <Video className="w-3.5 h-3.5" /> ورود به کلاس زنده دوره
                  </Link>
                )}
                <Link to="/dashboard/community" className="w-full py-2 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold flex items-center justify-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5" /> گروه دوره
                </Link>
              </div>
            ) : (
              <div className="space-y-2 text-xs">
                {course.price > 0 && (
                  <div className="relative">
                    <Tag className="w-3.5 h-3.5 text-slate-300 absolute right-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      value={coupon}
                      onChange={(e) => setCoupon(e.target.value)}
                      dir="ltr"
                      placeholder="کد تخفیف (CLASS50)"
                      className="w-full pr-8 pl-2.5 py-2 rounded-lg bg-white/10 border border-white/20 text-white placeholder:text-white/50 outline-none"
                    />
                  </div>
                )}
                <button onClick={enroll} className="w-full py-2.5 rounded-xl bg-white text-slate-900 font-black cursor-pointer hover:bg-slate-100">
                  عضویت در دوره
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Lessons & Assignments */}
        <div className="space-y-3">
          <h2 className="font-extrabold text-base">سرفصل درس‌ها، ارسال تکلیف و تصحیح مدرس</h2>
          {lessons.map((l) => {
            const lessonSubs = submissions.filter((s) => s.lesson_id === l.id);
            return (
              <div key={l.id} className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-extrabold text-sm">درس {toFaDigits(l.lesson_number)}: {l.title}</div>
                  <span className="text-slate-500">{l.duration_label}</span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-6">{l.content}</p>
                {l.assignment_prompt && (
                  <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-700 dark:text-amber-200">
                    <b>📝 تکلیف / سرمشق:</b> {l.assignment_prompt}
                  </div>
                )}

                {(course.enrolled || isStaff) && (
                  <div className="pt-2 border-t border-slate-100 dark:border-white/10 flex flex-col sm:flex-row gap-2">
                    <input
                      value={subNote[l.id] || ''}
                      onChange={(e) => setSubNote({ ...subNote, [l.id]: e.target.value })}
                      placeholder="توضیح تکلیف ارسالی شما..."
                      className="flex-1 px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none"
                    />
                    <label className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 cursor-pointer flex items-center gap-1.5">
                      <Upload className="w-3.5 h-3.5 text-cyan-500" />
                      <span className="truncate max-w-[120px]">{subFile[l.id]?.name || 'پیوست فایل/عکس'}</span>
                      <input type="file" className="hidden" onChange={(e) => setSubFile({ ...subFile, [l.id]: e.target.files?.[0] || null })} />
                    </label>
                    <button onClick={() => submitAssignment(l.id)} className="px-4 py-2 rounded-xl bg-cyan-500 text-white font-bold cursor-pointer">
                      ارسال تکلیف
                    </button>
                  </div>
                )}

                {lessonSubs.length > 0 && (
                  <div className="space-y-2 pt-2">
                    {lessonSubs.map((s) => (
                      <div key={s.id} className="p-3 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="font-bold">{s.user_name} <span className="font-normal text-slate-500">• {formatDateFa(s.submitted_at)}</span></span>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${s.status === 'reviewed' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'}`}>
                            {s.status === 'reviewed' ? `تصحیح شد ${s.grade ? `(${s.grade})` : ''}` : 'در انتظار بررسی مدرس'}
                          </span>
                        </div>
                        {s.note && <p className="text-slate-600 dark:text-slate-300">{s.note}</p>}
                        {s.file_url && (
                          <a href={s.file_url} download={s.file_name} className="inline-flex items-center gap-1 text-cyan-400 underline">
                            <Download className="w-3 h-3" /> {s.file_name || 'دانلود فایل تکلیف'}
                          </a>
                        )}
                        {s.feedback_text && (
                          <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-200">
                            <b>بازخورد مدرس:</b> {s.feedback_text}
                            {s.feedback_video_url && (
                              <div className="mt-1">
                                <a href={s.feedback_video_url} download={s.feedback_file_name} className="underline font-bold">
                                  🎬 دانلود فیلم/فایل تصحیح ({s.feedback_file_name})
                                </a>
                              </div>
                            )}
                          </div>
                        )}
                        {isStaff && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            <input
                              placeholder="متن تصحیح و نکات اصلاحی..."
                              value={reviewForm[s.id]?.feedback_text ?? s.feedback_text}
                              onChange={(e) => setReviewForm({ ...reviewForm, [s.id]: { ...(reviewForm[s.id] || { grade: s.grade, file: null }), feedback_text: e.target.value } })}
                              className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-black/30 border border-slate-200 dark:border-white/10"
                            />
                            <input
                              placeholder="نمره (مثلاً ۱۹/۲۰)"
                              value={reviewForm[s.id]?.grade ?? s.grade}
                              onChange={(e) => setReviewForm({ ...reviewForm, [s.id]: { ...(reviewForm[s.id] || { feedback_text: s.feedback_text, file: null }), grade: e.target.value } })}
                              className="w-28 px-2.5 py-1.5 rounded-lg bg-white dark:bg-black/30 border border-slate-200 dark:border-white/10"
                            />
                            <label className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-white/10 border border-white/15 cursor-pointer">
                              🎬 فیلم تصحیح
                              <input type="file" className="hidden" onChange={(e) => setReviewForm({ ...reviewForm, [s.id]: { ...(reviewForm[s.id] || { feedback_text: s.feedback_text, grade: s.grade }), file: e.target.files?.[0] || null } })} />
                            </label>
                            <button onClick={() => reviewSub(s.id)} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer">
                              ثبت بازخورد
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}

          {isStaff && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiFetch(`/api/courses/${course.id}/lessons`, { method: 'POST', body: JSON.stringify(newLesson) });
                setNewLesson({ title: '', content: '', assignment_prompt: '', duration_label: '۴۵ دقیقه' });
                toast('درس جدید اضافه شد.', 'success');
                openCourse(course.id);
              }}
              className="p-4 rounded-2xl border border-dashed border-cyan-500/40 bg-cyan-500/5 space-y-2.5 text-xs"
            >
              <div className="font-bold text-cyan-400">+ افزودن درس / سرمشق جدید به دوره</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input required placeholder="عنوان درس *" value={newLesson.title} onChange={(e) => setNewLesson({ ...newLesson, title: e.target.value })} className="sm:col-span-2 px-3 py-2 rounded-lg bg-white dark:bg-black/30 border border-white/10" />
                <input placeholder="مدت (مثلاً ۴۵ دقیقه)" value={newLesson.duration_label} onChange={(e) => setNewLesson({ ...newLesson, duration_label: e.target.value })} className="px-3 py-2 rounded-lg bg-white dark:bg-black/30 border border-white/10" />
              </div>
              <input placeholder="توضیحات درس..." value={newLesson.content} onChange={(e) => setNewLesson({ ...newLesson, content: e.target.value })} className="w-full px-3 py-2 rounded-lg bg-white dark:bg-black/30 border border-white/10" />
              <div className="flex gap-2">
                <input placeholder="متن تکلیف یا سرمشق (اختیاری)..." value={newLesson.assignment_prompt} onChange={(e) => setNewLesson({ ...newLesson, assignment_prompt: e.target.value })} className="flex-1 px-3 py-2 rounded-lg bg-white dark:bg-black/30 border border-white/10" />
                <button type="submit" className="px-4 py-2 rounded-lg bg-cyan-500 text-white font-bold cursor-pointer">افزودن</button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black">دوره‌های آموزشی (LMS)</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            ایجاد و مدیریت دوره‌ها، فروش با کد تخفیف، ارسال تکلیف/سرمشق و بازخورد ویدیویی مدرس
          </p>
        </div>
        {isStaff && (
          <button
            onClick={() => setCreateOpen(true)}
            className="px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> ایجاد دوره جدید
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {courses.map((c) => (
          <div
            key={c.id}
            onClick={() => openCourse(c.id)}
            className="rounded-2xl overflow-hidden border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 hover:border-cyan-500/50 transition cursor-pointer flex flex-col"
          >
            <div className={`h-32 p-4 text-white bg-gradient-to-br ${c.cover_gradient} flex flex-col justify-between`}>
              <div className="flex justify-between items-start">
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-black/30">{c.category}</span>
                {c.enrolled && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500">عضو هستید</span>}
              </div>
              <div className="text-xs opacity-90">{c.instructor_name}</div>
            </div>
            <div className="p-5 flex-1 flex flex-col justify-between gap-4">
              <div>
                <h3 className="font-extrabold text-sm leading-6">{c.title}</h3>
                <p className="text-xs text-slate-500 mt-1 line-clamp-2">{c.subtitle}</p>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-white/10 text-xs">
                <div className="flex items-center gap-3 text-slate-500 text-[11px]">
                  <span className="flex items-center gap-1"><BookOpen className="w-3.5 h-3.5" /> {toFaDigits(c.lessons_count || 0)} درس</span>
                  <span className="flex items-center gap-1"><Users className="w-3.5 h-3.5" /> {toFaDigits(c.students_count)}</span>
                </div>
                <span className="font-black text-cyan-500">{formatToman(c.price)}</span>
              </div>
            </div>
          </div>
        ))}
      </div>

      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiFetch('/api/courses', { method: 'POST', body: JSON.stringify(newCourse) });
              setCreateOpen(false);
              setNewCourse({ title: '', subtitle: '', description: '', category: 'فناوری', price: 0 });
              toast('دوره جدید ایجاد شد!', 'success');
              loadList();
            }}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0b1222] border border-white/15 p-6 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <h3 className="font-extrabold text-sm">ایجاد دوره آموزشی جدید</h3>
              <button type="button" onClick={() => setCreateOpen(false)}><X className="w-4 h-4" /></button>
            </div>
            <input required placeholder="عنوان دوره *" value={newCourse.title} onChange={(e) => setNewCourse({ ...newCourse, title: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            <input placeholder="زیرعنوان کوتاه" value={newCourse.subtitle} onChange={(e) => setNewCourse({ ...newCourse, subtitle: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            <textarea rows={3} placeholder="توضیحات کامل دوره" value={newCourse.description} onChange={(e) => setNewCourse({ ...newCourse, description: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            <div className="grid grid-cols-2 gap-2">
              <input placeholder="دسته‌بندی" value={newCourse.category} onChange={(e) => setNewCourse({ ...newCourse, category: e.target.value })} className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
              <input type="number" min={0} placeholder="قیمت (تومان، ۰=رایگان)" value={newCourse.price} onChange={(e) => setNewCourse({ ...newCourse, price: Number(e.target.value) })} className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            </div>
            <button type="submit" className="w-full py-2.5 rounded-xl bg-cyan-500 text-white font-bold cursor-pointer">ایجاد دوره</button>
          </form>
        </div>
      )}
    </div>
  );
}
