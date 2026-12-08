import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Timer,
  Play,
  Pause,
  Plus,
  X,
  Volume2,
  VolumeX,
  Dices,
  Mic,
  Video,
  Monitor,
  Hand,
  RotateCcw,
  FileSpreadsheet,
  Download,
  Search,
  Award,
  Users,
  Clock,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import type { ClassTimerState, LiveParticipant, RandomPickState } from '../../types';
import { toFaDigits } from '../../utils/format';
import {
  buildAttendanceCsv,
  buildAttendanceRows,
  buildAttendanceXlsx,
  triggerBlobDownload,
  type AttendanceSessionRecord,
} from '../../utils/eduExport';

/** Pleasant two-tone Web Audio chime for timer completion / random picker selection */
function playEduBell(kind: 'timer' | 'pick' = 'timer') {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = kind === 'timer' ? [880, 1174.66, 880, 1174.66] : [587.33, 880, 1174.66];
    const now = ctx.currentTime;
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.16);
      gain.gain.setValueAtTime(0.001, now + i * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.14, now + i * 0.16 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.16 + 0.34);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.16);
      osc.stop(now + i * 0.16 + 0.36);
    });
    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 1500);
  } catch {
    // ignore autoplay restriction
  }
}

function formatClockMmSs(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${toFaDigits(String(m).padStart(2, '0'))}:${toFaDigits(String(r).padStart(2, '0'))}`;
}

function secureRandomIndex(len: number): number {
  if (len <= 1) return 0;
  try {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] % len;
  } catch {
    return Math.floor(Math.random() * len);
  }
}

// ============================================================================
// 1. Live Floating Countdown Widget (isolated interval — zero parent re-render!)
// ============================================================================

export function ClassCountdownWidget({
  timer,
  isModerator,
  onUpdateTimer,
}: {
  timer: ClassTimerState;
  isModerator: boolean;
  onUpdateTimer: (next: ClassTimerState | null) => void;
}) {
  const computeRemaining = (t: ClassTimerState) => {
    if (!t.running || !t.endsAt) return Math.max(0, t.remainingSec);
    return Math.max(0, (t.endsAt - Date.now()) / 1000);
  };

  const [rem, setRem] = useState<number>(() => computeRemaining(timer));
  const [muted, setMuted] = useState(false);
  const rungIdRef = useRef<string | null>(null);

  useEffect(() => {
    setRem(computeRemaining(timer));
    if (!timer.running || !timer.endsAt) return;
    const id = window.setInterval(() => {
      const next = computeRemaining(timer);
      setRem(next);
      if (next <= 0 && rungIdRef.current !== `${timer.id}:${timer.updatedAt}`) {
        rungIdRef.current = `${timer.id}:${timer.updatedAt}`;
        if (!muted) playEduBell('timer');
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [timer, muted]);

  const finished = rem <= 0;
  const urgent = !finished && rem <= 10;
  const pct = timer.totalSec > 0 ? Math.max(0, Math.min(100, (rem / timer.totalSec) * 100)) : 0;

  const togglePause = () => {
    const cur = computeRemaining(timer);
    if (cur <= 0) {
      // Restart full duration
      const now = Date.now();
      onUpdateTimer({
        ...timer,
        remainingSec: timer.totalSec,
        running: true,
        endsAt: now + timer.totalSec * 1000,
        updatedAt: now,
      });
      return;
    }
    const now = Date.now();
    if (timer.running) {
      onUpdateTimer({
        ...timer,
        remainingSec: Math.ceil(cur),
        running: false,
        endsAt: null,
        updatedAt: now,
      });
    } else {
      onUpdateTimer({
        ...timer,
        remainingSec: Math.ceil(cur),
        running: true,
        endsAt: now + Math.ceil(cur) * 1000,
        updatedAt: now,
      });
    }
  };

  const addSeconds = (delta: number) => {
    const cur = Math.ceil(computeRemaining(timer)) + delta;
    const now = Date.now();
    onUpdateTimer({
      ...timer,
      totalSec: Math.max(timer.totalSec, cur),
      remainingSec: cur,
      running: timer.running,
      endsAt: timer.running ? now + cur * 1000 : null,
      updatedAt: now,
    });
  };

  return (
    <div
      dir="rtl"
      className={`pointer-events-auto absolute bottom-2 left-2 z-[25] rounded-2xl border backdrop-blur-md shadow-2xl px-3 py-2 min-w-[168px] transition ${
        finished
          ? 'bg-rose-950/92 border-rose-400/70 text-rose-100 animate-pulse'
          : urgent
            ? 'bg-amber-950/92 border-amber-400/70 text-amber-100'
            : 'bg-slate-950/88 border-cyan-400/45 text-white'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Timer
            className={`w-3.5 h-3.5 shrink-0 ${
              finished ? 'text-rose-300' : urgent ? 'text-amber-300' : 'text-cyan-300'
            }`}
          />
          <span className="text-[10.5px] font-bold truncate max-w-[120px]">
            {timer.label || 'تایمر کلاس'}
          </span>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            title={muted ? 'روشن کردن صدای زنگ پایان' : 'بی‌صدا کردن زنگ پایان'}
            className="p-1 rounded-lg hover:bg-white/10 text-slate-300 cursor-pointer"
          >
            {muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
          </button>
          {isModerator && (
            <button
              type="button"
              onClick={() => onUpdateTimer(null)}
              title="بستن تایمر برای همه"
              className="p-1 rounded-lg hover:bg-rose-500/30 text-slate-300 hover:text-rose-200 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 mt-1">
        <span dir="ltr" className="font-mono text-xl font-black tracking-wider leading-none">
          {finished ? '۰۰:۰۰' : formatClockMmSs(rem)}
        </span>
        {isModerator ? (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={togglePause}
              title={finished ? 'شروع مجدد' : timer.running ? 'توقف موقت' : 'ادامه'}
              className="p-1 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
            >
              {finished ? (
                <RotateCcw className="w-3 h-3" />
              ) : timer.running ? (
                <Pause className="w-3 h-3" />
              ) : (
                <Play className="w-3 h-3" />
              )}
            </button>
            <button
              type="button"
              onClick={() => addSeconds(30)}
              title="افزودن ۳۰ ثانیه"
              className="px-1.5 py-0.5 rounded-lg bg-white/10 hover:bg-white/20 text-[9.5px] font-extrabold text-cyan-200 flex items-center gap-0.5 cursor-pointer"
            >
              <Plus className="w-2.5 h-2.5" />
              ۳۰ث
            </button>
          </div>
        ) : (
          <span className="text-[9.5px] font-bold text-slate-300">
            {finished ? 'پایان زمان!' : timer.running ? 'در حال شمارش' : 'متوقف'}
          </span>
        )}
      </div>

      {/* Progress bar */}
      <div className="w-full h-1 rounded-full bg-white/10 overflow-hidden mt-1.5">
        <div
          style={{ width: `${pct}%` }}
          className={`h-full transition-[width] duration-200 ${
            finished ? 'bg-rose-400' : urgent ? 'bg-amber-400' : 'bg-cyan-400'
          }`}
        />
      </div>
    </div>
  );
}

// ============================================================================
// 2. Timer Setup Modal (Moderator only)
// ============================================================================

const TIMER_PRESETS = [
  { label: '۳۰ ثانیه', sec: 30 },
  { label: '۱ دقیقه', sec: 60 },
  { label: '۲ دقیقه', sec: 120 },
  { label: '۵ دقیقه', sec: 300 },
  { label: '۱۰ دقیقه', sec: 600 },
  { label: '۱۵ دقیقه', sec: 900 },
];

export function TimerSetupModal({
  authorName,
  activeTimer,
  onStart,
  onClear,
  onClose,
}: {
  authorName: string;
  activeTimer: ClassTimerState | null;
  onStart: (t: ClassTimerState) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const [minutes, setMinutes] = useState(2);
  const [seconds, setSeconds] = useState(0);
  const [label, setLabel] = useState('زمان حل سؤال');

  const launch = (totalSec: number) => {
    const clean = Math.max(5, Math.min(7200, Math.round(totalSec)));
    const now = Date.now();
    onStart({
      id: `tmr_${now}_${Math.random().toString(36).slice(2, 6)}`,
      label: label.trim() || 'تایمر کلاس',
      totalSec: clean,
      remainingSec: clean,
      running: true,
      endsAt: now + clean * 1000,
      by: authorName,
      updatedAt: now,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[80] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4" dir="rtl">
      <div className="w-full max-w-sm rounded-3xl bg-[#0b1326] border border-cyan-400/35 shadow-2xl p-5 space-y-4 text-slate-100">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-black text-sm">
            <Timer className="w-5 h-5 text-cyan-400" />
            <span>تایمر شمارش معکوس کلاس</span>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-xl hover:bg-white/10 text-slate-400 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-[11px] text-slate-400 leading-5">
          تایمر به‌صورت هم‌زمان روی صفحه همه دانش‌آموزان نمایش داده می‌شود و در پایان زمان زنگ هشدار به صدا درمی‌آید.
        </p>

        <div>
          <label className="block text-[11px] font-bold text-slate-300 mb-1">عنوان کوتاه (اختیاری)</label>
          <input
            type="text"
            maxLength={40}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="مثلاً: حل تست شماره ۴ / استراحت"
            className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/15 focus:border-cyan-400 outline-none text-xs text-white"
          />
        </div>

        <div>
          <div className="text-[11px] font-bold text-slate-300 mb-1.5">شروع سریع:</div>
          <div className="grid grid-cols-3 gap-1.5">
            {TIMER_PRESETS.map((p) => (
              <button
                key={p.sec}
                type="button"
                onClick={() => launch(p.sec)}
                className="py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500 hover:text-slate-950 border border-cyan-400/35 text-cyan-200 font-extrabold text-[11px] transition cursor-pointer"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            launch(minutes * 60 + seconds);
          }}
          className="space-y-3 pt-2 border-t border-white/10"
        >
          <div className="text-[11px] font-bold text-slate-300">زمان دلخواه:</div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] text-slate-400 mb-1">دقیقه</label>
              <input
                type="number"
                min={0}
                max={120}
                dir="ltr"
                value={minutes}
                onChange={(e) => setMinutes(Math.max(0, Math.min(120, Number(e.target.value) || 0)))}
                className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/15 text-center font-mono text-sm font-bold text-white"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-400 mb-1">ثانیه</label>
              <input
                type="number"
                min={0}
                max={59}
                dir="ltr"
                value={seconds}
                onChange={(e) => setSeconds(Math.max(0, Math.min(59, Number(e.target.value) || 0)))}
                className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/15 text-center font-mono text-sm font-bold text-white"
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={minutes * 60 + seconds < 5}
              className="flex-1 py-2.5 rounded-xl bg-gradient-to-l from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 disabled:opacity-40 text-white font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-lg"
            >
              <Play className="w-3.5 h-3.5" />
              شروع برای همه
            </button>
            {activeTimer && (
              <button
                type="button"
                onClick={() => {
                  onClear();
                  onClose();
                }}
                className="px-3 py-2.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/40 text-rose-200 font-bold text-xs cursor-pointer"
              >
                حذف تایمر
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}

// ============================================================================
// 3. Random Student Picker (STRICT Attendee-Name Privacy!)
//    - Moderators see real student names & quick grant buttons.
//    - Selected student sees "شما انتخاب شدید!".
//    - ALL OTHER students see ONLY "یک دانش‌آموز برای پرسش انتخاب شد" (NO name!).
// ============================================================================

export function RandomPickerModal({
  participants,
  pickedHistory,
  activePick,
  resolvedModeratorName,
  onPickStudent,
  onClearPick,
  onResetHistory,
  onGrantPermission,
  onClose,
}: {
  participants: LiveParticipant[];
  pickedHistory: string[];
  activePick: RandomPickState | null;
  resolvedModeratorName: string | null;
  onPickStudent: (student: LiveParticipant) => void;
  onClearPick: () => void;
  onResetHistory: () => void;
  onGrantPermission: (socketId: string, patch: { canMic?: boolean; canCam?: boolean; canScreen?: boolean }) => void;
  onClose: () => void;
}) {
  const [excludePrevious, setExcludePrevious] = useState(true);
  const [onlyHandsRaised, setOnlyHandsRaised] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [previewName, setPreviewName] = useState<string | null>(null);
  const spinTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (spinTimerRef.current) window.clearInterval(spinTimerRef.current);
    };
  }, []);

  const allStudents = useMemo(
    () => participants.filter((p) => p.role === 'guest' || p.role === 'participant'),
    [participants]
  );

  const eligible = useMemo(() => {
    let list = allStudents;
    if (onlyHandsRaised) list = list.filter((p) => p.handRaised);
    if (excludePrevious && pickedHistory.length > 0) {
      const rem = list.filter((p) => !pickedHistory.includes(p.socketId));
      if (rem.length > 0) list = rem;
    }
    return list;
  }, [allStudents, onlyHandsRaised, excludePrevious, pickedHistory]);

  const startSpin = () => {
    if (eligible.length === 0 || spinning) return;
    setSpinning(true);
    let ticks = 0;
    const totalTicks = eligible.length === 1 ? 4 : 14;
    spinTimerRef.current = window.setInterval(() => {
      ticks++;
      const sample = eligible[secureRandomIndex(eligible.length)];
      setPreviewName(sample.name);
      if (ticks >= totalTicks) {
        if (spinTimerRef.current) window.clearInterval(spinTimerRef.current);
        spinTimerRef.current = null;
        const winner = eligible[secureRandomIndex(eligible.length)];
        setPreviewName(winner.name);
        setSpinning(false);
        playEduBell('pick');
        onPickStudent(winner);
      }
    }, 75);
  };

  const currentWinnerParticipant = activePick
    ? participants.find((p) => p.socketId === activePick.pickedSocketId) || null
    : null;
  const shownName = spinning
    ? previewName
    : currentWinnerParticipant?.name || resolvedModeratorName || null;

  return (
    <div className="fixed inset-0 z-[80] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4" dir="rtl">
      <div className="w-full max-w-md rounded-3xl bg-[#0b1326] border border-violet-400/35 shadow-2xl p-5 space-y-4 text-slate-100">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-black text-sm">
            <Dices className="w-5 h-5 text-violet-400" />
            <span>قرعه‌کشی دانش‌آموز برای پرسش</span>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-xl hover:bg-white/10 text-slate-400 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-400/30 text-[10.5px] text-emerald-200 leading-5">
          🔒 <b>حریم خصوصی کامل:</b> نام دانش‌آموز انتخاب‌شده <b>فقط برای شما (مدرس/ادمین)</b> نمایش داده می‌شود. خودِ آن دانش‌آموز پیام «شما انتخاب شدید» می‌بیند و بقیه دانش‌آموزان هیچ اسمی نمی‌بینند.
        </div>

        {/* Display card */}
        <div className="py-6 px-4 rounded-2xl bg-gradient-to-br from-violet-950/80 via-slate-900 to-cyan-950/60 border border-violet-400/35 text-center space-y-2">
          {shownName ? (
            <>
              <div className="text-[11px] font-bold text-violet-300 flex items-center justify-center gap-1">
                <Sparkles className="w-3.5 h-3.5" />
                {spinning ? 'در حال انتخاب تصادفی...' : 'دانش‌آموز انتخاب‌شده:'}
              </div>
              <div className={`text-2xl font-black text-white ${spinning ? 'scale-105 opacity-85' : ''} transition`}>
                {shownName}
              </div>
            </>
          ) : (
            <div className="text-xs text-slate-400">
              {allStudents.length === 0
                ? 'هنوز هیچ دانش‌آموزی در کلاس آنلاین نیست.'
                : `${toFaDigits(eligible.length)} دانش‌آموز آماده قرعه‌کشی است — دکمه زیر را بزنید.`}
            </div>
          )}
        </div>

        {/* Quick grant buttons for picked student */}
        {!spinning && activePick && currentWinnerParticipant && (
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <button
              type="button"
              onClick={() => onGrantPermission(currentWinnerParticipant.socketId, { canMic: true })}
              className="px-2.5 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/40 text-emerald-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <Mic className="w-3.5 h-3.5" /> اجازه میکروفون
            </button>
            <button
              type="button"
              onClick={() => onGrantPermission(currentWinnerParticipant.socketId, { canMic: true, canCam: true })}
              className="px-2.5 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/40 text-cyan-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <Video className="w-3.5 h-3.5" /> صدا و دوربین
            </button>
            <button
              type="button"
              onClick={() => onGrantPermission(currentWinnerParticipant.socketId, { canScreen: true })}
              className="px-2.5 py-1.5 rounded-xl bg-violet-500/20 hover:bg-violet-500/35 border border-violet-400/40 text-violet-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <Monitor className="w-3.5 h-3.5" /> اجازه صفحه
            </button>
          </div>
        )}

        {/* Filters */}
        <div className="space-y-1.5 text-[11px]">
          <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 cursor-pointer">
            <span className="flex items-center gap-2 text-slate-200">
              <input
                type="checkbox"
                checked={excludePrevious}
                onChange={(e) => setExcludePrevious(e.target.checked)}
                className="accent-violet-500"
              />
              جلوگیری از انتخاب تکراری در این جلسه
            </span>
            {pickedHistory.length > 0 && (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  onResetHistory();
                }}
                className="text-[10px] text-cyan-300 hover:underline font-bold cursor-pointer"
              >
                پاک کردن ({toFaDigits(pickedHistory.length)})
              </button>
            )}
          </label>
          <label className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 cursor-pointer text-slate-200">
            <input
              type="checkbox"
              checked={onlyHandsRaised}
              onChange={(e) => setOnlyHandsRaised(e.target.checked)}
              className="accent-amber-500"
            />
            فقط بین کسانی که دست بالا برده‌اند ({toFaDigits(allStudents.filter((p) => p.handRaised).length)} نفر)
          </label>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={eligible.length === 0 || spinning}
            onClick={startSpin}
            className="flex-1 py-2.5 rounded-xl bg-gradient-to-l from-violet-600 to-fuchsia-600 hover:from-violet-500 hover:to-fuchsia-500 disabled:opacity-40 text-white font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-lg"
          >
            <Dices className={`w-4 h-4 ${spinning ? 'animate-spin' : ''}`} />
            {spinning ? 'در حال قرعه‌کشی...' : 'انتخاب تصادفی دانش‌آموز'}
          </button>
          {activePick && (
            <button
              type="button"
              onClick={onClearPick}
              className="px-3 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 font-bold text-xs cursor-pointer"
            >
              بستن اعلان
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Compact stage announcement card shown when teacher picks a random student.
 * STRICT PRIVACY: Non-selected students NEVER receive or render the picked student's real name!
 */
export function RandomPickerBanner({
  pick,
  selfSocketId,
  isModerator,
  moderatorResolvedName,
  onRaiseHand,
  onDismissForAll,
  onDismissLocal,
}: {
  pick: RandomPickState;
  selfSocketId?: string;
  isModerator: boolean;
  moderatorResolvedName: string | null;
  onRaiseHand: () => void;
  onDismissForAll: () => void;
  onDismissLocal: () => void;
}) {
  const isMe = Boolean(selfSocketId && pick.pickedSocketId === selfSocketId);
  const playedIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (isMe && playedIdRef.current !== pick.id) {
      playedIdRef.current = pick.id;
      playEduBell('pick');
    }
  }, [isMe, pick.id]);

  return (
    <div
      dir="rtl"
      className={`pointer-events-auto absolute bottom-16 left-1/2 -translate-x-1/2 z-30 max-w-[92%] px-3.5 py-2.5 rounded-2xl border shadow-2xl backdrop-blur-md flex items-center gap-2.5 text-xs ${
        isMe
          ? 'bg-emerald-950/95 border-emerald-400/70 text-emerald-100'
          : isModerator
            ? 'bg-violet-950/95 border-violet-400/60 text-violet-100'
            : 'bg-slate-950/90 border-white/20 text-slate-200'
      }`}
    >
      <Dices className="w-4 h-4 shrink-0 text-amber-300" />
      <div className="min-w-0">
        {isMe ? (
          <span className="font-black">🎉 شما در قرعه‌کشی معلم برای پرسش انتخاب شدید!</span>
        ) : isModerator ? (
          <span className="font-extrabold">
            🎯 انتخاب‌شده (فقط قابل مشاهده برای مدرس/ادمین):{' '}
            <b className="text-white">{moderatorResolvedName || 'دانش‌آموز انتخاب‌شده'}</b>
          </span>
        ) : (
          <span className="font-bold">🎯 یک دانش‌آموز به‌صورت تصادفی برای پرسش انتخاب شد.</span>
        )}
      </div>
      {isMe && (
        <button
          type="button"
          onClick={onRaiseHand}
          className="px-2 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[10.5px] flex items-center gap-1 shrink-0 cursor-pointer"
        >
          <Hand className="w-3 h-3" /> اعلام آمادگی
        </button>
      )}
      <button
        type="button"
        onClick={isModerator ? onDismissForAll : onDismissLocal}
        title="بستن"
        className="p-1 rounded-lg hover:bg-white/15 text-slate-300 shrink-0 cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

// ============================================================================
// 4. Hourly Attendance & Participation Report Modal (MODERATOR ONLY!)
// ============================================================================

export function AttendanceReportModal({
  records,
  roomTitle,
  slug,
  onClose,
}: {
  records: AttendanceSessionRecord[];
  roomTitle: string;
  slug: string;
  onClose: () => void;
}) {
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'score' | 'duration' | 'name' | 'status'>('score');
  const [tick, setTick] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setTick(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);

  const allRows = useMemo(() => buildAttendanceRows(records, tick), [records, tick]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? allRows.filter(
          (r) => r.name.toLowerCase().includes(q) || r.roleLabel.toLowerCase().includes(q)
        )
      : [...allRows];
    list.sort((a, b) => {
      if (sortBy === 'score') return b.participationScore - a.participationScore || b.totalMinutes - a.totalMinutes;
      if (sortBy === 'duration') return b.totalMinutes - a.totalMinutes;
      if (sortBy === 'status') return (b.statusLabel === 'آنلاین' ? 1 : 0) - (a.statusLabel === 'آنلاین' ? 1 : 0);
      return a.name.localeCompare(b.name, 'fa');
    });
    return list.map((r, i) => ({ ...r, index: i + 1 }));
  }, [allRows, search, sortBy]);

  const onlineCount = allRows.filter((r) => r.statusLabel === 'آنلاین').length;
  const avgMin =
    allRows.length > 0
      ? Math.round((allRows.reduce((s, r) => s + r.totalMinutes, 0) / allRows.length) * 10) / 10
      : 0;
  const totalInteractions = allRows.reduce((s, r) => s + r.chatCount + r.handCount + r.activityCount, 0);

  const dateTag = new Date().toISOString().slice(0, 10);

  const downloadXlsx = () => {
    const exportedAt = new Date().toLocaleString('fa-IR');
    const bytes = buildAttendanceXlsx(filteredRows, { roomTitle, slug, exportedAt });
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    triggerBlobDownload(
      new Blob([copy.buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      `attendance-${slug}-${dateTag}.xlsx`
    );
  };

  const downloadCsv = () => {
    const csv = buildAttendanceCsv(filteredRows);
    triggerBlobDownload(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      `attendance-${slug}-${dateTag}.csv`
    );
  };

  return (
    <div className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4" dir="rtl">
      <div className="w-full max-w-4xl max-h-[88vh] rounded-3xl bg-[#0b1326] border border-emerald-400/35 shadow-2xl flex flex-col overflow-hidden text-slate-100">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-black text-sm sm:text-base flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-emerald-400" />
              گزارش دقیق حضور و غیاب و امتیاز مشارکت
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5">
              ثبت خودکار ورود، خروج، مجموع دقیقه حضور و مشارکت (مخصوص مدرس و ادمین — برای دانش‌آموزان مخفی است)
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={downloadXlsx}
              className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> خروجی Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={downloadCsv}
              className="px-2.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-100 text-xs font-bold flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl hover:bg-white/10 text-slate-400 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Summary KPI cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-4 pb-2 text-xs">
          <div className="p-2.5 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center gap-2">
            <Users className="w-4 h-4 text-cyan-400 shrink-0" />
            <div>
              <div className="text-[10px] text-slate-400">کل افراد جلسه</div>
              <div className="font-black text-sm">{toFaDigits(allRows.length)} نفر</div>
            </div>
          </div>
          <div className="p-2.5 rounded-2xl bg-emerald-500/10 border border-emerald-400/25 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <div>
              <div className="text-[10px] text-emerald-200/80">آنلاین فعلی</div>
              <div className="font-black text-sm text-emerald-200">{toFaDigits(onlineCount)} نفر</div>
            </div>
          </div>
          <div className="p-2.5 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-400 shrink-0" />
            <div>
              <div className="text-[10px] text-slate-400">میانگین حضور</div>
              <div className="font-black text-sm">{toFaDigits(avgMin)} دقیقه</div>
            </div>
          </div>
          <div className="p-2.5 rounded-2xl bg-violet-500/10 border border-violet-400/25 flex items-center gap-2">
            <Award className="w-4 h-4 text-violet-300 shrink-0" />
            <div>
              <div className="text-[10px] text-violet-200/80">کل تعاملات</div>
              <div className="font-black text-sm text-violet-200">{toFaDigits(totalInteractions)}</div>
            </div>
          </div>
        </div>

        {/* Search & sort */}
        <div className="px-4 py-2 flex flex-wrap items-center gap-2 text-xs">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="جستجوی نام شرکت‌کننده..."
              className="w-full pr-8 pl-3 py-1.5 rounded-xl bg-white/5 border border-white/15 outline-none focus:border-cyan-400 text-xs text-white"
            />
          </div>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="px-2.5 py-1.5 rounded-xl bg-slate-900 border border-white/15 text-xs text-slate-200 cursor-pointer"
          >
            <option value="score">مرتب‌سازی: امتیاز مشارکت</option>
            <option value="duration">مرتب‌سازی: مدت حضور</option>
            <option value="status">مرتب‌سازی: وضعیت آنلاین</option>
            <option value="name">مرتب‌سازی: نام</option>
          </select>
        </div>

        {/* Table */}
        <div className="flex-1 overflow-auto px-4 pb-4">
          <table className="w-full text-[11px] border-collapse min-w-[700px]">
            <thead className="sticky top-0 bg-slate-900 text-slate-300 font-extrabold">
              <tr className="border-b border-white/15">
                <th className="py-2 px-2 text-center">#</th>
                <th className="py-2 px-2 text-right">نام</th>
                <th className="py-2 px-2 text-center">نقش</th>
                <th className="py-2 px-2 text-center">وضعیت</th>
                <th className="py-2 px-2 text-center">اولین ورود</th>
                <th className="py-2 px-2 text-center">خروج</th>
                <th className="py-2 px-2 text-center">مدت حضور</th>
                <th className="py-2 px-2 text-center">دفعات</th>
                <th className="py-2 px-2 text-center">چت</th>
                <th className="py-2 px-2 text-center">دست</th>
                <th className="py-2 px-2 text-center">تست/فرم</th>
                <th className="py-2 px-2 text-center">امتیاز</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {filteredRows.map((r) => (
                <tr key={`${r.name}-${r.index}`} className="hover:bg-white/[0.03]">
                  <td className="py-2 px-2 text-center text-slate-400">{toFaDigits(r.index)}</td>
                  <td className="py-2 px-2 font-bold text-white">{r.name}</td>
                  <td className="py-2 px-2 text-center text-slate-300">{r.roleLabel}</td>
                  <td className="py-2 px-2 text-center">
                    <span
                      className={`inline-block px-2 py-0.5 rounded-full text-[9.5px] font-extrabold ${
                        r.statusLabel === 'آنلاین'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                          : 'bg-slate-700/60 text-slate-300 border border-white/10'
                      }`}
                    >
                      {r.statusLabel}
                    </span>
                  </td>
                  <td className="py-2 px-2 text-center font-mono text-slate-300" dir="ltr">
                    {r.firstJoinTime}
                  </td>
                  <td className="py-2 px-2 text-center text-slate-300">{r.lastExitOrSeenTime}</td>
                  <td className="py-2 px-2 text-center font-bold text-cyan-300">
                    {toFaDigits(r.totalMinutes)} د ({toFaDigits(r.durationFormatted)})
                  </td>
                  <td className="py-2 px-2 text-center text-slate-300">{toFaDigits(r.joinCount)}</td>
                  <td className="py-2 px-2 text-center text-slate-200">{toFaDigits(r.chatCount)}</td>
                  <td className="py-2 px-2 text-center text-amber-300">{toFaDigits(r.handCount)}</td>
                  <td className="py-2 px-2 text-center text-violet-300">{toFaDigits(r.activityCount)}</td>
                  <td className="py-2 px-2 text-center">
                    <span className="px-2 py-0.5 rounded-lg bg-amber-500/20 text-amber-200 font-black">
                      {toFaDigits(r.participationScore)}
                    </span>
                  </td>
                </tr>
              ))}
              {filteredRows.length === 0 && (
                <tr>
                  <td colSpan={12} className="py-8 text-center text-slate-400">
                    موردی یافت نشد.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
