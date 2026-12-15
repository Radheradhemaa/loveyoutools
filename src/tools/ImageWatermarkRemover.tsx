import React, { useEffect, useRef, useState } from 'react';
import {
  Brush,
  Download,
  Eraser,
  Eye,
  Pipette,
  Redo2,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

type ToolMode = 'brush' | 'rect' | 'eraser' | 'clone';
type RemovalMethod = 'smart-inpaint' | 'texture-patch' | 'semi-transparent';

function inpaintEdgeDiffusion(
  srcData: Uint8ClampedArray,
  mask: Uint8Array,
  w: number,
  h: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(srcData);
  const known = new Uint8Array(w * h);
  const frontier: number[] = [];

  for (let i = 0; i < w * h; i++) {
    known[i] = mask[i] === 0 ? 1 : 0;
  }

  const dirs = [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1];

  // Collect initial boundary pixels inside mask touching known pixels
  const inQueue = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (known[idx]) continue;
      for (const d of dirs) {
        const nx = x + (d === -1 || d === -w - 1 || d === w - 1 ? -1 : d === 1 || d === -w + 1 || d === w + 1 ? 1 : 0);
        const ny = y + (d <= -w + 1 ? -1 : d >= w - 1 ? 1 : 0);
        if (nx >= 0 && nx < w && ny >= 0 && ny < h && known[ny * w + nx]) {
          frontier.push(idx);
          inQueue[idx] = 1;
          break;
        }
      }
    }
  }

  // BFS inward propagation using weighted known neighbors (8-neighborhood + radius 2)
  let head = 0;
  while (head < frontier.length) {
    const idx = frontier[head++];
    const x = idx % w;
    const y = (idx - x) / w;

    let sr = 0;
    let sg = 0;
    let sb = 0;
    let sw = 0;

    for (let dy = -2; dy <= 2; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= h) continue;
      for (let dx = -2; dx <= 2; dx++) {
        const nx = x + dx;
        if (nx < 0 || nx >= w || (dx === 0 && dy === 0)) continue;
        const nIdx = ny * w + nx;
        if (!known[nIdx]) continue;
        const weight = 1 / (dx * dx + dy * dy);
        const p = nIdx * 4;
        sr += out[p] * weight;
        sg += out[p + 1] * weight;
        sb += out[p + 2] * weight;
        sw += weight;
      }
    }

    if (sw > 0) {
      const p = idx * 4;
      out[p] = Math.round(sr / sw);
      out[p + 1] = Math.round(sg / sw);
      out[p + 2] = Math.round(sb / sw);
      out[p + 3] = 255;
      known[idx] = 1;
    }

    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= h) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        if (nx < 0 || nx >= w) continue;
        const nIdx = ny * w + nx;
        if (!known[nIdx] && !inQueue[nIdx]) {
          inQueue[nIdx] = 1;
          frontier.push(nIdx);
        }
      }
    }
  }

  // Multi-pass harmonic relaxation inside the masked region for seamless gradient continuity
  const temp = new Uint8ClampedArray(out);
  for (let pass = 0; pass < 18; pass++) {
    for (let i = 0; i < frontier.length; i++) {
      const idx = frontier[i];
      const x = idx % w;
      const y = (idx - x) / w;
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let count = 0;
      if (x > 0) {
        const p = (idx - 1) * 4;
        sr += out[p]; sg += out[p + 1]; sb += out[p + 2]; count++;
      }
      if (x < w - 1) {
        const p = (idx + 1) * 4;
        sr += out[p]; sg += out[p + 1]; sb += out[p + 2]; count++;
      }
      if (y > 0) {
        const p = (idx - w) * 4;
        sr += out[p]; sg += out[p + 1]; sb += out[p + 2]; count++;
      }
      if (y < h - 1) {
        const p = (idx + w) * 4;
        sr += out[p]; sg += out[p + 1]; sb += out[p + 2]; count++;
      }
      if (count > 0) {
        const p = idx * 4;
        temp[p] = Math.round(sr / count);
        temp[p + 1] = Math.round(sg / count);
        temp[p + 2] = Math.round(sb / count);
      }
    }
    for (let i = 0; i < frontier.length; i++) {
      const p = frontier[i] * 4;
      out[p] = temp[p];
      out[p + 1] = temp[p + 1];
      out[p + 2] = temp[p + 2];
    }
  }

  return out;
}

