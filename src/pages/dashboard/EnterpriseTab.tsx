import { useEffect, useState } from 'react';
import { Palette, Globe, Code2, KeyRound, ShieldAlert, CheckCircle2, Copy, Trash2, Play, Upload, Printer } from 'lucide-react';
import { apiFetch, buildAppUrl } from '../../utils/api';
import { useBranding } from '../../context/BrandingContext';
import { useToast } from '../../context/ToastContext';
import type { OrgSettings, Room } from '../../types';
import { formatDateFa } from '../../utils/format';

interface DomainRow { id: number; domain: string; status: string; ssl_status: string; txt_record: string; }
interface ApiKeyRow { id: number; name: string; key_value: string; scopes: string; active: number; last_used_at: string; }
interface IpReqRow { id: number; org_name: string; contact_name: string; ip_ranges: string; letter_pdf_url: string; letter_pdf_name: string; status: string; created_at: string; }

const COLOR_PRESETS = [
  { name: 'فیروزه‌ای کلاسیک', a: '#06b6d4', b: '#3b82f6' },
  { name: 'بنفش سازمانی', a: '#8b5cf6', b: '#6366f1' },
  { name: 'زمردی هوشمند', a: '#10b981', b: '#0d9488' },
  { name: 'نارنجی پرانرژی', a: '#f59e0b', b: '#ea580c' },
  { name: 'یاقوتی مدرن', a: '#ec4899', b: '#8b5cf6' },
];

