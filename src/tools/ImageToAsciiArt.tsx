import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Code,
  Copy,
  Download,
  Eye,
  FileCode2,
  Image as ImageIcon,
  Maximize2,
  Palette,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Type,
  Upload,
  Wand2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

type RampPreset =
  | 'detailed'
  | 'half-block'
  | 'standard'
  | 'minimal'
  | 'blocks'
  | 'braille'
  | 'binary'
  | 'custom';

type StyleThemeId =
  | 'full-color-dark'
  | 'full-color-light'
  | 'dark-terminal'
  | 'light-paper'
  | 'matrix-green'
  | 'cyberpunk'
  | 'retro-amber'
  | 'gameboy'
  | 'blueprint'
  | 'custom';

type ControlTab = 'style' | 'adjust' | 'fx';
type ViewTab = 'canvas' | 'text';
type EdgeMode = 'none' | 'contour' | 'sketch';

const RAMPS: Record<Exclude<RampPreset, 'custom' | 'half-block'>, string> = {
  detailed: '$@B%8&WM#*oahkbdpqwmZO0QLCJUYXzcvunxrjft/\\|()1{}[]?-_+~<>i!lI;:,"^`\'. ',
  standard: '@%#*+=-:. ',
  minimal: 'MWNXK0Okxdolc:;,\'.. ',
  blocks: '█▓▒░ ',
  braille: '⣿⣷⣯⣟⡿⢿⣻⣽⣶⣦⣤⣀ ',
  binary: '01 ',
};

const STYLE_THEMES: {
  id: StyleThemeId;
  label: string;
  bg: string;
  fg: string;
  isColor: boolean;
}[] = [
  { id: 'full-color-dark', label: 'True Color Dark', bg: '#090d16', fg: '#f8fafc', isColor: true },
  { id: 'full-color-light', label: 'True Color Light', bg: '#ffffff', fg: '#111827', isColor: true },
  { id: 'dark-terminal', label: 'Dark Terminal', bg: '#0b0f17', fg: '#f8fafc', isColor: false },
  { id: 'light-paper', label: 'Crisp Paper', bg: '#ffffff', fg: '#111827', isColor: false },
  { id: 'matrix-green', label: 'Matrix Green', bg: '#050b06', fg: '#22c55e', isColor: false },
  { id: 'cyberpunk', label: 'Cyberpunk Neon', bg: '#0b0518', fg: '#38bdf8', isColor: false },
  { id: 'retro-amber', label: 'Retro Amber', bg: '#120c04', fg: '#f59e0b', isColor: false },
  { id: 'gameboy', label: 'GameBoy DMG', bg: '#0f380f', fg: '#9bbc0f', isColor: false },
  { id: 'blueprint', label: 'Blueprint Cyan', bg: '#082f49', fg: '#bae6fd', isColor: false },
  { id: 'custom', label: 'Custom Colors', bg: '#0f172a', fg: '#e2e8f0', isColor: false },
];

interface AsciiCell {
  ch: string;
  r: number;
  g: number;
  b: number;
  br?: number;
  bg?: number;
  bb?: number;
}

interface ImageToAsciiArtProps {
  onDownloaded?: () => void;
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

function applyGradingAndSharpen(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  sharpnessPct: number,
  contrast: number,
  brightness: number,
  gamma: number,
  saturationPct: number,
  bgFill: number
): Float32Array {
  const graded = new Float32Array(w * h * 3);
  const sat = saturationPct / 100;
  const invGamma = 1 / Math.max(0.25, gamma);

  for (let i = 0; i < w * h; i++) {
    const p4 = i * 4;
    const p3 = i * 3;
    const a = src[p4 + 3] / 255;

    let r = src[p4] * a + bgFill * (1 - a);
    let g = src[p4 + 1] * a + bgFill * (1 - a);
    let b = src[p4 + 2] * a + bgFill * (1 - a);

    r = 255 * Math.pow(Math.max(0, Math.min(1, r / 255)), invGamma);
    g = 255 * Math.pow(Math.max(0, Math.min(1, g / 255)), invGamma);
    b = 255 * Math.pow(Math.max(0, Math.min(1, b / 255)), invGamma);

    r = (r - 128) * contrast + 128 + brightness;
    g = (g - 128) * contrast + 128 + brightness;
    b = (b - 128) * contrast + 128 + brightness;

    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    r = lum + (r - lum) * sat;
    g = lum + (g - lum) * sat;
    b = lum + (b - lum) * sat;

    graded[p3] = clamp255(r);
    graded[p3 + 1] = clamp255(g);
    graded[p3 + 2] = clamp255(b);
  }

  if (sharpnessPct <= 0 || w < 3 || h < 3) return graded;

  const amount = (sharpnessPct / 100) * 1.45;
  const out = new Float32Array(graded.length);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 3;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
        out[idx] = graded[idx];
        out[idx + 1] = graded[idx + 1];
        out[idx + 2] = graded[idx + 2];
        continue;
      }
      const up = ((y - 1) * w + x) * 3;
      const dn = ((y + 1) * w + x) * 3;
      const lf = (y * w + (x - 1)) * 3;
      const rt = (y * w + (x + 1)) * 3;

      for (let c = 0; c < 3; c++) {
        const blur =
          (graded[idx + c] * 4 +
            graded[up + c] +
            graded[dn + c] +
            graded[lf + c] +
            graded[rt + c]) /
          8;
        const val = graded[idx + c] + (graded[idx + c] - blur) * amount;
        out[idx + c] = clamp255(val);
      }
    }
  }
  return out;
}

function getDirectionalEdgeChar(gx: number, gy: number): string {
  const angle = (Math.atan2(gy, gx) * 180) / Math.PI;
  const absAngle = ((angle % 180) + 180) % 180;
  if (absAngle < 22.5 || absAngle >= 157.5) return '|';
  if (absAngle < 67.5) return '/';
  if (absAngle < 112.5) return '-';
  return '\\';
}

