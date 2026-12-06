import { useBranding } from '../context/BrandingContext';

export function Logo({ size = 'md', showSub = false }: { size?: 'sm' | 'md' | 'lg'; showSub?: boolean }) {
  const { settings } = useBranding();
  const dim = size === 'sm' ? 'w-8 h-8' : size === 'lg' ? 'w-11 h-11' : 'w-9 h-9';
  const textSize = size === 'sm' ? 'text-base' : size === 'lg' ? 'text-xl' : 'text-lg';

  return (
    <div className="flex items-center gap-2.5 select-none">
      {settings.logo_url ? (
        <img
          src={settings.logo_url}
          alt={settings.brand_name}
          className={`${dim} rounded-xl object-cover border border-white/15 bg-slate-900`}
        />
      ) : (
        <div
          className={`${dim} rounded-xl flex items-center justify-center shadow-lg shrink-0 relative overflow-hidden`}
          style={{
            background: `linear-gradient(135deg, ${settings.accent_color}, ${settings.secondary_color})`,
            boxShadow: `0 6px 20px -4px ${settings.accent_color}55`,
          }}
        >
          <svg viewBox="0 0 32 32" className="w-5 h-5 text-white" fill="none">
            <rect x="4" y="7" width="16" height="14" rx="3.5" stroke="currentColor" strokeWidth="2.4" />
            <path d="M20 12.2L26.5 8.5C27.3 8 28.2 8.6 28.2 9.5V18.5C28.2 19.4 27.3 20 26.5 19.5L20 15.8" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="10.5" cy="14" r="2" fill="currentColor" />
            <path d="M8 25H16" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" opacity="0.8" />
          </svg>
        </div>
      )}
      <div className="leading-tight">
        <div className={`${textSize} font-extrabold tracking-tight text-slate-900 dark:text-white`}>
          {settings.brand_name}
        </div>
        {showSub && (
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tracking-wide">
            {settings.brand_en}
          </div>
        )}
      </div>
    </div>
  );
}
