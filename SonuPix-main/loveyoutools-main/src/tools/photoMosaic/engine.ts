export type MosaicMode = 'photo-library' | 'self-slice' | 'artistic';
export type TileShape = 'square' | 'rounded' | 'circle' | 'hexagon' | 'diamond';
export type ColorGrade = 'normal' | 'vibrant' | 'bw' | 'sepia' | 'cool';
export type ExportRes = 1600 | 2800 | 4200;

export interface TileAsset {
  id: string;
  name: string;
  url: string;
  thumb: HTMLCanvasElement; // fast 192x192 pre-cropped square thumbnail
  r: number;
  g: number;
  b: number;
}

export interface MosaicSettings {
  mode: MosaicMode;
  cols: number;
  tileShape: TileShape;
  groutSize: number; // 0..10
  groutColor: string;
  colorOverlay: number; // 0..90 (%)
  repeatDistance: number; // 0..6
  maxRepeats: number; // 0 = unlimited
  bevel3d: boolean;
  colorGrade: ColorGrade;
  brightness: number; // 70..130 (%)
  seed: number;
}

export interface MosaicCellInfo {
  col: number;
  row: number;
  targetR: number;
  targetG: number;
  targetB: number;
  tileIndex: number; // -1 for artistic
}

export interface MosaicStats {
  cols: number;
  rows: number;
  totalTiles: number;
  uniqueTilesUsed: number;
  accuracyPct: number;
  outW: number;
  outH: number;
}

export interface MosaicPlan {
  stats: MosaicStats;
  grid: MosaicCellInfo[][];
}

export const DEFAULT_MOSAIC_SETTINGS: MosaicSettings = {
  mode: 'artistic',
  cols: 36,
  tileShape: 'square',
  groutSize: 2,
  groutColor: '#111827',
  colorOverlay: 28,
  repeatDistance: 2,
  maxRepeats: 0,
  bevel3d: false,
  colorGrade: 'normal',
  brightness: 100,
  seed: 1,
};

/** Deterministic fast PRNG for reproducible shuffle */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Perceptual weighted color distance (Redmean formula) — far better than raw Euclidean RGB */
export function perceptualDistSq(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const rmean = (r1 + r2) * 0.5;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return (((512 + rmean) * dr * dr) >> 8) + 4 * dg * dg + (((767 - rmean) * db * db) >> 8);
}

function measureCanvasAvgRgb(canvas: HTMLCanvasElement): { r: number; g: number; b: number } {
  const s = document.createElement('canvas');
  s.width = 16;
  s.height = 16;
  const ctx = s.getContext('2d');
  if (!ctx) return { r: 128, g: 128, b: 128 };
  ctx.drawImage(canvas, 0, 0, 16, 16);
  const d = ctx.getImageData(0, 0, 16, 16).data;
  let sr = 0;
  let sg = 0;
  let sb = 0;
  const count = 16 * 16;
  for (let i = 0; i < d.length; i += 4) {
    sr += d[i];
    sg += d[i + 1];
    sb += d[i + 2];
  }
  return { r: Math.round(sr / count), g: Math.round(sg / count), b: Math.round(sb / count) };
}

