import { useEffect, useMemo, useState } from 'react';
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  Hand,
  PenTool,
  Monitor,
  UserX,
  MessageSquare,
  Download,
  FileSpreadsheet,
  VolumeX,
  Check,
  X,
  ShieldCheck,
  Lock,
  BellRing,
  Sparkles,
  Pin,
  ShieldBan,
  ShieldOff,
  Eye,
  EyeOff,
  Search,
  User,
} from 'lucide-react';
import type { LiveParticipant, PermissionKind, PermissionRequestItem, RoomRole } from '../../types';
import { roleLabel, toFaDigits } from '../../utils/format';

interface Props {
  participants: LiveParticipant[];
  /** True online total in mega-rooms (>250..5,000 users) when wire payload sends priority + sampled listeners */
  totalCount?: number;
  selfSocketId: string;
  isModerator: boolean;
  /** True ONLY for the actual classroom host (برگزارکننده/مدرس). Allows locking stage even against admins/operators! */
  isHost?: boolean;
  hostOnlyStage?: boolean;
  onToggleStageLock?: (hostOnly: boolean) => void;
  permRequests?: PermissionRequestItem[];
  onRespondPermission?: (payload: {
    targetSocketId: string;
    kind: PermissionKind;
    approve: boolean;
    grantBoth?: boolean;
    grantAll?: boolean;
  }) => void;
  onUpdateUser: (payload: {
    targetSocketId: string;
    role?: RoomRole;
    canMic?: boolean;
    canCam?: boolean;
    canBoard?: boolean;
    canScreen?: boolean;
    stageBlocked?: boolean;
    forceMute?: boolean;
    forceCamOff?: boolean;
    lowerHand?: boolean;
    notify?: boolean;
  }) => void;
  onMuteAll: () => void;
  onRevokeAllPerms?: () => void;
  onKick: (socketId: string) => void;
  onStartPrivateChat: (p: LiveParticipant) => void;
  onExportAttendance: () => void;
  onOpenAttendanceReport?: () => void;
  spotlightSocketId?: string | null;
  onSpotlight?: (socketId: string | null) => void;
}

export function permKindLabel(kind: PermissionKind): string {
  switch (kind) {
    case 'mic':
      return 'میکروفون (صدا)';
    case 'cam':
      return 'دوربین (تصویر)';
    case 'both':
      return 'صدا و تصویر';
    case 'screen':
      return 'اشتراک صفحه';
    case 'board':
      return 'نوشتن روی تخته';
    case 'all':
      return 'دسترسی کامل (صدا، تصویر، صفحه و تخته)';
  }
}