export default function ImageToAsciiArt({ onDownloaded }: ImageToAsciiArtProps) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);
  const [fileName, setFileName] = useState('ascii-art');

  // Core studio controls
  const [controlTab, setControlTab] = useState<ControlTab>('style');
  const [columns, setColumns] = useState(160);
  const [rampPreset, setRampPreset] = useState<RampPreset>('detailed');
  const [customRamp, setCustomRamp] = useState('@#S%?*+;:,. ');
  const [styleTheme, setStyleTheme] = useState<StyleThemeId>('full-color-dark');
  const [customBg, setCustomBg] = useState('#0f172a');
  const [customFg, setCustomFg] = useState('#38bdf8');

  // Clarity & advanced adjustments
  const [sharpness, setSharpness] = useState(45);
  const [dithering, setDithering] = useState(true);
  const [invert, setInvert] = useState(false);
  const [contrast, setContrast] = useState(1.18);
  const [brightness, setBrightness] = useState(4);
  const [gamma, setGamma] = useState(1.0);
  const [saturation, setSaturation] = useState(130);
  const [photoUnderlay, setPhotoUnderlay] = useState(8);
  const [edgeMode, setEdgeMode] = useState<EdgeMode>('none');
  const [edgeThreshold, setEdgeThreshold] = useState(95);

  // Typography & FX
  const [charAspect, setCharAspect] = useState(0.54);
  const [lineSpacing, setLineSpacing] = useState(1.04);
  const [fontFamily, setFontFamily] = useState('"JetBrains Mono", Consolas, monospace');
  const [boldGlyphs, setBoldGlyphs] = useState(true);
  const [scanlines, setScanlines] = useState(false);
  const [glowAmount, setGlowAmount] = useState(0);
  const [framePadding, setFramePadding] = useState(16);
  const [captionText, setCaptionText] = useState('');

  // Viewport, Zoom, Pan & Compare
  const [viewTab, setViewTab] = useState<ViewTab>('canvas');
  const [zoomMode, setZoomMode] = useState<'fit' | 'custom'>('fit');
  const [zoom, setZoom] = useState(1);
  const [compareSplit, setCompareSplit] = useState(0);
  const [exportScale, setExportScale] = useState<1 | 2>(1);

  // Interaction states
  const [copiedText, setCopiedText] = useState(false);
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [downloadedNotice, setDownloadedNotice] = useState<string | null>(null);
  const [isPanning, setIsPanning] = useState(false);

  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const viewportScrollRef = useRef<HTMLDivElement>(null);
  const panStartRef = useRef<{ x: number; y: number; scrollLeft: number; scrollTop: number } | null>(null);

  useEffect(() => {
    return () => {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    };
  }, [imageUrl]);

  const activeTheme = useMemo(
    () => STYLE_THEMES.find((t) => t.id === styleTheme) || STYLE_THEMES[0],
    [styleTheme]
  );

  const bgColor = styleTheme === 'custom' ? customBg : activeTheme.bg;
  const fgColor = styleTheme === 'custom' ? customFg : activeTheme.fg;

  const isLightBackground = useMemo(() => {
    const hex = bgColor.replace('#', '');
    if (hex.length !== 6) return false;
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.55;
  }, [bgColor]);

  const activeRamp = useMemo(() => {
    if (rampPreset === 'half-block') return '▀';
    const raw = rampPreset === 'custom' ? customRamp || '@#*:. ' : RAMPS[rampPreset];
    return raw.length >= 2 ? raw : '@ ';
  }, [rampPreset, customRamp]);

  const handleFile = (file: File | undefined | null) => {
    if (!file || !file.type.startsWith('image/')) return;
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setImgEl(img);
      setImageUrl(url);
      setFileName(file.name.replace(/\.[^.]+$/, '') || 'ascii-art');
      setZoomMode('fit');
      setZoom(1);
    };
    img.src = url;
  };

  // One-click smart auto-levels enhancer
  const handleAutoEnhance = () => {
    if (!imgEl) return;
    const sampleW = 120;
    const sampleH = Math.max(40, Math.round((imgEl.naturalHeight / imgEl.naturalWidth) * sampleW));
    const c = document.createElement('canvas');
    c.width = sampleW;
    c.height = sampleH;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(imgEl, 0, 0, sampleW, sampleH);
    const data = ctx.getImageData(0, 0, sampleW, sampleH).data;

    const lums: number[] = [];
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 20) continue;
      lums.push(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]);
    }
    if (lums.length === 0) return;
    lums.sort((a, b) => a - b);
    const p2 = lums[Math.floor(lums.length * 0.02)];
    const p98 = lums[Math.floor(lums.length * 0.98)];
    const range = Math.max(24, p98 - p2);
    const mid = (p2 + p98) / 2;

    const newContrast = Math.max(0.95, Math.min(2.1, Number((225 / range).toFixed(2))));
    const newBrightness = Math.max(-50, Math.min(50, Math.round(128 - mid)));
    const avgLum = lums.reduce((s, v) => s + v, 0) / lums.length;
    const newGamma = avgLum < 95 ? 1.2 : avgLum > 175 ? 0.88 : 1.02;

    setContrast(newContrast);
    setBrightness(newBrightness);
    setGamma(newGamma);
    setSharpness(55);
    setSaturation(135);
  };

  // Quick look presets
  const applyPresetLook = (
    preset: 'hd-photo' | 'pixel-hd' | 'cyberpunk' | 'matrix' | 'sketch' | 'gameboy'
  ) => {
    if (preset === 'hd-photo') {
      setColumns(180);
      setRampPreset('detailed');
      setStyleTheme('full-color-dark');
      setSharpness(50);
      setDithering(true);
      setPhotoUnderlay(10);
      setEdgeMode('none');
      setGlowAmount(0);
      setScanlines(false);
    } else if (preset === 'pixel-hd') {
      setColumns(160);
      setRampPreset('half-block');
      setStyleTheme('full-color-dark');
      setSharpness(45);
      setPhotoUnderlay(0);
      setEdgeMode('none');
      setGlowAmount(0);
      setScanlines(false);
    } else if (preset === 'cyberpunk') {
      setColumns(150);
      setRampPreset('detailed');
      setStyleTheme('cyberpunk');
      setSharpness(55);
      setEdgeMode('contour');
      setEdgeThreshold(110);
      setGlowAmount(6);
      setScanlines(true);
      setPhotoUnderlay(0);
    } else if (preset === 'matrix') {
      setColumns(140);
      setRampPreset('binary');
      setStyleTheme('matrix-green');
      setSharpness(40);
      setEdgeMode('none');
      setGlowAmount(5);
      setScanlines(true);
      setPhotoUnderlay(0);
    } else if (preset === 'sketch') {
      setColumns(165);
      setRampPreset('detailed');
      setStyleTheme('light-paper');
      setEdgeMode('sketch');
      setEdgeThreshold(70);
      setSharpness(60);
      setPhotoUnderlay(0);
      setGlowAmount(0);
      setScanlines(false);
    } else if (preset === 'gameboy') {
      setColumns(115);
      setRampPreset('blocks');
      setStyleTheme('gameboy');
      setDithering(true);
      setEdgeMode('none');
      setPhotoUnderlay(0);
      setGlowAmount(0);
      setScanlines(true);
    }
  };

  const resetAdjustments = () => {
    setSharpness(45);
    setDithering(true);
    setContrast(1.18);
    setBrightness(4);
    setGamma(1.0);
    setSaturation(130);
    setPhotoUnderlay(8);
    setInvert(false);
    setEdgeMode('none');
    setEdgeThreshold(95);
  };

  // High-precision ASCII sampling engine
  const asciiGrid = useMemo<AsciiCell[][]>(() => {
    if (!imgEl) return [];
    const cols = Math.max(30, Math.min(320, columns));
    const isHalfBlock = rampPreset === 'half-block';

    const sampleRows = isHalfBlock
      ? Math.max(16, Math.round((imgEl.naturalHeight / imgEl.naturalWidth) * cols * charAspect * 2))
      : Math.max(12, Math.round((imgEl.naturalHeight / imgEl.naturalWidth) * cols * charAspect));

    const canvas = document.createElement('canvas');
    canvas.width = cols;
    canvas.height = sampleRows;
    const ctx = canvas.getContext('2d');
    if (!ctx) return [];

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(imgEl, 0, 0, cols, sampleRows);
    const raw = ctx.getImageData(0, 0, cols, sampleRows).data;

    const bgFill = isLightBackground ? 255 : 10;
    const graded = applyGradingAndSharpen(
      raw,
      cols,
      sampleRows,
      sharpness,
      contrast,
      brightness,
      gamma,
      saturation,
      bgFill
    );

    const grid: AsciiCell[][] = [];

    if (isHalfBlock) {
      for (let y = 0; y < sampleRows - 1; y += 2) {
        const row: AsciiCell[] = [];
        for (let x = 0; x < cols; x++) {
          const topIdx = (y * cols + x) * 3;
          const botIdx = ((y + 1) * cols + x) * 3;
          row.push({
            ch: '▀',
            r: Math.round(graded[topIdx]),
            g: Math.round(graded[topIdx + 1]),
            b: Math.round(graded[topIdx + 2]),
            br: Math.round(graded[botIdx]),
            bg: Math.round(graded[botIdx + 1]),
            bb: Math.round(graded[botIdx + 2]),
          });
        }
        grid.push(row);
      }
      return grid;
    }

    const rampLen = activeRamp.length;
    const lumBuf = new Float32Array(cols * sampleRows);
    for (let i = 0; i < cols * sampleRows; i++) {
      const p3 = i * 3;
      lumBuf[i] = (0.2126 * graded[p3] + 0.7152 * graded[p3 + 1] + 0.0722 * graded[p3 + 2]) / 255;
    }

    // Optional Sobel gradient computation for edge contour / pencil sketch mode
    const edgeMag = edgeMode !== 'none' ? new Float32Array(cols * sampleRows) : null;
    const edgeCharBuf = edgeMode !== 'none' ? new Array<string>(cols * sampleRows) : null;

    if (edgeMode !== 'none' && edgeMag && edgeCharBuf) {
      for (let y = 1; y < sampleRows - 1; y++) {
        for (let x = 1; x < cols - 1; x++) {
          const tl = lumBuf[(y - 1) * cols + (x - 1)] * 255;
          const tc = lumBuf[(y - 1) * cols + x] * 255;
          const tr = lumBuf[(y - 1) * cols + (x + 1)] * 255;
          const ml = lumBuf[y * cols + (x - 1)] * 255;
          const mr = lumBuf[y * cols + (x + 1)] * 255;
          const bl = lumBuf[(y + 1) * cols + (x - 1)] * 255;
          const bc = lumBuf[(y + 1) * cols + x] * 255;
          const br = lumBuf[(y + 1) * cols + (x + 1)] * 255;

          const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
          const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
          const mag = Math.hypot(gx, gy);
          const idx = y * cols + x;
          edgeMag[idx] = mag;
          edgeCharBuf[idx] = getDirectionalEdgeChar(gx, gy);
        }
      }
    }

    // Dithered tone mapping
    const workLum = new Float32Array(lumBuf);
    for (let y = 0; y < sampleRows; y++) {
      const row: AsciiCell[] = [];
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        const p3 = i * 3;
        const rawLum = Math.max(0, Math.min(1, workLum[i]));

        let mappedLum = isLightBackground ? rawLum : 1 - rawLum;
        if (invert) mappedLum = 1 - mappedLum;

        const qIdx = Math.max(0, Math.min(rampLen - 1, Math.round(mappedLum * (rampLen - 1))));
        const qLum = qIdx / Math.max(1, rampLen - 1);

        if (dithering && edgeMode !== 'sketch') {
          const targetRaw = isLightBackground
            ? invert
              ? 1 - qLum
              : qLum
            : invert
            ? qLum
            : 1 - qLum;
          const err = rawLum - targetRaw;
          if (x + 1 < cols) workLum[i + 1] += err * (7 / 16);
          if (y + 1 < sampleRows) {
            if (x - 1 >= 0) workLum[i + cols - 1] += err * (3 / 16);
            workLum[i + cols] += err * (5 / 16);
            if (x + 1 < cols) workLum[i + cols + 1] += err * (1 / 16);
          }
        }

        let ch = activeRamp[qIdx];
        if (edgeMode === 'sketch' && edgeMag && edgeCharBuf) {
          ch = edgeMag[i] > edgeThreshold ? edgeCharBuf[i] : ' ';
        } else if (edgeMode === 'contour' && edgeMag && edgeCharBuf && edgeMag[i] > edgeThreshold * 1.35) {
          ch = edgeCharBuf[i];
        }

        row.push({
          ch,
          r: Math.round(graded[p3]),
          g: Math.round(graded[p3 + 1]),
          b: Math.round(graded[p3 + 2]),
        });
      }
      grid.push(row);
    }

    return grid;
  }, [
    imgEl,
    columns,
    rampPreset,
    charAspect,
    isLightBackground,
    sharpness,
    contrast,
    brightness,
    gamma,
    saturation,
    activeRamp,
    invert,
    dithering,
    edgeMode,
    edgeThreshold,
  ]);

  const plainAsciiText = useMemo(
    () => asciiGrid.map((row) => row.map((c) => c.ch).join('')).join('\n'),
    [asciiGrid]
  );

  const getGlyphColor = useCallback(
    (cell: AsciiCell, rowFrac: number): string => {
      if (activeTheme.isColor) {
        return `rgb(${cell.r},${cell.g},${cell.b})`;
      }
      if (styleTheme === 'cyberpunk') {
        const r = Math.round(56 + rowFrac * 188);
        const g = Math.round(189 - rowFrac * 117);
        const b = Math.round(248 - rowFrac * 95);
        return `rgb(${r},${g},${b})`;
      }
      return fgColor;
    },
    [activeTheme.isColor, styleTheme, fgColor]
  );

  // Render crisp HD canvas (used for preview & PNG/JPG/WebP export)
  const renderAsciiToCanvas = useCallback(
    (targetCanvas: HTMLCanvasElement, targetWidthPx: number, splitPct = 0) => {
      if (asciiGrid.length === 0 || !imgEl) return;
      const rows = asciiGrid.length;
      const cols = asciiGrid[0].length;
      const pad = framePadding;
      const captionH = captionText.trim() ? 30 : 0;

      const usableW = Math.max(600, targetWidthPx - pad * 2);
      const cellW = usableW / cols;
      const fontSize = cellW / 0.6;
      const lineH =
        rampPreset === 'half-block' ? cellW * (1 / Math.max(0.38, charAspect)) * 0.54 : fontSize * lineSpacing;

      const artW = cols * cellW;
      const artH = rows * lineH;

      targetCanvas.width = Math.round(artW + pad * 2);
      targetCanvas.height = Math.round(artH + pad * 2 + captionH);

      const ctx = targetCanvas.getContext('2d');
      if (!ctx) return;

      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, targetCanvas.width, targetCanvas.height);

      // Subtle crisp photo underlay
      if (photoUnderlay > 0 && rampPreset !== 'half-block') {
        ctx.save();
        ctx.globalAlpha = photoUnderlay / 100;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(imgEl, pad, pad, artW, artH);
        ctx.restore();
      }

      if (rampPreset === 'half-block') {
        for (let r = 0; r < rows; r++) {
          const py = pad + r * lineH;
          const halfH = lineH / 2 + 0.5;
          for (let c = 0; c < cols; c++) {
            const cell = asciiGrid[r][c];
            const px = pad + c * cellW;
            ctx.fillStyle = `rgb(${cell.r},${cell.g},${cell.b})`;
            ctx.fillRect(px, py, cellW + 0.5, halfH);
            ctx.fillStyle = `rgb(${cell.br ?? cell.r},${cell.bg ?? cell.g},${cell.bb ?? cell.b})`;
            ctx.fillRect(px, py + lineH / 2, cellW + 0.5, halfH);
          }
        }
      } else {
        ctx.font = `${boldGlyphs ? 700 : 500} ${fontSize}px ${fontFamily}`;
        ctx.textBaseline = 'top';
        if (glowAmount > 0) {
          ctx.shadowBlur = glowAmount * (targetWidthPx / 1200);
        }

        for (let r = 0; r < rows; r++) {
          const rowFrac = r / Math.max(1, rows - 1);
          const py = pad + r * lineH;
          for (let c = 0; c < cols; c++) {
            const cell = asciiGrid[r][c];
            if (cell.ch === ' ') continue;
            const color = getGlyphColor(cell, rowFrac);
            ctx.fillStyle = color;
            if (glowAmount > 0) ctx.shadowColor = color;
            ctx.fillText(cell.ch, pad + c * cellW, py);
          }
        }
        ctx.shadowBlur = 0;
      }

      // Optional CRT Scanlines effect
      if (scanlines) {
        ctx.save();
        ctx.fillStyle = isLightBackground ? 'rgba(0,0,0,0.06)' : 'rgba(0,0,0,0.22)';
        for (let y = pad; y < pad + artH; y += 4) {
          ctx.fillRect(pad, y, artW, 1.5);
        }
        ctx.restore();
      }

      // Optional bottom caption signature
      if (captionText.trim()) {
        ctx.save();
        ctx.fillStyle = fgColor;
        ctx.globalAlpha = 0.85;
        ctx.font = `600 ${Math.max(12, Math.round(targetWidthPx * 0.011))}px ${fontFamily}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(captionText.trim(), targetCanvas.width / 2, pad + artH + captionH / 2 + 2);
        ctx.restore();
      }

      // Before/After split compare overlay (preview only)
      if (splitPct > 0) {
        const splitX = pad + (artW * splitPct) / 100;
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, splitX, targetCanvas.height);
        ctx.clip();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(imgEl, pad, pad, artW, artH);
        ctx.restore();

        ctx.save();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(splitX, pad);
        ctx.lineTo(splitX, pad + artH);
        ctx.stroke();

        ctx.fillStyle = '#0f172a';
        ctx.fillRect(splitX - 38, pad + 10, 76, 22);
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('ORIGINAL', splitX, pad + 21);
        ctx.restore();
      }
    },
    [
      asciiGrid,
      imgEl,
      framePadding,
      captionText,
      rampPreset,
      charAspect,
      lineSpacing,
      bgColor,
      fgColor,
      photoUnderlay,
      boldGlyphs,
      fontFamily,
      glowAmount,
      scanlines,
      isLightBackground,
      getGlyphColor,
    ]
  );

  useEffect(() => {
    if (viewTab !== 'canvas' || !previewCanvasRef.current || asciiGrid.length === 0) return;
    renderAsciiToCanvas(previewCanvasRef.current, 1400, compareSplit);
  }, [viewTab, asciiGrid, compareSplit, zoomMode, renderAsciiToCanvas]);

  const markDownloaded = (label: string) => {
    setDownloadedNotice(label);
    onDownloaded?.();
  };

  // Zoom Helpers
  const zoomOut = () => {
    const base = zoomMode === 'fit' ? 1 : zoom;
    setZoomMode('custom');
    setZoom(Math.max(0.25, Math.round((base - 0.25) * 100) / 100));
  };

  const zoomIn = () => {
    const base = zoomMode === 'fit' ? 1 : zoom;
    setZoomMode('custom');
    setZoom(Math.min(4, Math.round((base + 0.25) * 100) / 100));
  };

  const setZoomFit = () => {
    setZoomMode('fit');
    setZoom(1);
    if (viewportScrollRef.current) {
      viewportScrollRef.current.scrollTop = 0;
      viewportScrollRef.current.scrollLeft = 0;
    }
  };

  const setZoomPercent = (pct: number) => {
    setZoomMode('custom');
    setZoom(pct / 100);
  };

  const handleViewportWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    setZoomMode('custom');
    setZoom((z) => {
      const delta = e.deltaY < 0 ? 0.15 : -0.15;
      return Math.max(0.25, Math.min(4, Math.round((z + delta) * 100) / 100));
    });
  };

  const handleMouseDownPan = (e: React.MouseEvent<HTMLDivElement>) => {
    if (zoomMode === 'fit' || !viewportScrollRef.current) return;
    setIsPanning(true);
    panStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      scrollLeft: viewportScrollRef.current.scrollLeft,
      scrollTop: viewportScrollRef.current.scrollTop,
    };
  };

  const handleMouseMovePan = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isPanning || !panStartRef.current || !viewportScrollRef.current) return;
    const dx = e.clientX - panStartRef.current.x;
    const dy = e.clientY - panStartRef.current.y;
    viewportScrollRef.current.scrollLeft = panStartRef.current.scrollLeft - dx;
    viewportScrollRef.current.scrollTop = panStartRef.current.scrollTop - dy;
  };

  const stopPan = () => {
    setIsPanning(false);
    panStartRef.current = null;
  };

  // Exports
  const handleCopyText = async () => {
    if (!plainAsciiText) return;
    await navigator.clipboard.writeText(plainAsciiText);
    setCopiedText(true);
    markDownloaded('Copied ASCII text');
    setTimeout(() => setCopiedText(false), 1800);
  };

  const handleCopyMarkdown = async () => {
    if (!plainAsciiText) return;
    await navigator.clipboard.writeText(`\`\`\`txt\n${plainAsciiText}\n\`\`\``);
    setCopiedMarkdown(true);
    markDownloaded('Copied Markdown block');
    setTimeout(() => setCopiedMarkdown(false), 1800);
  };

  const handleDownloadTxt = () => {
    const blob = new Blob([plainAsciiText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName}-ascii.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    markDownloaded('Downloaded .TXT');
  };

  const handleDownloadHtml = () => {
    const escapeChar = (ch: string) =>
      ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch;

    const linesHtml = asciiGrid
      .map((row, rIdx) => {
        const rowFrac = rIdx / Math.max(1, asciiGrid.length - 1);
        return row
          .map((c) => {
            const color = getGlyphColor(c, rowFrac);
            if (rampPreset === 'half-block') {
              return `<span style="color:rgb(${c.r},${c.g},${c.b});background:rgb(${c.br ?? c.r},${c.bg ?? c.g},${c.bb ?? c.b})">▀</span>`;
            }
            return activeTheme.isColor || styleTheme === 'cyberpunk'
              ? `<span style="color:${color}">${escapeChar(c.ch)}</span>`
              : escapeChar(c.ch);
          })
          .join('');
      })
      .join('\n');

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${fileName} — HD ASCII Art</title>
<style>
  body { margin: 0; padding: ${framePadding}px; background: ${bgColor}; color: ${fgColor}; display: flex; flex-direction: column; align-items: center; }
  pre { font-family: ${fontFamily}; font-weight: ${boldGlyphs ? 700 : 500}; font-size: 8px; line-height: ${lineSpacing}; margin: 0; white-space: pre; ${glowAmount > 0 ? `text-shadow: 0 0 ${glowAmount}px currentColor;` : ''} }
  .cap { margin-top: 10px; font-family: ${fontFamily}; font-size: 12px; opacity: 0.85; }
</style>
</head>
<body><pre>${linesHtml}</pre>${captionText.trim() ? `<div class="cap">${captionText.trim()}</div>` : ''}</body>
</html>`;

    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName}-ascii.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    markDownloaded('Downloaded .HTML');
  };

  const handleDownloadSvg = () => {
    if (asciiGrid.length === 0) return;
    const rows = asciiGrid.length;
    const cols = asciiGrid[0].length;
    const cellW = 7.2;
    const lineH = rampPreset === 'half-block' ? cellW * (1 / Math.max(0.38, charAspect)) * 0.54 : 12 * lineSpacing;
    const pad = framePadding;
    const captionH = captionText.trim() ? 24 : 0;
    const w = Math.ceil(cols * cellW + pad * 2);
    const h = Math.ceil(rows * lineH + pad * 2 + captionH);

    const escapeXml = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    const bodyParts: string[] = [];
    if (rampPreset === 'half-block') {
      for (let r = 0; r < rows; r++) {
        const py = (pad + r * lineH).toFixed(2);
        const halfH = (lineH / 2 + 0.3).toFixed(2);
        for (let c = 0; c < cols; c++) {
          const cell = asciiGrid[r][c];
          const px = (pad + c * cellW).toFixed(2);
          bodyParts.push(
            `<rect x="${px}" y="${py}" width="${(cellW + 0.3).toFixed(2)}" height="${halfH}" fill="rgb(${cell.r},${cell.g},${cell.b})"/>`
          );
          bodyParts.push(
            `<rect x="${px}" y="${(pad + r * lineH + lineH / 2).toFixed(2)}" width="${(cellW + 0.3).toFixed(2)}" height="${halfH}" fill="rgb(${cell.br ?? cell.r},${cell.bg ?? cell.g},${cell.bb ?? cell.b})"/>`
          );
        }
      }
    } else {
      for (let r = 0; r < rows; r++) {
        const rowFrac = r / Math.max(1, rows - 1);
        const py = (pad + r * lineH + 10).toFixed(2);
        for (let c = 0; c < cols; c++) {
          const cell = asciiGrid[r][c];
          if (cell.ch === ' ') continue;
          const color = getGlyphColor(cell, rowFrac);
          bodyParts.push(
            `<text x="${(pad + c * cellW).toFixed(2)}" y="${py}" fill="${color}">${escapeXml(cell.ch)}</text>`
          );
        }
      }
    }

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<rect width="100%" height="100%" fill="${bgColor}"/>
<g font-family="monospace" font-size="12" font-weight="${boldGlyphs ? 700 : 500}">
${bodyParts.join('\n')}
</g>
${captionText.trim() ? `<text x="${w / 2}" y="${h - 8}" text-anchor="middle" fill="${fgColor}" font-family="monospace" font-size="11">${escapeXml(captionText.trim())}</text>` : ''}
</svg>`;

    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName}-ascii.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    markDownloaded('Downloaded Vector .SVG');
  };

  const handleDownloadRaster = (format: 'png' | 'jpeg' | 'webp') => {
    if (asciiGrid.length === 0) return;
    const exportCanvas = document.createElement('canvas');
    const targetWidth = exportScale === 2 ? 2800 : 1800;
    renderAsciiToCanvas(exportCanvas, targetWidth, 0);
    const mime =
      format === 'jpeg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';
    const url = exportCanvas.toDataURL(mime, format === 'png' ? undefined : 0.96);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName}-ascii.${format === 'jpeg' ? 'jpg' : format}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    markDownloaded(`Downloaded ${exportScale === 2 ? 'Ultra 4K' : 'HD'} .${format.toUpperCase()}`);
  };

  return (
    <div className="space-y-3">
      {!imgEl ? (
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
          className={`w-full max-w-2xl mx-auto border-2 border-dashed rounded-2xl px-6 py-9 text-center transition-all cursor-pointer relative group ${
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
            aria-label="Upload image to convert to ASCII art"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          <div className="flex flex-col items-center">
            <div className="w-12 h-12 bg-accent/10 text-accent rounded-xl mb-3 flex items-center justify-center group-hover:scale-105 transition-transform">
              <Terminal className="w-6 h-6" />
            </div>
            <p className="font-bold text-base sm:text-lg text-text-primary mb-1">
              Select or Drop an Image for HD ASCII Art
            </p>
            <p className="text-text-muted text-xs sm:text-sm mb-4 max-w-lg">
              Crystal-clear 320-col ASCII engine with Auto-Enhance, Edge Sketch, Half-Block HD, Interactive Zoom &amp; Pan, and 4K PNG/JPG/WebP/SVG/HTML/TXT export
            </p>
            <span className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-accent group-hover:bg-accent-hover text-white text-sm font-semibold shadow-sm transition-colors">
              <Upload className="w-4 h-4" /> Select Image
            </span>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
          {/* Left Scrollable Tabbed Studio Panel */}
          <div className="lg:col-span-5 bg-surface border border-border rounded-2xl p-3.5 flex flex-col gap-3 shadow-sm order-2 lg:order-1 max-h-[520px] lg:h-[546px] lg:max-h-[546px]">
            {/* Scrollable Option Settings Area */}
            <div className="flex-1 min-h-0 overflow-y-auto pr-1.5 space-y-3">
              {/* Quick One-Click Look Presets */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-text-muted">
                  Pro Style Presets
                </span>
                <button
                  type="button"
                  onClick={handleAutoEnhance}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-accent/10 text-accent hover:bg-accent/20 text-[11px] font-bold transition-colors"
                >
                  <Wand2 className="w-3 h-3" /> Auto Enhance
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { id: 'hd-photo', label: 'HD Photo' },
                  { id: 'pixel-hd', label: 'Half-Block' },
                  { id: 'sketch', label: 'Pencil Sketch' },
                  { id: 'cyberpunk', label: 'Cyberpunk' },
                  { id: 'matrix', label: 'Matrix' },
                  { id: 'gameboy', label: 'GameBoy' },
                ].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() =>
                      applyPresetLook(
                        p.id as 'hd-photo' | 'pixel-hd' | 'cyberpunk' | 'matrix' | 'sketch' | 'gameboy'
                      )
                    }
                    className="px-2 py-1.5 rounded-lg text-[11px] font-semibold border border-border bg-bg-secondary/45 hover:border-accent hover:text-accent transition-colors truncate"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Control Tabs */}
            <div className="grid grid-cols-3 gap-1 bg-bg-secondary p-1 rounded-xl border border-border">
              <button
                type="button"
                onClick={() => setControlTab('style')}
                className={`py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1 transition-colors ${
                  controlTab === 'style'
                    ? 'bg-surface text-text-primary shadow-xs'
                    : 'text-text-muted hover:text-text-primary'
                }`}
              >
                <Palette className="w-3.5 h-3.5" /> Style
              </button>
              <button
                type="button"
                onClick={() => setControlTab('adjust')}
                className={`py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1 transition-colors ${
                  controlTab === 'adjust'
                    ? 'bg-surface text-text-primary shadow-xs'
                    : 'text-text-muted hover:text-text-primary'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" /> Clarity
              </button>
              <button
                type="button"
                onClick={() => setControlTab('fx')}
                className={`py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1 transition-colors ${
                  controlTab === 'fx'
                    ? 'bg-surface text-text-primary shadow-xs'
                    : 'text-text-muted hover:text-text-primary'
                }`}
              >
                <Type className="w-3.5 h-3.5" /> FX &amp; Font
              </button>
            </div>

            {/* Tab Content */}
            {controlTab === 'style' && (
              <div className="space-y-3">
                <div>
                  <label className="fl flex justify-between text-xs mb-1">
                    <span>ASCII Detail Density</span>
                    <span className="text-accent font-bold">{columns} cols</span>
                  </label>
                  <input
                    type="range"
                    min={40}
                    max={320}
                    step={5}
                    value={columns}
                    onChange={(e) => setColumns(Number(e.target.value))}
                    className="w-full accent-accent"
                  />
                  <div className="flex justify-between text-[10px] text-text-muted">
                    <span>Retro (60)</span>
                    <span>Sharp (160)</span>
                    <span>Ultra HD (320)</span>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="fl text-xs">Character / Pixel Set</label>
                  <select
                    className="fi w-full text-xs font-medium"
                    value={rampPreset}
                    onChange={(e) => setRampPreset(e.target.value as RampPreset)}
                  >
                    <option value="detailed">Ultra Detailed 70-Char HD</option>
                    <option value="half-block">Half-Block HD Pixels (▀▄ 2× Detail)</option>
                    <option value="standard">Classic ASCII (@%#*+=-:. )</option>
                    <option value="minimal">Clean Minimal (MWNXK0Okxd...)</option>
                    <option value="blocks">Shaded Blocks (█▓▒░ )</option>
                    <option value="braille">Braille Micro-Dots (⣿⣷⣯⣟⡿⢿⣻⣽)</option>
                    <option value="binary">Binary Matrix (0 / 1)</option>
                    <option value="custom">Custom Characters</option>
                  </select>
                  {rampPreset === 'custom' && (
                    <input
                      type="text"
                      className="fi w-full text-xs font-mono mt-1"
                      value={customRamp}
                      onChange={(e) => setCustomRamp(e.target.value)}
                      placeholder="Dense to sparse chars..."
                    />
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="fl text-xs">Color Theme</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {STYLE_THEMES.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setStyleTheme(t.id)}
                        className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold border transition-all truncate text-left flex items-center gap-1.5 ${
                          styleTheme === t.id
                            ? 'border-accent bg-accent text-white shadow-xs'
                            : 'border-border bg-bg-secondary/45 hover:border-accent/40 text-text-primary'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/30"
                          style={{ backgroundColor: t.bg }}
                        />
                        <span className="truncate">{t.label}</span>
                      </button>
                    ))}
                  </div>

                  {styleTheme === 'custom' && (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <label className="flex items-center justify-between p-1.5 rounded-lg border border-border bg-bg-secondary/40 text-xs">
                        <span>Background</span>
                        <input
                          type="color"
                          value={customBg}
                          onChange={(e) => setCustomBg(e.target.value)}
                          className="w-6 h-5 rounded border border-border cursor-pointer"
                        />
                      </label>
                      <label className="flex items-center justify-between p-1.5 rounded-lg border border-border bg-bg-secondary/40 text-xs">
                        <span>Text</span>
                        <input
                          type="color"
                          value={customFg}
                          onChange={(e) => setCustomFg(e.target.value)}
                          className="w-6 h-5 rounded border border-border cursor-pointer"
                        />
                      </label>
                    </div>
                  )}
                </div>
              </div>
            )}

            {controlTab === 'adjust' && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold flex items-center gap-1 text-text-primary">
                    <Sparkles className="w-3.5 h-3.5 text-accent" /> Clarity &amp; Edge Detection
                  </span>
                  <button
                    type="button"
                    onClick={resetAdjustments}
                    className="text-[11px] font-semibold text-accent hover:underline"
                  >
                    Reset
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-semibold flex justify-between mb-0.5">
                      <span>Sharpness</span>
                      <span>{sharpness}%</span>
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={sharpness}
                      onChange={(e) => setSharpness(Number(e.target.value))}
                      className="w-full accent-accent"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold flex justify-between mb-0.5">
                      <span>Photo Underlay</span>
                      <span>{photoUnderlay}%</span>
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={50}
                      value={photoUnderlay}
                      onChange={(e) => setPhotoUnderlay(Number(e.target.value))}
                      className="w-full accent-accent"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold flex justify-between mb-0.5">
                      <span>Contrast</span>
                      <span>{contrast.toFixed(2)}×</span>
                    </label>
                    <input
                      type="range"
                      min={0.5}
                      max={2.5}
                      step={0.05}
                      value={contrast}
                      onChange={(e) => setContrast(Number(e.target.value))}
                      className="w-full accent-accent"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold flex justify-between mb-0.5">
                      <span>Brightness</span>
                      <span>{brightness}</span>
                    </label>
                    <input
                      type="range"
                      min={-80}
                      max={80}
                      value={brightness}
                      onChange={(e) => setBrightness(Number(e.target.value))}
                      className="w-full accent-accent"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold flex justify-between mb-0.5">
                      <span>Gamma</span>
                      <span>{gamma.toFixed(2)}</span>
                    </label>
                    <input
                      type="range"
                      min={0.45}
                      max={1.9}
                      step={0.05}
                      value={gamma}
                      onChange={(e) => setGamma(Number(e.target.value))}
                      className="w-full accent-accent"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold flex justify-between mb-0.5">
                      <span>Saturation</span>
                      <span>{saturation}%</span>
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={240}
                      value={saturation}
                      onChange={(e) => setSaturation(Number(e.target.value))}
                      className="w-full accent-accent"
                    />
                  </div>
                </div>

                {/* Edge Contour / Sketch Engine */}
                <div className="pt-1 border-t border-border space-y-1.5">
                  <label className="text-[11px] font-bold flex justify-between">
                    <span>Sobel Edge Contour Mode</span>
                  </label>
                  <div className="grid grid-cols-3 gap-1">
                    {[
                      { id: 'none', label: 'Off' },
                      { id: 'contour', label: 'Sharp Edges' },
                      { id: 'sketch', label: 'Line Sketch' },
                    ].map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setEdgeMode(m.id as EdgeMode)}
                        className={`py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                          edgeMode === m.id
                            ? 'bg-accent text-white border-accent'
                            : 'bg-bg-secondary/50 border-border text-text-primary'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  {edgeMode !== 'none' && (
                    <div>
                      <label className="text-[11px] font-semibold flex justify-between">
                        <span>Edge Sensitivity</span>
                        <span>{edgeThreshold}</span>
                      </label>
                      <input
                        type="range"
                        min={30}
                        max={220}
                        value={edgeThreshold}
                        onChange={(e) => setEdgeThreshold(Number(e.target.value))}
                        className="w-full accent-accent"
                      />
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dithering}
                      onChange={(e) => setDithering(e.target.checked)}
                      className="accent-accent"
                    />
                    <span>Smooth Dithering</span>
                  </label>
                  <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={invert}
                      onChange={(e) => setInvert(e.target.checked)}
                      className="accent-accent"
                    />
                    <span>Invert Shades</span>
                  </label>
                </div>
              </div>
            )}

            {controlTab === 'fx' && (
              <div className="space-y-2.5">
                <div className="space-y-1">
                  <label className="fl text-xs">Monospace Font</label>
                  <select
                    className="fi w-full text-xs"
                    value={fontFamily}
                    onChange={(e) => setFontFamily(e.target.value)}
                  >
                    <option value='"JetBrains Mono", Consolas, monospace'>JetBrains Mono</option>
                    <option value='Consolas, "Courier New", monospace'>Consolas Classic</option>
                    <option value='"Courier New", Courier, monospace'>Typewriter Courier</option>
                    <option value='ui-monospace, SFMono-Regular, Menlo, monospace'>System UI Mono</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-semibold flex justify-between">
                      <span>Aspect Ratio</span>
                      <span>{charAspect.toFixed(2)}</span>
                    </label>
                    <input
                      type="range"
                      min={0.38}
                      max={0.75}
                      step={0.02}
                      value={charAspect}
                      onChange={(e) => setCharAspect(Number(e.target.value))}
                      className="w-full accent-accent"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold flex justify-between">
                      <span>Line Height</span>
                      <span>{lineSpacing.toFixed(2)}</span>
                    </label>
                    <input
                      type="range"
                      min={0.85}
                      max={1.35}
                      step={0.03}
                      value={lineSpacing}
                      onChange={(e) => setLineSpacing(Number(e.target.value))}
                      className="w-full accent-accent"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold flex justify-between">
                      <span>Neon Glow</span>
                      <span>{glowAmount}px</span>
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={14}
                      value={glowAmount}
                      onChange={(e) => setGlowAmount(Number(e.target.value))}
                      className="w-full accent-accent"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold flex justify-between">
                      <span>Frame Margin</span>
                      <span>{framePadding}px</span>
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={48}
                      step={4}
                      value={framePadding}
                      onChange={(e) => setFramePadding(Number(e.target.value))}
                      className="w-full accent-accent"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-semibold block mb-1">
                    Signature / Caption Footer (Optional)
                  </label>
                  <input
                    type="text"
                    className="fi w-full text-xs"
                    value={captionText}
                    onChange={(e) => setCaptionText(e.target.value)}
                    placeholder="e.g. @username • ASCII Portrait"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={boldGlyphs}
                      onChange={(e) => setBoldGlyphs(e.target.checked)}
                      className="accent-accent"
                    />
                    <span>Bold Crisp Glyphs</span>
                  </label>
                  <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={scanlines}
                      onChange={(e) => setScanlines(e.target.checked)}
                      className="accent-accent"
                    />
                    <span>CRT Scanlines</span>
                  </label>
                </div>
              </div>
            )}
            </div>

            {/* Pinned Export Section */}
            <div className="shrink-0 space-y-1.5 pt-2 border-t border-border">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-text-muted uppercase tracking-wider">Export Quality</span>
                <div className="flex items-center gap-1 bg-bg-secondary rounded-lg p-0.5 border border-border">
                  <button
                    type="button"
                    onClick={() => setExportScale(1)}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      exportScale === 1 ? 'bg-surface text-text-primary shadow-xs' : 'text-text-muted'
                    }`}
                  >
                    HD (1800px)
                  </button>
                  <button
                    type="button"
                    onClick={() => setExportScale(2)}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      exportScale === 2 ? 'bg-surface text-accent shadow-xs' : 'text-text-muted'
                    }`}
                  >
                    4K (2800px)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleDownloadRaster('png')}
                  className="btn bp text-xs gap-1 py-2 px-2"
                >
                  <ImageIcon className="w-3.5 h-3.5 shrink-0" /> .PNG
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadRaster('jpeg')}
                  className="btn bs text-xs gap-1 py-2 px-2"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" /> .JPG
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadRaster('webp')}
                  className="btn bs text-xs gap-1 py-2 px-2"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" /> .WEBP
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <button type="button" onClick={handleDownloadSvg} className="btn bs text-xs gap-1 py-1.5 px-2">
                  <FileCode2 className="w-3.5 h-3.5 shrink-0" /> .SVG
                </button>
                <button type="button" onClick={handleDownloadHtml} className="btn bs text-xs gap-1 py-1.5 px-2">
                  <Code className="w-3.5 h-3.5 shrink-0" /> .HTML
                </button>
                <button type="button" onClick={handleDownloadTxt} className="btn bs text-xs gap-1 py-1.5 px-2">
                  <Download className="w-3.5 h-3.5 shrink-0" /> .TXT
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button type="button" onClick={() => void handleCopyText()} className="btn bs text-xs gap-1 py-1.5">
                  {copiedText ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedText ? 'Copied!' : 'Copy ASCII'}
                </button>
                <button type="button" onClick={() => void handleCopyMarkdown()} className="btn bs text-xs gap-1 py-1.5">
                  {copiedMarkdown ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Code className="w-3.5 h-3.5" />}
                  {copiedMarkdown ? 'Copied MD!' : 'Copy Markdown'}
                </button>
              </div>

              {downloadedNotice && (
                <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 text-center pt-0.5">
                  {downloadedNotice}
                </p>
              )}
            </div>
          </div>

          {/* Right Compact Screen-Fitted Preview Viewport with Full Zoom & Pan */}
          <div className="lg:col-span-7 bg-surface border border-border rounded-2xl p-3 sm:p-3.5 flex flex-col gap-2.5 shadow-sm order-1 lg:order-2">
            {/* Compact Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 bg-bg-secondary p-1 rounded-xl border border-border">
                <button
                  type="button"
                  onClick={() => setViewTab('canvas')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors ${
                    viewTab === 'canvas'
                      ? 'bg-surface text-text-primary shadow-xs'
                      : 'text-text-muted hover:text-text-primary'
                  }`}
                >
                  HD Preview
                </button>
                <button
                  type="button"
                  onClick={() => setViewTab('text')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors ${
                    viewTab === 'text'
                      ? 'bg-surface text-text-primary shadow-xs'
                      : 'text-text-muted hover:text-text-primary'
                  }`}
                >
                  Selectable Text
                </button>
              </div>

              {/* Zoom & Compare Controls */}
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                {viewTab === 'canvas' && (
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-text-secondary bg-bg-secondary/70 border border-border rounded-lg px-2 py-1">
                    <Eye className="w-3.5 h-3.5 text-accent" />
                    <span className="hidden sm:inline">Compare</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={compareSplit}
                      onChange={(e) => setCompareSplit(Number(e.target.value))}
                      aria-label="Compare original vs ASCII"
                      className="w-16 sm:w-20 accent-accent"
                    />
                  </div>
                )}

                <div className="flex items-center bg-bg-secondary border border-border rounded-lg p-0.5 gap-0.5">
                  <button
                    type="button"
                    onClick={setZoomFit}
                    className={`px-2 py-1 rounded text-[11px] font-bold transition-colors ${
                      zoomMode === 'fit'
                        ? 'bg-accent text-white'
                        : 'text-text-secondary hover:bg-surface'
                    }`}
                    title="Fit whole image cleanly on screen"
                  >
                    Fit
                  </button>
                  <button
                    type="button"
                    onClick={zoomOut}
                    className="p-1 rounded hover:bg-surface"
                    aria-label="Zoom out"
                    title="Zoom Out"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-1 text-[11px] font-bold min-w-[40px] text-center">
                    {zoomMode === 'fit' ? 'Fit' : `${Math.round(zoom * 100)}%`}
                  </span>
                  <button
                    type="button"
                    onClick={zoomIn}
                    className="p-1 rounded hover:bg-surface"
                    aria-label="Zoom in"
                    title="Zoom In"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoomPercent(200)}
                    className={`hidden sm:inline-flex px-1.5 py-1 rounded text-[11px] font-semibold ${
                      zoomMode === 'custom' && zoom === 2
                        ? 'bg-surface text-accent'
                        : 'text-text-muted hover:bg-surface'
                    }`}
                    title="Zoom 200%"
                  >
                    200%
                  </button>
                  {zoomMode !== 'fit' && (
                    <button
                      type="button"
                      onClick={setZoomFit}
                      className="p-1 rounded hover:bg-surface text-text-muted"
                      aria-label="Reset zoom"
                      title="Reset Zoom to Fit"
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (imageUrl) URL.revokeObjectURL(imageUrl);
                    setImageUrl(null);
                    setImgEl(null);
                    setDownloadedNotice(null);
                  }}
                  className="btn bs px-2.5 py-1 text-xs gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">New Image</span>
                </button>
              </div>
            </div>

            {/* Compact Fixed-Height Preview Frame (fits comfortably on screen!) */}
            <div
              className="relative rounded-xl border border-border overflow-hidden h-[320px] sm:h-[380px] lg:h-[440px]"
              style={{ backgroundColor: bgColor }}
            >
              <div
                ref={viewportScrollRef}
                onWheel={handleViewportWheel}
                onMouseDown={handleMouseDownPan}
                onMouseMove={handleMouseMovePan}
                onMouseUp={stopPan}
                onMouseLeave={stopPan}
                className={`w-full h-full overflow-auto p-2.5 sm:p-3 select-none ${
                  zoomMode === 'custom'
                    ? isPanning
                      ? 'cursor-grabbing'
                      : 'cursor-grab'
                    : ''
                }`}
              >
                {viewTab === 'canvas' ? (
                  <div
                    className={
                      zoomMode === 'fit'
                        ? 'w-full h-full flex items-center justify-center'
                        : 'w-full h-full flex'
                    }
                  >
                    <canvas
                      ref={previewCanvasRef}
                      onClick={() => {
                        if (zoomMode === 'fit') setZoomPercent(150);
                      }}
                      title={zoomMode === 'fit' ? 'Click to zoom 150%' : undefined}
                      className={
                        zoomMode === 'fit'
                          ? 'max-w-full max-h-full w-auto h-auto object-contain rounded shadow-xl cursor-zoom-in'
                          : 'm-auto shrink-0 rounded shadow-xl'
                      }
                      style={
                        zoomMode === 'custom'
                          ? { width: `${Math.round(zoom * 100)}%`, height: 'auto', maxWidth: 'none' }
                          : undefined
                      }
                    />
                  </div>
                ) : (
                  <div
                    className="w-full h-full overflow-auto select-text"
                    style={{ color: fgColor }}
                  >
                    <pre
                      className="whitespace-pre m-0 select-all"
                      style={{
                        fontFamily,
                        fontWeight: boldGlyphs ? 700 : 500,
                        lineHeight: lineSpacing,
                        fontSize: `${
                          zoomMode === 'fit'
                            ? Math.max(4, Math.min(9, Math.round(780 / Math.max(40, columns))))
                            : Math.max(4, Math.min(28, Math.round((780 / Math.max(40, columns)) * zoom)))
                        }px`,
                        textShadow: glowAmount > 0 ? `0 0 ${glowAmount}px currentColor` : undefined,
                      }}
                    >
                      {activeTheme.isColor || styleTheme === 'cyberpunk'
                        ? asciiGrid.map((row, rIdx) => {
                            const rowFrac = rIdx / Math.max(1, asciiGrid.length - 1);
                            return (
                              <React.Fragment key={rIdx}>
                                {row.map((cell, cIdx) => (
                                  <span
                                    key={cIdx}
                                    style={{ color: getGlyphColor(cell, rowFrac) }}
                                  >
                                    {cell.ch}
                                  </span>
                                ))}
                                {'\n'}
                              </React.Fragment>
                            );
                          })
                        : plainAsciiText}
                    </pre>
                  </div>
                )}
              </div>

              {/* Subtle floating zoom badge */}
              <div className="pointer-events-none absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-black/65 text-white text-[10px] font-semibold backdrop-blur-xs flex items-center gap-1">
                <Maximize2 className="w-2.5 h-2.5" />
                {zoomMode === 'fit'
                  ? 'Fit to Screen (Click or + to Zoom)'
                  : `${Math.round(zoom * 100)}% • Drag to Pan`}
              </div>
            </div>

            {/* Compact Zoom Slider + Stats Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-muted">
              <span>
                {asciiGrid[0]?.length ?? 0} × {asciiGrid.length} chars • Source:{' '}
                {imgEl.naturalWidth} × {imgEl.naturalHeight}px
              </span>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-text-secondary">Zoom:</span>
                <input
                  type="range"
                  min={25}
                  max={400}
                  step={5}
                  value={zoomMode === 'fit' ? 100 : Math.round(zoom * 100)}
                  onChange={(e) => setZoomPercent(Number(e.target.value))}
                  aria-label="Zoom percentage slider"
                  className="w-24 sm:w-32 accent-accent"
                />
                <span className="hidden md:inline">Ctrl + Scroll to zoom</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