function inpaintTexturePatch(
  srcData: Uint8ClampedArray,
  mask: Uint8Array,
  w: number,
  h: number
): Uint8ClampedArray {
  // Start with diffusion base so partial neighborhoods have reasonable guesses
  const base = inpaintEdgeDiffusion(srcData, mask, w, h);
  const out = new Uint8ClampedArray(base);
  const origKnown = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) origKnown[i] = mask[i] === 0 ? 1 : 0;

  // Find bounding box of mask
  let minX = w, minY = h, maxX = 0, maxY = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x]) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (minX > maxX) return out;

  const searchPad = Math.max(24, Math.min(70, Math.round(Math.max(maxX - minX, maxY - minY) * 0.9)));
  const sMinX = Math.max(3, minX - searchPad);
  const sMaxX = Math.min(w - 4, maxX + searchPad);
  const sMinY = Math.max(3, minY - searchPad);
  const sMaxY = Math.min(h - 4, maxY + searchPad);

  // Collect clean candidate patch centers outside the mask
  const candidates: number[] = [];
  const step = Math.max(2, Math.floor(Math.max(sMaxX - sMinX, sMaxY - sMinY) / 38));
  for (let y = sMinY; y <= sMaxY; y += step) {
    for (let x = sMinX; x <= sMaxX; x += step) {
      let clean = true;
      for (let dy = -2; dy <= 2 && clean; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (!origKnown[(y + dy) * w + (x + dx)]) {
            clean = false;
            break;
          }
        }
      }
      if (clean) candidates.push(y * w + x);
    }
  }

  if (candidates.length === 0) return out;

  // Fill masked region in 3x3 blocks by best neighborhood SSD match
  const filled = new Uint8Array(origKnown);
  for (let y = minY; y <= maxY; y += 3) {
    for (let x = minX; x <= maxX; x += 3) {
      const centerIdx = y * w + x;
      if (origKnown[centerIdx]) continue;

      let bestCand = candidates[0];
      let bestErr = Infinity;

      for (let ci = 0; ci < candidates.length; ci++) {
        const cIdx = candidates[ci];
        const cx = cIdx % w;
        const cy = (cIdx - cx) / w;
        let err = 0;
        let samples = 0;

        for (let dy = -3; dy <= 3; dy += 2) {
          const ty = y + dy;
          const sy = cy + dy;
          if (ty < 0 || ty >= h || sy < 0 || sy >= h) continue;
          for (let dx = -3; dx <= 3; dx += 2) {
            const tx = x + dx;
            const sx = cx + dx;
            if (tx < 0 || tx >= w || sx < 0 || sx >= w) continue;
            const tIdx = ty * w + tx;
            if (!filled[tIdx]) continue;
            const tp = tIdx * 4;
            const sp = (sy * w + sx) * 4;
            const dr = out[tp] - srcData[sp];
            const dg = out[tp + 1] - srcData[sp + 1];
            const db = out[tp + 2] - srcData[sp + 2];
            err += dr * dr + dg * dg + db * db;
            samples++;
          }
        }

        const normErr = samples > 0 ? err / samples : Infinity;
        if (normErr < bestErr) {
          bestErr = normErr;
          bestCand = cIdx;
        }
      }

      const bx = bestCand % w;
      const by = (bestCand - bx) / w;
      for (let dy = -1; dy <= 1; dy++) {
        const ty = y + dy;
        const sy = by + dy;
        if (ty < 0 || ty >= h || sy < 0 || sy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const tx = x + dx;
          const sx = bx + dx;
          if (tx < 0 || tx >= w || sx < 0 || sx >= w) continue;
          const tIdx = ty * w + tx;
          if (mask[tIdx]) {
            const tp = tIdx * 4;
            const sp = (sy * w + sx) * 4;
            // Blend 75% texture patch + 25% smooth diffusion base for seamless join
            out[tp] = Math.round(srcData[sp] * 0.75 + base[tp] * 0.25);
            out[tp + 1] = Math.round(srcData[sp + 1] * 0.75 + base[tp + 1] * 0.25);
            out[tp + 2] = Math.round(srcData[sp + 2] * 0.75 + base[tp + 2] * 0.25);
            filled[tIdx] = 1;
          }
        }
      }
    }
  }

  return out;
}

