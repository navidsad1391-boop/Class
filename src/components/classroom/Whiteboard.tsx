import { useRef, useEffect, useState, useCallback, useMemo, type ReactNode } from 'react';
import {
  Pencil,
  Highlighter,
  Eraser,
  Minus,
  Square,
  Circle,
  Triangle,
  Diamond,
  Star,
  MoveUpLeft,
  Type,
  StickyNote,
  ImagePlus,
  Sparkles,
  Undo2,
  Redo2,
  Trash2,
  Download,
  FileDown,
  Plus,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Lock,
  Unlock,
  Maximize2,
  Minimize2,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Axis3d,
  PaintBucket,
  MoreHorizontal,
  Keyboard,
  X,
  Check,
} from 'lucide-react';
import type { WhiteboardBg, WhiteboardStroke, WhiteboardTool } from '../../types';
import { toFaDigits } from '../../utils/format';
import {
  buildMultiPagePdfFromJpegs,
  dataUrlToBytes,
  triggerBlobDownload,
  type PdfJpegPage,
} from '../../utils/eduExport';

type ActiveTool = WhiteboardTool | 'laser';
type EraserMode = 'object' | 'pixel';

interface Props {
  layer: 'simple' | 'magic';
  page: number;
  totalPages: number;
  bg: WhiteboardBg;
  strokes: WhiteboardStroke[];
  canDraw: boolean;
  isModerator: boolean;
  canPresent?: boolean;
  boardAllowAll: boolean;
  authorName: string;
  selfSocketId?: string;
  remoteLasers: Record<string, { x: number; y: number; active: boolean }>;
  /** Real-time in-progress strokes drawn by remote users so guests see lines LIVE mid-stroke! */
  remoteDrafts?: Record<string, WhiteboardStroke>;
  onStrokeDraft?: (stroke: WhiteboardStroke | null) => void;
  onStrokeComplete: (stroke: WhiteboardStroke) => void;
  onDeleteStroke?: (id: string) => void;
  onUndo: () => void;
  onClear: () => void;
  onConfigChange: (patch: { page?: number; totalPages?: number; bg?: WhiteboardBg; boardAllowAll?: boolean }) => void;
  onLaserMove: (pos: { x: number; y: number; active: boolean }) => void;
  canvasRefExternal?: React.RefObject<HTMLCanvasElement | null>;
  /** Optional floating voice+camera overlay displayed inside Fullscreen Whiteboard mode */
  floatingOverlay?: ReactNode;
}

const CANVAS_W = 1920;
const CANVAS_H = 1080;

const COLORS = [
  '#0f172a',
  '#ffffff',
  '#ef4444',
  '#f97316',
  '#f59e0b',
  '#10b981',
  '#06b6d4',
  '#3b82f6',
  '#6366f1',
  '#8b5cf6',
  '#ec4899',
  '#64748b',
];

const STICKY_COLORS = [
  { id: '#fef08a', label: 'زرد' },
  { id: '#bae6fd', label: 'آبی' },
  { id: '#fbcfe8', label: 'صورتی' },
  { id: '#bbf7d0', label: 'سبز' },
];

const BG_OPTIONS: Array<{ id: WhiteboardBg; label: string; dark?: boolean; swatch: string }> = [
  { id: 'white', label: 'سفید ساده', swatch: '#ffffff' },
  { id: 'grid', label: 'شطرنجی', swatch: '#f1f5f9' },
  { id: 'dots', label: 'نقطه‌چین', swatch: '#f8fafc' },
  { id: 'lined', label: 'دفتر خط‌دار', swatch: '#eff6ff' },
  { id: 'coord', label: 'محور مختصات ریاضی', swatch: '#ecfeff' },
  { id: 'music', label: 'خطوط خوشنویسی', swatch: '#fffbeb' },
  { id: 'chalk', label: 'تخته‌سبز کلاسی', dark: true, swatch: '#123524' },
  { id: 'dark', label: 'تخته تیره (شب)', dark: true, swatch: '#0b1222' },
];

const SHAPE_TOOLS: Array<{ id: WhiteboardTool; icon: typeof Minus; label: string; shortcut: string }> = [
  { id: 'line', icon: Minus, label: 'خط صاف', shortcut: 'L' },
  { id: 'arrow', icon: MoveUpLeft, label: 'فلش', shortcut: 'A' },
  { id: 'rect', icon: Square, label: 'مستطیل', shortcut: 'R' },
  { id: 'circle', icon: Circle, label: 'دایره / بیضی', shortcut: 'C' },
  { id: 'triangle', icon: Triangle, label: 'مثلث', shortcut: 'G' },
  { id: 'diamond', icon: Diamond, label: 'لوزی', shortcut: 'D' },
  { id: 'star', icon: Star, label: 'ستاره', shortcut: 'V' },
  { id: 'axes', icon: Axis3d, label: 'محور X/Y', shortcut: 'X' },
];

const FILLABLE_TOOLS = new Set<string>(['rect', 'circle', 'triangle', 'diamond', 'star']);
const DASHABLE_TOOLS = new Set<string>(['line', 'arrow', 'rect', 'circle', 'triangle', 'diamond', 'star', 'pen']);
const ZOOM_STEPS = [0.75, 1, 1.25, 1.5, 2];

function isDarkBg(bg: WhiteboardBg): boolean {
  return bg === 'dark' || bg === 'chalk';
}

/** Distance from point (px,py) to line segment (ax,ay)-(bx,by) in canvas pixels */
function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 0.0001) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function hitTestStroke(s: WhiteboardStroke, nx: number, ny: number, w: number, h: number): boolean {
  if (!s.points.length || s.tool === 'eraser') return false;
  const px = nx * w;
  const py = ny * h;
  const pad = Math.max(18, s.width * 3.5);
  const pts = s.points.map((p) => ({ x: p.x * w, y: p.y * h }));

  if (s.tool === 'pen' || s.tool === 'highlighter') {
    if (pts.length === 1) return Math.hypot(px - pts[0].x, py - pts[0].y) <= pad;
    const extra = s.tool === 'highlighter' ? s.width * 5 : pad;
    for (let i = 1; i < pts.length; i++) {
      if (distToSegment(px, py, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y) <= extra) return true;
    }
    return false;
  }

  if (s.tool === 'line' || s.tool === 'arrow') {
    if (pts.length < 2) return false;
    return distToSegment(px, py, pts[0].x, pts[0].y, pts[pts.length - 1].x, pts[pts.length - 1].y) <= pad;
  }

  if (s.tool === 'text' && s.text) {
    const fs = Math.max(24, s.width * 8);
    const lines = s.text.split('\n');
    const maxLen = Math.max(...lines.map((l) => l.length), 2);
    const bw = Math.max(80, maxLen * fs * 0.62);
    const bh = lines.length * fs * 1.35;
    return px >= pts[0].x - bw - 14 && px <= pts[0].x + 20 && py >= pts[0].y - fs && py <= pts[0].y + bh;
  }

  if (s.tool === 'sticky') {
    const sw = 280;
    const sh = 175;
    return px >= pts[0].x - sw / 2 && px <= pts[0].x + sw / 2 && py >= pts[0].y - sh / 2 && py <= pts[0].y + sh / 2;
  }

  if (pts.length >= 2) {
    const a = pts[0];
    const b = pts[pts.length - 1];
    const minX = Math.min(a.x, b.x) - pad;
    const maxX = Math.max(a.x, b.x) + pad;
    const minY = Math.min(a.y, b.y) - pad;
    const maxY = Math.max(a.y, b.y) + pad;
    if (px < minX || px > maxX || py < minY || py > maxY) return false;
    if (s.filled || s.tool === 'image' || s.tool === 'axes') return true;
    // Also allow clicking inside small shapes or near border of large hollow shapes
    const innerPad = Math.max(22, pad * 1.3);
    const bw = Math.max(a.x, b.x) - Math.min(a.x, b.x);
    const bh = Math.max(a.y, b.y) - Math.min(a.y, b.y);
    if (bw < 60 || bh < 60) return true;
    const insideX = px > Math.min(a.x, b.x) + innerPad && px < Math.max(a.x, b.x) - innerPad;
    const insideY = py > Math.min(a.y, b.y) + innerPad && py < Math.max(a.y, b.y) - innerPad;
    return !(insideX && insideY);
  }
  return false;
}

/** Compress uploaded image into crisp lightweight JPEG data URL for fast live sync across all devices */
async function compressImageForBoard(file: File): Promise<{ dataUrl: string; aspect: number } | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 680;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const cw = Math.max(60, Math.round(img.width * scale));
        const ch = Math.max(60, Math.round(img.height * scale));
        const c = document.createElement('canvas');
        c.width = cw;
        c.height = ch;
        const ctx = c.getContext('2d');
        if (!ctx) return resolve(null);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, cw, ch);
        ctx.drawImage(img, 0, 0, cw, ch);
        let q = 0.72;
        let out = c.toDataURL('image/jpeg', q);
        while (out.length > 55_000 && q > 0.25) {
          q -= 0.12;
          out = c.toDataURL('image/jpeg', q);
        }
        resolve({ dataUrl: out, aspect: cw / ch });
      };
      img.onerror = () => resolve(null);
      img.src = String(reader.result || '');
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

