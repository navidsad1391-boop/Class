import { useRef, useEffect, useState, useCallback } from 'react';
import {
  Pencil,
  Highlighter,
  Eraser,
  Minus,
  Square,
  Circle,
  MoveUpLeft,
  Type,
  Sparkles,
  Undo2,
  Trash2,
  Download,
  Plus,
  ChevronRight,
  ChevronLeft,
  Lock,
  Unlock,
} from 'lucide-react';
import type { WhiteboardStroke } from '../../types';
import { toFaDigits } from '../../utils/format';

type Tool = WhiteboardStroke['tool'] | 'laser';
type BgType = 'white' | 'dark' | 'grid' | 'dots' | 'lined';

interface Props {
  layer: 'simple' | 'magic';
  page: number;
  totalPages: number;
  bg: BgType;
  strokes: WhiteboardStroke[];
  canDraw: boolean;
  isModerator: boolean;
  boardAllowAll: boolean;
  authorName: string;
  remoteLasers: Record<string, { x: number; y: number; active: boolean }>;
  onStrokeComplete: (stroke: WhiteboardStroke) => void;
  onUndo: () => void;
  onClear: () => void;
  onConfigChange: (patch: { page?: number; totalPages?: number; bg?: BgType; boardAllowAll?: boolean }) => void;
  onLaserMove: (pos: { x: number; y: number; active: boolean }) => void;
  canvasRefExternal?: React.RefObject<HTMLCanvasElement | null>;
}

const COLORS = ['#06b6d4', '#ef4444', '#10b981', '#f59e0b', '#8b5cf6', '#1e293b', '#ffffff', '#ec4899'];