function neutralizeSemiTransparentWatermark(
  srcData: Uint8ClampedArray,
  mask: Uint8Array,
  w: number,
  h: number,
  strengthPct: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(srcData);

  // Measure average RGB of immediate clean border vs masked region
  let borderR = 0, borderG = 0, borderB = 0, borderCount = 0;
  let maskR = 0, maskG = 0, maskB = 0, maskCount = 0;

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      const p = idx * 4;
      if (mask[idx]) {
        maskR += srcData[p];
        maskG += srcData[p + 1];
        maskB += srcData[p + 2];
        maskCount++;
      } else {
        if (mask[idx - 1] || mask[idx + 1] || mask[idx - w] || mask[idx + w]) {
          borderR += srcData[p];
          borderG += srcData[p + 1];
          borderB += srcData[p + 2];
          borderCount++;
        }
      }
    }
  }

  if (maskCount === 0 || borderCount === 0) return out;

  const avgBorderLum = (borderR * 0.299 + borderG * 0.587 + borderB * 0.114) / borderCount;
  const avgMaskLum = (maskR * 0.299 + maskG * 0.587 + maskB * 0.114) / maskCount;
  const isLightWatermark = avgMaskLum >= avgBorderLum;
  const alpha = Math.max(0.12, Math.min(0.65, (Math.abs(avgMaskLum - avgBorderLum) / 180) * (strengthPct / 100)));
  const wmVal = isLightWatermark ? 255 : 0;

  // Apply inverse alpha unblending inside mask guided by local luminance delta
  for (let i = 0; i < w * h; i++) {
    if (!mask[i]) continue;
    const p = i * 4;
    const pixLum = 0.299 * srcData[p] + 0.587 * srcData[p + 1] + 0.114 * srcData[p + 2];
    const diff = isLightWatermark ? pixLum - avgBorderLum : avgBorderLum - pixLum;
    if (diff > 4) {
      const localAlpha = Math.min(0.75, alpha * Math.min(1.6, diff / Math.max(12, Math.abs(avgMaskLum - avgBorderLum))));
      const denom = Math.max(0.25, 1 - localAlpha);
      out[p] = Math.max(0, Math.min(255, Math.round((srcData[p] - localAlpha * wmVal) / denom)));
      out[p + 1] = Math.max(0, Math.min(255, Math.round((srcData[p + 1] - localAlpha * wmVal) / denom)));
      out[p + 2] = Math.max(0, Math.min(255, Math.round((srcData[p + 2] - localAlpha * wmVal) / denom)));
    }
  }

  return out;
}