function drawBackground(ctx: CanvasRenderingContext2D, bg: WhiteboardBg, w: number, h: number) {
  if (bg === 'dark') {
    ctx.fillStyle = '#0b1222';
    ctx.fillRect(0, 0, w, h);
    // Subtle deep-grid blueprint dots
    ctx.fillStyle = 'rgba(148,163,184,0.12)';
    for (let x = 40; x < w; x += 48) {
      for (let y = 40; y < h; y += 48) {
        ctx.fillRect(x, y, 2, 2);
      }
    }
    return;
  }

  if (bg === 'chalk') {
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.45, 80, w * 0.5, h * 0.5, w * 0.7);
    grad.addColorStop(0, '#18442f');
    grad.addColorStop(1, '#0e291c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    // Subtle wooden border edge
    ctx.strokeStyle = 'rgba(180, 130, 70, 0.35)';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, w - 10, h - 10);
    return;
  }

  ctx.fillStyle = bg === 'music' ? '#fffdf5' : '#ffffff';
  ctx.fillRect(0, 0, w, h);

  if (bg === 'grid') {
    const step = 40;
    ctx.strokeStyle = 'rgba(148,163,184,0.22)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= w; x += step) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let y = 0; y <= h; y += step) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    // Major lines every 5 squares
    ctx.strokeStyle = 'rgba(100,116,139,0.25)';
    ctx.lineWidth = 1.5;
    for (let x = 0; x <= w; x += step * 5) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let y = 0; y <= h; y += step * 5) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
  } else if (bg === 'dots') {
    ctx.fillStyle = 'rgba(100,116,139,0.42)';
    for (let x = 32; x < w; x += 38) {
      for (let y = 32; y < h; y += 38) {
        ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI * 2); ctx.fill();
      }
    }
  } else if (bg === 'lined') {
    ctx.strokeStyle = 'rgba(59,130,246,0.22)';
    ctx.lineWidth = 1.5;
    for (let y = 72; y < h; y += 52) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    // Persian notebook right red margin line
    ctx.strokeStyle = 'rgba(239,68,68,0.32)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(w - 140, 0); ctx.lineTo(w - 140, h); ctx.stroke();
  } else if (bg === 'coord') {
    const cx = w / 2;
    const cy = h / 2;
    const unit = 56;
    ctx.strokeStyle = 'rgba(14,165,233,0.16)';
    ctx.lineWidth = 1;
    for (let x = cx % unit; x < w; x += unit) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let y = cy % unit; y < h; y += unit) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    // Axes X & Y with arrows
    ctx.strokeStyle = '#0f172a';
    ctx.fillStyle = '#0f172a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(40, cy); ctx.lineTo(w - 40, cy);
    ctx.moveTo(cx, h - 30); ctx.lineTo(cx, 30);
    ctx.stroke();
    // Arrowheads
    ctx.beginPath();
    ctx.moveTo(w - 40, cy); ctx.lineTo(w - 58, cy - 9); ctx.lineTo(w - 58, cy + 9); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(40, cy); ctx.lineTo(58, cy - 9); ctx.lineTo(58, cy + 9); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx, 30); ctx.lineTo(cx - 9, 48); ctx.lineTo(cx + 9, 48); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx, h - 30); ctx.lineTo(cx - 9, h - 48); ctx.lineTo(cx + 9, h - 48); ctx.closePath(); ctx.fill();
    // Tick numbers
    ctx.font = '700 18px Vazirmatn, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#334155';
    for (let i = -15; i <= 15; i++) {
      if (i === 0) continue;
      const x = cx + i * unit;
      if (x < 70 || x > w - 70) continue;
      ctx.beginPath(); ctx.moveTo(x, cy - 6); ctx.lineTo(x, cy + 6); ctx.stroke();
      ctx.fillText(String(i), x, cy + 10);
    }
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let j = -8; j <= 8; j++) {
      if (j === 0) continue;
      const y = cy - j * unit;
      if (y < 60 || y > h - 60) continue;
      ctx.beginPath(); ctx.moveTo(cx - 6, y); ctx.lineTo(cx + 6, y); ctx.stroke();
      ctx.fillText(String(j), cx - 12, y);
    }
    ctx.font = '900 22px sans-serif';
    ctx.fillStyle = '#0284c7';
    ctx.textAlign = 'left';
    ctx.fillText('x', w - 58, cy - 26);
    ctx.fillText('y', cx + 16, 40);
  } else if (bg === 'music') {
    // 5-line stave / calligraphy guide bands
    for (let band = 95; band < h - 90; band += 210) {
      for (let l = 0; l < 5; l++) {
        const y = band + l * 26;
        ctx.strokeStyle = l === 2 ? 'rgba(217,119,6,0.42)' : 'rgba(180,83,9,0.22)';
        ctx.lineWidth = l === 2 ? 2 : 1.25;
        ctx.beginPath(); ctx.moveTo(60, y); ctx.lineTo(w - 60, y); ctx.stroke();
      }
    }
  }
}

