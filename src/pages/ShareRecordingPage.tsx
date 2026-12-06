import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Download, Music, Video, Eye, Clock, ArrowRight } from 'lucide-react';
import { apiFetch } from '../utils/api';
import type { Recording } from '../types';
import { Logo } from '../components/Logo';
import { formatBytes, formatDateFa, formatDuration, toFaDigits } from '../utils/format';

export function ShareRecordingPage() {
  const { token } = useParams();
  const [rec, setRec] = useState<Recording | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) return;
    apiFetch<{ recording: Recording }>(`/api/recordings/share/${token}`)
      .then((d) => setRec(d.recording))
      .catch((e: Error) => setError(e.message));
  }, [token]);

  return (
    <div className="min-h-screen bg-[#050a14] text-slate-100 p-4 sm:p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <Link to="/"><Logo size="md" showSub /></Link>
          <Link to="/" className="text-xs text-cyan-400 flex items-center gap-1 hover:underline">
            <ArrowRight className="w-3.5 h-3.5" /> صفحه اصلی
          </Link>
        </div>

        {error ? (
          <div className="p-10 rounded-3xl border border-rose-500/30 bg-rose-950/30 text-center space-y-2">
            <h2 className="text-lg font-bold text-rose-300">دسترسی ممکن نیست</h2>
            <p className="text-sm text-slate-400">{error}</p>
          </div>
        ) : !rec ? (
          <div className="p-12 text-center text-slate-400 text-sm">در حال بارگذاری جلسه ضبط‌شده...</div>
        ) : (
          <div className="rounded-3xl border border-white/10 bg-[#0b1222] overflow-hidden shadow-2xl">
            <div className="bg-black flex items-center justify-center min-h-[260px]">
              {rec.video_url ? (
                <video src={rec.video_url} controls className="w-full max-h-[540px]" />
              ) : rec.audio_url ? (
                <div className="p-10 w-full max-w-lg text-center space-y-4">
                  <div className="w-16 h-16 rounded-2xl bg-cyan-500/20 text-cyan-400 mx-auto flex items-center justify-center">
                    <Music className="w-8 h-8" />
                  </div>
                  <div className="text-sm font-bold">فایل صوتی جلسه ضبط‌شده</div>
                  <audio src={rec.audio_url} controls className="w-full" />
                </div>
              ) : (
                <div className="text-slate-500 text-sm">فایل رسانه‌ای موجود نیست.</div>
              )}
            </div>

            <div className="p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300">
                    ضبط ابری {rec.resolution}
                  </span>
                  <h1 className="text-xl font-black mt-2">{rec.title}</h1>
                  <p className="text-xs text-slate-400 mt-1">
                    اتاق: {rec.room_title} • ضبط توسط: {rec.recorded_by_name} • {formatDateFa(rec.created_at)}
                  </p>
                </div>
                <div className="flex items-center gap-4 text-xs text-slate-400">
                  <span className="flex items-center gap-1"><Clock className="w-4 h-4 text-cyan-400" /> {formatDuration(rec.duration_seconds)}</span>
                  <span className="flex items-center gap-1"><Eye className="w-4 h-4 text-cyan-400" /> {toFaDigits(rec.views)} بازدید</span>
                </div>
              </div>

              <div className="flex flex-wrap gap-3 pt-4 border-t border-white/10">
                {rec.video_url && (
                  <a
                    href={rec.video_url}
                    download
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-600 text-white text-xs font-bold transition"
                  >
                    <Video className="w-4 h-4" />
                    دانلود ویدیو کامل ({rec.resolution} — {formatBytes(rec.video_size)})
                  </a>
                )}
                {rec.audio_url && (
                  <a
                    href={rec.audio_url}
                    download
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 text-xs font-bold transition"
                  >
                    <Download className="w-4 h-4" />
                    دانلود فایل صوتی جداگانه ({formatBytes(rec.audio_size)})
                  </a>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
