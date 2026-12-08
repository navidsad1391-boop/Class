import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Pencil,
  Highlighter,
  Eraser,
  MoveUpLeft,
  Square,
  Circle,
  Sparkles,
  Undo2,
  Trash2,
  Eye,
  EyeOff,
  X,
} from 'lucide-react';
import type { WhiteboardStroke } from '../../types';

type ScreenTool = 'pen' | 'highlighter' | 'arrow' | 'rect' | 'circle' | 'laser' | 'eraser';

interface Props {
  /** All room strokes (component filters to `layer === 'screen' && page === 1`) */
  strokes: WhiteboardStroke[];
  /** Live in-progress remote strokes */
  remoteDrafts?: Record<string, WhiteboardStroke>;
  /** Active remote laser pointers (`layer === 'screen'` or shared classroom laser) */
  remoteLasers: Record<string, { x: number; y: number; active: boolean }>;
  canAnnotate: boolean;
  canClear: boolean;
  authorName: string;
  selfSocketId?: string;
  onStrokeDraft?: (stroke: WhiteboardStroke | null) => void;
  onStrokeComplete: (stroke: WhiteboardStroke) => void;
  onUndo: () => void;
  onClear: () => void;
  onLaserMove: (pos: { x: number; y: number; active: boolean }) => void;
}

const COLORS = ['#ef4444', '#facc15', '#22d3ee', '#22c55e', '#a855f7', '#ffffff'];
const WIDTHS = [
  { id: 'sm', val: 3, label: 'نازک' },
  { id: 'md', val: 6, label: 'متوسط' },
  { id: 'lg', val: 11, label: 'ضخیم' },
];

