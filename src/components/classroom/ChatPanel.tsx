import { useState, useRef, useEffect, useMemo } from 'react';
import {
  Send,
  Paperclip,
  Lock,
  Unlock,
  ThumbsUp,
  CheckCircle2,
  BarChart3,
  MessageSquare,
  HelpCircle,
  Plus,
  X,
  Download,
  Globe,
  ShieldCheck,
  Sparkles,
  ClipboardList,
  Pin,
  CornerUpLeft,
  Smile,
} from 'lucide-react';
import type { ChatMessage, LiveActivity, LiveParticipant, PollItem, QAItem, UploadedFile } from '../../types';
import { formatTimeFa, roleLabel, toFaDigits } from '../../utils/format';
import { activityTypeMeta } from './InteractiveActivityModal';

interface Props {
  selfSocketId: string;
  isModerator: boolean;
  canPresent: boolean;
  chatLocked: boolean;
  messages: ChatMessage[];
  qa: QAItem[];
  polls: PollItem[];
  activities?: LiveActivity[];
  participants: LiveParticipant[];
  privateTarget: { socketId: string; name: string } | null;
  onClearPrivateTarget: () => void;
  onSendMessage: (payload: {
    text: string;
    fileUrl?: string;
    fileName?: string;
    fileMime?: string;
    toSocketId?: string;
    channel?: 'public' | 'teacher';
  }) => void;
  onToggleChatLock: (locked: boolean) => void;
  onUploadFile: (file: File) => Promise<UploadedFile | null>;
  onAskQA: (q: string) => void;
  onUpvoteQA: (id: string) => void;
  onAnswerQA: (id: string, answerText: string) => void;
  onCreatePoll: (question: string, options: string[]) => void;
  onVotePoll: (pollId: string, optionId: string) => void;
  onClosePoll: (pollId: string) => void;
  onOpenActivityStudio?: (tab?: 'create' | 'results') => void;
  onOpenStudentActivity?: (activity: LiveActivity) => void;
}