/** Creates a fast center-cropped 192x192 thumbnail canvas + perceptual RGB average */
export function loadTileAsset(file: File): Promise<TileAsset> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const size = 192;
        const thumb = document.createElement('canvas');
        thumb.width = size;
        thumb.height = size;
        const ctx = thumb.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          reject(new Error('Canvas unavailable'));
          return;
        }
        const scale = Math.max(size / Math.max(1, img.naturalWidth), size / Math.max(1, img.naturalHeight));
        const dw = img.naturalWidth * scale;
        const dh = img.naturalHeight * scale;
        ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);
        const avg = measureCanvasAvgRgb(thumb);
        resolve({
          id: `t_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          name: file.name.replace(/\.[^.]+$/, '') || 'tile',
          url,
          thumb,
          r: avg.r,
          g: avg.g,
          b: avg.b,
        });
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Invalid image file'));
    };
    img.src = url;
  });
}

/** Auto-slices the main image into a rich palette of color-matched tiles (works with just 1 photo!) */
export function extractSelfTilesFromImage(mainImg: HTMLImageElement): TileAsset[] {
  const cols = 8;
  const rows = 8;
  const size = 128;
  const sw = Math.max(1, mainImg.naturalWidth / cols);
  const sh = Math.max(1, mainImg.naturalHeight / rows);
  const tiles: TileAsset[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const thumb = document.createElement('canvas');
      thumb.width = size;
      thumb.height = size;
      const ctx = thumb.getContext('2d');
      if (!ctx) continue;
      // Cover-crop each cell cleanly into a square tile
      const cropScale = Math.max(size / sw, size / sh);
      const dw = sw * cropScale;
      const dh = sh * cropScale;
      ctx.drawImage(
        mainImg,
        c * sw,
        r * sh,
        sw,
        sh,
        (size - dw) / 2,
        (size - dh) / 2,
        dw,
        dh
      );
      const avg = measureCanvasAvgRgb(thumb);
      tiles.push({
        id: `self_${r}_${c}`,
        name: `Slice ${r + 1}-${c + 1}`,
        url: '',
        thumb,
        r: avg.r,
        g: avg.g,
        b: avg.b,
      });
    }
  }
  return tiles;
}

/** Draw tile clipping path — includes true interlocking hexagon & diamond */
export function drawTileClip(
  ctx: CanvasRenderingContext2D,
  shape: TileShape,
  x: number,
  y: number,
  w: number,
  h: number
) {
  ctx.beginPath();
  if (shape === 'circle') {
    ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  } else if (shape === 'rounded') {
    const r = Math.min(w, h) * 0.24;
    ctx.roundRect(x, y, w, h, r);
  } else if (shape === 'hexagon') {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const rx = w * 0.56;
    const ry = h * 0.56;
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI / 3) * i - Math.PI / 6; // pointy-top honeycomb
      const px = cx + rx * Math.cos(angle);
      const py = cy + ry * Math.sin(angle);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
  } else if (shape === 'diamond') {
    const cx = x + w / 2;
    const cy = y + h / 2;
    ctx.moveTo(cx, y - h * 0.04);
    ctx.lineTo(x + w * 1.04, cy);
    ctx.lineTo(cx, y + h * 1.04);
    ctx.lineTo(x - w * 0.04, cy);
  } else {
    ctx.rect(x, y, w, h);
  }
  ctx.closePath();
}

function getCssFilter(settings: MosaicSettings): string {
  const parts: string[] = [];
  if (settings.brightness !== 100) parts.push(`brightness(${settings.brightness}%)`);
  if (settings.colorGrade === 'vibrant') parts.push('saturate(138%) contrast(108%)');
  else if (settings.colorGrade === 'bw') parts.push('grayscale(100%) contrast(112%)');
  else if (settings.colorGrade === 'sepia') parts.push('sepia(82%) contrast(105%)');
  else if (settings.colorGrade === 'cool') parts.push('hue-rotate(12deg) saturate(112%) contrast(104%)');
  return parts.join(' ') || 'none';
}

/** Computes tile assignments + accuracy metrics for the entire grid */
export function buildMosaicPlan(
  mainImg: HTMLImageElement,
  tilePool: TileAsset[],
  settings: MosaicSettings,
  targetWidth: number
): MosaicPlan {
  const aspect = Math.max(0.25, Math.min(4, mainImg.naturalHeight / Math.max(1, mainImg.naturalWidth)));
  const outW = targetWidth;
  const outH = Math.max(120, Math.round(targetWidth * aspect));
  const cols = settings.cols;
  const tileW = outW / cols;
  const rows = settings.tileShape === 'hexagon'
    ? Math.max(6, Math.round(outH / (tileW * 0.86)))
    : Math.max(6, Math.round(outH / tileW));

  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = cols;
  sampleCanvas.height = rows;
  const sCtx = sampleCanvas.getContext('2d');
  if (!sCtx) {
    return {
      stats: { cols, rows, totalTiles: 0, uniqueTilesUsed: 0, accuracyPct: 100, outW, outH },
      grid: [],
    };
  }
  sCtx.drawImage(mainImg, 0, 0, cols, rows);
  const pixels = sCtx.getImageData(0, 0, cols, rows).data;

  const useLibrary = settings.mode !== 'artistic' && tilePool.length > 0;
  const rand = mulberry32(settings.seed * 7919 + 17);
  const usageCounts = new Int32Array(tilePool.length);
  const usedSet = new Set<number>();
  const recentGrid: number[][] = Array.from({ length: rows }, () => new Array(cols).fill(-1));
  const grid: MosaicCellInfo[][] = [];

  let totalErr = 0;
  let cellCount = 0;

  for (let r = 0; r < rows; r++) {
    const rowArr: MosaicCellInfo[] = [];
    for (let c = 0; c < cols; c++) {
      const idx = (r * cols + c) * 4;
      const pr = pixels[idx];
      const pg = pixels[idx + 1];
      const pb = pixels[idx + 2];

      let bestIdx = -1;
      if (useLibrary) {
        let bestScore = Infinity;
        for (let t = 0; t < tilePool.length; t++) {
          const tile = tilePool[t];
          let dist = perceptualDistSq(tile.r, tile.g, tile.b, pr, pg, pb);
          // Slight tie-breaker jitter when user clicks Shuffle
          if (settings.seed > 1) {
            dist += rand() * 350;
          }
          // Max repeats cap
          if (settings.maxRepeats > 0 && usageCounts[t] >= settings.maxRepeats) {
            dist += 500000;
          }
          // Neighbor anti-repeat penalty
          if (tilePool.length > 3 && settings.repeatDistance > 0) {
            const rad = settings.repeatDistance;
            for (let rr = Math.max(0, r - rad); rr <= r; rr++) {
              for (let cc = Math.max(0, c - rad); cc <= Math.min(cols - 1, c + rad); cc++) {
                if (rr === r && cc >= c) continue;
                if (recentGrid[rr][cc] === t) {
                  dist += 38000;
                }
              }
            }
          }
          if (dist < bestScore) {
            bestScore = dist;
            bestIdx = t;
          }
        }
        recentGrid[r][c] = bestIdx;
        usageCounts[bestIdx]++;
        usedSet.add(bestIdx);
        const chosen = tilePool[bestIdx];
        totalErr += Math.sqrt(perceptualDistSq(chosen.r, chosen.g, chosen.b, pr, pg, pb));
      }

      rowArr.push({
        col: c,
        row: r,
        targetR: pr,
        targetG: pg,
        targetB: pb,
        tileIndex: bestIdx,
      });
      cellCount++;
    }
    grid.push(rowArr);
  }

  const maxPerceptualDist = 765; // approximate max redmean sqrt distance
  const avgErr = useLibrary && cellCount > 0 ? totalErr / cellCount : 0;
  const accuracyPct = useLibrary
    ? Math.max(20, Math.min(100, Math.round(100 - (avgErr / maxPerceptualDist) * 100)))
    : 100;

  return {
    stats: {
      cols,
      rows,
      totalTiles: cellCount,
      uniqueTilesUsed: useLibrary ? usedSet.size : cellCount,
      accuracyPct,
      outW,
      outH,
    },
    grid,
  };
}

/** Renders mosaic plan onto canvas (supports async chunking + progress for 4K exports) */
export async function renderMosaicPlanToCanvas(
  canvas: HTMLCanvasElement,
  mainImg: HTMLImageElement,
  tilePool: TileAsset[],
  plan: MosaicPlan,
  settings: MosaicSettings,
  onProgress?: (pct: number) => void
): Promise<void> {
  const { outW, outH, cols, rows } = plan.stats;
  if (cols === 0 || rows === 0) return;

  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = settings.groutColor;
  ctx.fillRect(0, 0, outW, outH);

  const isHex = settings.tileShape === 'hexagon';
  const tileW = outW / cols;
  const tileH = outH / rows;
  const gap = (settings.groutSize * outW) / 1400;
  const useLibrary = settings.mode !== 'artistic' && tilePool.length > 0;
  const filter = getCssFilter(settings);

  const drawLayer = (targetCtx: CanvasRenderingContext2D, r: number) => {
    const rowArr = plan.grid[r];
    if (!rowArr) return;
    const rowOffsetX = isHex && r % 2 === 1 ? tileW * 0.5 : 0;

    for (let c = 0; c < cols; c++) {
      const cell = rowArr[c];
      const baseX = c * tileW + rowOffsetX;
      const baseY = r * tileH;
      const x = baseX + gap / 2;
      const y = baseY + gap / 2;
      const w = Math.max(2, tileW - gap);
      const h = Math.max(2, tileH - gap);

      targetCtx.save();
      drawTileClip(targetCtx, settings.tileShape, x, y, w, h);
      targetCtx.clip();

      if (useLibrary && cell.tileIndex >= 0 && tilePool[cell.tileIndex]) {
        targetCtx.drawImage(tilePool[cell.tileIndex].thumb, x, y, w, h);
        if (settings.colorOverlay > 0) {
          targetCtx.fillStyle = `rgba(${cell.targetR}, ${cell.targetG}, ${cell.targetB}, ${settings.colorOverlay / 100})`;
          targetCtx.fillRect(x, y, w, h);
        }
      } else {
        targetCtx.fillStyle = `rgb(${cell.targetR}, ${cell.targetG}, ${cell.targetB})`;
        targetCtx.fillRect(x, y, w, h);
        if (settings.colorOverlay < 95) {
          const sx = Math.max(0, (c * mainImg.naturalWidth) / cols);
          const sy = Math.max(0, (r * mainImg.naturalHeight) / rows);
          const sw = Math.max(1, mainImg.naturalWidth / cols);
          const sh = Math.max(1, mainImg.naturalHeight / rows);
          targetCtx.globalAlpha = 1 - settings.colorOverlay / 100;
          targetCtx.drawImage(mainImg, sx, sy, sw, sh, x, y, w, h);
          targetCtx.globalAlpha = 1;
        }
      }

      if (settings.bevel3d) {
        const grad = targetCtx.createLinearGradient(x, y, x + w, y + h);
        grad.addColorStop(0, 'rgba(255,255,255,0.28)');
        grad.addColorStop(0.45, 'rgba(255,255,255,0.0)');
        grad.addColorStop(1, 'rgba(0,0,0,0.26)');
        targetCtx.fillStyle = grad;
        targetCtx.fillRect(x, y, w, h);
      }

      targetCtx.restore();
    }
  };

  // Render onto temp buffer if applying color grade filter
  const needsFilter = filter !== 'none';
  const workCanvas = needsFilter ? document.createElement('canvas') : canvas;
  if (needsFilter) {
    workCanvas.width = outW;
    workCanvas.height = outH;
  }
  const workCtx = workCanvas.getContext('2d');
  if (!workCtx) return;

  workCtx.fillStyle = settings.groutColor;
  workCtx.fillRect(0, 0, outW, outH);

  const yieldChunk = onProgress ? 8 : rows;
  for (let r = 0; r < rows; r++) {
    drawLayer(workCtx, r);
    if (onProgress && (r + 1) % yieldChunk === 0) {
      onProgress(Math.round(((r + 1) / rows) * 100));
      await new Promise((res) => setTimeout(res, 0));
    }
  }

  if (needsFilter) {
    ctx.save();
    ctx.filter = filter;
    ctx.drawImage(workCanvas, 0, 0);
    ctx.restore();
  }

  if (onProgress) onProgress(100);
}

/** Generates a vivid demo target photo + 32 colorful textured tile assets locally (zero external URLs) */
export function createDemoMosaicAssets(): Promise<{
  mainImg: HTMLImageElement;
  mainName: string;
  tiles: TileAsset[];
}> {
  return new Promise((resolve) => {
    // Paint a scenic sunset landscape + geometric focal point on a 960x640 canvas
    const c = document.createElement('canvas');
    c.width = 960;
    c.height = 640;
    const ctx = c.getContext('2d')!;

    const sky = ctx.createLinearGradient(0, 0, 0, 420);
    sky.addColorStop(0, '#1e3a8a');
    sky.addColorStop(0.38, '#7c3aed');
    sky.addColorStop(0.7, '#ec4899');
    sky.addColorStop(1, '#f97316');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 960, 420);

    // Sun
    const sunGrad = ctx.createRadialGradient(480, 320, 15, 480, 320, 125);
    sunGrad.addColorStop(0, '#fef9c3');
    sunGrad.addColorStop(0.55, '#fde047');
    sunGrad.addColorStop(1, 'rgba(249,115,22,0)');
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.arc(480, 320, 125, 0, Math.PI * 2);
    ctx.fill();

    // Distant mountains
    ctx.fillStyle = '#312e81';
    ctx.beginPath();
    ctx.moveTo(0, 420);
    ctx.lineTo(180, 260);
    ctx.lineTo(360, 370);
    ctx.lineTo(540, 220);
    ctx.lineTo(750, 340);
    ctx.lineTo(960, 250);
    ctx.lineTo(960, 420);
    ctx.closePath();
    ctx.fill();

    // Water reflection
    const water = ctx.createLinearGradient(0, 420, 0, 640);
    water.addColorStop(0, '#f59e0b');
    water.addColorStop(0.35, '#be185d');
    water.addColorStop(0.7, '#1d4ed8');
    water.addColorStop(1, '#0f172a');
    ctx.fillStyle = water;
    ctx.fillRect(0, 420, 960, 220);

    // Water shimmer lines
    ctx.fillStyle = 'rgba(254,249,195,0.55)';
    for (let i = 0; i < 16; i++) {
      const y = 432 + i * 11;
      const w = Math.max(24, 180 - i * 8);
      ctx.fillRect(480 - w / 2 + Math.sin(i) * 14, y, w, 4);
    }

    // Lush foreground hills
    ctx.fillStyle = '#064e3b';
    ctx.beginPath();
    ctx.moveTo(0, 640);
    ctx.lineTo(0, 490);
    ctx.quadraticCurveTo(220, 420, 420, 640);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#065f46';
    ctx.beginPath();
    ctx.moveTo(960, 640);
    ctx.lineTo(960, 475);
    ctx.quadraticCurveTo(740, 415, 580, 640);
    ctx.closePath();
    ctx.fill();

    // Build 32 vibrant textured demo tiles
    const hues = [0, 20, 40, 58, 120, 155, 190, 215, 245, 275, 310, 340];
    const tiles: TileAsset[] = [];
    for (let i = 0; i < 36; i++) {
      const tc = document.createElement('canvas');
      tc.width = 128;
      tc.height = 128;
      const tctx = tc.getContext('2d')!;
      const hue = hues[i % hues.length];
      const sat = i < 12 ? 82 : i < 24 ? 62 : 90;
      const light = i < 12 ? 32 : i < 24 ? 54 : 76;
      const g = tctx.createLinearGradient(0, 0, 128, 128);
      g.addColorStop(0, `hsl(${hue}, ${sat}%, ${Math.max(12, light - 10)}%)`);
      g.addColorStop(1, `hsl(${(hue + 22) % 360}, ${sat}%, ${Math.min(92, light + 12)}%)`);
      tctx.fillStyle = g;
      tctx.fillRect(0, 0, 128, 128);
      // Decorative micro pattern so zooming into tiles looks rich & real
      tctx.fillStyle = 'rgba(255,255,255,0.22)';
      tctx.beginPath();
      tctx.arc(32 + ((i * 23) % 64), 34 + ((i * 19) % 60), 22, 0, Math.PI * 2);
      tctx.fill();
      tctx.strokeStyle = 'rgba(0,0,0,0.16)';
      tctx.lineWidth = 6;
      tctx.strokeRect(10, 10, 108, 108);
      const avg = measureCanvasAvgRgb(tc);
      tiles.push({
        id: `demo_${i}`,
        name: `Demo Tile ${i + 1}`,
        url: '',
        thumb: tc,
        r: avg.r,
        g: avg.g,
        b: avg.b,
      });
    }

    const mainImg = new Image();
    mainImg.onload = () => resolve({ mainImg, mainName: 'sunset-demo-mosaic', tiles });
    mainImg.src = c.toDataURL('image/png');
  });
}

export function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Export failed'))),
      mime,
      quality
    );
  });
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