function drawScreenStroke(
  ctx: CanvasRenderingContext2D,
  s: WhiteboardStroke,
  w: number,
  h: number
) {
  if (!s.points || s.points.length === 0) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const scale = Math.max(0.6, Math.min(2, w / 960));

  if (s.tool === 'eraser') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,1)';
    ctx.lineWidth = Math.max(12, s.width * 4.5 * scale);
    ctx.beginPath();
    ctx.moveTo(s.points[0].x * w, s.points[0].y * h);
    for (let i = 1; i < s.points.length; i++) {
      ctx.lineTo(s.points[i].x * w, s.points[i].y * h);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }

  ctx.strokeStyle = s.color;
  ctx.globalAlpha = s.tool === 'highlighter' ? 0.36 : (s.opacity ?? 1);
  ctx.lineWidth = (s.tool === 'highlighter' ? s.width * 3.8 : s.width) * scale;

  if (s.tool === 'pen' || s.tool === 'highlighter') {
    ctx.beginPath();
    ctx.moveTo(s.points[0].x * w, s.points[0].y * h);
    if (s.points.length === 1) {
      ctx.lineTo(s.points[0].x * w + 0.5, s.points[0].y * h + 0.5);
    } else {
      for (let i = 1; i < s.points.length - 1; i++) {
        const mx = ((s.points[i].x + s.points[i + 1].x) / 2) * w;
        const my = ((s.points[i].y + s.points[i + 1].y) / 2) * h;
        ctx.quadraticCurveTo(s.points[i].x * w, s.points[i].y * h, mx, my);
      }
      const last = s.points[s.points.length - 1];
      ctx.lineTo(last.x * w, last.y * h);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }

  const p0 = s.points[0];
  const p1 = s.points[s.points.length - 1];
  const x0 = p0.x * w;
  const y0 = p0.y * h;
  const x1 = p1.x * w;
  const y1 = p1.y * h;

  if (s.tool === 'rect') {
    ctx.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
  } else if (s.tool === 'circle') {
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const rx = Math.abs(x1 - x0) / 2;
    const ry = Math.abs(y1 - y0) / 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (s.tool === 'arrow') {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    const angle = Math.atan2(y1 - y0, x1 - x0);
    const head = Math.max(12, s.width * 3.2 * scale);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 - head * Math.cos(angle - Math.PI / 6), y1 - head * Math.sin(angle - Math.PI / 6));
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 - head * Math.cos(angle + Math.PI / 6), y1 - head * Math.sin(angle + Math.PI / 6));
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Transparent live annotation overlay mounted directly on top of an active screen share
 * (`layer: 'screen'`). Collapsed by default so it adds zero visual clutter until the teacher
 * clicks «قلم روی صفحه». Annotations sync in real time over both Socket.IO and staticSocket.
 */
export function ScreenAnnotationOverlay({
  strokes,
  remoteDrafts,
  remoteLasers,
  canAnnotate,
  canClear,
  authorName,
  selfSocketId,
  onStrokeDraft,
  onStrokeComplete,
  onUndo,
  onClear,
  onLaserMove,
}: Props) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [open, setOpen] = useState(false);
  const [inkVisible, setInkVisible] = useState(true);
  const [tool, setTool] = useState<ScreenTool>('pen');
  const [color, setColor] = useState('#ef4444');
  const [width, setWidth] = useState(6);
  const [draft, setDraft] = useState<WhiteboardStroke | null>(null);
  const [laserTrail, setLaserTrail] = useState<Array<{ x: number; y: number; ts: number }>>([]);
  const drawingRef = useRef(false);
  const lastDraftAtRef = useRef(0);
  const lastLaserAtRef = useRef(0);
  const [size, setSize] = useState({ w: 960, h: 540 });

  const screenStrokes = useMemo(
    () => strokes.filter((s) => s.layer === 'screen' && s.page === 1),
    [strokes]
  );

  // Track container size cleanly for high-DPI rendering
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const sync = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 10 && r.height > 10) {
        setSize({ w: Math.round(r.width), h: Math.round(r.height) });
      }
    };
    sync();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(sync);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  }, []);

  // Fade local laser trail smoothly
  useEffect(() => {
    if (laserTrail.length === 0) return;
    const id = window.setInterval(() => {
      const cutoff = Date.now() - 550;
      setLaserTrail((prev) => prev.filter((p) => p.ts > cutoff));
    }, 60);
    return () => window.clearInterval(id);
  }, [laserTrail.length > 0]);

  // Turn off remote laser if toolbar closes
  useEffect(() => {
    if (!open && canAnnotate) {
      onLaserMove({ x: 0, y: 0, active: false });
    }
  }, [open, canAnnotate, onLaserMove]);

  // Repaint canvas on stroke/draft/resize changes
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.max(1, Math.round(size.w * dpr));
    const ch = Math.max(1, Math.round(size.h * dpr));
    if (c.width !== cw || c.height !== ch) {
      c.width = cw;
      c.height = ch;
    }
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    if (!inkVisible) return;

    for (const s of screenStrokes) drawScreenStroke(ctx, s, size.w, size.h);
    if (remoteDrafts) {
      for (const ds of Object.values(remoteDrafts)) {
        if (ds && ds.layer === 'screen' && ds.page === 1) {
          drawScreenStroke(ctx, ds, size.w, size.h);
        }
      }
    }
    if (draft) drawScreenStroke(ctx, draft, size.w, size.h);
  }, [screenStrokes, remoteDrafts, draft, size, inkVisible]);

  const toNorm = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    return { x, y };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!open || !canAnnotate) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic touch/WebView capture errors
    }
    const pt = toNorm(e);
    if (tool === 'laser') {
      drawingRef.current = true;
      setLaserTrail((prev) => [...prev.slice(-18), { ...pt, ts: Date.now() }]);
      onLaserMove({ ...pt, active: true });
      return;
    }
    if (!inkVisible) setInkVisible(true);
    drawingRef.current = true;
    const next: WhiteboardStroke = {
      id: `scr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      page: 1,
      layer: 'screen',
      tool,
      color,
      width,
      points: [pt],
      author: authorName,
      authorSocketId: selfSocketId,
    };
    setDraft(next);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!open || !canAnnotate || !drawingRef.current) return;
    const pt = toNorm(e);
    const now = Date.now();
    if (tool === 'laser') {
      setLaserTrail((prev) => [...prev.slice(-18), { ...pt, ts: now }]);
      if (now - lastLaserAtRef.current > 40) {
        lastLaserAtRef.current = now;
        onLaserMove({ ...pt, active: true });
      }
      return;
    }
    setDraft((prev) => {
      if (!prev) return prev;
      let points: Array<{ x: number; y: number }>;
      if (prev.tool === 'pen' || prev.tool === 'highlighter' || prev.tool === 'eraser') {
        const last = prev.points[prev.points.length - 1];
        if (last && Math.hypot(pt.x - last.x, pt.y - last.y) < 0.0025) return prev;
        points = prev.points.length > 420 ? prev.points : [...prev.points, pt];
      } else {
        points = [prev.points[0], pt];
      }
      const updated = { ...prev, points };
      if (onStrokeDraft && now - lastDraftAtRef.current > 55) {
        lastDraftAtRef.current = now;
        onStrokeDraft(updated);
      }
      return updated;
    });
  };

  const finishPointer = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    if (tool === 'laser') {
      onLaserMove({ x: 0, y: 0, active: false });
      return;
    }
    if (draft) {
      onStrokeComplete(draft);
      onStrokeDraft?.(null);
      setDraft(null);
    }
  };

  const activeRemoteLasers = Object.entries(remoteLasers).filter(([, p]) => p && p.active);

  return (
    <div ref={wrapRef} className="absolute inset-0 z-10 pointer-events-none select-none overflow-hidden">
      {/* Transparent drawing canvas */}
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
        style={{ touchAction: open && canAnnotate ? 'none' : 'auto' }}
        className={`w-full h-full block ${
          open && canAnnotate
            ? tool === 'laser'
              ? 'pointer-events-auto cursor-none'
              : 'pointer-events-auto cursor-crosshair'
            : 'pointer-events-none'
        }`}
      />

      {/* Local fading laser trail */}
      {laserTrail.map((pt, idx) => {
        const ratio = (idx + 1) / laserTrail.length;
        const isTip = idx === laserTrail.length - 1;
        return (
          <span
            key={pt.ts + '-' + idx}
            style={{
              left: `${pt.x * 100}%`,
              top: `${pt.y * 100}%`,
              opacity: ratio,
              transform: 'translate(-50%, -50%)',
            }}
            className={`absolute rounded-full pointer-events-none ${
              isTip
                ? 'w-4 h-4 bg-rose-500 ring-4 ring-rose-400/50 shadow-[0_0_16px_#f43f5e]'
                : 'w-2 h-2 bg-rose-400/80'
            }`}
          />
        );
      })}

      {/* Remote laser pointers */}
      {activeRemoteLasers.map(([sid, pos]) => (
        <span
          key={sid}
          style={{
            left: `${pos.x * 100}%`,
            top: `${pos.y * 100}%`,
            transform: 'translate(-50%, -50%)',
          }}
          className="absolute w-4 h-4 rounded-full bg-rose-500 ring-4 ring-rose-400/50 shadow-[0_0_18px_#f43f5e] pointer-events-none transition-[left,top] duration-75"
        />
      ))}

      {/* Subtle viewer-only toggle when ink exists */}
      {!canAnnotate && screenStrokes.length > 0 && (
        <button
          type="button"
          onClick={() => setInkVisible((v) => !v)}
          title={inkVisible ? 'مخفی کردن خط‌کشی‌ها (فقط برای شما)' : 'نمایش خط‌کشی‌های معلم'}
          className="pointer-events-auto absolute bottom-2 right-2 px-2 py-1 rounded-xl bg-slate-950/75 hover:bg-slate-950 text-slate-200 border border-white/15 text-[10px] font-bold flex items-center gap-1 cursor-pointer backdrop-blur-sm"
        >
          {inkVisible ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
          <span>{inkVisible ? 'مخفی خط‌کشی' : 'نمایش خط‌کشی'}</span>
        </button>
      )}

      {/* Teacher / authorized presenter compact floating annotation control */}
      {canAnnotate && !open && (
        <div className="pointer-events-auto absolute bottom-2 right-2 flex items-center gap-1">
          {screenStrokes.length > 0 && canClear && (
            <button
              type="button"
              onClick={onClear}
              title="پاک کردن خط‌کشی‌های روی صفحه"
              className="p-2 rounded-xl bg-rose-600/80 hover:bg-rose-500 text-white border border-rose-400/40 shadow-lg cursor-pointer backdrop-blur-sm"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setOpen(true)}
            title="قلم، هایلایتر و نشانگر لیزری مستقیم روی اشتراک صفحه زنده"
            className="px-2.5 py-1.5 rounded-xl bg-slate-950/85 hover:bg-cyan-600 text-cyan-200 hover:text-white border border-cyan-400/45 text-[11px] font-extrabold flex items-center gap-1.5 shadow-xl cursor-pointer backdrop-blur-md transition"
          >
            <Pencil className="w-3.5 h-3.5" />
            <span>قلم روی صفحه</span>
          </button>
        </div>
      )}

      {canAnnotate && open && (
        <div
          dir="rtl"
          className="pointer-events-auto absolute bottom-2 left-1/2 -translate-x-1/2 max-w-[96%] overflow-x-auto flex items-center gap-1 p-1.5 rounded-2xl bg-slate-950/92 border border-cyan-400/45 shadow-2xl backdrop-blur-md text-[10.5px]"
        >
          {(
            [
              { id: 'pen', icon: Pencil, title: 'قلم' },
              { id: 'highlighter', icon: Highlighter, title: 'هایلایتر' },
              { id: 'arrow', icon: MoveUpLeft, title: 'فلش' },
              { id: 'rect', icon: Square, title: 'مستطیل' },
              { id: 'circle', icon: Circle, title: 'دایره' },
              { id: 'laser', icon: Sparkles, title: 'نشانگر لیزری' },
              { id: 'eraser', icon: Eraser, title: 'پاک‌کن' },
            ] as Array<{ id: ScreenTool; icon: typeof Pencil; title: string }>
          ).map((t) => {
            const Icon = t.icon;
            const active = tool === t.id;
            return (
              <button
                key={t.id}
                type="button"
                title={t.title}
                onClick={() => setTool(t.id)}
                className={`p-1.5 rounded-xl cursor-pointer transition shrink-0 ${
                  active
                    ? t.id === 'laser'
                      ? 'bg-rose-500 text-white shadow'
                      : 'bg-cyan-500 text-slate-950 font-black shadow'
                    : 'text-slate-200 hover:bg-white/10'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            );
          })}

          <span className="w-px h-5 bg-white/15 mx-0.5 shrink-0" />

          {/* Colors */}
          <div className="flex items-center gap-1 shrink-0">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                title={`رنگ ${c}`}
                onClick={() => {
                  setColor(c);
                  if (tool === 'eraser' || tool === 'laser') setTool('pen');
                }}
                style={{ backgroundColor: c }}
                className={`w-4 h-4 rounded-full cursor-pointer transition ${
                  color === c ? 'ring-2 ring-white scale-110' : 'opacity-80 hover:opacity-100'
                }`}
              />
            ))}
          </div>

          <span className="w-px h-5 bg-white/15 mx-0.5 shrink-0" />

          {/* Stroke widths */}
          <div className="hidden sm:flex items-center gap-0.5 shrink-0">
            {WIDTHS.map((wOpt) => (
              <button
                key={wOpt.id}
                type="button"
                title={`ضخامت ${wOpt.label}`}
                onClick={() => setWidth(wOpt.val)}
                className={`px-1.5 py-1 rounded-lg text-[9.5px] font-bold cursor-pointer ${
                  width === wOpt.val ? 'bg-white/20 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {wOpt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            title="برگشت یک مرحله"
            onClick={onUndo}
            className="p-1.5 rounded-xl text-slate-200 hover:bg-white/10 cursor-pointer shrink-0"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>

          {canClear && (
            <button
              type="button"
              title="پاک کردن تمام خط‌کشی‌های روی صفحه"
              onClick={onClear}
              className="p-1.5 rounded-xl text-rose-300 hover:bg-rose-500/20 cursor-pointer shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            title="بستن نوار قلم (خط‌کشی‌ها باقی می‌مانند)"
            onClick={() => setOpen(false)}
            className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-100 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
