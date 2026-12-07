import React, { createContext, useContext, useState, useCallback, useRef, useEffect } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

interface Toast {
  id: number;
  message: string;
  type: 'success' | 'error' | 'info';
}

interface ToastCtx {
  toast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const Context = createContext<ToastCtx>({ toast: () => {} });

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const timersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());
  const recentRef = useRef<Map<string, number>>(new Map());

  const dismiss = useCallback((id: number) => {
    const t = timersRef.current.get(id);
    if (t) {
      clearTimeout(t);
      timersRef.current.delete(id);
    }
    setItems((prev) => prev.filter((x) => x.id !== id));
  }, []);

  useEffect(() => {
    const map = timersRef.current;
    return () => {
      for (const t of map.values()) clearTimeout(t);
      map.clear();
    };
  }, []);

  const toast = useCallback(
    (message: string, type: 'success' | 'error' | 'info' = 'info') => {
      const clean = String(message || '').trim();
      if (!clean) return;
      const now = Date.now();
      const key = `${type}:${clean}`;
      const last = recentRef.current.get(key) || 0;
      // Deduplicate identical notifications within 3.5s so repeated events never spam or stack!
      if (now - last < 3500) return;
      recentRef.current.set(key, now);
      if (recentRef.current.size > 40) {
        for (const [k, ts] of recentRef.current) {
          if (now - ts > 10_000) recentRef.current.delete(k);
        }
      }

      const id = now + Math.random();
      setItems((prev) => {
        const deduped = prev.filter((x) => x.message !== clean);
        const kept = deduped.slice(-2);
        return [...kept, { id, message: clean, type }];
      });
      const ttl = type === 'error' ? 4200 : 2900;
      const timer = setTimeout(() => {
        timersRef.current.delete(id);
        setItems((prev) => prev.filter((x) => x.id !== id));
      }, ttl);
      timersRef.current.set(id, timer);
    },
    []
  );

  return (
    <Context.Provider value={{ toast }}>
      {children}
      <div className="no-print fixed bottom-4 left-4 z-[9999] flex flex-col gap-2 max-w-xs sm:max-w-sm w-full pointer-events-none px-2">
        {items.map((item) => (
          <div
            key={item.id}
            className={`pointer-events-auto flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-xs sm:text-[13px] font-medium shadow-2xl border backdrop-blur-xl transition-all ${
              item.type === 'success'
                ? 'bg-emerald-950/92 border-emerald-500/40 text-emerald-100'
                : item.type === 'error'
                ? 'bg-rose-950/92 border-rose-500/40 text-rose-100'
                : 'bg-slate-900/95 border-cyan-500/40 text-slate-100'
            }`}
          >
            {item.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            ) : item.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            ) : (
              <Info className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
            )}
            <span className="flex-1 leading-relaxed">{item.message}</span>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              className="opacity-60 hover:opacity-100 p-0.5 cursor-pointer"
              aria-label="بستن پیام"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </Context.Provider>
  );
}

export function useToast() {
  return useContext(Context);
}