export function ChatPanel({
  selfSocketId,
  isModerator,
  canPresent,
  chatLocked,
  messages,
  qa,
  polls,
  activities = [],
  participants,
  privateTarget,
  onClearPrivateTarget,
  onSendMessage,
  onToggleChatLock,
  onUploadFile,
  onAskQA,
  onUpvoteQA,
  onAnswerQA,
  onCreatePoll,
  onVotePoll,
  onClosePoll,
  onOpenActivityStudio,
  onOpenStudentActivity,
}: Props) {
  const [tab, setTab] = useState<'chat' | 'qa' | 'polls'>('chat');
  const [chatChannel, setChatChannel] = useState<'public' | 'teacher'>('public');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [seenPublicCount, setSeenPublicCount] = useState(0);
  const [seenPrivateCount, setSeenPrivateCount] = useState(0);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<{ sender: string; snippet: string } | null>(null);
  const [pinnedMsg, setPinnedMsg] = useState<{ id: string; text: string; sender: string } | null>(null);
  const [showQuickEmoji, setShowQuickEmoji] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [qaText, setQaText] = useState('');
  const [answeringId, setAnsweringId] = useState<string | null>(null);
  const [answerText, setAnswerText] = useState('');

  const [newPollOpen, setNewPollOpen] = useState(false);
  const [pollQ, setPollQ] = useState('');
  const [pollOpts, setPollOpts] = useState(['عالی', 'خوب', 'نیاز به توضیح بیشتر']);

  const isPrivateMsg = (m: ChatMessage) => Boolean(m.privateToSocketId || m.channel === 'teacher');

  const publicMessages = useMemo(() => messages.filter((m) => !isPrivateMsg(m)), [messages]);
  const privateMessages = useMemo(() => messages.filter((m) => isPrivateMsg(m)), [messages]);

  // Switch automatically to private/teacher chat when user taps message icon on a participant
  useEffect(() => {
    if (privateTarget) {
      setTab('chat');
      setChatChannel('teacher');
      if (isModerator) setSelectedStudentId(privateTarget.socketId);
    }
  }, [privateTarget, isModerator]);

  // Track unread counts per chat channel cleanly
  useEffect(() => {
    if (tab === 'chat' && chatChannel === 'public') {
      setSeenPublicCount(publicMessages.length);
    }
  }, [tab, chatChannel, publicMessages.length]);

  useEffect(() => {
    if (tab === 'chat' && chatChannel === 'teacher') {
      setSeenPrivateCount(privateMessages.length);
    }
  }, [tab, chatChannel, privateMessages.length]);

  const unreadPublic = Math.max(0, publicMessages.length - seenPublicCount);
  const unreadPrivate = Math.max(0, privateMessages.length - seenPrivateCount);

  // For moderators: list of students who messaged privately or are currently online
  const studentThreads = useMemo(() => {
    const map = new Map<string, { socketId: string; name: string; count: number; online: boolean }>();
    for (const m of privateMessages) {
      const otherId = m.senderSocketId === selfSocketId ? m.privateToSocketId : m.senderSocketId;
      const otherName = m.senderSocketId === selfSocketId ? m.privateToName : m.senderName;
      if (!otherId || otherId === selfSocketId) continue;
      const prev = map.get(otherId);
      map.set(otherId, {
        socketId: otherId,
        name: otherName || prev?.name || 'کاربر',
        count: (prev?.count || 0) + 1,
        online: participants.some((p) => p.socketId === otherId),
      });
    }
    for (const p of participants) {
      if (p.socketId === selfSocketId) continue;
      if (!map.has(p.socketId) && p.role !== 'host' && p.role !== 'operator') {
        map.set(p.socketId, { socketId: p.socketId, name: p.name, count: 0, online: true });
      }
    }
    return [...map.values()].sort((a, b) => b.count - a.count);
  }, [privateMessages, participants, selfSocketId]);

  const visibleMessages = useMemo(() => {
    if (chatChannel === 'public') return publicMessages;
    if (!isModerator || !selectedStudentId) return privateMessages;
    return privateMessages.filter(
      (m) => m.senderSocketId === selectedStudentId || m.privateToSocketId === selectedStudentId
    );
  }, [chatChannel, publicMessages, privateMessages, isModerator, selectedStudentId]);

  const [msgWindow, setMsgWindow] = useState(100);
  const renderedMessages = useMemo(
    () => (visibleMessages.length > msgWindow ? visibleMessages.slice(-msgWindow) : visibleMessages),
    [visibleMessages, msgWindow]
  );

  const activeTeacher = useMemo(
    () => participants.find((p) => p.role === 'host') || participants.find((p) => p.role === 'operator') || null,
    [participants]
  );

  const endRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [visibleMessages.length, tab, chatChannel]);

  const activeReplyTargetId =
    chatChannel === 'teacher'
      ? isModerator
        ? selectedStudentId || privateTarget?.socketId || studentThreads[0]?.socketId
        : privateTarget?.socketId || activeTeacher?.socketId
      : undefined;

  const activeReplyTargetName =
    chatChannel === 'teacher'
      ? isModerator
        ? studentThreads.find((t) => t.socketId === activeReplyTargetId)?.name || privateTarget?.name || ''
        : activeTeacher?.name || 'مدرس کلاس'
      : '';

  const inputDisabled =
    chatChannel === 'public'
      ? chatLocked && !isModerator
      : isModerator && !activeReplyTargetId;

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || inputDisabled) return;
    const body = replyTo
      ? `↩ ${replyTo.sender}: «${replyTo.snippet}»\n${text.trim()}`
      : text.trim();
    if (chatChannel === 'teacher') {
      onSendMessage({
        text: body,
        toSocketId: activeReplyTargetId,
        channel: 'teacher',
      });
    } else {
      onSendMessage({ text: body, channel: 'public' });
    }
    setText('');
    setReplyTo(null);
    setShowQuickEmoji(false);
  };

  const attachFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f || inputDisabled) return;
    setUploading(true);
    const uploaded = await onUploadFile(f);
    setUploading(false);
    e.target.value = '';
    if (uploaded) {
      onSendMessage({
        text: text.trim() || `ارسال فایل: ${uploaded.original_name}`,
        fileUrl: uploaded.url,
        fileName: uploaded.original_name,
        fileMime: uploaded.mime_type,
        toSocketId: chatChannel === 'teacher' ? activeReplyTargetId : undefined,
        channel: chatChannel,
      });
      setText('');
    }
  };

  const activeActivitiesCount = activities.filter((a) => a.active).length;

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Sub Tabs */}
      <div className="grid grid-cols-3 gap-1 p-1.5 border-b border-white/10 bg-black/20 text-[11px] font-bold">
        <button
          onClick={() => setTab('chat')}
          className={`py-1.5 rounded-lg flex items-center justify-center gap-1 cursor-pointer relative ${
            tab === 'chat' ? 'bg-cyan-500 text-white' : 'text-slate-400 hover:text-white'
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5" /> چت
          {tab !== 'chat' && unreadPublic + unreadPrivate > 0 && (
            <span className="px-1 rounded-full bg-rose-500 text-white text-[9px] font-black">
              {toFaDigits(unreadPublic + unreadPrivate)}
            </span>
          )}
        </button>
        <button
          onClick={() => setTab('qa')}
          className={`py-1.5 rounded-lg flex items-center justify-center gap-1 cursor-pointer ${
            tab === 'qa' ? 'bg-cyan-500 text-white' : 'text-slate-400 hover:text-white'
          }`}
        >
          <HelpCircle className="w-3.5 h-3.5" /> پرسش ({toFaDigits(qa.length)})
        </button>
        <button
          onClick={() => setTab('polls')}
          className={`py-1.5 rounded-lg flex items-center justify-center gap-1 cursor-pointer ${
            tab === 'polls' ? 'bg-cyan-500 text-white' : 'text-slate-400 hover:text-white'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" /> فرم/رای ({toFaDigits(activities.length + polls.length)})
          {activeActivitiesCount > 0 && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />}
        </button>
      </div>

      {/* CHAT TAB */}
      {tab === 'chat' && (
        <>
          {/* Dual Chat Channel Switcher: Public Chat vs Private Chat with Teacher */}
          <div className="grid grid-cols-2 gap-1.5 p-2 border-b border-white/10 bg-slate-950/60 text-[11px] font-extrabold">
            <button
              type="button"
              onClick={() => {
                setChatChannel('public');
                onClearPrivateTarget();
              }}
              className={`py-2 px-2 rounded-xl flex items-center justify-center gap-1.5 border transition cursor-pointer ${
                chatChannel === 'public'
                  ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200 shadow'
                  : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-white'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>چت همگانی</span>
              {chatChannel !== 'public' && unreadPublic > 0 && (
                <span className="px-1.5 py-0 rounded-full bg-cyan-500 text-slate-950 text-[9px] font-black">
                  {toFaDigits(unreadPublic)}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setChatChannel('teacher')}
              className={`py-2 px-2 rounded-xl flex items-center justify-center gap-1.5 border transition cursor-pointer ${
                chatChannel === 'teacher'
                  ? 'bg-amber-500/20 border-amber-400 text-amber-200 shadow'
                  : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-white'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{isModerator ? 'چت خصوصی' : 'چت با مدرس'}</span>
              {chatChannel !== 'teacher' && unreadPrivate > 0 && (
                <span className="px-1.5 py-0 rounded-full bg-amber-400 text-slate-950 text-[9px] font-black animate-bounce">
                  {toFaDigits(unreadPrivate)}
                </span>
              )}
            </button>
          </div>

          {chatChannel === 'public' && isModerator && (
            <div className="px-3 py-1.5 border-b border-white/10 flex items-center justify-between text-[11px] bg-white/[0.02]">
              <span className="text-slate-400">وضعیت چت همگانی</span>
              <button
                onClick={() => onToggleChatLock(!chatLocked)}
                className={`px-2 py-0.5 rounded-md font-bold flex items-center gap-1 cursor-pointer ${
                  chatLocked ? 'bg-rose-500/20 text-rose-300' : 'bg-emerald-500/15 text-emerald-300'
                }`}
              >
                {chatLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                {chatLocked ? 'قفل است (خصوصی باز)' : 'باز است'}
              </button>
            </div>
          )}

          {chatChannel === 'teacher' && !isModerator && (
            <div className="px-3 py-1.5 border-b border-amber-400/25 bg-amber-500/10 text-[10px] text-amber-200 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-amber-300" />
              <span>کاملاً خصوصی — پیام شما فقط برای <b>{activeTeacher?.name || 'مدرس کلاس'}</b> نمایش داده می‌شود.</span>
            </div>
          )}

          {chatChannel === 'teacher' && isModerator && (
            <div className="px-2.5 py-2 border-b border-white/10 bg-amber-500/5 space-y-1">
              <div className="text-[10px] text-amber-200/90 font-bold">انتخاب دانش‌آموز برای گفتگو و پاسخ خصوصی:</div>
              {studentThreads.length === 0 ? (
                <div className="text-[10px] text-slate-400">هنوز دانش‌آموزی آنلاین نیست.</div>
              ) : (
                <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                  <button
                    type="button"
                    onClick={() => setSelectedStudentId('')}
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold shrink-0 border cursor-pointer ${
                      !selectedStudentId
                        ? 'bg-amber-500/25 border-amber-400 text-amber-100'
                        : 'bg-white/5 border-white/10 text-slate-300'
                    }`}
                  >
                    همه ({toFaDigits(privateMessages.length)})
                  </button>
                  {studentThreads.map((st) => (
                    <button
                      key={st.socketId}
                      type="button"
                      onClick={() => setSelectedStudentId(st.socketId)}
                      className={`px-2 py-1 rounded-lg text-[10px] font-bold shrink-0 border flex items-center gap-1 cursor-pointer ${
                        selectedStudentId === st.socketId
                          ? 'bg-amber-500/25 border-amber-400 text-white'
                          : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${st.online ? 'bg-emerald-400' : 'bg-slate-500'}`} />
                      <span className="max-w-[90px] truncate">{st.name}</span>
                      {st.count > 0 && <span className="text-amber-300">({toFaDigits(st.count)})</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {pinnedMsg && chatChannel === 'public' && (
            <div className="px-2.5 py-1.5 bg-cyan-500/15 border-b border-cyan-400/35 flex items-center justify-between gap-2 text-[10.5px] text-cyan-100 shrink-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <Pin className="w-3 h-3 text-cyan-300 shrink-0" />
                <span className="truncate">
                  <b className="text-cyan-200">{pinnedMsg.sender}:</b> {pinnedMsg.text}
                </span>
              </div>
              {isModerator && (
                <button
                  type="button"
                  onClick={() => setPinnedMsg(null)}
                  title="برداشتن سنجاق"
                  className="p-0.5 rounded hover:bg-white/15 text-cyan-200 cursor-pointer shrink-0"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs min-h-0">
            {visibleMessages.length === 0 && (
              <div className="text-center py-10 text-slate-500 text-[11px] leading-6 px-3">
                {chatChannel === 'teacher'
                  ? isModerator
                    ? 'پیام خصوصی‌ای وجود ندارد. پیام‌های خصوصی دانش‌آموزان به مدرس اینجا نمایش داده می‌شوند.'
                    : 'سوال یا پیام خصوصی خود را برای مدرس بنویسید؛ سایر دانش‌آموزان آن را نمی‌بینند.'
                  : 'هنوز پیامی در چت همگانی ارسال نشده است.'}
              </div>
            )}
            {visibleMessages.length > renderedMessages.length && (
              <button
                type="button"
                onClick={() => setMsgWindow((w) => w + 100)}
                className="w-full py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[10.5px] font-bold text-cyan-300 cursor-pointer"
              >
                نمایش پیام‌های قدیمی‌تر ({toFaDigits(visibleMessages.length - renderedMessages.length)} پیام دیگر)
              </button>
            )}
            {renderedMessages.map((m) => {
              const isMe = m.senderSocketId === selfSocketId;
              const isSys = m.senderSocketId === 'system';
              if (isSys) {
                return (
                  <div key={m.id} className="text-center text-[11px] py-1.5 px-3 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-200">
                    {m.text}
                  </div>
                );
              }
              const priv = isPrivateMsg(m);
              const visibleSender =
                isModerator || isMe || m.senderRole === 'host'
                  ? m.senderName
                  : m.senderRole === 'operator'
                    ? 'ادمین'
                    : 'شرکت‌کننده';
              return (
                <div key={m.id} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                  <div className="flex items-center gap-1.5 text-[10px] text-slate-400 mb-0.5 px-1">
                    <span className="font-bold text-slate-300">{visibleSender}</span>
                    {(m.senderRole === 'host' || m.senderRole === 'operator') && (
                      <span className="px-1 py-0 rounded bg-cyan-500/20 text-cyan-300 text-[9px]">{roleLabel(m.senderRole)}</span>
                    )}
                    {priv && (
                      <button
                        type="button"
                        onClick={() => {
                          if (isModerator && !isMe) setSelectedStudentId(m.senderSocketId);
                        }}
                        className="px-1 rounded bg-amber-500/20 text-amber-300 text-[9px] cursor-pointer"
                      >
                        خصوصی {isMe ? `به ${isModerator ? m.privateToName || 'مدرس' : 'مدرس'}` : isModerator ? '(پاسخ)' : 'از مدرس'}
                      </button>
                    )}
                    <span>{formatTimeFa(m.timestamp)}</span>
                  </div>
                  <div
                    className={`group relative max-w-[90%] rounded-2xl px-3 py-2 leading-5 break-words [overflow-wrap:anywhere] whitespace-pre-line ${
                      priv
                        ? isMe
                          ? 'bg-amber-600/80 text-white rounded-tl-sm border border-amber-400/40'
                          : 'bg-amber-500/15 border border-amber-500/35 text-amber-100 rounded-tr-sm'
                        : isMe
                          ? 'bg-cyan-600 text-white rounded-tl-sm'
                          : 'bg-slate-800/90 text-slate-100 border border-white/10 rounded-tr-sm'
                    }`}
                  >
                    {m.text && <p>{m.text}</p>}
                    {m.text && (
                      <div className="mt-1 flex items-center gap-1.5 opacity-60 group-hover:opacity-100 transition text-[9px]">
                        <button
                          type="button"
                          onClick={() =>
                            setReplyTo({
                              sender: visibleSender,
                              snippet: m.text.replace(/\s+/g, ' ').slice(0, 36),
                            })
                          }
                          title="پاسخ به این پیام"
                          className="inline-flex items-center gap-0.5 hover:underline cursor-pointer"
                        >
                          <CornerUpLeft className="w-2.5 h-2.5" /> پاسخ
                        </button>
                        {isModerator && !priv && (
                          <button
                            type="button"
                            onClick={() => setPinnedMsg({ id: m.id, text: m.text.slice(0, 120), sender: visibleSender })}
                            title="سنجاق کردن در بالای چت"
                            className="inline-flex items-center gap-0.5 hover:underline cursor-pointer"
                          >
                            <Pin className="w-2.5 h-2.5" /> سنجاق
                          </button>
                        )}
                      </div>
                    )}
                    {m.fileUrl && m.fileMime?.startsWith('image/') && (
                      <a href={m.fileUrl} target="_blank" rel="noreferrer" className="block mt-1.5">
                        <img src={m.fileUrl} alt={m.fileName} className="max-h-40 rounded-lg border border-white/15" />
                      </a>
                    )}
                    {m.fileUrl && !m.fileMime?.startsWith('image/') && (
                      <a
                        href={m.fileUrl}
                        download={m.fileName}
                        className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-black/30 hover:bg-black/50 text-[11px] underline"
                      >
                        <Download className="w-3.5 h-3.5" /> {m.fileName || 'دانلود فایل'}
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
            <div ref={endRef} />
          </div>

          <form onSubmit={send} className="p-2.5 border-t border-white/10 space-y-1.5">
            {chatChannel === 'teacher' && activeReplyTargetName && (
              <div className="flex items-center justify-between text-[10px] px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-200 border border-amber-500/30">
                <span>ارسال خصوصی به: <b>{activeReplyTargetName}</b></span>
                {isModerator && selectedStudentId && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedStudentId('');
                      onClearPrivateTarget();
                    }}
                    className="cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}
            {replyTo && (
              <div className="flex items-center justify-between gap-2 text-[10px] px-2.5 py-1 rounded-lg bg-cyan-500/15 text-cyan-200 border border-cyan-400/30">
                <span className="truncate">
                  ↩ پاسخ به <b>{replyTo.sender}</b>: «{replyTo.snippet}»
                </span>
                <button type="button" onClick={() => setReplyTo(null)} className="cursor-pointer shrink-0">
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}
            {showQuickEmoji && !inputDisabled && (
              <div className="flex items-center justify-between gap-1 px-2 py-1 rounded-xl bg-slate-900 border border-white/10">
                {['👍', '👏', '❤️', '✅', '❓', '😊', '🙏', '🔥'].map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setText((prev) => `${prev}${em}`)}
                    className="w-7 h-7 rounded-lg hover:bg-white/15 flex items-center justify-center text-sm cursor-pointer transition hover:scale-110"
                  >
                    {em}
                  </button>
                ))}
              </div>
            )}
            <div className="flex items-center gap-1 min-w-0">
              <label
                title="ارسال فایل یا عکس"
                className={`p-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10 text-slate-300 cursor-pointer shrink-0 ${
                  inputDisabled ? 'opacity-40 pointer-events-none' : ''
                }`}
              >
                <Paperclip className="w-4 h-4" />
                <input type="file" onChange={attachFile} className="hidden" />
              </label>
              <button
                type="button"
                disabled={inputDisabled}
                onClick={() => setShowQuickEmoji((v) => !v)}
                title="ایموجی سریع"
                className={`p-2 rounded-xl border transition cursor-pointer shrink-0 disabled:opacity-40 ${
                  showQuickEmoji
                    ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                    : 'bg-white/5 border-white/10 hover:bg-white/10 text-slate-300'
                }`}
              >
                <Smile className="w-4 h-4" />
              </button>
              <input
                value={text}
                onChange={(e) => setText(e.target.value)}
                disabled={inputDisabled}
                placeholder={
                  chatChannel === 'public' && chatLocked && !isModerator
                    ? 'چت همگانی قفل است (از «چت با مدرس» پیام دهید)'
                    : chatChannel === 'teacher' && isModerator && !activeReplyTargetId
                      ? 'ابتدا یک دانش‌آموز را انتخاب کنید'
                      : uploading
                        ? 'در حال ارسال فایل...'
                        : chatChannel === 'teacher'
                          ? `پیام خصوصی به ${activeReplyTargetName || 'مدرس'}...`
                          : 'پیام در چت همگانی...'
                }
                className={`flex-1 min-w-0 text-xs px-2.5 py-2 rounded-xl bg-white/5 border text-white outline-none disabled:opacity-50 ${
                  chatChannel === 'teacher'
                    ? 'border-amber-500/40 focus:border-amber-400'
                    : 'border-white/10 focus:border-cyan-500'
                }`}
              />
              <button
                type="submit"
                disabled={inputDisabled || !text.trim()}
                className={`p-2 rounded-xl text-white disabled:opacity-40 cursor-pointer shrink-0 ${
                  chatChannel === 'teacher' ? 'bg-amber-500 hover:bg-amber-600 text-slate-950' : 'bg-cyan-500 hover:bg-cyan-600'
                }`}
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </form>
        </>
      )}

      {/* Q&A TAB */}
      {tab === 'qa' && (
        <>
          <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs min-h-0">
            {qa.length === 0 && (
              <div className="text-center py-10 text-slate-500">هنوز پرسشی ثبت نشده است. اولین سوال را بپرسید!</div>
            )}
            {qa.map((item) => (
              <div key={item.id} className={`p-3 rounded-xl border ${item.answered ? 'border-emerald-500/30 bg-emerald-500/5' : 'border-white/10 bg-white/5'}`}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[10px] text-slate-400">
                      {isModerator || participants.find((u) => u.name === item.authorName)?.role === 'host'
                        ? item.authorName
                        : 'شرکت‌کننده'}
                    </div>
                    <p className="font-medium text-slate-100 mt-0.5 leading-5">{item.question}</p>
                  </div>
                  <button
                    onClick={() => onUpvoteQA(item.id)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 shrink-0 cursor-pointer ${
                      item.upvoters.includes(selfSocketId) ? 'bg-cyan-500 text-white' : 'bg-white/10 text-slate-300'
                    }`}
                  >
                    <ThumbsUp className="w-3 h-3" /> {toFaDigits(item.upvotes)}
                  </button>
                </div>
                {item.answered ? (
                  <div className="mt-2 pt-2 border-t border-emerald-500/20 text-[11px] text-emerald-300 flex items-start gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{item.answerText || 'به‌صورت زنده پاسخ داده شد.'}</span>
                  </div>
                ) : canPresent ? (
                  answeringId === item.id ? (
                    <div className="mt-2 flex gap-1.5">
                      <input
                        value={answerText}
                        onChange={(e) => setAnswerText(e.target.value)}
                        placeholder="پاسخ متنی (یا خالی = پاسخ صوتی)"
                        className="flex-1 text-[11px] px-2 py-1 rounded-lg bg-black/40 border border-white/15 outline-none"
                      />
                      <button
                        onClick={() => {
                          onAnswerQA(item.id, answerText);
                          setAnsweringId(null);
                          setAnswerText('');
                        }}
                        className="px-2 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold cursor-pointer"
                      >
                        ثبت
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setAnsweringId(item.id)}
                      className="mt-2 text-[10px] text-cyan-400 hover:underline cursor-pointer"
                    >
                      پاسخ دادن / علامت‌گذاری
                    </button>
                  )
                ) : null}
              </div>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!qaText.trim()) return;
              onAskQA(qaText.trim());
              setQaText('');
            }}
            className="p-2.5 border-t border-white/10 flex gap-1.5"
          >
            <input
              value={qaText}
              onChange={(e) => setQaText(e.target.value)}
              placeholder="سوال خود را از مدرس بپرسید..."
              className="flex-1 text-xs px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white outline-none focus:border-cyan-500"
            />
            <button type="submit" className="px-3 py-2 rounded-xl bg-cyan-500 text-white text-xs font-bold cursor-pointer">
              ثبت
            </button>
          </form>
        </>
      )}

      {/* POLLS / QUESTIONS / FORMS TAB */}
      {tab === 'polls' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs min-h-0">
          {canPresent && onOpenActivityStudio && (
            <button
              type="button"
              onClick={() => onOpenActivityStudio('create')}
              className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-l from-cyan-500 to-emerald-500 hover:brightness-110 text-slate-950 font-black flex items-center justify-center gap-1.5 shadow cursor-pointer"
            >
              <Sparkles className="w-4 h-4" /> ارسال نظرسنجی / سوال / فرم روی صفحه
            </button>
          )}

          {activities.length > 0 && (
            <div className="space-y-2">
              {activities.map((act) => {
                const meta = activityTypeMeta(act.type);
                const subCount = Object.keys(act.submissions || {}).length;
                const answeredByMe = Boolean(act.submissions?.[selfSocketId]);
                return (
                  <div
                    key={act.id}
                    className={`p-3 rounded-xl border space-y-2 ${
                      act.active ? 'border-cyan-400/40 bg-cyan-500/10' : 'border-white/10 bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${meta.badge}`}>
                        {meta.label}
                      </span>
                      <span className={`text-[10px] font-bold ${act.active ? 'text-emerald-300' : 'text-slate-400'}`}>
                        {act.active ? 'فعال روی صفحه' : 'بسته‌شده'}
                      </span>
                    </div>
                    <div className="font-bold text-white text-xs">{act.title}</div>
                    <div className="flex items-center justify-between text-[10px] text-slate-300">
                      <span>{toFaDigits(subCount)} پاسخ ثبت‌شده</span>
                      {canPresent && onOpenActivityStudio ? (
                        <button
                          type="button"
                          onClick={() => onOpenActivityStudio('results')}
                          className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-cyan-200 font-bold cursor-pointer flex items-center gap-1"
                        >
                          <ClipboardList className="w-3 h-3" /> مشاهده نتایج
                        </button>
                      ) : onOpenStudentActivity ? (
                        <button
                          type="button"
                          onClick={() => onOpenStudentActivity(act)}
                          className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                            answeredByMe
                              ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/35'
                              : 'bg-cyan-500 text-slate-950 font-black'
                          }`}
                        >
                          {answeredByMe ? '✓ پاسخ دادید (مشاهده)' : 'پاسخ دادن'}
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {isModerator && !newPollOpen && !onOpenActivityStudio && (
            <button
              onClick={() => setNewPollOpen(true)}
              className="w-full py-2 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 font-bold flex items-center justify-center gap-1.5 hover:bg-cyan-500/25 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> ایجاد نظرسنجی زنده جدید
            </button>
          )}

          {newPollOpen && (
            <div className="p-3 rounded-xl bg-slate-800/80 border border-cyan-500/40 space-y-2">
              <input
                value={pollQ}
                onChange={(e) => setPollQ(e.target.value)}
                placeholder="سوال نظرسنجی..."
                className="w-full px-2.5 py-1.5 rounded-lg bg-black/40 border border-white/10 outline-none"
              />
              {pollOpts.map((o, idx) => (
                <div key={idx} className="flex gap-1">
                  <input
                    value={o}
                    onChange={(e) => setPollOpts(pollOpts.map((v, i) => (i === idx ? e.target.value : v)))}
                    placeholder={`گزینه ${toFaDigits(idx + 1)}`}
                    className="flex-1 px-2.5 py-1 rounded-lg bg-black/40 border border-white/10 outline-none"
                  />
                  {pollOpts.length > 2 && (
                    <button
                      onClick={() => setPollOpts(pollOpts.filter((_, i) => i !== idx))}
                      className="p-1 text-rose-400 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
              <div className="flex items-center justify-between pt-1">
                <button
                  onClick={() => setPollOpts([...pollOpts, ''])}
                  className="text-[11px] text-cyan-400 cursor-pointer"
                >
                  + افزودن گزینه
                </button>
                <div className="flex gap-1.5">
                  <button onClick={() => setNewPollOpen(false)} className="px-2.5 py-1 rounded-lg bg-white/10 cursor-pointer">
                    لغو
                  </button>
                  <button
                    onClick={() => {
                      if (!pollQ.trim()) return;
                      onCreatePoll(pollQ.trim(), pollOpts.filter((x) => x.trim()));
                      setPollQ('');
                      setNewPollOpen(false);
                    }}
                    className="px-3 py-1 rounded-lg bg-cyan-500 text-white font-bold cursor-pointer"
                  >
                    انتشار
                  </button>
                </div>
              </div>
            </div>
          )}

          {polls.length === 0 && activities.length === 0 && !newPollOpen && (
            <div className="text-center py-10 text-slate-500">هنوز نظرسنجی، سوال یا فرمی ارسال نشده است.</div>
          )}

          {polls.map((poll) => {
            const total = poll.options.reduce((s, o) => s + o.votes, 0);
            const myVote = poll.voters[selfSocketId];
            return (
              <div key={poll.id} className="p-3 rounded-xl border border-white/10 bg-white/5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white">{poll.question}</span>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded ${poll.active ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-700 text-slate-400'}`}>
                    {poll.active ? 'فعال' : 'بسته'}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {poll.options.map((o) => {
                    const pct = total > 0 ? Math.round((o.votes / total) * 100) : 0;
                    const chosen = myVote === o.id;
                    return (
                      <button
                        key={o.id}
                        disabled={!poll.active}
                        onClick={() => onVotePoll(poll.id, o.id)}
                        className={`relative w-full text-right p-2 rounded-lg overflow-hidden border transition cursor-pointer ${
                          chosen ? 'border-cyan-400 bg-cyan-500/15' : 'border-white/10 bg-black/25 hover:border-white/25'
                        }`}
                      >
                        <div className="absolute inset-y-0 right-0 bg-cyan-500/25 transition-all" style={{ width: `${pct}%` }} />
                        <div className="relative flex items-center justify-between text-[11px]">
                          <span>{o.text}</span>
                          <span className="font-bold">{toFaDigits(pct)}٪ ({toFaDigits(o.votes)})</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1">
                  <span>مجموع آرا: {toFaDigits(total)}</span>
                  {isModerator && poll.active && (
                    <button onClick={() => onClosePoll(poll.id)} className="text-rose-400 hover:underline cursor-pointer">
                      بستن نظرسنجی
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
