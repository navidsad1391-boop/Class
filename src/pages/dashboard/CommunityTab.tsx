import { useEffect, useState } from 'react';
import { Heart, MessageCircle, Pin, Plus, Send, Trash2, Paperclip, Download } from 'lucide-react';
import { apiFetch } from '../../utils/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatDateFa, roleLabel, toFaDigits } from '../../utils/format';
import type { UploadedFile } from '../../types';

interface Group {
  id: number;
  name: string;
  description: string;
  icon: string;
  members_count: number;
  posts_count: number;
}

interface Post {
  id: number;
  group_id: number;
  author_name: string;
  author_role: string;
  author_color: string;
  content: string;
  attachment_url: string;
  attachment_name: string;
  is_pinned: number;
  likes_count: number;
  liked: boolean;
  created_at: string;
  comments: Array<{ id: number; author_name: string; content: string; created_at: string }>;
}

export function CommunityTab() {
  const { user } = useAuth();
  const { toast } = useToast();
  const isStaff = user?.role === 'admin' || user?.role === 'operator';

  const [groups, setGroups] = useState<Group[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<number | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [newPost, setNewPost] = useState('');
  const [attach, setAttach] = useState<{ url: string; name: string } | null>(null);
  const [commentText, setCommentText] = useState<Record<number, string>>({});
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [newGroup, setNewGroup] = useState({ name: '', description: '', icon: '💬' });

  const loadGroups = async () => {
    const d = await apiFetch<{ groups: Group[] }>('/api/community/groups');
    setGroups(d.groups);
    if (!activeGroupId && d.groups.length > 0) setActiveGroupId(d.groups[0].id);
  };

  const loadPosts = async (gid: number) => {
    const d = await apiFetch<{ posts: Post[] }>(`/api/community/groups/${gid}/posts`);
    setPosts(d.posts);
  };

  useEffect(() => {
    loadGroups().catch(() => {});
  }, []);

  useEffect(() => {
    if (activeGroupId) loadPosts(activeGroupId).catch(() => {});
  }, [activeGroupId]);

  const createGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const d = await apiFetch<{ group: Group }>('/api/community/groups', { method: 'POST', body: JSON.stringify(newGroup) });
    setNewGroupOpen(false);
    setNewGroup({ name: '', description: '', icon: '💬' });
    await loadGroups();
    setActiveGroupId(d.group.id);
    toast('گروه جدید ساخته شد!', 'success');
  };

  const submitPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroupId || !newPost.trim()) return;
    await apiFetch(`/api/community/groups/${activeGroupId}/posts`, {
      method: 'POST',
      body: JSON.stringify({ content: newPost, attachment_url: attach?.url || '', attachment_name: attach?.name || '' }),
    });
    setNewPost('');
    setAttach(null);
    loadPosts(activeGroupId);
  };

  const uploadAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const fd = new FormData();
    fd.append('file', f);
    const res = await apiFetch<{ file: UploadedFile }>('/api/files/upload', { method: 'POST', body: fd });
    setAttach({ url: res.file.url, name: res.file.original_name });
    toast('فایل پیوست شد.', 'success');
  };

  const activeGroup = groups.find((g) => g.id === activeGroupId);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black">شبکه اجتماعی و گروه‌ها</h1>
          <p className="text-xs text-slate-500 mt-1">ارتباط مداوم مدرسان، هنرجویان و تیم‌های سازمانی در گروه‌های اختصاصی</p>
        </div>
        <button
          onClick={() => setNewGroupOpen((v) => !v)}
          className="px-4 py-2 rounded-xl bg-cyan-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" /> گروه جدید
        </button>
      </div>

      {newGroupOpen && (
        <form onSubmit={createGroup} className="p-4 rounded-2xl border border-cyan-500/30 bg-cyan-500/5 grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
          <input required placeholder="نام گروه *" value={newGroup.name} onChange={(e) => setNewGroup({ ...newGroup, name: e.target.value })} className="px-3 py-2 rounded-xl bg-white dark:bg-black/30 border border-white/10" />
          <input placeholder="توضیح کوتاه" value={newGroup.description} onChange={(e) => setNewGroup({ ...newGroup, description: e.target.value })} className="sm:col-span-2 px-3 py-2 rounded-xl bg-white dark:bg-black/30 border border-white/10" />
          <div className="flex gap-1.5">
            <input value={newGroup.icon} onChange={(e) => setNewGroup({ ...newGroup, icon: e.target.value })} className="w-12 text-center rounded-xl bg-white dark:bg-black/30 border border-white/10" />
            <button type="submit" className="flex-1 rounded-xl bg-cyan-500 text-white font-bold cursor-pointer">ایجاد</button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Groups sidebar */}
        <div className="lg:col-span-4 space-y-2">
          {groups.map((g) => (
            <button
              key={g.id}
              onClick={() => setActiveGroupId(g.id)}
              className={`w-full p-4 rounded-2xl border text-right transition cursor-pointer flex items-start gap-3 ${
                g.id === activeGroupId
                  ? 'border-cyan-500 bg-cyan-500/10'
                  : 'border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 hover:border-cyan-500/40'
              }`}
            >
              <span className="text-2xl">{g.icon}</span>
              <div className="min-w-0 flex-1">
                <div className="font-extrabold text-sm truncate">{g.name}</div>
                <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">{g.description}</p>
                <div className="text-[10px] text-cyan-500 font-bold mt-1.5">
                  {toFaDigits(g.members_count)} عضو • {toFaDigits(g.posts_count)} پست
                </div>
              </div>
            </button>
          ))}
        </div>

        {/* Feed */}
        <div className="lg:col-span-8 space-y-4">
          {activeGroup && (
            <form onSubmit={submitPost} className="p-4 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 space-y-3">
              <div className="text-xs font-bold text-cyan-500">{activeGroup.icon} {activeGroup.name}</div>
              <textarea
                rows={3}
                value={newPost}
                onChange={(e) => setNewPost(e.target.value)}
                placeholder="اطلاعیه، سوال یا مطلب خود را در گروه به اشتراک بگذارید..."
                className="w-full p-3 rounded-xl text-sm bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none focus:border-cyan-500"
              />
              {attach && (
                <div className="text-xs px-3 py-1.5 rounded-lg bg-cyan-500/10 text-cyan-400 flex items-center justify-between">
                  <span>📎 {attach.name}</span>
                  <button type="button" onClick={() => setAttach(null)} className="text-rose-400 cursor-pointer">حذف</button>
                </div>
              )}
              <div className="flex items-center justify-between">
                <label className="text-xs text-slate-500 hover:text-cyan-400 flex items-center gap-1 cursor-pointer">
                  <Paperclip className="w-4 h-4" /> پیوست فایل / تصویر
                  <input type="file" onChange={uploadAttachment} className="hidden" />
                </label>
                <button type="submit" disabled={!newPost.trim()} className="px-4 py-2 rounded-xl bg-cyan-500 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer">
                  <Send className="w-3.5 h-3.5" /> انتشار پست
                </button>
              </div>
            </form>
          )}

          {posts.map((p) => (
            <div key={p.id} className={`p-5 rounded-2xl border bg-white dark:bg-[#0b1222]/90 space-y-3 text-sm ${p.is_pinned ? 'border-cyan-500/40' : 'border-slate-200 dark:border-white/10'}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-full flex items-center justify-center text-white font-black text-xs" style={{ backgroundColor: p.author_color || '#06b6d4' }}>
                    {p.author_name.slice(0, 1)}
                  </div>
                  <div>
                    <div className="font-bold text-xs flex items-center gap-1.5">
                      {p.author_name}
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/10 text-[10px] text-slate-500 dark:text-slate-300">
                        {roleLabel(p.author_role)}
                      </span>
                      {p.is_pinned === 1 && <span className="text-[10px] text-cyan-400 font-bold">📌 سنجاق‌شده</span>}
                    </div>
                    <div className="text-[10px] text-slate-500">{formatDateFa(p.created_at)}</div>
                  </div>
                </div>
                {isStaff && (
                  <div className="flex items-center gap-1">
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/community/posts/${p.id}/pin`, { method: 'POST' });
                        if (activeGroupId) loadPosts(activeGroupId);
                      }}
                      className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-cyan-400 cursor-pointer"
                      title="سنجاق کردن"
                    >
                      <Pin className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/community/posts/${p.id}`, { method: 'DELETE' });
                        if (activeGroupId) loadPosts(activeGroupId);
                      }}
                      className="p-1.5 rounded-lg hover:bg-rose-500/15 text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              <p className="text-xs sm:text-sm leading-7 whitespace-pre-wrap">{p.content}</p>

              {p.attachment_url && (
                <a href={p.attachment_url} download={p.attachment_name} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500/10 text-cyan-400 text-xs font-semibold">
                  <Download className="w-3.5 h-3.5" /> {p.attachment_name || 'دانلود پیوست'}
                </a>
              )}

              <div className="flex items-center gap-4 pt-2 border-t border-slate-100 dark:border-white/10 text-xs text-slate-500">
                <button
                  onClick={async () => {
                    const r = await apiFetch<{ liked: boolean; likes_count: number }>(`/api/community/posts/${p.id}/like`, { method: 'POST' });
                    setPosts(posts.map((x) => (x.id === p.id ? { ...x, liked: r.liked, likes_count: r.likes_count } : x)));
                  }}
                  className={`flex items-center gap-1 font-bold cursor-pointer ${p.liked ? 'text-rose-500' : 'hover:text-rose-400'}`}
                >
                  <Heart className={`w-4 h-4 ${p.liked ? 'fill-current' : ''}`} /> {toFaDigits(p.likes_count)}
                </button>
                <span className="flex items-center gap-1">
                  <MessageCircle className="w-4 h-4" /> {toFaDigits(p.comments.length)} دیدگاه
                </span>
              </div>

              {/* Comments */}
              <div className="space-y-2 pt-1">
                {p.comments.map((c) => (
                  <div key={c.id} className="p-2.5 rounded-xl bg-slate-100 dark:bg-white/[0.04] text-xs">
                    <span className="font-bold text-cyan-500 ml-1.5">{c.author_name}:</span>
                    <span>{c.content}</span>
                  </div>
                ))}
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const txt = (commentText[p.id] || '').trim();
                    if (!txt) return;
                    await apiFetch(`/api/community/posts/${p.id}/comments`, { method: 'POST', body: JSON.stringify({ content: txt }) });
                    setCommentText({ ...commentText, [p.id]: '' });
                    if (activeGroupId) loadPosts(activeGroupId);
                  }}
                  className="flex gap-1.5"
                >
                  <input
                    value={commentText[p.id] || ''}
                    onChange={(e) => setCommentText({ ...commentText, [p.id]: e.target.value })}
                    placeholder="دیدگاه خود را بنویسید..."
                    className="flex-1 text-xs px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none"
                  />
                  <button type="submit" className="px-3 py-1.5 rounded-xl bg-slate-200 dark:bg-white/10 hover:bg-cyan-500 hover:text-white text-xs font-bold cursor-pointer">
                    ارسال
                  </button>
                </form>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
