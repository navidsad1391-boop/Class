import { useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { apiFetch } from '../../utils/api';
export function SupportAccountTab() {
  const { user, refreshUser } = useAuth();
  const [name, setName] = useState(''); const [phone, setPhone] = useState(''); const [bio, setBio] = useState(''); const [message, setMessage] = useState('');
  useEffect(() => { setName(user?.name || ''); setPhone(user?.phone || ''); setBio(user?.bio || ''); }, [user]);
  if (!sessionStorage.getItem('nc_support_actor')) return <p>نشست پشتیبانی فعال نیست.</p>;
  return <form aria-label="اصلاح حساب در نشست پشتیبانی" className="space-y-4 max-w-xl" onSubmit={async (event) => {
    event.preventDefault();
    try { await apiFetch('/api/auth/me', { method: 'PUT', body: JSON.stringify({ name, phone, bio }) }); await refreshUser(); setMessage('اصلاح مشخصات با ثبت سابقه ذخیره شد.'); }
    catch (error) { setMessage((error as Error).message); }
  }}><h1 className="text-xl font-bold">اصلاح حساب در نشست پشتیبانی</h1><p>شماره حساب: {user?.id} · نام کاربری: {user?.email}</p><p className="text-amber-600">این نشست ۱۵ دقیقه اعتبار دارد و فقط برای اصلاح مشخصات است. تغییر نقش، مجوز، رمز یا خرید از این نشست مجاز نیست.</p>
    <label className="block">نام و نام خانوادگی<input className="block w-full p-2 border rounded-lg bg-transparent" required value={name} onChange={(e) => setName(e.target.value)} /></label>
    <label className="block">شماره تماس<input className="block w-full p-2 border rounded-lg bg-transparent" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
    <label className="block">توضیحات حساب<textarea className="block w-full p-2 border rounded-lg bg-transparent" value={bio} onChange={(e) => setBio(e.target.value)} /></label>
    <button className="bg-cyan-600 text-white px-4 py-2 rounded-lg">ذخیره اصلاحات حساب</button>{message && <p role="status">{message}</p>}
  </form>;
}
export function SupportSessionBanner() {
  const navigate = useNavigate();
  const { user, endSupportAccess } = useAuth(); const [error, setError] = useState('');
  if (!sessionStorage.getItem('nc_support_actor')) return null;
  return <div role="status" className="sticky top-0 z-[100] bg-amber-200 text-slate-950 p-3 text-sm flex flex-wrap gap-4"><b>نشست پشتیبانی · حساب {user?.id ?? 'منقضی‌شده'} · عملیات ثبت می‌شود</b><button onClick={async () => { try { await endSupportAccess(); navigate('/dashboard/support'); } catch (e) { setError((e as Error).message); } }}>پایان پشتیبانی و بازگشت به حساب خودم</button>{error && <span>{error}</span>}</div>;
}
