import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import type { OrgSettings } from '../types';
import { apiFetch } from '../utils/api';

const DEFAULT_SETTINGS: OrgSettings = {
  id: 1,
  brand_name: 'نویدکلاس',
  brand_en: 'NavidClass',
  tagline: 'پلتفرم بومی و ایرانی برگزاری کلاس آنلاین، وبینار و جلسات سازمانی',
  logo_url: '',
  accent_color: '#06b6d4',
  secondary_color: '#3b82f6',
  support_phone_1: '۰۹۰۰ ۳۲۲ ۸۳۲۲',
  support_phone_2: '۰۲۱-۹۱۳۰۱۲۹۷',
  support_hours: 'شنبه تا چهارشنبه، ۸ تا ۱۷',
  support_email: 'support@navidclass.ir',
  company_name: 'فناوری ارتباطات نویدکلاس',
  company_national_id: '۱۴۰۰۹۸۷۶۵۴۳',
  company_address: 'تهران، ناحیه نوآوری، برج فناوری، طبقه ۶',
  plan_id: 'edu-monthly-100',
  plan_name: 'ماهانه ۱۰۰ کاربره (سه ماهه)',
  plan_type: 'monthly',
  max_concurrent_users: 100,
  max_cameras_edu: 4,
  max_cameras_vc: 20,
  max_rooms: 500,
  plan_expires_at: '',
  recording_quota_hours: 60,
  recording_used_seconds: 0,
  addon_custom_domain: 1,
  addon_iframe: 1,
  addon_whitelabel: 1,
  addon_exam: 1,
};

interface BrandingCtx {
  settings: OrgSettings;
  darkMode: boolean;
  toggleDarkMode: () => void;
  refreshBranding: () => Promise<void>;
  setSettings: React.Dispatch<React.SetStateAction<OrgSettings>>;
}

const Context = createContext<BrandingCtx>({
  settings: DEFAULT_SETTINGS,
  darkMode: true,
  toggleDarkMode: () => {},
  refreshBranding: async () => {},
  setSettings: () => {},
});

export function BrandingProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<OrgSettings>(DEFAULT_SETTINGS);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('nc_theme');
    return saved ? saved === 'dark' : true;
  });

  const applyBranding = useCallback((s: OrgSettings) => {
    document.documentElement.style.setProperty('--brand-accent', s.accent_color || '#06b6d4');
    document.documentElement.style.setProperty('--brand-secondary', s.secondary_color || '#3b82f6');
    document.title = `${s.brand_name} — ${s.brand_en}`;
  }, []);

  const refreshBranding = useCallback(async () => {
    try {
      const data = await apiFetch<{ settings: OrgSettings }>('/api/enterprise/branding');
      if (data.settings) {
        setSettings(data.settings);
        applyBranding(data.settings);
      }
    } catch {
      // keep default
    }
  }, [applyBranding]);

  useEffect(() => {
    refreshBranding();
  }, [refreshBranding]);

  useEffect(() => {
    applyBranding(settings);
  }, [settings, applyBranding]);

  useEffect(() => {
    const html = document.documentElement;
    if (darkMode) html.classList.add('dark');
    else html.classList.remove('dark');
    localStorage.setItem('nc_theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  const toggleDarkMode = useCallback(() => setDarkMode((d) => !d), []);

  return (
    <Context.Provider value={{ settings, darkMode, toggleDarkMode, refreshBranding, setSettings }}>
      {children}
    </Context.Provider>
  );
}

export function useBranding() {
  return useContext(Context);
}