export function Whiteboard({
  layer,
  page,
  totalPages,
  bg,
  strokes,
  canDraw,
  isModerator,
  canPresent = isModerator,
  boardAllowAll,
  authorName,
  selfSocketId,
  remoteLasers,
  remoteDrafts,
  onStrokeDraft,
  onStrokeComplete,
  onDeleteStroke,
  onUndo,
  onClear,
  onConfigChange,
  onLaserMove,
  canvasRefExternal,
  floatingOverlay,
}: Props) {
  const internalRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRef = canvasRefExternal || internalRef;
  // Separate offscreen ink layer so pixel eraser NEVER erases grid/dots/chalkboard/coord lines!
  const inkCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [tool, setTool] = useState<ActiveTool>('pen');
  const [lastShape, setLastShape] = useState<WhiteboardTool>('rect');
  const [shapesMenuOpen, setShapesMenuOpen] = useState(false);
  const [bgMenuOpen, setBgMenuOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [eraserMode, setEraserMode] = useState<EraserMode>('object');
  const [hoveredStrokeId, setHoveredStrokeId] = useState<string | null>(null);
  const [color, setColor] = useState(layer === 'magic' ? '#ef4444' : isDarkBg(bg) ? '#ffffff' : '#0f172a');
  const [width, setWidth] = useState(4);
  const [filled, setFilled] = useState(false);
  const [dashed, setDashed] = useState(false);
  const [stickyBg, setStickyBg] = useState(STICKY_COLORS[0].id);
  const [zoomIdx, setZoomIdx] = useState(1); // 100%
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [redoStack, setRedoStack] = useState<WhiteboardStroke[]>([]);
  const [activeAuthorBadge, setActiveAuthorBadge] = useState<string | null>(null);

  const [drawing, setDrawing] = useState(false);
  const erasingDragRef = useRef(false);
  const deletedInDragRef = useRef<Set<string>>(new Set());
  const draftStrokeRef = useRef<WhiteboardStroke | null>(null);
  const lastDraftEmitRef = useRef(0);
  const shiftPressedRef = useRef(false);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [fitSize, setFitSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [laserTrail, setLaserTrail] = useState<Array<{ x: number; y: number; ts: number }>>([]);
  const lastLaserEmitRef = useRef(0);
  const [textModal, setTextModal] = useState<{ x: number; y: number; val: string; mode: 'text' | 'sticky' } | null>(null);

  // Measure the available viewport with ResizeObserver so teacher (with toolbar) & guest (no toolbar / portrait phone / desktop)
  // ALWAYS share the EXACT same pixel-perfect 16:9 aspect ratio with ZERO vertical stretching or RTL scroll shift!
  useEffect(() => {
    if (layer !== 'simple') return;
    const el = viewportRef.current;
    if (!el) return;
    const compute = () => {
      const vw = Math.max(0, el.clientWidth - 4);
      const vh = Math.max(0, el.clientHeight - 4);
      if (vw <= 0 || vh <= 0) return;
      const ratio = CANVAS_W / CANVAS_H;
      let w = vw;
      let h = w / ratio;
      if (h > vh) {
        h = vh;
        w = h * ratio;
      }
      const nextW = Math.max(120, Math.floor(w));
      const nextH = Math.max(68, Math.floor(h));
      setFitSize((prev) => (prev.w === nextW && prev.h === nextH ? prev : { w: nextW, h: nextH }));
    };
    compute();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(compute);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', compute);
    return () => window.removeEventListener('resize', compute);
  }, [layer, isFullscreen, canDraw]);

  const prevBgDarkRef = useRef(isDarkBg(bg));
  const prevStrokesCountRef = useRef(strokes.length);

  // Auto-flip black <-> white ink when toggling between light & dark/chalkboard backgrounds!
  useEffect(() => {
    if (layer !== 'simple') return;
    const nowDark = isDarkBg(bg);
    if (nowDark !== prevBgDarkRef.current) {
      prevBgDarkRef.current = nowDark;
      setColor((prev) => {
        if (nowDark && (prev === '#0f172a' || prev === '#1e293b' || prev === '#000000')) return '#ffffff';
        if (!nowDark && prev === '#ffffff') return '#0f172a';
        return prev;
      });
    }
  }, [bg, layer]);

  // Show compact live badge when another user draws on the board
  useEffect(() => {
    if (strokes.length > prevStrokesCountRef.current) {
      const latest = strokes[strokes.length - 1];
      if (latest && latest.layer === layer && latest.page === page && latest.author && latest.author !== authorName) {
        setActiveAuthorBadge(latest.author);
        const t = window.setTimeout(() => setActiveAuthorBadge(null), 2200);
        prevStrokesCountRef.current = strokes.length;
        return () => window.clearTimeout(t);
      }
    }
    prevStrokesCountRef.current = strokes.length;
  }, [strokes, layer, page, authorName]);

  // Fade local laser pointer trail smoothly
  useEffect(() => {
    if (laserTrail.length === 0) return;
    const t = window.setInterval(() => {
      const cutoff = Date.now() - 420;
      setLaserTrail((prev) => prev.filter((p) => p.ts >= cutoff));
    }, 60);
    return () => window.clearInterval(t);
  }, [laserTrail.length > 0]);

  // Auto-reset 2-step clear confirmation
  useEffect(() => {
    if (!confirmClear) return;
    const t = window.setTimeout(() => setConfirmClear(false), 3500);
    return () => window.clearTimeout(t);
  }, [confirmClear]);

  const pageStrokes = useMemo(
    () => strokes.filter((s) => s.layer === layer && s.page === page),
    [strokes, layer, page]
  );

  const canModifyStroke = useCallback(
    (s: WhiteboardStroke) => {
      if (isModerator || canPresent) return true;
      return s.authorSocketId && selfSocketId ? s.authorSocketId === selfSocketId : s.author === authorName;
    },
    [isModerator, canPresent, selfSocketId, authorName]
  );

  const drawSingleStroke = useCallback(
    (ctx: CanvasRenderingContext2D, s: WhiteboardStroke, w: number, h: number, highlight = false) => {
      if (!s.points.length) return;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Scale pen width visually relative to 1920px internal canvas
      const baseW = Math.max(1.5, s.width * 1.45);

      if (s.tool === 'eraser') {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.strokeStyle = 'rgba(0,0,0,1)';
        ctx.lineWidth = baseW * 6.5;
      } else if (s.tool === 'highlighter') {
        ctx.globalAlpha = s.opacity ?? 0.34;
        ctx.strokeStyle = s.color;
        ctx.lineWidth = baseW * 5.2;
      } else {
        ctx.globalAlpha = s.opacity ?? 1;
        ctx.strokeStyle = highlight ? '#f43f5e' : s.color;
        ctx.fillStyle = s.color;
        ctx.lineWidth = highlight ? baseW + 4 : baseW;
        if (s.dashed) ctx.setLineDash([baseW * 3.2, baseW * 2.4]);
      }

      if (highlight && s.tool !== 'eraser') {
        ctx.shadowColor = 'rgba(244,63,94,0.75)';
        ctx.shadowBlur = 14;
      }

      const pts = s.points.map((p) => ({ x: p.x * w, y: p.y * h }));

      if (s.tool === 'pen' || s.tool === 'highlighter' || s.tool === 'eraser') {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        if (pts.length === 1) {
          ctx.lineTo(pts[0].x + 0.3, pts[0].y + 0.3);
        } else if (pts.length === 2) {
          ctx.lineTo(pts[1].x, pts[1].y);
        } else {
          // Silky-smooth quadratic Bézier midpoint interpolation!
          for (let i = 1; i < pts.length - 1; i++) {
            const mx = (pts[i].x + pts[i + 1].x) / 2;
            const my = (pts[i].y + pts[i + 1].y) / 2;
            ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
          }
          const last = pts[pts.length - 1];
          ctx.lineTo(last.x, last.y);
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
        const head = 18 + baseW * 2.2;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.x - head * Math.cos(angle - Math.PI / 6), b.y - head * Math.sin(angle - Math.PI / 6));
        ctx.lineTo(b.x - head * Math.cos(angle + Math.PI / 6), b.y - head * Math.sin(angle + Math.PI / 6));
        ctx.closePath();
        ctx.fillStyle = highlight ? '#f43f5e' : s.color;
        ctx.fill();
      } else if (s.tool === 'rect' && pts.length >= 2) {
        const a = pts[0];
        const b = pts[pts.length - 1];
        const rx = Math.min(a.x, b.x);
        const ry = Math.min(a.y, b.y);
        const rw = Math.abs(b.x - a.x);
        const rh = Math.abs(b.y - a.y);
        if (s.filled) {
          ctx.save();
          ctx.globalAlpha = 0.24;
          ctx.fillRect(rx, ry, rw, rh);
          ctx.restore();
        }
        ctx.strokeRect(rx, ry, rw, rh);
      } else if (s.tool === 'circle' && pts.length >= 2) {
        const a = pts[0];
        const b = pts[pts.length - 1];
        const rx = Math.abs(b.x - a.x) / 2;
        const ry = Math.abs(b.y - a.y) / 2;
        ctx.beginPath();
        ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, rx, ry, 0, 0, Math.PI * 2);
        if (s.filled) {
          ctx.save();
          ctx.globalAlpha = 0.24;
          ctx.fill();
          ctx.restore();
        }
        ctx.stroke();
      } else if (s.tool === 'triangle' && pts.length >= 2) {
        const a = pts[0];
        const b = pts[pts.length - 1];
        ctx.beginPath();
        ctx.moveTo((a.x + b.x) / 2, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(a.x, b.y);
        ctx.closePath();
        if (s.filled) {
          ctx.save();
          ctx.globalAlpha = 0.24;
          ctx.fill();
          ctx.restore();
        }
        ctx.stroke();
      } else if (s.tool === 'diamond' && pts.length >= 2) {
        const a = pts[0];
        const b = pts[pts.length - 1];
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        ctx.beginPath();
        ctx.moveTo(mx, a.y);
        ctx.lineTo(b.x, my);
        ctx.lineTo(mx, b.y);
        ctx.lineTo(a.x, my);
        ctx.closePath();
        if (s.filled) {
          ctx.save();
          ctx.globalAlpha = 0.24;
          ctx.fill();
          ctx.restore();
        }
        ctx.stroke();
      } else if (s.tool === 'star' && pts.length >= 2) {
        const a = pts[0];
        const b = pts[pts.length - 1];
        const cx = (a.x + b.x) / 2;
        const cy = (a.y + b.y) / 2;
        const rx = Math.abs(b.x - a.x) / 2;
        const ry = Math.abs(b.y - a.y) / 2;
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          const ang = -Math.PI / 2 + (i * Math.PI) / 5;
          const factor = i % 2 === 0 ? 1 : 0.44;
          const px = cx + Math.cos(ang) * rx * factor;
          const py = cy + Math.sin(ang) * ry * factor;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        if (s.filled) {
          ctx.save();
          ctx.globalAlpha = 0.28;
          ctx.fill();
          ctx.restore();
        }
        ctx.stroke();
      } else if (s.tool === 'axes' && pts.length >= 2) {
        const a = pts[0];
        const b = pts[pts.length - 1];
        const minX = Math.min(a.x, b.x);
        const maxX = Math.max(a.x, b.x);
        const minY = Math.min(a.y, b.y);
        const maxY = Math.max(a.y, b.y);
        const cx = (minX + maxX) / 2;
        const cy = (minY + maxY) / 2;
        const head = 14;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(minX, cy); ctx.lineTo(maxX, cy);
        ctx.moveTo(cx, maxY); ctx.lineTo(cx, minY);
        ctx.stroke();
        // Tick marks
        const step = Math.max(24, Math.min(48, Math.round((maxX - minX) / 10)));
        for (let x = cx + step; x < maxX - 16; x += step) {
          ctx.beginPath(); ctx.moveTo(x, cy - 5); ctx.lineTo(x, cy + 5); ctx.stroke();
        }
        for (let x = cx - step; x > minX + 16; x -= step) {
          ctx.beginPath(); ctx.moveTo(x, cy - 5); ctx.lineTo(x, cy + 5); ctx.stroke();
        }
        for (let y = cy + step; y < maxY - 16; y += step) {
          ctx.beginPath(); ctx.moveTo(cx - 5, y); ctx.lineTo(cx + 5, y); ctx.stroke();
        }
        for (let y = cy - step; y > minY + 16; y -= step) {
          ctx.beginPath(); ctx.moveTo(cx - 5, y); ctx.lineTo(cx + 5, y); ctx.stroke();
        }
        // Arrowheads + x/y labels
        ctx.beginPath();
        ctx.moveTo(maxX, cy); ctx.lineTo(maxX - head, cy - 7); ctx.lineTo(maxX - head, cy + 7); ctx.closePath(); ctx.fill();
        ctx.beginPath();
        ctx.moveTo(cx, minY); ctx.lineTo(cx - 7, minY + head); ctx.lineTo(cx + 7, minY + head); ctx.closePath(); ctx.fill();
        ctx.font = '800 22px sans-serif';
        ctx.fillText('x', maxX - 18, cy - 16);
        ctx.fillText('y', cx + 14, minY + 22);
      } else if (s.tool === 'text' && s.text) {
        const fs = Math.max(24, s.width * 8);
        ctx.font = `700 ${fs}px Vazirmatn, Tahoma, sans-serif`;
        ctx.direction = 'rtl';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';
        ctx.fillStyle = highlight ? '#f43f5e' : s.color;
        const lines = s.text.split('\n');
        lines.forEach((line, idx) => {
          ctx.fillText(line, pts[0].x, pts[0].y + idx * fs * 1.35);
        });
      } else if (s.tool === 'sticky' && s.text) {
        const sw = 280;
        const sh = 175;
        const sx = pts[0].x - sw / 2;
        const sy = pts[0].y - sh / 2;
        ctx.shadowColor = highlight ? 'rgba(244,63,94,0.7)' : 'rgba(15,23,42,0.28)';
        ctx.shadowBlur = 18;
        ctx.shadowOffsetY = 6;
        ctx.fillStyle = s.stickyBg || '#fef08a';
        ctx.beginPath();
        ctx.roundRect(sx, sy, sw, sh, 16);
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.strokeStyle = highlight ? '#f43f5e' : 'rgba(15,23,42,0.18)';
        ctx.lineWidth = highlight ? 4 : 1.5;
        ctx.stroke();
        // Top tape accent
        ctx.fillStyle = 'rgba(15,23,42,0.08)';
        ctx.fillRect(sx + sw / 2 - 36, sy - 6, 72, 14);
        // Wrapped RTL text
        ctx.fillStyle = '#0f172a';
        ctx.font = '700 22px Vazirmatn, Tahoma, sans-serif';
        ctx.direction = 'rtl';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';
        const rawLines = s.text.split('\n');
        const wrapped: string[] = [];
        for (const rl of rawLines) {
          const words = rl.split(' ');
          let cur = '';
          for (const word of words) {
            const test = cur ? `${cur} ${word}` : word;
            if (ctx.measureText(test).width > sw - 36 && cur) {
              wrapped.push(cur);
              cur = word;
            } else {
              cur = test;
            }
          }
          if (cur) wrapped.push(cur);
        }
        wrapped.slice(0, 4).forEach((ln, i) => {
          ctx.fillText(ln, sx + sw - 18, sy + 24 + i * 32);
        });
        ctx.font = '600 13px Vazirmatn, sans-serif';
        ctx.fillStyle = 'rgba(15,23,42,0.5)';
        ctx.fillText(s.author || '', sx + sw - 16, sy + sh - 24);
      } else if (s.tool === 'image' && s.imageData && pts.length >= 2) {
        const a = pts[0];
        const b = pts[pts.length - 1];
        const rx = Math.min(a.x, b.x);
        const ry = Math.min(a.y, b.y);
        const rw = Math.abs(b.x - a.x);
        const rh = Math.abs(b.y - a.y);
        let img = imageCacheRef.current.get(s.id);
        if (!img) {
          img = new Image();
          img.onload = () => {
            // Trigger redraw once image finishes decoding
            const c = canvasRef.current;
            if (c) c.dispatchEvent(new Event('nc-wb-img'));
          };
          img.src = s.imageData;
          imageCacheRef.current.set(s.id, img);
        }
        if (img.complete && img.naturalWidth > 0) {
          ctx.drawImage(img, rx, ry, rw, rh);
          ctx.strokeStyle = highlight ? '#f43f5e' : 'rgba(15,23,42,0.22)';
          ctx.lineWidth = highlight ? 5 : 2;
          ctx.strokeRect(rx, ry, rw, rh);
        }
      }

      ctx.restore();
    },
    [canvasRef]
  );

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!inkCanvasRef.current) {
      inkCanvasRef.current = document.createElement('canvas');
      inkCanvasRef.current.width = CANVAS_W;
      inkCanvasRef.current.height = CANVAS_H;
    }
    const ink = inkCanvasRef.current;
    const ictx = ink.getContext('2d');
    if (!ictx) return;

    const w = canvas.width;
    const h = canvas.height;
    if (ink.width !== w || ink.height !== h) {
      ink.width = w;
      ink.height = h;
    }

    // 1. Render all ink strokes + live remote mid-stroke drafts on isolated offscreen canvas
    ictx.clearRect(0, 0, w, h);
    for (const s of pageStrokes) {
      drawSingleStroke(ictx, s, w, h, s.id === hoveredStrokeId);
    }
    if (remoteDrafts) {
      for (const rd of Object.values(remoteDrafts)) {
        if (rd && rd.layer === layer && rd.page === page && !pageStrokes.some((x) => x.id === rd.id)) {
          drawSingleStroke(ictx, rd, w, h, false);
        }
      }
    }
    if (draftStrokeRef.current) {
      drawSingleStroke(ictx, draftStrokeRef.current, w, h, false);
    }

    // 2. Render background (simple layer) + composite ink layer on visible/recorded canvas
    ctx.clearRect(0, 0, w, h);
    if (layer === 'simple') {
      drawBackground(ctx, bg, w, h);
    }
    ctx.drawImage(ink, 0, 0);
  }, [bg, canvasRef, drawSingleStroke, hoveredStrokeId, layer, page, pageStrokes, remoteDrafts]);

  useEffect(() => {
    redraw();
  }, [redraw]);

  // Listen for async decoded image stamps
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const h = () => redraw();
    c.addEventListener('nc-wb-img', h);
    return () => c.removeEventListener('nc-wb-img', h);
  }, [canvasRef, redraw]);

  const handleUndoClick = useCallback(() => {
    // Remember last undoable stroke locally for instant Redo!
    for (let i = pageStrokes.length - 1; i >= 0; i--) {
      const candidate = pageStrokes[i];
      if (canModifyStroke(candidate)) {
        setRedoStack((prev) => [...prev.slice(-29), candidate]);
        break;
      }
    }
    onUndo();
  }, [pageStrokes, canModifyStroke, onUndo]);

  const handleRedoClick = useCallback(() => {
    setRedoStack((prev) => {
      if (!prev.length) return prev;
      const last = prev[prev.length - 1];
      const restored: WhiteboardStroke = {
        ...last,
        id: `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      };
      queueMicrotask(() => onStrokeComplete(restored));
      return prev.slice(0, -1);
    });
  }, [onStrokeComplete]);

  // Desktop keyboard shortcuts (P/H/E/L/A/R/C/G/D/V/X/T/S/K, Ctrl+Z/Y, [/], F, Shift snap, Esc)
  useEffect(() => {
    if (!canDraw) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift') shiftPressedRef.current = true;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || textModal) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedoClick();
        else handleUndoClick();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedoClick();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const k = e.key.toLowerCase();
      if (k === 'escape') {
        setShapesMenuOpen(false);
        setBgMenuOpen(false);
        setShortcutsOpen(false);
        if (isFullscreen) setIsFullscreen(false);
      } else if (k === 'p') setTool('pen');
      else if (k === 'h') setTool('highlighter');
      else if (k === 'e') setTool('eraser');
      else if (k === 'l') { setTool('line'); setLastShape('line'); }
      else if (k === 'a') { setTool('arrow'); setLastShape('arrow'); }
      else if (k === 'r') { setTool('rect'); setLastShape('rect'); }
      else if (k === 'c') { setTool('circle'); setLastShape('circle'); }
      else if (k === 'g') { setTool('triangle'); setLastShape('triangle'); }
      else if (k === 'd') { setTool('diamond'); setLastShape('diamond'); }
      else if (k === 'v') { setTool('star'); setLastShape('star'); }
      else if (k === 'x') { setTool('axes'); setLastShape('axes'); }
      else if (k === 't') setTool('text');
      else if (k === 's') setTool('sticky');
      else if (k === 'k') setTool('laser');
      else if (k === 'f' && layer === 'simple') setIsFullscreen((v) => !v);
      else if (k === '[') setWidth((w) => Math.max(1, w - 1));
      else if (k === ']') setWidth((w) => Math.min(12, w + 1));
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') shiftPressedRef.current = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [canDraw, handleRedoClick, handleUndoClick, isFullscreen, layer, textModal]);

  const getNormPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / (rect.width || 1)));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / (rect.height || 1)));
    // 4-decimal rounding gives sub-pixel precision on 1920x1080 while cutting wire payload by ~65%!
    return {
      x: Math.round(nx * 10000) / 10000,
      y: Math.round(ny * 10000) / 10000,
    };
  };

  /** Snap end point when holding Shift on desktop (15° angles for lines, 1:1 square/circle in pixel space) */
  const snapEndPoint = (start: { x: number; y: number }, end: { x: number; y: number }, t: ActiveTool) => {
    if (!shiftPressedRef.current) return end;
    const dx = (end.x - start.x) * CANVAS_W;
    const dy = (end.y - start.y) * CANVAS_H;
    if (t === 'line' || t === 'arrow') {
      const len = Math.hypot(dx, dy);
      const snapAng = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * (Math.PI / 12);
      return {
        x: Math.max(0, Math.min(1, start.x + (Math.cos(snapAng) * len) / CANVAS_W)),
        y: Math.max(0, Math.min(1, start.y + (Math.sin(snapAng) * len) / CANVAS_H)),
      };
    }
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    return {
      x: Math.max(0, Math.min(1, start.x + (Math.sign(dx || 1) * side) / CANVAS_W)),
      y: Math.max(0, Math.min(1, start.y + (Math.sign(dy || 1) * side) / CANVAS_H)),
    };
  };

  const findTopHitStroke = (pt: { x: number; y: number }): WhiteboardStroke | null => {
    for (let i = pageStrokes.length - 1; i >= 0; i--) {
      const s = pageStrokes[i];
      if (!canModifyStroke(s)) continue;
      if (hitTestStroke(s, pt.x, pt.y, CANVAS_W, CANVAS_H)) return s;
    }
    return null;
  };

  const emitLaserThrottled = (pt: { x: number; y: number }, active: boolean) => {
    const now = Date.now();
    if (active && now - lastLaserEmitRef.current < 35) return;
    lastLaserEmitRef.current = now;
    onLaserMove({ x: pt.x, y: pt.y, active });
  };

  const handleDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canDraw) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    setShapesMenuOpen(false);
    setBgMenuOpen(false);
    const pt = getNormPoint(e);

    if (tool === 'laser') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setLaserTrail((prev) => [...prev.slice(-14), { ...pt, ts: Date.now() }]);
      emitLaserThrottled(pt, true);
      return;
    }

    if (tool === 'text' || tool === 'sticky') {
      setTextModal({ x: pt.x, y: pt.y, val: '', mode: tool });
      return;
    }

    if (tool === 'eraser' && eraserMode === 'object' && onDeleteStroke) {
      e.currentTarget.setPointerCapture(e.pointerId);
      erasingDragRef.current = true;
      deletedInDragRef.current.clear();
      const hit = findTopHitStroke(pt);
      if (hit) {
        deletedInDragRef.current.add(hit.id);
        setRedoStack((prev) => [...prev.slice(-29), hit]);
        setHoveredStrokeId(null);
        onDeleteStroke(hit.id);
      }
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    setDrawing(true);
    setRedoStack([]);
    draftStrokeRef.current = {
      id: `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      page,
      layer,
      tool,
      color,
      width,
      filled: FILLABLE_TOOLS.has(tool) ? filled : undefined,
      dashed: DASHABLE_TOOLS.has(tool) ? dashed : undefined,
      points: [pt],
      author: authorName,
      authorSocketId: selfSocketId,
    };
    redraw();
  };

  const handleMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canDraw) return;
    const pt = getNormPoint(e);

    if (tool === 'laser') {
      if (e.buttons > 0 || e.pointerType !== 'mouse') {
        setLaserTrail((prev) => [...prev.slice(-16), { ...pt, ts: Date.now() }]);
        emitLaserThrottled(pt, true);
      }
      return;
    }

    if (tool === 'eraser' && eraserMode === 'object' && onDeleteStroke) {
      const hit = findTopHitStroke(pt);
      if (erasingDragRef.current) {
        if (hit && !deletedInDragRef.current.has(hit.id)) {
          deletedInDragRef.current.add(hit.id);
          setRedoStack((prev) => [...prev.slice(-29), hit]);
          onDeleteStroke(hit.id);
        }
        if (hoveredStrokeId !== null) setHoveredStrokeId(null);
      } else {
        const nextId = hit?.id || null;
        if (nextId !== hoveredStrokeId) setHoveredStrokeId(nextId);
      }
      return;
    }

    if (!drawing || !draftStrokeRef.current) return;

    if (tool === 'pen' || tool === 'highlighter' || tool === 'eraser') {
      const pts = draftStrokeRef.current.points;
      const last = pts[pts.length - 1];
      // Smart point filtering -> smoother Bézier curves & ~60% smaller network payload!
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 0.0018) {
        pts.push(pt);
        redraw();
        if (onStrokeDraft) {
          const now = Date.now();
          if (now - lastDraftEmitRef.current >= 60) {
            lastDraftEmitRef.current = now;
            onStrokeDraft({ ...draftStrokeRef.current, points: pts.slice(-260) });
          }
        }
      }
    } else {
      const snapped = snapEndPoint(draftStrokeRef.current.points[0], pt, tool);
      draftStrokeRef.current.points = [draftStrokeRef.current.points[0], snapped];
      redraw();
      if (onStrokeDraft) {
        const now = Date.now();
        if (now - lastDraftEmitRef.current >= 60) {
          lastDraftEmitRef.current = now;
          onStrokeDraft({ ...draftStrokeRef.current, points: [...draftStrokeRef.current.points] });
        }
      }
    }
  };

  const handleUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      /* ignore */
    }
    if (tool === 'laser') {
      emitLaserThrottled({ x: 0, y: 0 }, false);
      return;
    }
    if (erasingDragRef.current) {
      erasingDragRef.current = false;
      deletedInDragRef.current.clear();
      return;
    }
    if (!drawing || !draftStrokeRef.current) return;
    const finished = draftStrokeRef.current;
    draftStrokeRef.current = null;
    setDrawing(false);
    onStrokeDraft?.(null);
    if (finished.points.length >= 1) {
      if (finished.points.length === 1 && ['pen', 'highlighter', 'eraser'].includes(finished.tool)) {
        finished.points.push({ x: finished.points[0].x + 0.0005, y: finished.points[0].y + 0.0005 });
      }
      // Avoid accidental zero-size shapes from a stray click
      if (
        !['pen', 'highlighter', 'eraser'].includes(finished.tool) &&
        finished.points.length >= 2 &&
        Math.hypot(finished.points[1].x - finished.points[0].x, finished.points[1].y - finished.points[0].y) < 0.006
      ) {
        redraw();
        return;
      }
      onStrokeComplete(finished);
    }
    redraw();
  };

  const handleCancel = () => {
    draftStrokeRef.current = null;
    erasingDragRef.current = false;
    setDrawing(false);
    setHoveredStrokeId(null);
    onStrokeDraft?.(null);
    redraw();
  };

  const commitText = () => {
    if (!textModal || !textModal.val.trim()) {
      setTextModal(null);
      return;
    }
    setRedoStack([]);
    onStrokeComplete({
      id: `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      page,
      layer,
      tool: textModal.mode,
      color,
      width,
      stickyBg: textModal.mode === 'sticky' ? stickyBg : undefined,
      points: [{ x: textModal.x, y: textModal.y }],
      text: textModal.val.trim(),
      author: authorName,
      authorSocketId: selfSocketId,
    });
    setTextModal(null);
  };

  const handleInsertImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const res = await compressImageForBoard(f);
    if (!res) return;
    const boxW = Math.min(0.46, 0.34 * Math.max(0.7, Math.min(1.6, res.aspect)));
    const boxH = Math.min(0.62, (boxW * (CANVAS_W / CANVAS_H)) / res.aspect);
    const cx = 0.5 + (Math.random() - 0.5) * 0.08;
    const cy = 0.5 + (Math.random() - 0.5) * 0.08;
    onStrokeComplete({
      id: `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      page,
      layer,
      tool: 'image',
      color: '#ffffff',
      width: 2,
      points: [
        { x: Math.max(0.05, cx - boxW / 2), y: Math.max(0.05, cy - boxH / 2) },
        { x: Math.min(0.95, cx + boxW / 2), y: Math.min(0.95, cy + boxH / 2) },
      ],
      imageData: res.dataUrl,
      author: authorName,
      authorSocketId: selfSocketId,
    });
  };

  const exportPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `navidclass-board-${layer}-p${page}.png`;
    a.click();
  };

  const [exportingPdf, setExportingPdf] = useState(false);

  const exportAllPagesPdf = async () => {
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      const pageCount = Math.max(1, totalPages);
      const outW = 1600;
      const outH = Math.round((CANVAS_H / CANVAS_W) * outW);
      const flat = document.createElement('canvas');
      flat.width = outW;
      flat.height = outH;
      const fctx = flat.getContext('2d');
      const ink = document.createElement('canvas');
      ink.width = outW;
      ink.height = outH;
      const ictx = ink.getContext('2d');
      if (!fctx || !ictx) return;

      const scaleX = outW / CANVAS_W;
      const scaleY = outH / CANVAS_H;
      const pdfPages: PdfJpegPage[] = [];

      for (let pg = 1; pg <= pageCount; pg++) {
        // 1. Background
        fctx.setTransform(1, 0, 0, 1, 0, 0);
        fctx.clearRect(0, 0, outW, outH);
        if (layer === 'simple') {
          drawBackground(fctx, bg, outW, outH);
        } else {
          fctx.fillStyle = '#ffffff';
          fctx.fillRect(0, 0, outW, outH);
        }

        // 2. Isolated ink layer (so eraser destination-out preserves background!)
        ictx.setTransform(1, 0, 0, 1, 0, 0);
        ictx.clearRect(0, 0, outW, outH);
        ictx.save();
        ictx.scale(scaleX, scaleY);
        const stList = strokes.filter((s) => s.layer === layer && s.page === pg);
        for (const st of stList) {
          drawSingleStroke(ictx, st, CANVAS_W, CANVAS_H, false);
        }
        ictx.restore();
        fctx.drawImage(ink, 0, 0);

        // 3. Subtle page footer pill
        const isDark = bg === 'dark' || bg === 'chalk';
        fctx.save();
        fctx.font = 'bold 18px Vazirmatn, Tahoma, sans-serif';
        fctx.textAlign = 'right';
        fctx.textBaseline = 'bottom';
        fctx.fillStyle = isDark ? 'rgba(226,232,240,0.65)' : 'rgba(51,65,85,0.65)';
        fctx.fillText(
          `صفحه ${toFaDigits(pg)} از ${toFaDigits(pageCount)}  •  NavidClass`,
          outW - 22,
          outH - 14
        );
        fctx.restore();

        const dataUrl = flat.toDataURL('image/jpeg', 0.88);
        pdfPages.push({ jpegBytes: dataUrlToBytes(dataUrl), width: outW, height: outH });

        // Yield briefly on large multi-page notebooks so UI never freezes
        if (pg % 4 === 0) await new Promise((r) => window.setTimeout(r, 0));
      }

      const bytes = buildMultiPagePdfFromJpegs(
        pdfPages,
        `جزوه تخته کلاس (${pageCount} صفحه) - NavidClass`
      );
      const copy = new Uint8Array(bytes.length);
      copy.set(bytes);
      const dateTag = new Date().toISOString().slice(0, 10);
      triggerBlobDownload(
        new Blob([copy.buffer], { type: 'application/pdf' }),
        `navidclass-notebook-${pageCount}p-${dateTag}.pdf`
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const zoom = ZOOM_STEPS[zoomIdx] || 1;
  const activeShapeMeta = SHAPE_TOOLS.find((s) => s.id === (SHAPE_TOOLS.some((x) => x.id === tool) ? tool : lastShape)) || SHAPE_TOOLS[2];
  const ActiveShapeIcon = activeShapeMeta.icon;
  const isShapeActive = SHAPE_TOOLS.some((s) => s.id === tool);
  const currentBgMeta = BG_OPTIONS.find((b) => b.id === bg) || BG_OPTIONS[0];

  const containerCls = isFullscreen
    ? 'fixed inset-0 z-[75] bg-[#060d1c] p-2 sm:p-3 flex flex-col'
    : `relative w-full h-full flex flex-col ${layer === 'magic' ? 'pointer-events-auto' : ''}`;

  return (
    <div className={containerCls}>
      {/* Top micro status strip inside simple whiteboard (fullscreen header / live writer badge / view-only badge) */}
      {layer === 'simple' && (isFullscreen || activeAuthorBadge || !canDraw || pageStrokes.length > 0) && (
        <div className="flex items-center justify-between gap-2 px-2 pb-1 text-[10px] sm:text-[11px] shrink-0">
          <div className="flex items-center gap-2">
            {isFullscreen && (
              <span className="px-2 py-0.5 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-400/35 font-black">
                ✏️ حالت تخته تمام‌صفحه — صفحه {toFaDigits(page)} از {toFaDigits(totalPages)}
              </span>
            )}
            {activeAuthorBadge && (
              <span className="px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-200 border border-cyan-400/35 font-bold animate-pulse">
                ✏️ در حال نوشتن روی تخته...
              </span>
            )}
            {!canDraw && (
              <span className="px-2 py-0.5 rounded-full bg-slate-800/90 text-slate-300 border border-white/10">
                حالت مشاهده (برای نوشتن، مدرس باید اجازه تخته بدهد)
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {zoom !== 1 && (
              <button
                type="button"
                onClick={() => setZoomIdx(1)}
                className="px-2 py-0.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 font-bold flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" /> {toFaDigits(Math.round(zoom * 100))}٪
              </button>
            )}
            {!canDraw && (
              <>
                <button
                  type="button"
                  onClick={exportPng}
                  className="px-2 py-0.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3 h-3" /> ذخیره PNG
                </button>
                <button
                  type="button"
                  disabled={exportingPdf}
                  onClick={() => void exportAllPagesPdf()}
                  title="ذخیره کل صفحات تخته در یک فایل PDF (جزوه کامل کلاس)"
                  className="px-2 py-0.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/35 text-emerald-200 font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <FileDown className="w-3 h-3" /> {exportingPdf ? 'در حال ساخت...' : `جزوه PDF (${toFaDigits(totalPages)})`}
                </button>
              </>
            )}
            {isFullscreen && (
              <button
                type="button"
                onClick={() => setIsFullscreen(false)}
                className="px-2.5 py-1 rounded-lg bg-rose-600/80 hover:bg-rose-500 text-white font-bold flex items-center gap-1 cursor-pointer"
              >
                <Minimize2 className="w-3.5 h-3.5" /> خروج تمام‌صفحه
              </button>
            )}
          </div>
        </div>
      )}

      {/* Canvas Viewport — exact pixel-locked 16:9 geometry with dir="ltr" so teacher & guest coordinates match 1:1 on ALL devices! */}
      <div
        ref={viewportRef}
        dir="ltr"
        className={`relative flex-1 min-h-0 rounded-xl border ${
          layer === 'magic'
            ? 'border-transparent overflow-hidden'
            : 'border-white/15 bg-slate-950/90 overflow-auto shadow-inner'
        }`}
      >
        <div
          className={`relative flex items-center justify-center ${
            layer === 'magic' ? 'w-full h-full' : 'min-w-full min-h-full p-0.5'
          }`}
        >
          <div
            style={
              layer === 'simple' && fitSize.w > 0 && fitSize.h > 0
                ? {
                    width: `${Math.round(fitSize.w * zoom)}px`,
                    height: `${Math.round(fitSize.h * zoom)}px`,
                    flexShrink: 0,
                  }
                : undefined
            }
            className={`relative ${
              layer === 'magic'
                ? 'w-full h-full'
                : fitSize.w > 0
                  ? 'shadow-2xl rounded-lg overflow-hidden'
                  : 'w-full aspect-video max-h-full shadow-2xl rounded-lg overflow-hidden'
            }`}
          >
            <canvas
              ref={canvasRef}
              width={CANVAS_W}
              height={CANVAS_H}
              onPointerDown={handleDown}
              onPointerMove={handleMove}
              onPointerUp={handleUp}
              onPointerCancel={handleCancel}
              onPointerLeave={() => {
                if (hoveredStrokeId) setHoveredStrokeId(null);
              }}
              className={`w-full h-full touch-none select-none block ${
                !canDraw
                  ? 'cursor-default'
                  : tool === 'eraser'
                    ? hoveredStrokeId
                      ? 'cursor-pointer'
                      : 'cursor-cell'
                    : tool === 'text' || tool === 'sticky'
                      ? 'cursor-text'
                      : tool === 'laser'
                        ? 'cursor-none'
                        : 'cursor-crosshair'
              } ${layer === 'magic' ? 'bg-transparent' : ''}`}
            />

            {/* Glowing Fading Local Laser Trail */}
            {laserTrail.map((pt, idx) => {
              const alpha = (idx + 1) / laserTrail.length;
              const size = 6 + alpha * 12;
              return (
                <div
                  key={`${pt.ts}-${idx}`}
                  style={{
                    left: `${pt.x * 100}%`,
                    top: `${pt.y * 100}%`,
                    width: size,
                    height: size,
                    opacity: alpha,
                  }}
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-rose-500 shadow-[0_0_18px_6px_rgba(244,63,94,0.85)]"
                />
              );
            })}

            {/* Remote Laser Pointers */}
            {Object.entries(remoteLasers).map(
              ([sid, pos]) =>
                pos.active && (
                  <div
                    key={sid}
                    style={{ left: `${pos.x * 100}%`, top: `${pos.y * 100}%` }}
                    className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-rose-500 ring-4 ring-rose-400/40 shadow-[0_0_20px_8px_rgba(244,63,94,0.9)] transition-all duration-75"
                  />
                )
            )}

            {/* Inline Multi-line RTL Text & Sticky Note Editor */}
            {textModal && (
              <div
                dir="rtl"
                style={{
                  left: `${Math.min(76, Math.max(24, textModal.x * 100))}%`,
                  top: `${Math.min(76, Math.max(20, textModal.y * 100))}%`,
                }}
                className="absolute -translate-x-1/2 -translate-y-1/2 bg-slate-900/95 border-2 border-cyan-400 rounded-2xl p-2.5 shadow-2xl space-y-2 z-30 w-64 backdrop-blur-md"
              >
                <div className="flex items-center justify-between text-[11px] font-bold text-cyan-300">
                  <span>{textModal.mode === 'sticky' ? '📌 یادداشت چسبان جدید' : '📝 افزودن متن روی تخته'}</span>
                  <button
                    type="button"
                    onClick={() => setTextModal(null)}
                    className="p-0.5 rounded hover:bg-white/10 text-slate-400 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {textModal.mode === 'sticky' && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] text-slate-400">رنگ برگ:</span>
                    {STICKY_COLORS.map((sc) => (
                      <button
                        key={sc.id}
                        type="button"
                        onClick={() => setStickyBg(sc.id)}
                        style={{ backgroundColor: sc.id }}
                        title={sc.label}
                        className={`w-5 h-5 rounded-md border cursor-pointer ${
                          stickyBg === sc.id ? 'ring-2 ring-cyan-400 scale-110 border-white' : 'border-black/20'
                        }`}
                      />
                    ))}
                  </div>
                )}
                <textarea
                  autoFocus
                  rows={2}
                  dir="rtl"
                  value={textModal.val}
                  onChange={(e) => setTextModal({ ...textModal, val: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      commitText();
                    }
                    if (e.key === 'Escape') setTextModal(null);
                  }}
                  placeholder={textModal.mode === 'sticky' ? 'نکته یا یادآوری بنویسید...' : 'متن فارسی یا انگلیسی... (Enter = ثبت)'}
                  className="w-full text-xs px-2.5 py-1.5 rounded-xl bg-white/10 border border-white/15 text-white outline-none focus:border-cyan-400 resize-none"
                />
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-[9px] text-slate-400">Shift+Enter خط جدید</span>
                  <button
                    type="button"
                    onClick={commitText}
                    className="px-3 py-1 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-black flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" /> ثبت روی تخته
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Floating Live Camera & Mic Overlay during Fullscreen Whiteboard! */}
        {isFullscreen && floatingOverlay && (
          <div className="fixed bottom-20 left-4 z-[80] max-w-[260px] pointer-events-auto">
            {floatingOverlay}
          </div>
        )}
      </div>

      {/* Pro Interactive Toolbar */}
      {canDraw && (
        <div className="mt-2 flex flex-col gap-1.5 px-2.5 py-2 rounded-2xl bg-slate-900/95 border border-white/15 text-slate-200 text-xs shadow-2xl backdrop-blur-md shrink-0 relative">
          {/* Row 1: Primary drawing tools + Shapes + Actions */}
          <div className="flex items-center justify-between gap-1.5 flex-wrap">
            <div className="flex items-center gap-1 flex-wrap">
              {/* Core Freehand Tools */}
              <button
                type="button"
                title="قلم نرم (P)"
                onClick={() => setTool('pen')}
                className={`px-2 py-1.5 rounded-xl font-bold text-[11px] flex items-center gap-1 transition cursor-pointer ${
                  tool === 'pen' ? 'bg-cyan-500 text-slate-950 font-black shadow' : 'hover:bg-white/10 text-slate-200'
                }`}
              >
                <Pencil className="w-3.5 h-3.5" />
                <span className="hidden md:inline">قلم</span>
              </button>
              <button
                type="button"
                title="ماژیک هایلایتر (H)"
                onClick={() => setTool('highlighter')}
                className={`px-2 py-1.5 rounded-xl font-bold text-[11px] flex items-center gap-1 transition cursor-pointer ${
                  tool === 'highlighter' ? 'bg-amber-400 text-slate-950 font-black shadow' : 'hover:bg-white/10 text-slate-200'
                }`}
              >
                <Highlighter className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">هایلایتر</span>
              </button>

              {/* Shapes Dropdown (Line, Arrow, Rect, Circle, Triangle, Diamond, Star, X/Y Axes) */}
              <div className="relative">
                <button
                  type="button"
                  title="اشکال هندسی و محور مختصات (Shift برای شکل دقیق)"
                  onClick={() => {
                    if (!isShapeActive) setTool(lastShape);
                    setShapesMenuOpen((o) => !o);
                    setBgMenuOpen(false);
                  }}
                  className={`px-2 py-1.5 rounded-xl font-bold text-[11px] flex items-center gap-1 transition cursor-pointer ${
                    isShapeActive ? 'bg-violet-500 text-white shadow' : 'hover:bg-white/10 text-slate-200'
                  }`}
                >
                  <ActiveShapeIcon className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">{activeShapeMeta.label}</span>
                  <ChevronDown className="w-3 h-3 opacity-75" />
                </button>
                {shapesMenuOpen && (
                  <div className="absolute bottom-11 right-0 z-50 w-56 p-2 rounded-2xl bg-[#0b1326] border border-white/20 shadow-2xl grid grid-cols-2 gap-1">
                    {SHAPE_TOOLS.map((st) => {
                      const SIcon = st.icon;
                      return (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => {
                            setTool(st.id);
                            setLastShape(st.id);
                            setShapesMenuOpen(false);
                          }}
                          className={`px-2 py-1.5 rounded-xl text-[11px] font-bold flex items-center justify-between gap-1 cursor-pointer ${
                            tool === st.id
                              ? 'bg-violet-500 text-white'
                              : 'bg-white/[0.04] hover:bg-white/10 text-slate-200'
                          }`}
                        >
                          <span className="flex items-center gap-1.5">
                            <SIcon className="w-3.5 h-3.5" /> {st.label}
                          </span>
                          <kbd className="text-[9px] opacity-60 font-mono">{st.shortcut}</kbd>
                        </button>
                      );
                    })}
                    <div className="col-span-2 text-[9px] text-slate-400 text-center pt-1 border-t border-white/10">
                      نکته: نگه داشتن <b>Shift</b> خط/دایره/مربع دقیق می‌کشد
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                title="افزودن متن فارسی/انگلیسی (T)"
                onClick={() => setTool('text')}
                className={`px-2 py-1.5 rounded-xl font-bold text-[11px] flex items-center gap-1 transition cursor-pointer ${
                  tool === 'text' ? 'bg-cyan-500 text-slate-950 font-black shadow' : 'hover:bg-white/10 text-slate-200'
                }`}
              >
                <Type className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">متن</span>
              </button>

              <button
                type="button"
                title="یادداشت چسبان رنگی (S)"
                onClick={() => setTool('sticky')}
                className={`px-2 py-1.5 rounded-xl font-bold text-[11px] flex items-center gap-1 transition cursor-pointer ${
                  tool === 'sticky' ? 'bg-yellow-300 text-slate-950 font-black shadow' : 'hover:bg-white/10 text-slate-200'
                }`}
              >
                <StickyNote className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">یادداشت</span>
              </button>

              {layer === 'simple' && (
                <>
                  <button
                    type="button"
                    title="درج عکس یا نمودار روی تخته"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-2 py-1.5 rounded-xl hover:bg-white/10 text-slate-200 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-emerald-300" />
                    <span className="hidden xl:inline">عکس</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleInsertImage}
                    className="hidden"
                  />
                </>
              )}

              <button
                type="button"
                title="نشانگر لیزری دنباله‌دار (K)"
                onClick={() => setTool('laser')}
                className={`px-2 py-1.5 rounded-xl font-bold text-[11px] flex items-center gap-1 transition cursor-pointer ${
                  tool === 'laser' ? 'bg-rose-500 text-white shadow' : 'hover:bg-white/10 text-rose-300'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">لیزر</span>
              </button>

              {/* Eraser + Object/Pixel Mode Toggle */}
              <div className="inline-flex items-center rounded-xl bg-white/[0.04] border border-white/10 p-0.5">
                <button
                  type="button"
                  title="پاک‌کن (E) — بدون خراب کردن خطوط پس‌زمینه"
                  onClick={() => setTool('eraser')}
                  className={`px-2 py-1 rounded-lg font-bold text-[11px] flex items-center gap-1 transition cursor-pointer ${
                    tool === 'eraser' ? 'bg-rose-500 text-white shadow' : 'hover:bg-white/10 text-slate-200'
                  }`}
                >
                  <Eraser className="w-3.5 h-3.5" />
                  <span className="hidden lg:inline">پاک‌کن</span>
                </button>
                {tool === 'eraser' && onDeleteStroke && (
                  <button
                    type="button"
                    onClick={() => setEraserMode((m) => (m === 'object' ? 'pixel' : 'object'))}
                    title="تغییر حالت پاک‌کن: شیء (حذف کامل یک خط) یا خطی (پاک کردن بخشی از خط)"
                    className="px-1.5 py-1 text-[9px] font-black text-rose-200 hover:bg-white/10 rounded-lg cursor-pointer"
                  >
                    {eraserMode === 'object' ? 'شیء' : 'خطی'}
                  </button>
                )}
              </div>

              {/* Fill & Dashed toggles for shapes/pen */}
              {FILLABLE_TOOLS.has(tool) && (
                <button
                  type="button"
                  onClick={() => setFilled((v) => !v)}
                  title={filled ? 'شکل تُپر (کلیک = توخالی)' : 'شکل توخالی (کلیک = تُپر)'}
                  className={`px-2 py-1.5 rounded-xl text-[10px] font-bold flex items-center gap-1 border cursor-pointer ${
                    filled ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200' : 'bg-white/5 border-white/10 text-slate-300'
                  }`}
                >
                  <PaintBucket className="w-3 h-3" /> {filled ? 'تُپر' : 'توخالی'}
                </button>
              )}
              {DASHABLE_TOOLS.has(tool) && (
                <button
                  type="button"
                  onClick={() => setDashed((v) => !v)}
                  title="خط‌چین / ممتد"
                  className={`px-2 py-1.5 rounded-xl text-[10px] font-bold flex items-center gap-1 border cursor-pointer ${
                    dashed ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200' : 'bg-white/5 border-white/10 text-slate-300'
                  }`}
                >
                  <MoreHorizontal className="w-3 h-3" /> {dashed ? 'خط‌چین' : 'ممتد'}
                </button>
              )}
            </div>

            {/* Right Actions: Undo, Redo, Clear, Zoom, PNG, Fullscreen, Allow All */}
            <div className="flex items-center gap-1 flex-wrap">
              <button
                type="button"
                title="واگرد (Ctrl+Z)"
                onClick={handleUndoClick}
                disabled={pageStrokes.length === 0}
                className="p-1.5 rounded-xl hover:bg-white/10 disabled:opacity-30 cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="انجام مجدد (Ctrl+Y)"
                onClick={handleRedoClick}
                disabled={redoStack.length === 0}
                className="p-1.5 rounded-xl hover:bg-white/10 disabled:opacity-30 cursor-pointer"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>

              {canPresent && (
                confirmClear ? (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmClear(false);
                      setRedoStack([]);
                      onClear();
                    }}
                    className="px-2 py-1 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-black cursor-pointer animate-pulse"
                  >
                    مطمئنید؟ پاک شود
                  </button>
                ) : (
                  <button
                    type="button"
                    title="پاک کردن کامل این صفحه"
                    onClick={() => setConfirmClear(true)}
                    disabled={pageStrokes.length === 0}
                    className="p-1.5 rounded-xl hover:bg-rose-500/20 text-rose-300 disabled:opacity-30 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )
              )}

              {layer === 'simple' && (
                <div className="hidden sm:inline-flex items-center bg-slate-800/90 rounded-xl border border-white/10 px-1 py-0.5 text-[10px]">
                  <button
                    type="button"
                    title="کوچک‌نمایی"
                    disabled={zoomIdx <= 0}
                    onClick={() => setZoomIdx((i) => Math.max(0, i - 1))}
                    className="p-0.5 disabled:opacity-30 cursor-pointer"
                  >
                    <ZoomOut className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    title="بازنشانی بزرگ‌نمایی به ۱۰۰٪"
                    onClick={() => setZoomIdx(1)}
                    className="px-1 font-bold text-slate-300 cursor-pointer"
                  >
                    {toFaDigits(Math.round(zoom * 100))}٪
                  </button>
                  <button
                    type="button"
                    title="بزرگ‌نمایی"
                    disabled={zoomIdx >= ZOOM_STEPS.length - 1}
                    onClick={() => setZoomIdx((i) => Math.min(ZOOM_STEPS.length - 1, i + 1))}
                    className="p-0.5 disabled:opacity-30 cursor-pointer"
                  >
                    <ZoomIn className="w-3 h-3" />
                  </button>
                </div>
              )}

              <button
                type="button"
                title="ذخیره همین صفحه به‌صورت عکس PNG"
                onClick={exportPng}
                className="p-1.5 rounded-xl hover:bg-white/10 text-cyan-300 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
              </button>

              {layer === 'simple' && (
                <button
                  type="button"
                  disabled={exportingPdf}
                  title={`دانلود یک‌جای کل صفحات تخته (${toFaDigits(totalPages)} صفحه) به‌صورت فایل PDF`}
                  onClick={() => void exportAllPagesPdf()}
                  className="px-2 py-1 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-200 text-[10px] font-extrabold flex items-center gap-1 cursor-pointer disabled:opacity-50 shrink-0"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{exportingPdf ? '...' : 'PDF'}</span>
                </button>
              )}

              {layer === 'simple' && (
                <button
                  type="button"
                  title={isFullscreen ? 'خروج از تمام‌صفحه (Esc)' : 'تمام‌صفحه تخته همراه با دوربین زنده (F)'}
                  onClick={() => setIsFullscreen((v) => !v)}
                  className={`p-1.5 rounded-xl cursor-pointer ${
                    isFullscreen ? 'bg-emerald-500 text-slate-950' : 'hover:bg-white/10 text-slate-200'
                  }`}
                >
                  {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                </button>
              )}

              <button
                type="button"
                title="میانبرهای کیبورد (کامپیوتر)"
                onClick={() => setShortcutsOpen((v) => !v)}
                className="hidden lg:inline-flex p-1.5 rounded-xl hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
              >
                <Keyboard className="w-3.5 h-3.5" />
              </button>

              {isModerator && (
                <button
                  type="button"
                  onClick={() => onConfigChange({ boardAllowAll: !boardAllowAll })}
                  title={boardAllowAll ? 'قفل تخته برای سایر دانش‌آموزان' : 'باز کردن تخته برای نوشتن همه دانش‌آموزان'}
                  className={`px-2 py-1 rounded-xl text-[10px] font-black flex items-center gap-1 cursor-pointer border ${
                    boardAllowAll
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/45'
                      : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
                  }`}
                >
                  {boardAllowAll ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                  <span>{boardAllowAll ? 'آزاد برای همه' : 'قفل (فقط مجازها)'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Row 2: Color Palette + Custom Picker + Width Presets + Background Picker + Page Manager */}
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              <div className="flex items-center gap-1">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    style={{ backgroundColor: c }}
                    title={c}
                    className={`w-4 h-4 sm:w-4.5 sm:h-4.5 rounded-full border transition cursor-pointer ${
                      color.toLowerCase() === c.toLowerCase()
                        ? 'scale-125 border-cyan-300 ring-2 ring-cyan-400/60'
                        : 'border-white/30 hover:scale-110'
                    }`}
                  />
                ))}
                <label
                  title="انتخاب رنگ دلخواه"
                  className="w-5 h-5 rounded-full border border-dashed border-white/40 flex items-center justify-center text-[9px] text-slate-200 cursor-pointer overflow-hidden relative"
                  style={{ background: 'conic-gradient(#ef4444,#f59e0b,#10b981,#06b6d4,#6366f1,#ec4899,#ef4444)' }}
                >
                  <input
                    type="color"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    className="opacity-0 absolute inset-0 cursor-pointer"
                  />
                </label>
              </div>

              <span className="w-px h-4 bg-white/15 mx-0.5" />

              {/* Visual stroke thickness dots + slider */}
              <div className="flex items-center gap-1">
                {[2, 4, 7, 10].map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setWidth(sz)}
                    title={`ضخامت ${toFaDigits(sz)}`}
                    className={`w-5 h-5 rounded-lg flex items-center justify-center cursor-pointer ${
                      width === sz ? 'bg-cyan-500/30 ring-1 ring-cyan-400' : 'hover:bg-white/10'
                    }`}
                  >
                    <span
                      className="rounded-full bg-slate-100 block"
                      style={{ width: Math.min(12, sz + 2), height: Math.min(12, sz + 2) }}
                    />
                  </button>
                ))}
                <input
                  type="range"
                  min={1}
                  max={12}
                  value={width}
                  onChange={(e) => setWidth(Number(e.target.value))}
                  title={`ضخامت: ${toFaDigits(width)}`}
                  className="w-14 sm:w-18 accent-cyan-400"
                />
              </div>
            </div>

            {/* Backgrounds & Multi-Page Controls */}
            {layer === 'simple' && canPresent && (
              <div className="flex items-center gap-1.5">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setBgMenuOpen((o) => !o);
                      setShapesMenuOpen(false);
                    }}
                    className="px-2 py-1 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/15 text-[10px] sm:text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <span
                      className="w-3 h-3 rounded-sm border border-white/30"
                      style={{ backgroundColor: currentBgMeta.swatch }}
                    />
                    <span>{currentBgMeta.label}</span>
                    <ChevronDown className="w-3 h-3 opacity-70" />
                  </button>
                  {bgMenuOpen && (
                    <div className="absolute bottom-9 left-0 z-50 w-48 p-1.5 rounded-2xl bg-[#0b1326] border border-white/20 shadow-2xl space-y-0.5">
                      {BG_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            onConfigChange({ bg: opt.id });
                            setBgMenuOpen(false);
                          }}
                          className={`w-full px-2.5 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-2 text-right cursor-pointer ${
                            bg === opt.id ? 'bg-cyan-500 text-slate-950 font-black' : 'hover:bg-white/10 text-slate-200'
                          }`}
                        >
                          <span
                            className="w-3.5 h-3.5 rounded border border-slate-500 shrink-0"
                            style={{ backgroundColor: opt.swatch }}
                          />
                          <span>{opt.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1 bg-slate-800 rounded-xl px-1.5 py-0.5 border border-white/15 text-[11px] font-bold">
                  <button
                    type="button"
                    title="صفحه قبلی"
                    onClick={() => onConfigChange({ page: Math.max(1, page - 1) })}
                    disabled={page <= 1}
                    className="p-0.5 disabled:opacity-30 hover:bg-white/10 rounded cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-1">
                    صفحه {toFaDigits(page)}/{toFaDigits(totalPages)}
                  </span>
                  <button
                    type="button"
                    title="صفحه بعدی"
                    onClick={() => onConfigChange({ page: Math.min(totalPages, page + 1) })}
                    disabled={page >= totalPages}
                    className="p-0.5 disabled:opacity-30 hover:bg-white/10 rounded cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="افزودن صفحه جدید"
                    onClick={() => onConfigChange({ totalPages: Math.min(30, totalPages + 1), page: Math.min(30, totalPages + 1) })}
                    className="p-0.5 text-emerald-400 hover:bg-white/10 rounded cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Desktop Keyboard Shortcuts Popover */}
          {shortcutsOpen && (
            <div className="absolute bottom-24 left-2 z-50 w-72 p-3 rounded-2xl bg-[#0b1326] border border-cyan-400/40 shadow-2xl text-[11px] space-y-1.5">
              <div className="flex items-center justify-between font-black text-cyan-300 border-b border-white/10 pb-1">
                <span>⌨️ میانبرهای سریع تخته</span>
                <button type="button" onClick={() => setShortcutsOpen(false)} className="cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-slate-200">
                <span><kbd className="px-1 rounded bg-white/10 font-mono">P</kbd> قلم</span>
                <span><kbd className="px-1 rounded bg-white/10 font-mono">H</kbd> هایلایتر</span>
                <span><kbd className="px-1 rounded bg-white/10 font-mono">E</kbd> پاک‌کن</span>
                <span><kbd className="px-1 rounded bg-white/10 font-mono">K</kbd> لیزر</span>
                <span><kbd className="px-1 rounded bg-white/10 font-mono">L / A</kbd> خط / فلش</span>
                <span><kbd className="px-1 rounded bg-white/10 font-mono">R / C</kbd> مستطیل / دایره</span>
                <span><kbd className="px-1 rounded bg-white/10 font-mono">G / X</kbd> مثلث / محور</span>
                <span><kbd className="px-1 rounded bg-white/10 font-mono">T / S</kbd> متن / یادداشت</span>
                <span><kbd className="px-1 rounded bg-white/10 font-mono">Ctrl+Z</kbd> واگرد</span>
                <span><kbd className="px-1 rounded bg-white/10 font-mono">Ctrl+Y</kbd> جلو</span>
                <span><kbd className="px-1 rounded bg-white/10 font-mono">[ / ]</kbd> ضخامت</span>
                <span><kbd className="px-1 rounded bg-white/10 font-mono">F</kbd> تمام‌صفحه</span>
              </div>
              <div className="text-[10px] text-amber-200 pt-1 border-t border-white/10">
                نگه‌داشتن <b>Shift</b> هنگام رسم، دایره/مربع/خط زاویه‌دار دقیق می‌کشد.
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
