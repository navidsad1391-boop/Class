import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Disc, Play, Video, Music, Share2, Trash2, Globe, Lock, Eye, Clock, X } from 'lucide-react';
import { apiFetch, buildAppUrl } from '../../utils/api';
import type { Recording } from '../../types';
import { useToast } from '../../context/ToastContext';
import { formatBytes, formatDateFa, formatDuration, toFaDigits } from '../../utils/format';

export function RecordingsTab() {
  const { toast } = useToast();
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [quota, setQuota] = useState({ recording_quota_hours: 60, recording_used_seconds: 0 });
  const [playing, setPlaying] = useState<Recording | null>(null);

  const load = async () => {
    const d = await apiFetch<{ recordings: Recording[]; quota: typeof quota }>('/api/recordings');
    setRecordings(d.recordings);
    if (d.quota) setQuota(d.quota);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const togglePublic = async (rec: Recording) => {
    await apiFetch(`/api/recordings/${rec.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ is_public: !rec.is_public }),
    });
    toast(`لینک اشتراک‌گذاری ${!rec.is_public ? 'عمومی شد' : 'غیرفعال شد'}.`, 'success');
    load();
  };

  const remove = async (id: number) => {
    if (!confirm('این فایل ضبط‌شده برای همیشه حذف شود؟')) return;
    await apiFetch(`/api/recordings/${id}`, { method: 'DELETE' });
    toast('حذف شد.', 'info');
    load();
  };

  const copyShare = (token: string) => {
    const url = buildAppUrl(`/r/${token}`);
    navigator.clipboard.writeText(url).then(() => toast('لینک مشاهده و دانلود ضبط ابری کپی شد!', 'success'));
  };

  const usedH = quota.recording_used_seconds / 3600;
  const pct = Math.min(100, Math.round((usedH / Math.max(1, quota.recording_quota_hours)) * 100));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black">آرشیو ضبط ابری (720p)</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            ویدیوهای ضبط‌شده توسط برگزارکننده و اپراتورها با قابلیت دانلود جداگانه صدا و تصویر و لینک اشتراک‌گذاری
          </p>
        </div>
        <Link
          to="/room/cyber-security"
          className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5"
        >
          <Disc className="w-4 h-4" /> شروع ضبط جدید در اتاق
        </Link>
      </div>

      {/* Quota bar */}
      <div className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90">
        <div className="flex items-center justify-between text-xs mb-2">
          <span className="font-bold">سهمیه بسته ضبط ابری فعال</span>
          <span>{toFaDigits(usedH.toFixed(2))} ساعت مصرف‌شده از {toFaDigits(quota.recording_quota_hours)} ساعت ({toFaDigits(pct)}٪)</span>
        </div>
        <div className="h-2.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
          <div className="h-full rounded-full bg-gradient-to-l from-cyan-500 to-blue-600" style={{ width: `${Math.max(2, pct)}%` }} />
        </div>
      </div>

      {/* List */}
      <div className="space-y-3">
        {recordings.map((r) => (
          <div
            key={r.id}
            className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3.5">
              <button
                onClick={() => setPlaying(r)}
                className="w-12 h-12 rounded-2xl bg-cyan-500/15 hover:bg-cyan-500 text-cyan-400 hover:text-white flex items-center justify-center shrink-0 transition cursor-pointer"
              >
                <Play className="w-5 h-5 fill-current" />
              </button>
              <div>
                <div className="flex flex-wrap items-center gap-1.5 mb-1">
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-400">{r.resolution}</span>
                  <span className={`text-[10px] px-2 py-0.5 rounded flex items-center gap-0.5 ${r.is_public ? 'bg-emerald-500/15 text-emerald-400' : 'bg-slate-200 dark:bg-white/10 text-slate-400'}`}>
                    {r.is_public ? <Globe className="w-2.5 h-2.5" /> : <Lock className="w-2.5 h-2.5" />}
                    {r.is_public ? 'لینک عمومی فعال' : 'خصوصی'}
                  </span>
                </div>
                <h3 className="font-extrabold text-sm">{r.title}</h3>
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 mt-1">
                  <span>اتاق: {r.room_title}</span>
                  <span>اپراتور: {r.recorded_by_name}</span>
                  <span className="flex items-center gap-1"><Clock className="w-3 h-3" /> {formatDuration(r.duration_seconds)}</span>
                  <span className="flex items-center gap-1"><Eye className="w-3 h-3" /> {toFaDigits(r.views)} بازدید</span>
                  <span>{formatDateFa(r.created_at)}</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              {r.video_url && (
                <a
                  href={r.video_url}
                  download
                  className="px-3 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-600 text-white font-bold flex items-center gap-1.5"
                >
                  <Video className="w-3.5 h-3.5" /> ویدیو ({formatBytes(r.video_size)})
                </a>
              )}
              {r.audio_url && (
                <a
                  href={r.audio_url}
                  download
                  className="px-3 py-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 text-emerald-500 dark:text-emerald-300 font-bold flex items-center gap-1.5"
                >
                  <Music className="w-3.5 h-3.5" /> صوت جداگانه ({formatBytes(r.audio_size)})
                </a>
              )}
              <button
                onClick={() => copyShare(r.share_token)}
                className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 hover:bg-white/10 border border-slate-200 dark:border-white/10 flex items-center gap-1 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" /> لینک
              </button>
              <button
                onClick={() => togglePublic(r)}
                title="تغییر وضعیت عمومی/خصوصی"
                className="p-2 rounded-xl border border-slate-200 dark:border-white/10 hover:bg-white/10 cursor-pointer"
              >
                {r.is_public ? <Lock className="w-4 h-4" /> : <Globe className="w-4 h-4" />}
              </button>
              <button onClick={() => remove(r.id)} className="p-2 rounded-xl text-rose-400 hover:bg-rose-500/15 cursor-pointer">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
        {recordings.length === 0 && (
          <div className="p-12 text-center rounded-2xl border border-dashed border-slate-300 dark:border-white/15 text-sm text-slate-500">
            هنوز جلسه‌ای ضبط نشده است. وارد یک اتاق شوید و روی دکمه «ضبط ← ضبط ابری 720p» کلیک کنید.
          </div>
        )}
      </div>

      {/* Inline Player Modal */}
      {playing && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-3xl rounded-2xl bg-[#0b1222] border border-white/15 overflow-hidden text-white">
            <div className="flex items-center justify-between px-5 py-3 border-b border-white/10">
              <div className="font-bold text-sm truncate">{playing.title}</div>
              <button onClick={() => setPlaying(null)} className="p-1 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="bg-black p-4 flex flex-col items-center gap-4">
              {playing.video_url && <video src={playing.video_url} controls autoPlay className="w-full max-h-[62vh] rounded-lg" />}
              {playing.audio_url && (
                <div className="w-full max-w-lg p-3 rounded-xl bg-white/5 border border-white/10 space-y-1.5">
                  <div className="text-[11px] text-emerald-300 font-bold">ترک صوتی مستقل:</div>
                  <audio src={playing.audio_url} controls className="w-full" />
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