export function Whiteboard({
  layer,
  page,
  totalPages,
  bg,
  strokes,
  canDraw,
  isModerator,
  boardAllowAll,
  authorName,
  remoteLasers,
  onStrokeComplete,
  onUndo,
  onClear,
  onConfigChange,
  onLaserMove,
  canvasRefExternal,
}: Props) {
  const internalRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRef = canvasRefExternal || internalRef;

  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState(layer === 'magic' ? '#ef4444' : bg === 'dark' ? '#06b6d4' : '#0f172a');
  const [width, setWidth] = useState(3);
  const [drawing, setDrawing] = useState(false);
  const draftStrokeRef = useRef<WhiteboardStroke | null>(null);
  const [localLaser, setLocalLaser] = useState<{ x: number; y: number } | null>(null);
  const [textModal, setTextModal] = useState<{ x: number; y: number; val: string } | null>(null);

  const drawSingleStroke = useCallback((ctx: CanvasRenderingContext2D, s: WhiteboardStroke, w: number, h: number) => {
    if (!s.points.length) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (s.tool === 'eraser') {
      if (layer === 'magic') {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.strokeStyle = 'rgba(0,0,0,1)';
      } else {
        ctx.strokeStyle = bg === 'dark' ? '#0b1222' : '#ffffff';
      }
      ctx.lineWidth = s.width * 5;
    } else if (s.tool === 'highlighter') {
      ctx.globalAlpha = 0.32;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width * 4.5;
    } else {
      ctx.strokeStyle = s.color;
      ctx.fillStyle = s.color;
      ctx.lineWidth = s.width;
    }

    const pts = s.points.map((p) => ({ x: p.x * w, y: p.y * h }));

    if (s.tool === 'pen' || s.tool === 'highlighter' || s.tool === 'eraser') {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      if (pts.length === 1) {
        // Render single-tap dot (e.g., Persian dots / punctuation)
        ctx.lineTo(pts[0].x + 0.2, pts[0].y + 0.2);
      } else {
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.stroke();
    } else if (s.tool === 'line' && pts.length >= 2) {
      const last = pts[pts.length - 1];
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      ctx.lineTo(last.x, last.y);
      ctx.stroke();
    } else if (s.tool === 'arrow' && pts.length >= 2) {
      const a = pts[0];
      const b = pts[pts.length - 1];
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      const head = 14 + s.width * 1.5;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x - head * Math.cos(angle - Math.PI / 6), b.y - head * Math.sin(angle - Math.PI / 6));
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x - head * Math.cos(angle + Math.PI / 6), b.y - head * Math.sin(angle + Math.PI / 6));
      ctx.stroke();
    } else if (s.tool === 'rect' && pts.length >= 2) {
      const a = pts[0];
      const b = pts[pts.length - 1];
      ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
    } else if (s.tool === 'circle' && pts.length >= 2) {
      const a = pts[0];
      const b = pts[pts.length - 1];
      const rx = Math.abs(b.x - a.x) / 2;
      const ry = Math.abs(b.y - a.y) / 2;
      ctx.beginPath();
      ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (s.tool === 'text' && s.text) {
      ctx.font = `700 ${Math.max(16, s.width * 6)}px Vazirmatn, Tahoma, sans-serif`;
      ctx.direction = 'rtl';
      ctx.textAlign = 'right';
      ctx.fillText(s.text, pts[0].x, pts[0].y);
    }
    ctx.restore();
  }, [bg, layer]);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    if (layer === 'simple') {
      ctx.fillStyle = bg === 'dark' ? '#0b1222' : '#ffffff';
      ctx.fillRect(0, 0, w, h);

      if (bg === 'grid') {
        ctx.strokeStyle = 'rgba(148,163,184,0.28)';
        ctx.lineWidth = 1;
        for (let x = 0; x < w; x += 32) {
          ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
        }
        for (let y = 0; y < h; y += 32) {
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
        }
      } else if (bg === 'dots') {
        ctx.fillStyle = 'rgba(100,116,139,0.45)';
        for (let x = 20; x < w; x += 28) {
          for (let y = 20; y < h; y += 28) {
            ctx.beginPath(); ctx.arc(x, y, 1.5, 0, Math.PI * 2); ctx.fill();
          }
        }
      } else if (bg === 'lined') {
        ctx.strokeStyle = 'rgba(59,130,246,0.2)';
        ctx.lineWidth = 1;
        for (let y = 40; y < h; y += 36) {
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
        }
      }
    }

    const pageStrokes = strokes.filter((s) => s.layer === layer && s.page === page);
    for (const s of pageStrokes) drawSingleStroke(ctx, s, w, h);
    if (draftStrokeRef.current) drawSingleStroke(ctx, draftStrokeRef.current, w, h);
  }, [bg, canvasRef, drawSingleStroke, layer, page, strokes]);

  useEffect(() => {
    redraw();
  }, [redraw]);

  const getNormPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handleDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canDraw) return;
    const pt = getNormPoint(e);
    if (tool === 'laser') {
      setLocalLaser(pt);
      onLaserMove({ ...pt, active: true });
      return;
    }
    if (tool === 'text') {
      setTextModal({ x: pt.x, y: pt.y, val: '' });
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrawing(true);
    draftStrokeRef.current = {
      id: `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      page,
      layer,
      tool,
      color,
      width,
      points: [pt],
      author: authorName,
    };
    redraw();
  };

  const handleMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canDraw) return;
    const pt = getNormPoint(e);
    if (tool === 'laser') {
      setLocalLaser(pt);
      onLaserMove({ ...pt, active: true });
      return;
    }
    if (!drawing || !draftStrokeRef.current) return;
    if (['pen', 'highlighter', 'eraser'].includes(tool)) {
      draftStrokeRef.current.points.push(pt);
    } else {
      draftStrokeRef.current.points = [draftStrokeRef.current.points[0], pt];
    }
    redraw();
  };

  const handleUp = () => {
    if (tool === 'laser') {
      setLocalLaser(null);
      onLaserMove({ x: 0, y: 0, active: false });
      return;
    }
    if (!drawing || !draftStrokeRef.current) return;
    const finished = draftStrokeRef.current;
    draftStrokeRef.current = null;
    setDrawing(false);
    if (finished.points.length >= 1) {
      if (finished.points.length === 1) {
        finished.points.push({ x: finished.points[0].x + 0.001, y: finished.points[0].y + 0.001 });
      }
      onStrokeComplete(finished);
    }
    redraw();
  };

  const commitText = () => {
    if (!textModal || !textModal.val.trim()) {
      setTextModal(null);
      return;
    }
    onStrokeComplete({
      id: `st-${Date.now()}`,
      page,
      layer,
      tool: 'text',
      color,
      width,
      points: [{ x: textModal.x, y: textModal.y }],
      text: textModal.val.trim(),
      author: authorName,
    });
    setTextModal(null);
  };

  const exportPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `whiteboard-${layer}-p${page}.png`;
    a.click();
  };

  const tools: Array<{ id: Tool; icon: typeof Pencil; label: string }> = [
    { id: 'pen', icon: Pencil, label: 'قلم' },
    { id: 'highlighter', icon: Highlighter, label: 'هایلایتر' },
    { id: 'line', icon: Minus, label: 'خط' },
    { id: 'arrow', icon: MoveUpLeft, label: 'فلش' },
    { id: 'rect', icon: Square, label: 'مستطیل' },
    { id: 'circle', icon: Circle, label: 'دایره' },
    { id: 'text', icon: Type, label: 'متن' },
    { id: 'laser', icon: Sparkles, label: 'نشانگر لیزری' },
    { id: 'eraser', icon: Eraser, label: 'پاک‌کن' },
  ];

  return (
    <div className={`relative w-full h-full flex flex-col ${layer === 'magic' ? 'pointer-events-auto' : ''}`}>
      {/* Canvas Area */}
      <div className="relative flex-1 min-h-0 overflow-hidden rounded-xl">
        <canvas
          ref={canvasRef}
          width={1280}
          height={720}
          onPointerDown={handleDown}
          onPointerMove={handleMove}
          onPointerUp={handleUp}
          onPointerLeave={handleUp}
          className={`w-full h-full touch-none block ${canDraw ? 'cursor-crosshair' : 'cursor-default'} ${
            layer === 'magic' ? 'bg-transparent' : 'bg-white'
          }`}
        />

        {/* Local & Remote Laser pointers */}
        {localLaser && (
          <div
            style={{ left: `${localLaser.x * 100}%`, top: `${localLaser.y * 100}%` }}
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-rose-500 shadow-[0_0_16px_6px_rgba(244,63,94,0.85)]"
          />
        )}
        {Object.entries(remoteLasers).map(
          ([sid, pos]) =>
            pos.active && (
              <div
                key={sid}
                style={{ left: `${pos.x * 100}%`, top: `${pos.y * 100}%` }}
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-rose-500 shadow-[0_0_16px_6px_rgba(244,63,94,0.85)] transition-all duration-75"
              />
            )
        )}

        {/* Inline text input */}
        {textModal && (
          <div
            style={{ left: `${Math.min(75, Math.max(15, textModal.x * 100))}%`, top: `${Math.min(80, Math.max(15, textModal.y * 100))}%` }}
            className="absolute -translate-x-1/2 -translate-y-1/2 bg-slate-900 border border-cyan-500 rounded-xl p-2 shadow-2xl flex items-center gap-1.5 z-30"
          >
            <input
              autoFocus
              value={textModal.val}
              onChange={(e) => setTextModal({ ...textModal, val: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitText();
                if (e.key === 'Escape') setTextModal(null);
              }}
              placeholder="متن خود را بنویسید..."
              className="text-xs px-2.5 py-1.5 rounded-lg bg-white/10 text-white outline-none w-44"
            />
            <button onClick={commitText} className="px-2.5 py-1.5 rounded-lg bg-cyan-500 text-white text-xs font-bold cursor-pointer">
              ثبت
            </button>
          </div>
        )}
      </div>

      {/* Floating Compact Toolbar */}
      {canDraw && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-slate-900/95 border border-white/15 text-slate-200 text-xs shadow-xl backdrop-blur-md">
          <div className="flex items-center gap-1 flex-wrap">
            {tools.map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  title={t.label}
                  onClick={() => setTool(t.id)}
                  className={`p-1.5 rounded-lg transition cursor-pointer ${
                    tool === t.id ? 'bg-cyan-500 text-white shadow' : 'hover:bg-white/10 text-slate-300'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </button>
              );
            })}
            <span className="w-px h-5 bg-white/15 mx-1" />
            <div className="flex items-center gap-1">
              {COLORS.map((c) => (
                <button
                  key={c}
                  onClick={() => setColor(c)}
                  style={{ backgroundColor: c }}
                  className={`w-4 h-4 rounded-full border transition cursor-pointer ${
                    color === c ? 'scale-125 border-cyan-300 ring-2 ring-cyan-400/50' : 'border-white/30'
                  }`}
                />
              ))}
            </div>
            <input
              type="range"
              min={1}
              max={10}
              value={width}
              onChange={(e) => setWidth(Number(e.target.value))}
              title="ضخامت قلم"
              className="w-16 accent-cyan-400 mr-1"
            />
          </div>

          <div className="flex items-center gap-1.5">
            {layer === 'simple' && (
              <>
                <select
                  value={bg}
                  onChange={(e) => onConfigChange({ bg: e.target.value as BgType })}
                  className="text-[11px] px-2 py-1 rounded-lg bg-slate-800 border border-white/10 outline-none"
                >
                  <option value="white">سفید</option>
                  <option value="dark">تیره</option>
                  <option value="grid">شطرنجی</option>
                  <option value="dots">نقطه‌ای</option>
                  <option value="lined">خط‌دار</option>
                </select>
                <div className="flex items-center gap-1 bg-slate-800 rounded-lg px-1.5 py-0.5 border border-white/10 text-[11px]">
                  <button
                    onClick={() => onConfigChange({ page: Math.max(1, page - 1) })}
                    disabled={page <= 1}
                    className="p-0.5 disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                  <span>{toFaDigits(page)}/{toFaDigits(totalPages)}</span>
                  <button
                    onClick={() => onConfigChange({ page: Math.min(totalPages, page + 1) })}
                    disabled={page >= totalPages}
                    className="p-0.5 disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    title="صفحه جدید"
                    onClick={() => onConfigChange({ totalPages: totalPages + 1, page: totalPages + 1 })}
                    className="p-0.5 text-cyan-400 hover:bg-white/10 rounded cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </>
            )}

            <button title="واگرد (Undo)" onClick={onUndo} className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer">
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button title="پاک کردن صفحه" onClick={onClear} className="p-1.5 rounded-lg hover:bg-rose-500/20 text-rose-300 cursor-pointer">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
            <button title="ذخیره تصویر PNG" onClick={exportPng} className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer">
              <Download className="w-3.5 h-3.5" />
            </button>
            {isModerator && (
              <button
                onClick={() => onConfigChange({ boardAllowAll: !boardAllowAll })}
                title={boardAllowAll ? 'قفل تخته برای کاربران' : 'اجازه نوشتن به همه'}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                  boardAllowAll ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : 'bg-white/5 text-slate-400'
                }`}
              >
                {boardAllowAll ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                <span className="hidden sm:inline">{boardAllowAll ? 'آزاد' : 'قفل'}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
