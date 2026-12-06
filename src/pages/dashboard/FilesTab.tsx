import { useEffect, useState } from 'react';
import { Upload, Download, Trash2, Copy, FileText, Image as ImgIcon, Film, Music, Presentation } from 'lucide-react';
import { apiFetch } from '../../utils/api';
import type { UploadedFile } from '../../types';
import { useToast } from '../../context/ToastContext';
import { formatBytes, formatDateFa, toFaDigits } from '../../utils/format';

export function FilesTab() {
  const { toast } = useToast();
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [filter, setFilter] = useState('all');
  const [uploading, setUploading] = useState(false);

  const load = async () => {
    const d = await apiFetch<{ files: UploadedFile[] }>('/api/files');
    setFiles(d.files);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const upload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', f);
      await apiFetch('/api/files/upload', { method: 'POST', body: fd });
      toast(`فایل «${f.name}» با موفقیت در مرکز آپلود ذخیره شد.`, 'success');
      load();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const remove = async (id: number) => {
    if (!confirm('این فایل حذف شود؟')) return;
    await apiFetch(`/api/files/${id}`, { method: 'DELETE' });
    load();
  };

  const visible = filter === 'all' ? files : files.filter((f) => f.category === filter);

  const iconFor = (cat: string) => {
    if (cat === 'image') return ImgIcon;
    if (cat === 'video') return Film;
    if (cat === 'audio') return Music;
    if (cat === 'slide') return Presentation;
    return FileText;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black">مرکز آپلود و فایل‌ها</h1>
          <p className="text-xs text-slate-500 mt-1">
            تمامی فایل‌های PDF، اسلاید، تصویر، صوت و ویدیوی آپلودشده در تمام اتاق‌های کلاس آنلاین قابل پخش هستند (بدون مصرف سقف دوربین همزمان).
          </p>
        </div>
        <label className="px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-lg">
          <Upload className="w-4 h-4" />
          {uploading ? 'در حال آپلود...' : 'آپلود فایل جدید'}
          <input type="file" onChange={upload} className="hidden" />
        </label>
      </div>

      <div className="flex flex-wrap gap-1.5 text-xs">
        {[
          { id: 'all', label: `همه (${toFaDigits(files.length)})` },
          { id: 'slide', label: 'اسلاید' },
          { id: 'pdf', label: 'PDF' },
          { id: 'word', label: 'Word' },
          { id: 'image', label: 'تصویر' },
          { id: 'video', label: 'ویدیو' },
          { id: 'audio', label: 'صوت' },
          { id: 'document', label: 'سند' },
        ].map((c) => (
          <button
            key={c.id}
            onClick={() => setFilter(c.id)}
            className={`px-3.5 py-1.5 rounded-xl font-bold border transition cursor-pointer ${
              filter === c.id ? 'bg-cyan-500 text-white border-cyan-500' : 'border-slate-200 dark:border-white/10 bg-white dark:bg-white/5'
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {visible.map((f) => {
          const Icon = iconFor(f.category);
          return (
            <div key={f.id} className="rounded-2xl overflow-hidden border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 flex flex-col">
              <div className="h-36 bg-slate-100 dark:bg-slate-900 flex items-center justify-center overflow-hidden">
                {f.mime_type.startsWith('image/') ? (
                  <img src={f.url} alt={f.original_name} className="w-full h-full object-cover" />
                ) : (
                  <Icon className="w-12 h-12 text-cyan-500/70" />
                )}
              </div>
              <div className="p-4 flex-1 flex flex-col justify-between gap-3 text-xs">
                <div>
                  <div className="font-bold truncate" title={f.original_name}>{f.original_name}</div>
                  <div className="text-[10px] text-slate-500 mt-1">
                    {formatBytes(f.size_bytes)} • {formatDateFa(f.created_at)}
                  </div>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-white/10">
                  <a href={f.url} download={f.original_name} className="text-cyan-500 font-bold flex items-center gap-1 hover:underline">
                    <Download className="w-3.5 h-3.5" /> دانلود
                  </a>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => {
                        const target = f.url.startsWith('data:') || f.url.startsWith('http') ? f.url : `${window.location.origin}${f.url}`;
                        navigator.clipboard.writeText(target).then(() => toast('لینک فایل کپی شد!', 'success'));
                      }}
                      className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                      title="کپی لینک"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => remove(f.id)} className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 cursor-pointer" title="حذف">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
        {visible.length === 0 && (
          <div className="sm:col-span-2 lg:col-span-3 py-12 text-center text-sm text-slate-500 border border-dashed border-slate-300 dark:border-white/15 rounded-2xl">
            فایلی در این دسته‌بندی وجود ندارد.
          </div>
        )}
      </div>
    </div>
  );
}
