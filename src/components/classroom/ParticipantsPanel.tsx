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
  VolumeX,
  Check,
  X,
  ShieldCheck,
  Lock,
} from 'lucide-react';
import type { LiveParticipant, PermissionKind, PermissionRequestItem, RoomRole } from '../../types';
import { roleLabel, toFaDigits } from '../../utils/format';

interface Props {
  participants: LiveParticipant[];
  selfSocketId: string;
  isModerator: boolean;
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
    forceMute?: boolean;
    forceCamOff?: boolean;
    lowerHand?: boolean;
  }) => void;
  onMuteAll: () => void;
  onKick: (socketId: string) => void;
  onStartPrivateChat: (p: LiveParticipant) => void;
  onExportAttendance: () => void;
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
  selfSocketId,
  isModerator,
  permRequests = [],
  onRespondPermission,
  onUpdateUser,
  onMuteAll,
  onKick,
  onStartPrivateChat,
  onExportAttendance,
}: Props) {
  const pendingSet = new Set(permRequests.map((r) => r.socketId));
  const sorted = [...participants].sort((a, b) => {
    const aPend = pendingSet.has(a.socketId);
    const bPend = pendingSet.has(b.socketId);
    if (aPend !== bPend) return aPend ? -1 : 1;
    if (a.handRaised !== b.handRaised) return a.handRaised ? -1 : 1;
    const rank: Record<RoomRole, number> = { host: 0, operator: 1, presenter: 2, participant: 3, guest: 4 };
    return rank[a.role] - rank[b.role];
  });

  return (
    <div className="flex flex-col h-full min-h-0">
      {isModerator && (
        <div className="p-2 border-b border-white/10 flex items-center gap-1.5 text-[11px]">
          <button
            onClick={onMuteAll}
            className="flex-1 py-1.5 px-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 font-bold flex items-center justify-center gap-1 cursor-pointer"
          >
            <VolumeX className="w-3.5 h-3.5" /> میوت همگانی
          </button>
          <button
            onClick={onExportAttendance}
            className="py-1.5 px-2.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 flex items-center gap-1 cursor-pointer"
            title="دانلود لیست حضور و غیاب (CSV)"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
        </div>
      )}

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
                <span className="font-bold text-white truncate">{req.userName}</span>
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

      <div className="flex-1 overflow-y-auto p-2.5 space-y-2 text-xs min-h-0">
        {sorted.map((p) => {
          const isMe = p.socketId === selfSocketId;
          const isPending = pendingSet.has(p.socketId);
          const isStudentRole = p.role === 'guest' || p.role === 'participant';
          const hasAnyMediaPerm = p.canMic || p.canCam || p.canScreen;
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
                    style={{ backgroundColor: p.avatarColor || '#06b6d4' }}
                  >
                    {p.name.slice(0, 1)}
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-slate-100 truncate flex items-center gap-1">
                      <span>{p.name}</span>
                      {isMe && <span className="text-[9px] text-cyan-400">(شما)</span>}
                    </div>
                    <div className="text-[10px] text-slate-400 flex items-center gap-1 flex-wrap">
                      <span>{roleLabel(p.role)}</span>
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

              {isModerator && !isMe && p.role !== 'host' && (
                <div className="mt-2 pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      title={p.canMic ? 'لغو اجازه میکروفون' : 'اجازه میکروفون'}
                      onClick={() => onUpdateUser({ targetSocketId: p.socketId, canMic: !p.canMic, forceMute: p.canMic })}
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold flex items-center gap-0.5 cursor-pointer ${p.canMic ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35' : 'bg-white/5 text-slate-400 border border-white/10'}`}
                    >
                      <Mic className="w-2.5 h-2.5" /> صدا
                    </button>
                    <button
                      title={p.canCam ? 'لغو اجازه دوربین' : 'اجازه دوربین'}
                      onClick={() => onUpdateUser({ targetSocketId: p.socketId, canCam: !p.canCam, forceCamOff: p.canCam })}
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold flex items-center gap-0.5 cursor-pointer ${p.canCam ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/35' : 'bg-white/5 text-slate-400 border border-white/10'}`}
                    >
                      <Video className="w-2.5 h-2.5" /> تصویر
                    </button>
                    <button
                      title={p.canScreen ? 'لغو اجازه اشتراک صفحه' : 'اجازه اشتراک صفحه'}
                      onClick={() => onUpdateUser({ targetSocketId: p.socketId, canScreen: !p.canScreen })}
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold flex items-center gap-0.5 cursor-pointer ${p.canScreen ? 'bg-violet-500/20 text-violet-300 border border-violet-500/35' : 'bg-white/5 text-slate-400 border border-white/10'}`}
                    >
                      <Monitor className="w-2.5 h-2.5" /> صفحه
                    </button>
                    <button
                      title={p.canBoard ? 'لغو اجازه تخته' : 'اجازه تخته'}
                      onClick={() => onUpdateUser({ targetSocketId: p.socketId, canBoard: !p.canBoard })}
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold flex items-center gap-0.5 cursor-pointer ${p.canBoard ? 'bg-amber-500/20 text-amber-300 border border-amber-500/35' : 'bg-white/5 text-slate-400 border border-white/10'}`}
                    >
                      <PenTool className="w-2.5 h-2.5" /> تخته
                    </button>
                    {!(p.canMic && p.canCam && p.canScreen && p.canBoard) && (
                      <button
                        title="دادن اجازه کامل (صدا + تصویر + صفحه + تخته) با اعلان روی صفحه کاربر"
                        onClick={() =>
                          onUpdateUser({
                            targetSocketId: p.socketId,
                            canMic: true,
                            canCam: true,
                            canScreen: true,
                            canBoard: true,
                          })
                        }
                        className="px-1.5 py-0.5 rounded bg-emerald-600/80 hover:bg-emerald-500 text-white text-[9px] font-black cursor-pointer"
                      >
                        همه ✓
                      </button>
                    )}
                    {isStudentRole && (hasAnyMediaPerm || p.canBoard) && (
                      <button
                        title="لغو همه مجوزهای این دانش‌آموز"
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
                        className="px-1.5 py-0.5 rounded bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 text-[9px] font-bold cursor-pointer"
                      >
                        قطع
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
              )}
            </div>
          );
        })}
      </div>

      <div className="px-3 py-2 border-t border-white/10 text-[10px] text-slate-400 bg-black/20">
        مجموع حاضرین آنلاین این اتاق: <b className="text-cyan-400">{toFaDigits(participants.length)}</b> نفر
      </div>
    </div>
  );
}
