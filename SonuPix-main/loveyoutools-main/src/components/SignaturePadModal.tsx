import React, { useEffect, useRef, useState } from 'react';
import { Check, Eraser, PenTool, X } from 'lucide-react';

export interface PngAsset {
  dataUrl: string;
  pngBytes: Uint8Array;
  width: number;
  height: number;
  edgeBgHex?: string;
}

function uint8ToPngDataUrl(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:image/png;base64,${btoa(binary)}`;
}

export async function fileToPngAsset(file: File): Promise<PngAsset> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to load selected image file.'));
      el.src = objectUrl;
    });

    const maxDim = 1600;
    const natW = Math.max(1, img.naturalWidth || 300);
    const natH = Math.max(1, img.naturalHeight || 300);
    const scale = Math.min(1, maxDim / Math.max(natW, natH));
    const width = Math.max(8, Math.round(natW * scale));
    const height = Math.max(8, Math.round(natH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Failed to encode image as PNG');
    const pngBytes = new Uint8Array(await blob.arrayBuffer());
    return {
      dataUrl: uint8ToPngDataUrl(pngBytes),
      pngBytes,
      width,
      height,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function cropRegionFromDataUrl(
  sourceDataUrl: string,
  xPct: number,
  yPct: number,
  wPct: number,
  hPct: number
): Promise<PngAsset | null> {
  const img = await new Promise<HTMLImageElement | null>((resolve) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => resolve(null);
    el.src = sourceDataUrl;
  });
  if (!img || !img.naturalWidth || !img.naturalHeight) return null;

  const sx = Math.max(0, Math.floor((xPct / 100) * img.naturalWidth));
  const sy = Math.max(0, Math.floor((yPct / 100) * img.naturalHeight));
  const sw = Math.max(8, Math.min(img.naturalWidth - sx, Math.ceil((wPct / 100) * img.naturalWidth)));
  const sh = Math.max(8, Math.min(img.naturalHeight - sy, Math.ceil((hPct / 100) * img.naturalHeight)));

  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);

  let edgeBgHex = 'FFFFFF';
  try {
    const data = ctx.getImageData(0, 0, sw, sh).data;
    const samples: [number, number, number][] = [];
    for (let x = 0; x < sw; x += Math.max(1, Math.floor(sw / 6))) {
      const top = x * 4;
      const bot = ((sh - 1) * sw + x) * 4;
      samples.push([data[top], data[top + 1], data[top + 2]]);
      samples.push([data[bot], data[bot + 1], data[bot + 2]]);
    }
    samples.sort((a, b) => (b[0] + b[1] + b[2]) - (a[0] + a[1] + a[2]));
    const pick = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.25))];
    if (pick && !(pick[0] > 238 && pick[1] > 238 && pick[2] > 238)) {
      edgeBgHex = [pick[0], pick[1], pick[2]].map((n) => n.toString(16).padStart(2, '0')).join('').toUpperCase();
    }
  } catch {
    edgeBgHex = 'FFFFFF';
  }

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return null;
  const pngBytes = new Uint8Array(await blob.arrayBuffer());
  return {
    dataUrl: uint8ToPngDataUrl(pngBytes),
    pngBytes,
    width: sw,
    height: sh,
    edgeBgHex,
  };
}

interface SignaturePadModalProps {
  isOpen: boolean;
  title?: string;
  onClose: () => void;
  onConfirm: (asset: PngAsset) => void;
}

const INK_COLORS = [
  { label: 'Black', hex: '#0F172A' },
  { label: 'Blue', hex: '#1D4ED8' },
  { label: 'Red', hex: '#DC2626' },
];

const PEN_SIZES = [
  { label: 'Thin', size: 2.5 },
  { label: 'Medium', size: 4.5 },
  { label: 'Bold', size: 7 },
];

export default function SignaturePadModal({
  isOpen,
  title = 'Draw Signature / Stamp',
  onClose,
  onConfirm,
}: SignaturePadModalProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const [inkColor, setInkColor] = useState('#0F172A');
  const [penSize, setPenSize] = useState(4.5);
  const [hasStrokes, setHasStrokes] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setHasStrokes(false);
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }, [isOpen]);

  if (!isOpen) return null;

  const getLocalPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const pt = getLocalPos(e);
    drawingRef.current = true;
    lastPtRef.current = pt;

    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = inkColor;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, penSize / 2, 0, Math.PI * 2);
      ctx.fill();
      setHasStrokes(true);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !lastPtRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const pt = getLocalPos(e);
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = penSize;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();

    lastPtRef.current = pt;
    setHasStrokes(true);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (drawingRef.current && canvasRef.current?.hasPointerCapture(e.pointerId)) {
      canvasRef.current.releasePointerCapture(e.pointerId);
    }
    drawingRef.current = false;
    lastPtRef.current = null;
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasStrokes(false);
  };

  const handleSave = async () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d', { willReadFrequently: true });
    if (!canvas || !ctx) return;

    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const { data, width, height } = imgData;

    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 3] > 8) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX < minX || maxY < minY) return;

    const pad = 8;
    const cropX = Math.max(0, minX - pad);
    const cropY = Math.max(0, minY - pad);
    const cropW = Math.min(width - cropX, maxX - minX + 1 + pad * 2);
    const cropH = Math.min(height - cropY, maxY - minY + 1 + pad * 2);

    const outCanvas = document.createElement('canvas');
    outCanvas.width = Math.max(12, cropW);
    outCanvas.height = Math.max(12, cropH);
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) return;

    outCtx.drawImage(canvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);

    const blob = await new Promise<Blob | null>((resolve) => outCanvas.toBlob(resolve, 'image/png'));
    if (!blob) return;
    const pngBytes = new Uint8Array(await blob.arrayBuffer());
    onConfirm({
      dataUrl: uint8ToPngDataUrl(pngBytes),
      pngBytes,
      width: outCanvas.width,
      height: outCanvas.height,
    });
  };

  return (
    <div
      className="fixed inset-0 z-[130] bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="bg-surface border border-border rounded-2xl shadow-2xl w-full max-w-lg p-4 sm:p-5 space-y-3.5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <h4 className="font-bold text-sm sm:text-base text-text-primary flex items-center gap-2">
            <PenTool className="w-4 h-4 text-accent" />
            {title}
          </h4>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close signature pad"
            className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-bg-secondary cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="text-text-muted font-medium">Ink:</span>
            {INK_COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                onClick={() => setInkColor(c.hex)}
                title={c.label}
                className={`w-6 h-6 rounded-full border-2 transition-transform cursor-pointer ${
                  inkColor === c.hex ? 'border-accent scale-110' : 'border-border'
                }`}
                style={{ backgroundColor: c.hex }}
              />
            ))}
          </div>

          <div className="flex items-center gap-1">
            {PEN_SIZES.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setPenSize(p.size)}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold border cursor-pointer ${
                  penSize === p.size
                    ? 'bg-accent text-white border-accent'
                    : 'bg-bg-secondary text-text-secondary border-border hover:text-text-primary'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-dashed border-slate-300 bg-white overflow-hidden relative">
          <canvas
            ref={canvasRef}
            width={720}
            height={260}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="w-full h-44 sm:h-52 block touch-none cursor-crosshair"
          />
          {!hasStrokes && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-slate-400">
              Sign here with mouse, trackpad, or touch
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={clearCanvas}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-border bg-bg-secondary hover:bg-surface text-text-primary cursor-pointer"
          >
            <Eraser className="w-3.5 h-3.5" />
            Clear
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-border bg-bg-secondary hover:bg-surface text-text-primary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={!hasStrokes}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-accent hover:bg-accent-hover text-white disabled:opacity-45 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              Apply Signature
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
