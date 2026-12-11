import { useId, type InputHTMLAttributes } from 'react';

/** The controlled input used by the room editor and administration forms. */
export function RoomFormField({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="block text-slate-500 dark:text-slate-300 mb-1">{label}</label>
      <input
        id={id}
        className="w-full min-w-0 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 outline-none focus:border-cyan-500"
        {...props}
      />
    </div>
  );
}