export function ParticipantsPanel({
  participants,
  totalCount,
  selfSocketId,
  isModerator,
  isHost = false,
  hostOnlyStage = false,
  onToggleStageLock,
  permRequests = [],
  onRespondPermission,
  onUpdateUser,
  onMuteAll,
  onRevokeAllPerms,
  onKick,
  onStartPrivateChat,
  onExportAttendance,
  onOpenAttendanceReport,
  spotlightSocketId,
  onSpotlight,
}: Props) {
  // Teacher (host) & Admin (operator) see real attendee names by default (with optional 1-tap eye toggle for screen-sharing);
  // regular users/students NEVER see other attendees' names or list!
  const [hideStudentNames, setHideStudentNames] = useState(!isModerator);
  useEffect(() => {
    setHideStudentNames(!isModerator);
  }, [isModerator]);
  const effectiveHideNames = !isModerator || hideStudentNames;
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(40);

  const pendingSet = useMemo(() => new Set(permRequests.map((r) => r.socketId)), [permRequests]);
  const activeGranted = useMemo(
    () =>
      participants.filter(
        (p) =>
          p.role !== 'host' &&
          p.role !== 'operator' &&
          (p.canMic || p.canCam || p.canBoard || p.canScreen || p.micOn || p.camOn || p.screenOn)
      ),
    [participants]
  );
  // Strict privacy: regular users only see the teacher (host), admin (operator) badge, and themselves — NEVER other students!
  const visibleSource = useMemo(() => {
    if (isModerator) return participants;
    return participants.filter(
      (p) => p.socketId === selfSocketId || p.role === 'host' || p.role === 'operator'
    );
  }, [participants, isModerator, selfSocketId]);

  const sorted = useMemo(
    () =>
      [...visibleSource].sort((a, b) => {
        const aPend = pendingSet.has(a.socketId);
        const bPend = pendingSet.has(b.socketId);
        if (aPend !== bPend) return aPend ? -1 : 1;
        const aGranted =
          a.role !== 'host' &&
          a.role !== 'operator' &&
          (a.canMic || a.canCam || a.canBoard || a.canScreen || a.micOn || a.camOn || a.screenOn);
        const bGranted =
          b.role !== 'host' &&
          b.role !== 'operator' &&
          (b.canMic || b.canCam || b.canBoard || b.canScreen || b.micOn || b.camOn || b.screenOn);
        if (aGranted !== bGranted) return aGranted ? -1 : 1;
        if (a.handRaised !== b.handRaised) return a.handRaised ? -1 : 1;
        const rank: Record<RoomRole, number> = { host: 0, operator: 1, presenter: 2, participant: 3, guest: 4 };
        return rank[a.role] - rank[b.role];
      }),
    [visibleSource, pendingSet]
  );

  // Stable anonymous labels (شرکت‌کننده ۱، ۲...) when moderator enables optional hide toggle
  const anonIndexBySid = useMemo(() => {
    const map = new Map<string, number>();
    let n = 1;
    for (const p of participants) {
      if (p.role !== 'host' && p.role !== 'operator') {
        map.set(p.socketId, n++);
      }
    }
    return map;
  }, [participants]);

  const getDisplayName = (p: LiveParticipant) => {
    if (p.role === 'host' || p.socketId === selfSocketId) return p.name;
    if (p.role === 'operator') return isModerator ? p.name : 'ادمین / اپراتور';
    if (effectiveHideNames) return isModerator ? `شرکت‌کننده ${toFaDigits(anonIndexBySid.get(p.socketId) || 1)}` : 'شرکت‌کننده';
    return p.name;
  };

  const getReqDisplayName = (req: PermissionRequestItem) => {
    if (!effectiveHideNames) return req.userName;
    const p = participants.find((u) => u.socketId === req.socketId);
    if (p) return getDisplayName(p);
    return 'شرکت‌کننده';
  };

  const filtered = useMemo(() => {
    if (!isModerator) return sorted;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter(
      (p) =>
        getDisplayName(p).toLowerCase().includes(q) ||
        (!effectiveHideNames && p.name.toLowerCase().includes(q)) ||
        roleLabel(p.role).toLowerCase().includes(q)
    );
  }, [sorted, searchQuery, effectiveHideNames, isModerator, anonIndexBySid]);

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="p-2 border-b border-white/10 space-y-1.5 text-[11px]">
        {isModerator && (
          <div className="flex items-center gap-1.5">
            <button
              onClick={onMuteAll}
              className="flex-1 py-1.5 px-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 font-bold flex items-center justify-center gap-1 cursor-pointer"
            >
              <VolumeX className="w-3.5 h-3.5" /> میوت همگانی
            </button>
            {onOpenAttendanceReport && (
              <button
                type="button"
                onClick={onOpenAttendanceReport}
                className="py-1.5 px-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 border border-emerald-400/35 font-bold flex items-center gap-1 cursor-pointer"
                title="گزارش دقیق حضور و غیاب ساعتی + امتیاز مشارکت + خروجی Excel (.xlsx)"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
              </button>
            )}
            <button
              onClick={onExportAttendance}
              className="py-1.5 px-2 rounded-lg bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 flex items-center gap-1 cursor-pointer"
              title="دانلود سریع لیست حضور و غیاب (CSV)"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
          </div>
        )}
        <div className="flex items-center gap-1.5">
          {isModerator && (
            <button
              type="button"
              onClick={() => setHideStudentNames((v) => !v)}
              title="مخفی یا نمایان کردن اسامی دانش‌آموزان در لیست مدیریت"
              className={`flex-1 py-1.5 px-2 rounded-lg border font-bold flex items-center justify-center gap-1.5 cursor-pointer text-[10.5px] transition ${
                hideStudentNames
                  ? 'bg-cyan-500/15 border-cyan-400/40 text-cyan-200'
                  : 'bg-white/5 border-white/10 text-slate-300 hover:text-white'
              }`}
            >
              {hideStudentNames ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{hideStudentNames ? 'اسامی دانش‌آموزان: مخفی' : 'اسامی دانش‌آموزان: نمایان'}</span>
            </button>
          )}
          <span className="px-2 py-1.5 rounded-lg bg-white/5 border border-white/10 text-[10px] text-slate-300 font-bold shrink-0">
            {toFaDigits(Math.max(participants.length, totalCount || 0))} آنلاین
          </span>
        </div>
        {isModerator && participants.length > 4 && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجو در شرکت‌کنندگان..."
              className="w-full pr-8 pl-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 text-[11px] text-white outline-none focus:border-cyan-400"
            />
          </div>
        )}
        {isHost && onToggleStageLock && (
          <button
            type="button"
            onClick={() => onToggleStageLock(!hostOnlyStage)}
            title="بستن دسترسی آمدن روی صفحه (دوربین/اشتراک صفحه) برای همه حتی ادمین و اپراتور"
            className={`w-full py-1.5 px-2.5 rounded-lg border font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition text-[10.5px] ${
              hostOnlyStage
                ? 'bg-rose-500/25 hover:bg-rose-500/35 text-rose-100 border-rose-400/60 shadow'
                : 'bg-white/5 hover:bg-amber-500/15 text-slate-200 hover:text-amber-200 border-white/15'
            }`}
          >
            {hostOnlyStage ? (
              <>
                <ShieldBan className="w-3.5 h-3.5 text-rose-300" />
                قفل صفحه فعال (فقط برگزارکننده — ادمین و مهمان بسته)
              </>
            ) : (
              <>
                <ShieldOff className="w-3.5 h-3.5 text-slate-300" />
                بستن دسترسی آمدن روی صفحه برای همه (حتی ادمین)
              </>
            )}
          </button>
        )}
      </div>

      {/* Pending Student Permission Requests (pinned for Teacher / Operator) */}
      {isModerator && permRequests.length > 0 && onRespondPermission && (
        <div className="p-2.5 border-b border-amber-500/30 bg-amber-500/10 space-y-2 max-h-56 overflow-y-auto shrink-0">
          <div className="text-[11px] font-extrabold text-amber-300 flex items-center justify-between">
            <span className="flex items-center gap-1">
              <Hand className="w-3.5 h-3.5 animate-bounce" />
              درخواست‌های اجازه ({toFaDigits(permRequests.length)})
            </span>
          </div>
          {permRequests.map((req) => (
            <div
              key={req.id}
              className="p-2 rounded-xl bg-slate-950/80 border border-amber-400/30 space-y-1.5 text-[11px]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-white truncate">{getReqDisplayName(req)}</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 font-bold shrink-0">
                  {permKindLabel(req.kind)}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {(req.kind === 'mic' || req.kind === 'cam') ? (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        onRespondPermission({
                          targetSocketId: req.socketId,
                          kind: req.kind,
                          approve: true,
                          grantBoth: true,
                        })
                      }
                      className="flex-1 py-1 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center justify-center gap-1 cursor-pointer text-[10px]"
                      title="فعال‌سازی همزمان میکروفون و دوربین"
                    >
                      <Check className="w-3 h-3" /> صدا + تصویر
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onRespondPermission({ targetSocketId: req.socketId, kind: req.kind, approve: true })
                      }
                      className="py-1 px-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-100 font-bold cursor-pointer text-[9px] shrink-0"
                    >
                      {req.kind === 'mic' ? 'فقط صدا' : 'فقط تصویر'}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      onRespondPermission({ targetSocketId: req.socketId, kind: req.kind, approve: true })
                    }
                    className="flex-1 py-1 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center justify-center gap-1 cursor-pointer text-[10px]"
                  >
                    <Check className="w-3 h-3" /> تأیید
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    onRespondPermission({ targetSocketId: req.socketId, kind: req.kind, approve: true, grantAll: true })
                  }
                  className="py-1 px-1.5 rounded-lg bg-cyan-600/80 hover:bg-cyan-500 text-white font-bold cursor-pointer text-[9px] shrink-0"
                  title="اجازه صدا + تصویر + صفحه + تخته"
                >
                  همه
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onRespondPermission({ targetSocketId: req.socketId, kind: req.kind, approve: false })
                  }
                  className="py-1 px-1.5 rounded-lg bg-rose-600/25 hover:bg-rose-600 text-rose-200 hover:text-white font-bold flex items-center justify-center cursor-pointer text-[10px]"
                  title="رد درخواست"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Always-pinned Active Permissions strip — never get lost searching who has mic/cam/board/screen! */}
      {isModerator && activeGranted.length > 0 && (
        <div className="p-2 border-b border-emerald-500/30 bg-emerald-500/10 space-y-1.5 max-h-44 overflow-y-auto shrink-0">
          <div className="flex items-center justify-between gap-1.5 text-[10.5px]">
            <span className="font-extrabold text-emerald-300 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" />
              دارای دسترسی فعال ({toFaDigits(activeGranted.length)})
            </span>
            {onRevokeAllPerms && (
              <button
                type="button"
                onClick={onRevokeAllPerms}
                className="px-2 py-0.5 rounded-md bg-rose-500/25 hover:bg-rose-500/40 text-rose-100 border border-rose-400/40 font-extrabold text-[9.5px] cursor-pointer"
                title="قطع دسترسی صدا، دوربین، تخته و صفحه برای همه دانش‌آموزان"
              >
                بستن همه
              </button>
            )}
          </div>
          {activeGranted.map((u) => (
            <div
              key={`ag_${u.socketId}`}
              className="flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg bg-slate-950/60 border border-emerald-400/25"
            >
              <div className="min-w-0 flex-1">
                <div className="text-[10.5px] font-bold text-white truncate">{getDisplayName(u)}</div>
                <div className="flex flex-wrap items-center gap-1 mt-0.5">
                  {(u.canMic || u.micOn) && (
                    <button
                      type="button"
                      onClick={() => onUpdateUser({ targetSocketId: u.socketId, canMic: false, forceMute: true })}
                      className="px-1.5 py-0.5 rounded bg-emerald-500/25 hover:bg-rose-500/35 text-emerald-100 text-[9px] font-bold flex items-center gap-0.5 cursor-pointer"
                      title="کلیک برای قطع دسترسی صدا"
                    >
                      <Mic className="w-2.5 h-2.5" /> صدا ×
                    </button>
                  )}
                  {(u.canCam || u.camOn) && (
                    <button
                      type="button"
                      onClick={() => onUpdateUser({ targetSocketId: u.socketId, canCam: false, forceCamOff: true })}
                      className="px-1.5 py-0.5 rounded bg-cyan-500/25 hover:bg-rose-500/35 text-cyan-100 text-[9px] font-bold flex items-center gap-0.5 cursor-pointer"
                      title="کلیک برای قطع دسترسی دوربین"
                    >
                      <Video className="w-2.5 h-2.5" /> دوربین ×
                    </button>
                  )}
                  {u.canBoard && (
                    <button
                      type="button"
                      onClick={() => onUpdateUser({ targetSocketId: u.socketId, canBoard: false })}
                      className="px-1.5 py-0.5 rounded bg-violet-500/25 hover:bg-rose-500/35 text-violet-100 text-[9px] font-bold flex items-center gap-0.5 cursor-pointer"
                      title="کلیک برای قطع دسترسی تخته"
                    >
                      <PenTool className="w-2.5 h-2.5" /> تخته ×
                    </button>
                  )}
                  {(u.canScreen || u.screenOn) && (
                    <button
                      type="button"
                      onClick={() => onUpdateUser({ targetSocketId: u.socketId, canScreen: false })}
                      className="px-1.5 py-0.5 rounded bg-amber-500/25 hover:bg-rose-500/35 text-amber-100 text-[9px] font-bold flex items-center gap-0.5 cursor-pointer"
                      title="کلیک برای قطع اشتراک صفحه"
                    >
                      <Monitor className="w-2.5 h-2.5" /> صفحه ×
                    </button>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateUser({
                    targetSocketId: u.socketId,
                    canMic: false,
                    canCam: false,
                    canBoard: false,
                    canScreen: false,
                    forceMute: true,
                    forceCamOff: true,
                    lowerHand: true,
                  })
                }
                className="px-2 py-1 rounded-lg bg-rose-500/25 hover:bg-rose-500/45 text-rose-100 border border-rose-400/40 text-[9.5px] font-extrabold shrink-0 cursor-pointer"
                title="قطع همه دسترسی‌های این کاربر"
              >
                قطع
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-2.5 space-y-2 text-xs min-h-0">
        {filtered.slice(0, visibleLimit).map((p) => {
          const isMe = p.socketId === selfSocketId;
          const isPending = pendingSet.has(p.socketId);
          const isStudentRole = p.role === 'guest' || p.role === 'participant';
          const hasAnyMediaPerm = p.canMic || p.canCam || p.canScreen;
          const shownName = getDisplayName(p);
          const maskAvatar = effectiveHideNames && p.role !== 'host' && !isMe;
          return (
            <div
              key={p.socketId}
              className={`p-2.5 rounded-xl border transition ${
                isPending
                  ? 'border-amber-400/70 bg-amber-500/15'
                  : p.handRaised
                    ? 'border-amber-400/50 bg-amber-500/10'
                    : 'border-white/10 bg-white/[0.03]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-black text-white shrink-0"
                    style={{ backgroundColor: maskAvatar ? '#334155' : p.avatarColor || '#06b6d4' }}
                  >
                    {maskAvatar ? <User className="w-3.5 h-3.5 text-slate-300" /> : shownName.slice(0, 1)}
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-slate-100 truncate flex items-center gap-1">
                      <span>{shownName}</span>
                      {isMe && <span className="text-[9px] text-cyan-400">(شما)</span>}
                    </div>
                    <div className="text-[10px] text-slate-400 flex items-center gap-1 flex-wrap">
                      <span>{p.platformAdmin || p.name.endsWith('— ادمین برنامه') ? 'ادمین برنامه' : roleLabel(p.role)}</span>
                      {isStudentRole && hasAnyMediaPerm && (
                        <span className="text-[9px] px-1.5 py-0 rounded bg-emerald-500/20 text-emerald-300 flex items-center gap-0.5">
                          <ShieldCheck className="w-2.5 h-2.5" /> مجاز
                        </span>
                      )}
                      {isStudentRole && !hasAnyMediaPerm && (
                        <span className="text-[9px] text-slate-500 flex items-center gap-0.5">
                          <Lock className="w-2.5 h-2.5" /> نیاز به اجازه
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {p.handRaised && (
                    <button
                      onClick={() => isModerator && onUpdateUser({ targetSocketId: p.socketId, lowerHand: true })}
                      title="دست بالا برده شده"
                      className="p-1 rounded bg-amber-500/25 text-amber-300 animate-bounce"
                    >
                      <Hand className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {p.micOn ? (
                    <Mic className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <MicOff className="w-3.5 h-3.5 text-slate-500" />
                  )}
                  {p.camOn ? (
                    <Video className="w-3.5 h-3.5 text-cyan-400" />
                  ) : (
                    <VideoOff className="w-3.5 h-3.5 text-slate-500" />
                  )}
                  {isModerator && onSpotlight && (p.camOn || spotlightSocketId === p.socketId) && (
                    <button
                      type="button"
                      onClick={() => onSpotlight(spotlightSocketId === p.socketId ? null : p.socketId)}
                      title={
                        spotlightSocketId === p.socketId
                          ? 'برداشتن از نمای تمام‌صفحه همه'
                          : 'تمام‌صفحه کردن دوربین برای همه دانش‌آموزان (Spotlight)'
                      }
                      className={`p-1 rounded cursor-pointer transition ${
                        spotlightSocketId === p.socketId
                          ? 'bg-amber-400 text-slate-950 shadow'
                          : 'hover:bg-amber-500/20 text-slate-400 hover:text-amber-300'
                      }`}
                    >
                      <Pin className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {!isMe && (
                    <button
                      onClick={() => onStartPrivateChat(p)}
                      title="ارسال پیام خصوصی"
                      className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-cyan-300 cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {isModerator && !isMe && p.role !== 'host' && (p.role !== 'operator' || isHost) && (
                <div className="mt-2 pt-2 border-t border-white/10 space-y-1.5">
                  {isHost && (
                    <div className="flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateUser({
                            targetSocketId: p.socketId,
                            stageBlocked: !p.stageBlocked,
                          })
                        }
                        title="بستن یا باز کردن دسترسی آمدن این کاربر (حتی ادمین/اپراتور) روی صفحه اصلی، دوربین و اشتراک صفحه"
                        className={`w-full py-1 px-2 rounded-lg text-[10px] font-extrabold flex items-center justify-center gap-1 border cursor-pointer transition ${
                          p.stageBlocked
                            ? 'bg-rose-500/30 text-rose-100 border-rose-400/60 hover:bg-rose-500/40'
                            : 'bg-slate-900/70 text-amber-200 border-amber-400/30 hover:bg-rose-500/20 hover:text-rose-200 hover:border-rose-400/50'
                        }`}
                      >
                        <ShieldBan className="w-3 h-3" />
                        {p.stageBlocked
                          ? '⛔ مسدود از صفحه (کلیک برای باز کردن)'
                          : p.role === 'operator'
                            ? 'بستن دسترسی صفحه برای این ادمین/اپراتور'
                            : 'بستن دسترسی آمدن روی صفحه'}
                      </button>
                    </div>
                  )}
                  <div className="text-[9px] text-slate-400 font-bold flex items-center justify-between">
                    <span>اعطای مستقیم اجازه (پیام روی صفحه کاربر):</span>
                    {((p.canMic && !p.micOn) || (p.canCam && !p.camOn)) && (
                      <button
                        type="button"
                        title="ارسال مجدد پنجره اعلان روشن کردن روی صفحه این دانش‌آموز"
                        onClick={() =>
                          onUpdateUser({
                            targetSocketId: p.socketId,
                            canMic: p.canMic || undefined,
                            canCam: p.canCam || undefined,
                            canBoard: p.canBoard || undefined,
                            canScreen: p.canScreen || undefined,
                            notify: true,
                          })
                        }
                        className="px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 border border-amber-400/35 flex items-center gap-0.5 cursor-pointer"
                      >
                        <BellRing className="w-2.5 h-2.5" /> یادآوری
                      </button>
                    )}
                  </div>

                  {/* Row 1: Proactive quick-grant for Sound / Camera / Both / Board / Screen */}
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      title={p.canMic ? 'لغو اجازه میکروفون' : 'اجازه فقط صدا (میکروفون)'}
                      onClick={() =>
                        onUpdateUser({
                          targetSocketId: p.socketId,
                          canMic: !p.canMic,
                          forceMute: p.canMic,
                          notify: !p.canMic,
                        })
                      }
                      className={`px-1.5 py-1 rounded-lg text-[9.5px] font-bold flex items-center gap-0.5 cursor-pointer transition ${
                        p.canMic
                          ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/50'
                          : 'bg-white/5 hover:bg-emerald-500/15 text-slate-300 border border-white/10'
                      }`}
                    >
                      <Mic className="w-2.5 h-2.5" /> {p.canMic ? 'صدا ✓' : 'صدا'}
                    </button>
                    <button
                      type="button"
                      title={p.canCam ? 'لغو اجازه دوربین' : 'اجازه فقط دوربین (تصویر)'}
                      onClick={() =>
                        onUpdateUser({
                          targetSocketId: p.socketId,
                          canCam: !p.canCam,
                          forceCamOff: p.canCam,
                          notify: !p.canCam,
                        })
                      }
                      className={`px-1.5 py-1 rounded-lg text-[9.5px] font-bold flex items-center gap-0.5 cursor-pointer transition ${
                        p.canCam
                          ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/50'
                          : 'bg-white/5 hover:bg-cyan-500/15 text-slate-300 border border-white/10'
                      }`}
                    >
                      <Video className="w-2.5 h-2.5" /> {p.canCam ? 'دوربین ✓' : 'دوربین'}
                    </button>
                    <button
                      type="button"
                      title="اجازه همزمان صدا و دوربین (ارسال اعلان فوری به دانش‌آموز)"
                      onClick={() =>
                        onUpdateUser({
                          targetSocketId: p.socketId,
                          canMic: true,
                          canCam: true,
                          notify: true,
                        })
                      }
                      className={`px-1.5 py-1 rounded-lg text-[9.5px] font-black flex items-center gap-0.5 cursor-pointer transition ${
                        p.canMic && p.canCam
                          ? 'bg-gradient-to-l from-emerald-500/35 to-cyan-500/35 text-white border border-cyan-300/55'
                          : 'bg-gradient-to-l from-emerald-600/80 to-cyan-600/80 hover:brightness-110 text-white shadow'
                      }`}
                    >
                      صدا+دوربین
                    </button>
                    <button
                      type="button"
                      title={p.canBoard ? 'لغو اجازه نوشتن روی تخته' : 'اجازه نوشتن روی تخته سفید'}
                      onClick={() =>
                        onUpdateUser({
                          targetSocketId: p.socketId,
                          canBoard: !p.canBoard,
                          notify: !p.canBoard,
                        })
                      }
                      className={`px-1.5 py-1 rounded-lg text-[9.5px] font-bold flex items-center gap-0.5 cursor-pointer transition ${
                        p.canBoard
                          ? 'bg-amber-500/25 text-amber-200 border border-amber-400/50'
                          : 'bg-white/5 hover:bg-amber-500/15 text-slate-300 border border-white/10'
                      }`}
                    >
                      <PenTool className="w-2.5 h-2.5" /> {p.canBoard ? 'تخته ✓' : 'تخته'}
                    </button>
                    <button
                      type="button"
                      title={p.canScreen ? 'لغو اجازه اشتراک صفحه' : 'اجازه اشتراک صفحه'}
                      onClick={() =>
                        onUpdateUser({
                          targetSocketId: p.socketId,
                          canScreen: !p.canScreen,
                          notify: !p.canScreen,
                        })
                      }
                      className={`px-1.5 py-1 rounded-lg text-[9.5px] font-bold flex items-center gap-0.5 cursor-pointer transition ${
                        p.canScreen
                          ? 'bg-violet-500/25 text-violet-200 border border-violet-400/50'
                          : 'bg-white/5 hover:bg-violet-500/15 text-slate-300 border border-white/10'
                      }`}
                    >
                      <Monitor className="w-2.5 h-2.5" /> {p.canScreen ? 'صفحه ✓' : 'صفحه'}
                    </button>
                  </div>

                  {/* Row 2: One-tap simultaneous combos + Role selector + Kick */}
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        title="اجازه همزمان صدا + دوربین + نوشتن روی تخته سفید"
                        onClick={() =>
                          onUpdateUser({
                            targetSocketId: p.socketId,
                            canMic: true,
                            canCam: true,
                            canBoard: true,
                            notify: true,
                          })
                        }
                        className="px-1.5 py-0.5 rounded-lg bg-amber-400/20 hover:bg-amber-400/35 border border-amber-400/40 text-amber-200 text-[9px] font-black flex items-center gap-0.5 cursor-pointer"
                      >
                        <Sparkles className="w-2.5 h-2.5" /> صدا+تصویر+تخته
                      </button>
                      {!(p.canMic && p.canCam && p.canScreen && p.canBoard) && (
                        <button
                          type="button"
                          title="دادن همه مجوزها (صدا + تصویر + صفحه + تخته)"
                          onClick={() =>
                            onUpdateUser({
                              targetSocketId: p.socketId,
                              canMic: true,
                              canCam: true,
                              canScreen: true,
                              canBoard: true,
                              notify: true,
                            })
                          }
                          className="px-1.5 py-0.5 rounded-lg bg-emerald-600/80 hover:bg-emerald-500 text-white text-[9px] font-black cursor-pointer"
                        >
                          همه ✓
                        </button>
                      )}
                      {isStudentRole && (hasAnyMediaPerm || p.canBoard) && (
                        <button
                          type="button"
                          title="لغو همه مجوزها و بستن صدا/تصویر این دانش‌آموز"
                          onClick={() =>
                            onUpdateUser({
                              targetSocketId: p.socketId,
                              canMic: false,
                              canCam: false,
                              canScreen: false,
                              canBoard: false,
                              forceMute: true,
                              forceCamOff: true,
                            })
                          }
                          className="px-1.5 py-0.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/40 border border-rose-400/35 text-rose-200 text-[9px] font-bold cursor-pointer"
                        >
                          قطع همه
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <select
                        value={p.role}
                        onChange={(e) => onUpdateUser({ targetSocketId: p.socketId, role: e.target.value as RoomRole })}
                        className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 border border-white/10 text-slate-200 outline-none"
                      >
                        <option value="operator" disabled={p.isGuest}>
                          اپراتور {p.isGuest ? '(غیرمجاز برای میهمان)' : '(دسترسی ضبط)'}
                        </option>
                        <option value="presenter">ارائه‌دهنده</option>
                        <option value="participant">کاربر عادی</option>
                        {p.isGuest && <option value="guest">میهمان</option>}
                      </select>
                      <button
                        title="اخراج از اتاق"
                        onClick={() => onKick(p.socketId)}
                        className="p-1 rounded hover:bg-rose-500/20 text-rose-400 cursor-pointer"
                      >
                        <UserX className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {!isModerator && (
          <div className="p-3 rounded-xl bg-slate-900/80 border border-white/10 text-center text-[10.5px] text-slate-400 leading-5 space-y-1">
            <div className="flex items-center justify-center gap-1.5 text-slate-300 font-bold">
              <Lock className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span>اسامی سایر حاضرین مخفی است</span>
            </div>
            <p>
              برای حفظ حریم خصوصی کلاس، لیست و اسامی شرکت‌کنندگان فقط برای <b>مدرس</b> و <b>ادمین</b> نمایش داده می‌شود.
            </p>
          </div>
        )}
        {isModerator && filtered.length > visibleLimit && (
          <button
            type="button"
            onClick={() => setVisibleLimit((n) => n + 40)}
            className="w-full py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-bold text-cyan-300 cursor-pointer"
          >
            نمایش {toFaDigits(Math.min(40, filtered.length - visibleLimit))} نفر بعدی (باقیمانده:{' '}
            {toFaDigits(filtered.length - visibleLimit)})
          </button>
        )}
      </div>

      <div className="px-3 py-2 border-t border-white/10 text-[10px] text-slate-400 bg-black/20">
        مجموع حاضرین آنلاین این اتاق:{' '}
        <b className="text-cyan-400">{toFaDigits(Math.max(participants.length, totalCount || 0))}</b> نفر
        {(totalCount || 0) > participants.length && (
          <span className="block text-[9.5px] text-slate-500 mt-0.5">
            (نمایش همه مدرسان، دارای‌مجوزها، دست‌های بالا + {toFaDigits(participants.length)} نمونه برای سرعت بالا)
          </span>
        )}
      </div>
    </div>
  );
}
