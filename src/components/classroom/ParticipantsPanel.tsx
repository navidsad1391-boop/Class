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
} from 'lucide-react';
import type { LiveParticipant, RoomRole } from '../../types';
import { roleLabel, toFaDigits } from '../../utils/format';

interface Props {
  participants: LiveParticipant[];
  selfSocketId: string;
  isModerator: boolean;
  onUpdateUser: (payload: {
    targetSocketId: string;
    role?: RoomRole;
    canMic?: boolean;
    canCam?: boolean;
    canBoard?: boolean;
    canScreen?: boolean;
    forceMute?: boolean;
    lowerHand?: boolean;
  }) => void;
  onMuteAll: () => void;
  onKick: (socketId: string) => void;
  onStartPrivateChat: (p: LiveParticipant) => void;
  onExportAttendance: () => void;
}

export function ParticipantsPanel({
  participants,
  selfSocketId,
  isModerator,
  onUpdateUser,
  onMuteAll,
  onKick,
  onStartPrivateChat,
  onExportAttendance,
}: Props) {
  const sorted = [...participants].sort((a, b) => {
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

      <div className="flex-1 overflow-y-auto p-2.5 space-y-2 text-xs min-h-0">
        {sorted.map((p) => {
          const isMe = p.socketId === selfSocketId;
          return (
            <div
              key={p.socketId}
              className={`p-2.5 rounded-xl border transition ${
                p.handRaised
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
                    <div className="text-[10px] text-slate-400">{roleLabel(p.role)}</div>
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
                  <div className="flex items-center gap-1">
                    <button
                      title={p.canMic ? 'گرفتن دسترسی میکروفون' : 'دادن دسترسی میکروفون'}
                      onClick={() => onUpdateUser({ targetSocketId: p.socketId, canMic: !p.canMic, forceMute: p.canMic })}
                      className={`p-1 rounded text-[10px] cursor-pointer ${p.canMic ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/5 text-slate-500'}`}
                    >
                      <Mic className="w-3 h-3" />
                    </button>
                    <button
                      title={p.canCam ? 'گرفتن دسترسی دوربین' : 'دادن دسترسی دوربین'}
                      onClick={() => onUpdateUser({ targetSocketId: p.socketId, canCam: !p.canCam })}
                      className={`p-1 rounded text-[10px] cursor-pointer ${p.canCam ? 'bg-cyan-500/20 text-cyan-300' : 'bg-white/5 text-slate-500'}`}
                    >
                      <Video className="w-3 h-3" />
                    </button>
                    <button
                      title={p.canScreen ? 'گرفتن اشتراک صفحه' : 'دادن اشتراک صفحه'}
                      onClick={() => onUpdateUser({ targetSocketId: p.socketId, canScreen: !p.canScreen })}
                      className={`p-1 rounded text-[10px] cursor-pointer ${p.canScreen ? 'bg-violet-500/20 text-violet-300' : 'bg-white/5 text-slate-500'}`}
                    >
                      <Monitor className="w-3 h-3" />
                    </button>
                    <button
                      title={p.canBoard ? 'گرفتن دسترسی تخته' : 'دادن دسترسی تخته'}
                      onClick={() => onUpdateUser({ targetSocketId: p.socketId, canBoard: !p.canBoard })}
                      className={`p-1 rounded text-[10px] cursor-pointer ${p.canBoard ? 'bg-amber-500/20 text-amber-300' : 'bg-white/5 text-slate-500'}`}
                    >
                      <PenTool className="w-3 h-3" />
                    </button>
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