export default function ImageWatermarkRemover() {
  const [hasImage, setHasImage] = useState(false);
  const [fileName, setFileName] = useState('cleaned-image');
  const [imgSize, setImgSize] = useState({ w: 0, h: 0 });
  const [toolMode, setToolMode] = useState<ToolMode>('brush');
  const [method, setMethod] = useState<RemovalMethod>('smart-inpaint');
  const [brushSize, setBrushSize] = useState(28);
  const [alphaStrength, setAlphaStrength] = useState(100);
  const [zoom, setZoom] = useState(1);
  const [compareOriginal, setCompareOriginal] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [maskCount, setMaskCount] = useState(0);
  const [cloneSource, setCloneSource] = useState<{ x: number; y: number } | null>(null);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [historyLen, setHistoryLen] = useState(0);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const displayCanvasRef = useRef<HTMLCanvasElement>(null);
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const originalDataRef = useRef<ImageData | null>(null);
  const historyRef = useRef<ImageData[]>([]);
  const rectStartRef = useRef<{ x: number; y: number } | null>(null);
  const rectPreviewRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const paintingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const cloneOffsetRef = useRef<{ dx: number; dy: number } | null>(null);

  const redrawComposite = () => {
    const canvas = displayCanvasRef.current;
    if (!canvas || historyRef.current.length === 0 || historyIndex < 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const activeData =
      compareOriginal && originalDataRef.current
        ? originalDataRef.current
        : historyRef.current[historyIndex];

    ctx.putImageData(activeData, 0, 0);

    if (!compareOriginal && maskCanvasRef.current) {
      ctx.save();
      ctx.globalAlpha = 0.45;
      ctx.drawImage(maskCanvasRef.current, 0, 0);
      ctx.restore();
    }

    if (rectPreviewRef.current && !compareOriginal) {
      const r = rectPreviewRef.current;
      ctx.save();
      ctx.fillStyle = 'rgba(232, 80, 26, 0.35)';
      ctx.strokeStyle = '#e8501a';
      ctx.lineWidth = Math.max(2, Math.round(canvas.width / 350));
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeRect(r.x, r.y, r.w, r.h);
      ctx.restore();
    }

    if (toolMode === 'clone' && cloneSource && !compareOriginal) {
      ctx.save();
      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = Math.max(2, Math.round(canvas.width / 300));
      ctx.beginPath();
      ctx.arc(cloneSource.x, cloneSource.y, Math.max(8, brushSize / 2), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  };

  useEffect(() => {
    redrawComposite();
  });

  const updateMaskStats = () => {
    const mc = maskCanvasRef.current;
    if (!mc) {
      setMaskCount(0);
      return;
    }
    const ctx = mc.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    const d = ctx.getImageData(0, 0, mc.width, mc.height).data;
    let count = 0;
    for (let i = 3; i < d.length; i += 16) {
      if (d[i] > 20) count++;
    }
    setMaskCount(count);
  };

  const handleFile = (file: File | undefined | null) => {
    if (!file || !file.type.startsWith('image/')) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth;
      const h = img.naturalHeight;

      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      const oCtx = off.getContext('2d', { willReadFrequently: true });
      if (!oCtx) return;
      oCtx.drawImage(img, 0, 0, w, h);
      const imgData = oCtx.getImageData(0, 0, w, h);

      const mc = document.createElement('canvas');
      mc.width = w;
      mc.height = h;
      maskCanvasRef.current = mc;

      originalDataRef.current = imgData;
      historyRef.current = [new ImageData(new Uint8ClampedArray(imgData.data), w, h)];
      setHistoryIndex(0);
      setHistoryLen(1);
      setImgSize({ w, h });
      setFileName(file.name.replace(/\.[^.]+$/, '') || 'cleaned-image');
      setHasImage(true);
      setMaskCount(0);
      setCloneSource(null);
      setZoom(1);
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = displayCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const drawMaskStroke = (from: { x: number; y: number }, to: { x: number; y: number }, erase: boolean) => {
    const mc = maskCanvasRef.current;
    if (!mc) return;
    const ctx = mc.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = brushSize;
    if (erase) {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = 'rgba(0,0,0,1)';
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = '#e8501a';
    }
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ctx.restore();
    redrawComposite();
  };

  const applyCloneBrushAt = (pt: { x: number; y: number }, workData: ImageData) => {
    if (!cloneOffsetRef.current) return;
    const r = Math.max(2, Math.round(brushSize / 2));
    const w = workData.width;
    const h = workData.height;
    const d = workData.data;
    const srcSnap = historyRef.current[historyIndex].data;

    for (let dy = -r; dy <= r; dy++) {
      const ty = Math.round(pt.y + dy);
      const sy = Math.round(pt.y + cloneOffsetRef.current.dy + dy);
      if (ty < 0 || ty >= h || sy < 0 || sy >= h) continue;
      for (let dx = -r; dx <= r; dx++) {
        const dist2 = dx * dx + dy * dy;
        if (dist2 > r * r) continue;
        const tx = Math.round(pt.x + dx);
        const sx = Math.round(pt.x + cloneOffsetRef.current.dx + dx);
        if (tx < 0 || tx >= w || sx < 0 || sx >= w) continue;

        const feather = Math.min(1, (1 - Math.sqrt(dist2) / r) * 1.8);
        const tp = (ty * w + tx) * 4;
        const sp = (sy * w + sx) * 4;
        d[tp] = Math.round(srcSnap[sp] * feather + d[tp] * (1 - feather));
        d[tp + 1] = Math.round(srcSnap[sp + 1] * feather + d[tp + 1] * (1 - feather));
        d[tp + 2] = Math.round(srcSnap[sp + 2] * feather + d[tp + 2] * (1 - feather));
      }
    }
  };

  const cloneBufferRef = useRef<ImageData | null>(null);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!hasImage || compareOriginal) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getCanvasPoint(e);

    if (toolMode === 'clone') {
      if (e.altKey || !cloneSource) {
        setCloneSource(pt);
        return;
      }
      paintingRef.current = true;
      cloneOffsetRef.current = { dx: cloneSource.x - pt.x, dy: cloneSource.y - pt.y };
      const cur = historyRef.current[historyIndex];
      cloneBufferRef.current = new ImageData(new Uint8ClampedArray(cur.data), cur.width, cur.height);
      applyCloneBrushAt(pt, cloneBufferRef.current);
      displayCanvasRef.current?.getContext('2d')?.putImageData(cloneBufferRef.current, 0, 0);
      return;
    }

    if (toolMode === 'rect') {
      rectStartRef.current = pt;
      rectPreviewRef.current = { x: pt.x, y: pt.y, w: 0, h: 0 };
      redrawComposite();
      return;
    }

    paintingRef.current = true;
    lastPointRef.current = pt;
    drawMaskStroke(pt, pt, toolMode === 'eraser');
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!hasImage) return;
    const pt = getCanvasPoint(e);

    if (toolMode === 'clone' && paintingRef.current && cloneBufferRef.current) {
      applyCloneBrushAt(pt, cloneBufferRef.current);
      displayCanvasRef.current?.getContext('2d')?.putImageData(cloneBufferRef.current, 0, 0);
      return;
    }

    if (toolMode === 'rect' && rectStartRef.current) {
      const sx = rectStartRef.current.x;
      const sy = rectStartRef.current.y;
      rectPreviewRef.current = {
        x: Math.min(sx, pt.x),
        y: Math.min(sy, pt.y),
        w: Math.abs(pt.x - sx),
        h: Math.abs(pt.y - sy),
      };
      redrawComposite();
      return;
    }

    if (paintingRef.current && lastPointRef.current) {
      drawMaskStroke(lastPointRef.current, pt, toolMode === 'eraser');
      lastPointRef.current = pt;
    }
  };

  const handlePointerUp = () => {
    if (toolMode === 'clone' && paintingRef.current && cloneBufferRef.current) {
      const nextHistory = historyRef.current.slice(0, historyIndex + 1);
      nextHistory.push(cloneBufferRef.current);
      historyRef.current = nextHistory;
      setHistoryIndex(nextHistory.length - 1);
      setHistoryLen(nextHistory.length);
      cloneBufferRef.current = null;
      paintingRef.current = false;
      return;
    }

    if (toolMode === 'rect' && rectPreviewRef.current) {
      const mc = maskCanvasRef.current;
      const r = rectPreviewRef.current;
      if (mc && r.w > 2 && r.h > 2) {
        const ctx = mc.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#e8501a';
          ctx.fillRect(r.x, r.y, r.w, r.h);
        }
      }
      rectStartRef.current = null;
      rectPreviewRef.current = null;
      updateMaskStats();
      redrawComposite();
      return;
    }

    if (paintingRef.current) {
      paintingRef.current = false;
      lastPointRef.current = null;
      updateMaskStats();
    }
  };

  const clearMask = () => {
    const mc = maskCanvasRef.current;
    if (!mc) return;
    const ctx = mc.getContext('2d');
    ctx?.clearRect(0, 0, mc.width, mc.height);
    setMaskCount(0);
    redrawComposite();
  };

  const applyRemoval = async () => {
    const mc = maskCanvasRef.current;
    if (!mc || historyIndex < 0 || maskCount === 0) return;
    setProcessing(true);

    await new Promise((r) => window.setTimeout(r, 25));

    try {
      const current = historyRef.current[historyIndex];
      const w = current.width;
      const h = current.height;
      const mCtx = mc.getContext('2d', { willReadFrequently: true });
      if (!mCtx) return;

      const mData = mCtx.getImageData(0, 0, w, h).data;
      const mask = new Uint8Array(w * h);
      let any = false;
      for (let i = 0; i < w * h; i++) {
        if (mData[i * 4 + 3] > 20) {
          mask[i] = 1;
          any = true;
        }
      }
      if (!any) return;

      let resultBytes: Uint8ClampedArray;
      if (method === 'texture-patch') {
        resultBytes = inpaintTexturePatch(current.data, mask, w, h);
      } else if (method === 'semi-transparent') {
        resultBytes = neutralizeSemiTransparentWatermark(current.data, mask, w, h, alphaStrength);
      } else {
        resultBytes = inpaintEdgeDiffusion(current.data, mask, w, h);
      }

      const nextImg = new ImageData(new Uint8ClampedArray(resultBytes), w, h);
      const nextHist = historyRef.current.slice(0, historyIndex + 1);
      nextHist.push(nextImg);
      historyRef.current = nextHist;
      setHistoryIndex(nextHist.length - 1);
      setHistoryLen(nextHist.length);

      // Clear mask after applying so user immediately sees clean result
      mCtx.clearRect(0, 0, w, h);
      setMaskCount(0);
    } finally {
      setProcessing(false);
    }
  };

  const handleDownload = (fmt: 'png' | 'jpeg' | 'webp') => {
    if (historyIndex < 0) return;
    const active = historyRef.current[historyIndex];
    const c = document.createElement('canvas');
    c.width = active.width;
    c.height = active.height;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.putImageData(active, 0, 0);
    const mime = fmt === 'jpeg' ? 'image/jpeg' : fmt === 'webp' ? 'image/webp' : 'image/png';
    const url = c.toDataURL(mime, 0.96);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName}-no-watermark.${fmt === 'jpeg' ? 'jpg' : fmt}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {!hasImage ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingFile(true);
          }}
          onDragLeave={() => setIsDraggingFile(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingFile(false);
            handleFile(e.dataTransfer.files?.[0]);
          }}
          className={`w-full max-w-lg mx-auto border-2 border-dashed rounded-2xl px-5 py-7 text-center transition-all cursor-pointer relative group ${
            isDraggingFile
              ? 'border-accent bg-accent/10'
              : 'border-border bg-bg-secondary/35 hover:border-accent/60 hover:bg-bg-secondary/60'
          }`}
        >
          <input
            type="file"
            accept="image/*"
            onChange={(e) => {
              handleFile(e.target.files?.[0]);
              e.target.value = '';
            }}
            aria-label="Upload image to remove watermark"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          <div className="flex flex-col items-center">
            <div className="w-11 h-11 bg-accent/10 text-accent rounded-xl mb-3 flex items-center justify-center group-hover:scale-105 transition-transform">
              <Sparkles className="w-5 h-5" />
            </div>
            <p className="font-bold text-base text-text-primary mb-1">
              Select or Drop an Image
            </p>
            <p className="text-text-muted text-xs mb-3.5">
              Paint over text watermarks, logos, timestamps, or blemishes to remove them with edge-aware inpainting & texture cloning
            </p>
            <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent group-hover:bg-accent-hover text-white text-sm font-semibold shadow-sm transition-colors">
              <Upload className="w-4 h-4" /> Select Image
            </span>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
          {/* Controls */}
          <div className="lg:col-span-4 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm order-2 lg:order-1">
            <h3 className="font-bold text-base flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-accent" /> Removal Tools
            </h3>

            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'brush', label: 'Brush Mask', icon: Brush },
                { id: 'rect', label: 'Box Select', icon: Square },
                { id: 'eraser', label: 'Erase Mask', icon: Eraser },
                { id: 'clone', label: 'Clone Stamp', icon: Pipette },
              ].map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setToolMode(t.id as ToolMode)}
                    className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2 transition-all ${
                      toolMode === t.id
                        ? 'border-accent bg-accent/10 text-accent'
                        : 'border-border bg-bg-secondary/40 text-text-primary'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" /> {t.label}
                  </button>
                );
              })}
            </div>

            {toolMode === 'clone' && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
                <span>
                  {cloneSource
                    ? 'Source picked! Drag over watermark to clone (Alt+Click to re-pick).'
                    : 'Click a clean area on the image first to set clone source.'}
                </span>
                {cloneSource && (
                  <button
                    type="button"
                    onClick={() => setCloneSource(null)}
                    className="underline font-bold shrink-0"
                  >
                    Re-pick
                  </button>
                )}
              </div>
            )}

            <div>
              <label className="fl flex justify-between text-xs mb-1">
                <span>Brush Size</span>
                <span>{brushSize}px</span>
              </label>
              <input
                type="range"
                min={6}
                max={120}
                value={brushSize}
                onChange={(e) => setBrushSize(Number(e.target.value))}
                className="w-full accent-accent"
              />
            </div>

            <div className="space-y-1.5">
              <label className="fl">Removal Algorithm</label>
              <select
                className="fi w-full text-xs font-medium"
                value={method}
                onChange={(e) => setMethod(e.target.value as RemovalMethod)}
              >
                <option value="smart-inpaint">Smart Edge-Aware Inpaint (Text, Logos, Sky/Walls)</option>
                <option value="texture-patch">Texture Patch Clone (Grass, Wood, Skin, Fabric)</option>
                <option value="semi-transparent">Semi-Transparent Watermark Neutralizer</option>
              </select>
            </div>

            {method === 'semi-transparent' && (
              <div>
                <label className="fl flex justify-between text-xs mb-1">
                  <span>Neutralize Strength</span>
                  <span>{alphaStrength}%</span>
                </label>
                <input
                  type="range"
                  min={40}
                  max={160}
                  value={alphaStrength}
                  onChange={(e) => setAlphaStrength(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void applyRemoval()}
                disabled={processing || maskCount === 0}
                className="btn bp flex-1 gap-2"
              >
                {processing ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                {processing ? 'Removing...' : 'Remove Watermark'}
              </button>
              <button
                type="button"
                onClick={clearMask}
                disabled={maskCount === 0}
                title="Clear painted mask"
                className="btn bs px-3"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1">
              <button
                type="button"
                disabled={historyIndex <= 0}
                onClick={() => setHistoryIndex((i) => Math.max(0, i - 1))}
                className="btn bs text-xs gap-1"
              >
                <Undo2 className="w-3.5 h-3.5" /> Undo
              </button>
              <button
                type="button"
                disabled={historyIndex >= historyLen - 1}
                onClick={() => setHistoryIndex((i) => Math.min(historyLen - 1, i + 1))}
                className="btn bs text-xs gap-1"
              >
                <Redo2 className="w-3.5 h-3.5" /> Redo
              </button>
              <button
                type="button"
                onPointerDown={() => setCompareOriginal(true)}
                onPointerUp={() => setCompareOriginal(false)}
                onPointerLeave={() => setCompareOriginal(false)}
                className="btn bs text-xs gap-1"
              >
                <Eye className="w-3.5 h-3.5" /> Hold Orig
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1">
              <button type="button" onClick={() => handleDownload('png')} className="btn bp text-xs gap-1">
                <Download className="w-3.5 h-3.5" /> PNG
              </button>
              <button type="button" onClick={() => handleDownload('jpeg')} className="btn bs text-xs gap-1">
                <Download className="w-3.5 h-3.5" /> JPG
              </button>
              <button type="button" onClick={() => handleDownload('webp')} className="btn bs text-xs gap-1">
                <Download className="w-3.5 h-3.5" /> WebP
              </button>
            </div>
          </div>

          {/* Interactive Canvas */}
          <div className="lg:col-span-8 bg-surface border border-border rounded-2xl p-4 sm:p-5 flex flex-col gap-3 shadow-sm order-1 lg:order-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-text-secondary">
                {imgSize.w} × {imgSize.h} px • {maskCount > 0 ? 'Mask ready — click Remove Watermark' : 'Highlight watermark area'}
              </span>
              <div className="flex items-center gap-2">
                <div className="flex items-center bg-bg-secondary border border-border rounded-lg p-0.5">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100))}
                    className="p-1.5 rounded hover:bg-surface"
                    aria-label="Zoom out"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-2 text-xs font-semibold">{Math.round(zoom * 100)}%</span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(3.5, Math.round((z + 0.25) * 100) / 100))}
                    className="p-1.5 rounded hover:bg-surface"
                    aria-label="Zoom in"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setHasImage(false);
                    historyRef.current = [];
                    originalDataRef.current = null;
                    setHistoryIndex(-1);
                    setHistoryLen(0);
                  }}
                  className="btn bs px-3 py-1.5 text-xs gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> New Image
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto bg-bg-secondary/60 rounded-xl p-3 sm:p-4 max-h-[600px] flex items-center justify-center">
              <div
                style={{
                  width: zoom === 1 ? '100%' : `${Math.round(zoom * 100)}%`,
                  maxWidth: zoom === 1 ? '100%' : 'none',
                }}
                className="flex justify-center"
              >
                <canvas
                  ref={displayCanvasRef}
                  width={imgSize.w}
                  height={imgSize.h}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  className="max-w-full max-h-[540px] w-auto h-auto rounded-lg shadow-xl cursor-crosshair touch-none"
                  style={zoom > 1 ? { maxHeight: 'none', width: '100%' } : undefined}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