export function EnterpriseTab() {
  const { settings, setSettings } = useBranding();
  const { toast } = useToast();
  const [tab, setTab] = useState<'whitelabel' | 'domain' | 'iframe' | 'api' | 'firewall'>('whitelabel');

  const [brandForm, setBrandForm] = useState({
    brand_name: settings.brand_name,
    brand_en: settings.brand_en,
    tagline: settings.tagline,
    accent_color: settings.accent_color,
    secondary_color: settings.secondary_color,
    support_phone_1: settings.support_phone_1,
    support_phone_2: settings.support_phone_2,
    support_hours: settings.support_hours,
    support_email: settings.support_email,
    company_name: settings.company_name,
    company_national_id: settings.company_national_id,
    company_address: settings.company_address,
  });

  const [domains, setDomains] = useState<DomainRow[]>([]);
  const [newDomain, setNewDomain] = useState('');

  const [rooms, setRooms] = useState<Room[]>([]);
  const [embedSlug, setEmbedSlug] = useState('cyber-security');
  const [embedHeight, setEmbedHeight] = useState(540);
  const [showEmbedPreview, setShowEmbedPreview] = useState(false);

  const [keys, setKeys] = useState<ApiKeyRow[]>([]);
  const [newKeyName, setNewKeyName] = useState('');
  const [apiTestOutput, setApiTestOutput] = useState('');

  const [ipReqs, setIpReqs] = useState<IpReqRow[]>([]);
  const [ipForm, setIpForm] = useState({ org_name: '', contact_name: '', ip_ranges: '' });
  const [ipFile, setIpFile] = useState<File | null>(null);

  const loadAll = async () => {
    const [d, r, k, ip] = await Promise.all([
      apiFetch<{ domains: DomainRow[] }>('/api/enterprise/domains'),
      apiFetch<{ rooms: Room[] }>('/api/rooms'),
      apiFetch<{ keys: ApiKeyRow[] }>('/api/enterprise/api-keys'),
      apiFetch<{ requests: IpReqRow[] }>('/api/enterprise/ip-requests'),
    ]);
    setDomains(d.domains);
    setRooms(r.rooms);
    if (r.rooms[0]) setEmbedSlug(r.rooms[0].slug);
    setKeys(k.keys);
    setIpReqs(ip.requests);
  };

  useEffect(() => {
    setBrandForm({
      brand_name: settings.brand_name,
      brand_en: settings.brand_en,
      tagline: settings.tagline,
      accent_color: settings.accent_color,
      secondary_color: settings.secondary_color,
      support_phone_1: settings.support_phone_1,
      support_phone_2: settings.support_phone_2,
      support_hours: settings.support_hours,
      support_email: settings.support_email,
      company_name: settings.company_name,
      company_national_id: settings.company_national_id,
      company_address: settings.company_address,
    });
  }, [settings]);

  useEffect(() => {
    loadAll().catch(() => {});
  }, []);

  const saveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ settings: OrgSettings }>('/api/enterprise/branding', {
        method: 'PUT',
        body: JSON.stringify(brandForm),
      });
      setSettings(res.settings);
      toast('تنظیمات برندینگ و White-Label به‌صورت زنده در کل پلتفرم اعمال شد!', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const uploadLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const fd = new FormData();
    fd.append('logo', f);
    try {
      const res = await apiFetch<{ settings: OrgSettings }>('/api/enterprise/branding/logo', { method: 'POST', body: fd });
      setSettings(res.settings);
      toast('لوگوی اختصاصی آپلود و فعال شد!', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const testPrivateApi = async (keyValue: string) => {
    setApiTestOutput('در حال فراخوانی GET /api/v1/status ...');
    try {
      const data = await apiFetch('/api/v1/status', { headers: { 'x-api-key': keyValue } });
      setApiTestOutput(JSON.stringify(data, null, 2));
    } catch (e) {
      setApiTestOutput((e as Error).message);
    }
  };

  const iframeHtml = `<iframe\n  src="${buildAppUrl(`/embed/${embedSlug}`)}"\n  width="100%"\n  height="${embedHeight}"\n  allow="camera; microphone; display-capture; fullscreen"\n  style="border:0;border-radius:16px;overflow:hidden"\n></iframe>`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black">تنظیمات سازمانی (Enterprise & White-Label)</h1>
        <p className="text-xs text-slate-500 mt-1">شخصی‌سازی کامل برند، اتصال دامنه و SSL، جاسازی iFrame، کلیدهای API خصوصی و لیست سفید IP فایروال</p>
      </div>

      <div className="flex flex-wrap gap-2 text-xs font-bold">
        {[
          { id: 'whitelabel', label: 'برندینگ و White-Label', icon: Palette },
          { id: 'domain', label: 'دامنه اختصاصی و SSL', icon: Globe },
          { id: 'iframe', label: 'یکپارچه‌سازی iFrame', icon: Code2 },
          { id: 'api', label: 'API خصوصی', icon: KeyRound },
          { id: 'firewall', label: 'فایروال و لیست سفید IP', icon: ShieldAlert },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id as typeof tab)}
              className={`px-4 py-2.5 rounded-xl border flex items-center gap-1.5 transition cursor-pointer ${
                tab === t.id ? 'bg-cyan-500 text-white border-cyan-500 shadow' : 'border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]'
              }`}
            >
              <Icon className="w-4 h-4" /> {t.label}
            </button>
          );
        })}
      </div>

      {/* 1. WHITE-LABEL */}
      {tab === 'whitelabel' && (
        <form onSubmit={saveBranding} className="p-6 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 space-y-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-white/10">
            <div>
              <h2 className="font-extrabold text-sm">هویت بصری اختصاصی (اعمال زنده روی کل سایت و فاکتورها)</h2>
              <p className="text-slate-500 mt-0.5">نام، شعار، رنگ و لوگوی سازمان خود را تنظیم کنید.</p>
            </div>
            <label className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-white/10 hover:bg-cyan-500 hover:text-white font-bold flex items-center gap-1.5 cursor-pointer transition">
              <Upload className="w-4 h-4" /> آپلود لوگوی جدید
              <input type="file" accept="image/*" onChange={uploadLogo} className="hidden" />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-slate-500 mb-1">نام فارسی برند</label>
              <input value={brandForm.brand_name} onChange={(e) => setBrandForm({ ...brandForm, brand_name: e.target.value })} className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">نام انگلیسی برند</label>
              <input dir="ltr" value={brandForm.brand_en} onChange={(e) => setBrandForm({ ...brandForm, brand_en: e.target.value })} className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-slate-500 mb-1">شعار اصلی</label>
              <input value={brandForm.tagline} onChange={(e) => setBrandForm({ ...brandForm, tagline: e.target.value })} className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-slate-500">پالت رنگی برند</label>
            <div className="flex flex-wrap items-center gap-2">
              {COLOR_PRESETS.map((cp) => (
                <button
                  type="button"
                  key={cp.name}
                  onClick={() => setBrandForm({ ...brandForm, accent_color: cp.a, secondary_color: cp.b })}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 flex items-center gap-2 hover:border-cyan-500 cursor-pointer"
                >
                  <span className="w-4 h-4 rounded-full" style={{ background: `linear-gradient(135deg, ${cp.a}, ${cp.b})` }} />
                  {cp.name}
                </button>
              ))}
              <input type="color" value={brandForm.accent_color} onChange={(e) => setBrandForm({ ...brandForm, accent_color: e.target.value })} className="w-8 h-8 rounded cursor-pointer" title="رنگ اول" />
              <input type="color" value={brandForm.secondary_color} onChange={(e) => setBrandForm({ ...brandForm, secondary_color: e.target.value })} className="w-8 h-8 rounded cursor-pointer" title="رنگ دوم" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-100 dark:border-white/10">
            <div>
              <label className="block text-slate-500 mb-1">تلفن پشتیبانی</label>
              <input dir="ltr" value={brandForm.support_phone_1} onChange={(e) => setBrandForm({ ...brandForm, support_phone_1: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">تلفن روابط عمومی</label>
              <input dir="ltr" value={brandForm.support_phone_2} onChange={(e) => setBrandForm({ ...brandForm, support_phone_2: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">ساعات پاسخگویی</label>
              <input value={brandForm.support_hours} onChange={(e) => setBrandForm({ ...brandForm, support_hours: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">نام حقوقی (در فاکتور)</label>
              <input value={brandForm.company_name} onChange={(e) => setBrandForm({ ...brandForm, company_name: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">شناسه ملی</label>
              <input value={brandForm.company_national_id} onChange={(e) => setBrandForm({ ...brandForm, company_national_id: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">ایمیل پشتیبانی</label>
              <input dir="ltr" value={brandForm.support_email} onChange={(e) => setBrandForm({ ...brandForm, support_email: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            </div>
          </div>

          <button type="submit" className="px-6 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-600 text-white font-extrabold cursor-pointer">
            ذخیره و اعمال زنده برندینگ
          </button>
        </form>
      )}

      {/* 2. CUSTOM DOMAIN */}
      {tab === 'domain' && (
        <div className="p-6 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 space-y-5 text-xs">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await apiFetch('/api/enterprise/domains', { method: 'POST', body: JSON.stringify({ domain: newDomain }) });
                setNewDomain('');
                toast('دامنه ثبت شد؛ رکورد DNS را تنظیم و تایید کنید.', 'success');
                loadAll();
              } catch (err) {
                toast((err as Error).message, 'error');
              }
            }}
            className="flex gap-2"
          >
            <input required dir="ltr" placeholder="class.yourcompany.ir" value={newDomain} onChange={(e) => setNewDomain(e.target.value)} className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            <button type="submit" className="px-5 py-2.5 rounded-xl bg-cyan-500 text-white font-bold cursor-pointer">افزودن دامنه</button>
          </form>

          <div className="space-y-3">
            {domains.map((d) => (
              <div key={d.id} className="p-4 rounded-xl border border-slate-200 dark:border-white/10 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-mono font-bold text-sm" dir="ltr">{d.domain}</div>
                  <div className="flex items-center gap-2">
                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${d.status === 'active' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'}`}>
                      {d.status === 'active' ? '✓ متصل و فعال' : 'در انتظار DNS'}
                    </span>
                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${d.ssl_status === 'issued' ? 'bg-cyan-500/15 text-cyan-400' : 'bg-slate-500/15 text-slate-400'}`}>
                      SSL: {d.ssl_status === 'issued' ? 'صادر شده' : 'در انتظار'}
                    </span>
                    {d.status !== 'active' && (
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/enterprise/domains/${d.id}/verify`, { method: 'POST' });
                          toast('دامنه تایید و گواهی SSL صادر شد!', 'success');
                          loadAll();
                        }}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer"
                      >
                        بررسی DNS و صدور SSL
                      </button>
                    )}
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/enterprise/domains/${d.id}`, { method: 'DELETE' });
                        loadAll();
                      }}
                      className="text-rose-400 p-1 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-100 dark:bg-black/30 font-mono text-[11px] space-y-1" dir="ltr">
                  <div>CNAME → edge.navidclass.ir</div>
                  <div>TXT   → {d.txt_record}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. IFRAME EMBED */}
      {tab === 'iframe' && (
        <div className="p-6 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-500 mb-1">انتخاب اتاق</label>
              <select value={embedSlug} onChange={(e) => setEmbedSlug(e.target.value)} className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-white/10">
                {rooms.map((r) => <option key={r.id} value={r.slug}>{r.title} ({r.slug})</option>)}
              </select>
            </div>
            <div>
              <label className="block text-slate-500 mb-1">ارتفاع iFrame (پیکسل)</label>
              <input type="number" min={360} max={1000} value={embedHeight} onChange={(e) => setEmbedHeight(Number(e.target.value))} className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            </div>
          </div>

          <div className="relative">
            <pre dir="ltr" className="p-4 rounded-xl bg-slate-950 text-cyan-300 font-mono text-[11px] overflow-x-auto border border-white/10">
              {iframeHtml}
            </pre>
            <button
              onClick={() => navigator.clipboard.writeText(iframeHtml).then(() => toast('کد HTML کپی شد!', 'success'))}
              className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-lg bg-cyan-500 text-white font-bold flex items-center gap-1 cursor-pointer"
            >
              <Copy className="w-3 h-3" /> کپی
            </button>
          </div>

          <button
            onClick={() => setShowEmbedPreview((v) => !v)}
            className="px-4 py-2 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-400 font-bold cursor-pointer"
          >
            {showEmbedPreview ? 'بستن پیش‌نمایش زنده' : '▶ مشاهده پیش‌نمایش زنده iFrame'}
          </button>

          {showEmbedPreview && (
            <iframe
              src={`/embed/${embedSlug}`}
              width="100%"
              height={embedHeight}
              allow="camera; microphone; display-capture; fullscreen"
              className="rounded-2xl border border-cyan-500/30 bg-black"
            />
          )}
        </div>
      )}

      {/* 4. PRIVATE API */}
      {tab === 'api' && (
        <div className="p-6 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 space-y-5 text-xs">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiFetch('/api/enterprise/api-keys', { method: 'POST', body: JSON.stringify({ name: newKeyName || 'کلید جدید' }) });
              setNewKeyName('');
              toast('کلید API خصوصی صادر شد!', 'success');
              loadAll();
            }}
            className="flex gap-2"
          >
            <input required placeholder="نام کاربرد کلید (مثلاً اتصال Moodle / CRM)" value={newKeyName} onChange={(e) => setNewKeyName(e.target.value)} className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            <button type="submit" className="px-5 py-2.5 rounded-xl bg-cyan-500 text-white font-bold cursor-pointer">ساخت کلید API</button>
          </form>

          <div className="space-y-2.5">
            {keys.map((k) => (
              <div key={k.id} className="p-4 rounded-xl border border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-bold text-sm">{k.name}</div>
                  <div className="font-mono text-[11px] text-cyan-400 mt-0.5" dir="ltr">{k.key_value}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    دسترسی: {k.scopes} {k.last_used_at && `• آخرین استفاده: ${formatDateFa(k.last_used_at)}`}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button onClick={() => testPrivateApi(k.key_value)} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold flex items-center gap-1 cursor-pointer">
                    <Play className="w-3 h-3" /> تست زنده
                  </button>
                  <button onClick={() => navigator.clipboard.writeText(k.key_value).then(() => toast('کلید کپی شد!', 'success'))} className="p-1.5 rounded-lg bg-white/10 cursor-pointer">
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={async () => {
                      await apiFetch(`/api/enterprise/api-keys/${k.id}`, { method: 'DELETE' });
                      loadAll();
                    }}
                    className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="p-4 rounded-xl bg-slate-950 text-slate-200 font-mono text-[11px] space-y-1 border border-white/10" dir="ltr">
            <div className="text-cyan-400 font-bold"># Available Private REST Endpoints (Header: x-api-key)</div>
            <div>GET  /api/v1/status      → Organization quota & live concurrent counts</div>
            <div>GET  /api/v1/rooms       → List all rooms</div>
            <div>POST /api/v1/rooms       → Create room {"{ title, room_type, max_cameras }"}</div>
            <div>GET  /api/v1/recordings  → List 720p cloud recordings & share tokens</div>
            <div>GET  /api/v1/exams       → List exams</div>
          </div>

          {apiTestOutput && (
            <pre dir="ltr" className="p-4 rounded-xl bg-emerald-950/60 border border-emerald-500/30 text-emerald-200 font-mono text-[11px] overflow-x-auto max-h-60">
              {apiTestOutput}
            </pre>
          )}
        </div>
      )}

      {/* 5. FIREWALL & IP WHITELIST */}
      {tab === 'firewall' && (
        <div className="p-6 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1222]/90 space-y-5 text-xs">
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 leading-6">
            <div className="font-extrabold text-amber-500 mb-1">تنظیمات فایروال اینترنت سازمانی</div>
            برای برقراری ارتباط پایدار صوت و تصویر در شبکه‌های سازمانی، پورت‌های <b dir="ltr" className="text-white bg-slate-900 px-1.5 py-0.5 rounded">10000 - 20000 (UDP/TCP)</b> و <b dir="ltr">443 (TCP/HTTPS)</b> را باز کنید. در صورت وجود محدودیت، درخواست لیست سفید IP خود را همراه با نامه رسمی سربرگ‌دار ممهور به مهر سازمان (PDF) ثبت نمایید.
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const fd = new FormData();
              fd.append('org_name', ipForm.org_name);
              fd.append('contact_name', ipForm.contact_name);
              fd.append('ip_ranges', ipForm.ip_ranges);
              if (ipFile) fd.append('letter', ipFile);
              await apiFetch('/api/enterprise/ip-requests', { method: 'POST', body: fd });
              setIpForm({ org_name: '', contact_name: '', ip_ranges: '' });
              setIpFile(null);
              toast('درخواست لیست سفید IP ثبت شد!', 'success');
              loadAll();
            }}
            className="space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input required placeholder="نام سازمان / شرکت *" value={ipForm.org_name} onChange={(e) => setIpForm({ ...ipForm, org_name: e.target.value })} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
              <input placeholder="نام کارشناس شبکه / رابط" value={ipForm.contact_name} onChange={(e) => setIpForm({ ...ipForm, contact_name: e.target.value })} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10" />
            </div>
            <textarea required dir="ltr" rows={3} placeholder="185.120.44.0/24&#10;91.98.12.14/32" value={ipForm.ip_ranges} onChange={(e) => setIpForm({ ...ipForm, ip_ranges: e.target.value })} className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-white/10 font-mono" />
            <div className="flex flex-wrap items-center gap-3">
              <label className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-white/10 border border-white/10 cursor-pointer flex items-center gap-1.5">
                <Upload className="w-4 h-4 text-cyan-400" />
                {ipFile ? ipFile.name : 'آپلود نامه رسمی ممهور (PDF)'}
                <input type="file" accept=".pdf,image/*" onChange={(e) => setIpFile(e.target.files?.[0] || null)} className="hidden" />
              </label>
              <button type="submit" className="px-5 py-2 rounded-xl bg-cyan-500 text-white font-bold cursor-pointer">ارسال به تیم امنیت</button>
              <button type="button" onClick={() => window.print()} className="px-3.5 py-2 rounded-xl border border-white/15 flex items-center gap-1 cursor-pointer">
                <Printer className="w-3.5 h-3.5" /> چاپ فرم
              </button>
            </div>
          </form>

          <div className="space-y-2 pt-2">
            {ipReqs.map((req) => (
              <div key={req.id} className="p-3.5 rounded-xl border border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold">{req.org_name} <span className="font-normal text-slate-500">({req.contact_name})</span></div>
                  <pre dir="ltr" className="text-[11px] font-mono text-cyan-400 mt-1">{req.ip_ranges}</pre>
                </div>
                <div className="flex items-center gap-2">
                  {req.status === 'approved' ? (
                    <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400 font-bold flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> تایید شد
                    </span>
                  ) : (
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/enterprise/ip-requests/${req.id}/approve`, { method: 'PATCH' });
                        loadAll();
                      }}
                      className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer"
                    >
                      تایید امنیتی
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
