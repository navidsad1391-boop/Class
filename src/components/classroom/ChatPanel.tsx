import { useState, useRef, useEffect } from 'react';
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
} from 'lucide-react';
import type { ChatMessage, LiveParticipant, PollItem, QAItem, UploadedFile } from '../../types';
import { formatTimeFa, roleLabel, toFaDigits } from '../../utils/format';

interface Props {
  selfSocketId: string;
  isModerator: boolean;
  canPresent: boolean;
  chatLocked: boolean;
  messages: ChatMessage[];
  qa: QAItem[];
  polls: PollItem[];
  participants: LiveParticipant[];
  privateTarget: { socketId: string; name: string } | null;
  onClearPrivateTarget: () => void;
  onSendMessage: (payload: { text: string; fileUrl?: string; fileName?: string; fileMime?: string; toSocketId?: string }) => void;
  onToggleChatLock: (locked: boolean) => void;
  onUploadFile: (file: File) => Promise<UploadedFile | null>;
  onAskQA: (q: string) => void;
  onUpvoteQA: (id: string) => void;
  onAnswerQA: (id: string, answerText: string) => void;
  onCreatePoll: (question: string, options: string[]) => void;
  onVotePoll: (pollId: string, optionId: string) => void;
  onClosePoll: (pollId: string) => void;
}

export function ChatPanel({
  selfSocketId,
  isModerator,
  canPresent,
  chatLocked,
  messages,
  qa,
  polls,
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
}: Props) {
  const [tab, setTab] = useState<'chat' | 'qa' | 'polls'>('chat');
  const [text, setText] = useState('');
  const [uploading, setUploading] = useState(false);
  const [qaText, setQaText] = useState('');
  const [answeringId, setAnsweringId] = useState<string | null>(null);
  const [answerText, setAnswerText] = useState('');

  const [newPollOpen, setNewPollOpen] = useState(false);
  const [pollQ, setPollQ] = useState('');
  const [pollOpts, setPollOpts] = useState(['عالی', 'خوب', 'نیاز به توضیح بیشتر']);

  const endRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, tab]);

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    onSendMessage({ text: text.trim(), toSocketId: privateTarget?.socketId });
    setText('');
  };

  const attachFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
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
        toSocketId: privateTarget?.socketId,
      });
      setText('');
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Sub Tabs */}
      <div className="grid grid-cols-3 gap-1 p-1.5 border-b border-white/10 bg-black/20 text-[11px] font-bold">
        <button
          onClick={() => setTab('chat')}
          className={`py-1.5 rounded-lg flex items-center justify-center gap-1 cursor-pointer ${
            tab === 'chat' ? 'bg-cyan-500 text-white' : 'text-slate-400 hover:text-white'
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5" /> چت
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
          <BarChart3 className="w-3.5 h-3.5" /> نظرسنجی ({toFaDigits(polls.length)})
        </button>
      </div>

      {/* CHAT TAB */}
      {tab === 'chat' && (
        <>
          {isModerator && (
            <div className="px-3 py-1.5 border-b border-white/10 flex items-center justify-between text-[11px] bg-white/[0.02]">
              <span className="text-slate-400">وضعیت چت عمومی</span>
              <button
                onClick={() => onToggleChatLock(!chatLocked)}
                className={`px-2 py-0.5 rounded-md font-bold flex items-center gap-1 cursor-pointer ${
                  chatLocked ? 'bg-rose-500/20 text-rose-300' : 'bg-emerald-500/15 text-emerald-300'
                }`}
              >
                {chatLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                {chatLocked ? 'قفل است' : 'باز است'}
              </button>
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs min-h-0">
            {messages.map((m) => {
              const isMe = m.senderSocketId === selfSocketId;
              const isSys = m.senderSocketId === 'system';
              if (isSys) {
                return (
                  <div key={m.id} className="text-center text-[11px] py-1.5 px-3 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-200">
                    {m.text}
                  </div>
                );
              }
              return (
                <div key={m.id} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                  <div className="flex items-center gap-1.5 text-[10px] text-slate-400 mb-0.5 px-1">
                    <span className="font-bold text-slate-300">{m.senderName}</span>
                    {(m.senderRole === 'host' || m.senderRole === 'operator') && (
                      <span className="px-1 py-0 rounded bg-cyan-500/20 text-cyan-300 text-[9px]">{roleLabel(m.senderRole)}</span>
                    )}
                    {m.privateToSocketId && (
                      <span className="px-1 rounded bg-amber-500/20 text-amber-300 text-[9px]">
                        خصوصی {isMe ? `به ${m.privateToName}` : 'برای شما'}
                      </span>
                    )}
                    <span>{formatTimeFa(m.timestamp)}</span>
                  </div>
                  <div
                    className={`max-w-[90%] rounded-2xl px-3 py-2 leading-5 break-words ${
                      m.privateToSocketId
                        ? 'bg-amber-500/15 border border-amber-500/30 text-amber-100'
                        : isMe
                        ? 'bg-cyan-600 text-white rounded-tl-sm'
                        : 'bg-slate-800/90 text-slate-100 border border-white/10 rounded-tr-sm'
                    }`}
                  >
                    {m.text && <p>{m.text}</p>}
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
            {privateTarget && (
              <div className="flex items-center justify-between text-[11px] px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-200 border border-amber-500/30">
                <span>پیام خصوصی به: <b>{privateTarget.name}</b></span>
                <button type="button" onClick={onClearPrivateTarget} className="cursor-pointer">
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}
            <div className="flex items-center gap-1.5">
              <label
                title="ارسال فایل یا عکس"
                className={`p-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10 text-slate-300 cursor-pointer ${
                  chatLocked && !isModerator ? 'opacity-40 pointer-events-none' : ''
                }`}
              >
                <Paperclip className="w-4 h-4" />
                <input type="file" onChange={attachFile} className="hidden" />
              </label>
              <input
                value={text}
                onChange={(e) => setText(e.target.value)}
                disabled={chatLocked && !isModerator}
                placeholder={
                  chatLocked && !isModerator
                    ? 'چت قفل شده است'
                    : uploading
                    ? 'در حال ارسال فایل...'
                    : 'پیام خود را بنویسید...'
                }
                className="flex-1 text-xs px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white outline-none focus:border-cyan-500 disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={(chatLocked && !isModerator) || !text.trim()}
                className="p-2 rounded-xl bg-cyan-500 hover:bg-cyan-600 text-white disabled:opacity-40 cursor-pointer"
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
                    <div className="text-[10px] text-slate-400">{item.authorName}</div>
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

      {/* POLLS TAB */}
      {tab === 'polls' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs min-h-0">
          {isModerator && !newPollOpen && (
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

          {polls.length === 0 && !newPollOpen && (
            <div className="text-center py-10 text-slate-500">نظرسنجی فعالی وجود ندارد.</div>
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
