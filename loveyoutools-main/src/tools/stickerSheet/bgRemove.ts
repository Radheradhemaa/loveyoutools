/**
 * Fast local background removal (border flood-fill),
 * plus crisp Emoji / Text / Sample Sticker rasterizers.
 */

export function loadImageEl(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load sticker image'));
    img.src = src;
  });
}

/**
 * Flood-fills solid/near-solid background pixels starting from all 4 image edges.
 * Includes soft alpha feathering on the boundary for clean die-cut vinyl borders.
 */
export async function removeSolidBackgroundLocal(
  src: string,
  tolerance = 36,
  removeInteriorHoles = false
): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = await loadImageEl(src);
  const maxDim = 1400;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
  const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas context unavailable');
  ctx.drawImage(img, 0, 0, w, h);

  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;

  // Estimate dominant corner/edge color (median-like robust average of corners)
  const sampleCoords = [
    [1, 1],
    [w - 2, 1],
    [1, h - 2],
    [w - 2, h - 2],
    [Math.floor(w / 2), 1],
    [Math.floor(w / 2), h - 2],
    [1, Math.floor(h / 2)],
    [w - 2, Math.floor(h / 2)],
  ];
  let rs = 0;
  let gs = 0;
  let bs = 0;
  let sc = 0;
  for (const [cx, cy] of sampleCoords) {
    const px = Math.max(0, Math.min(w - 1, cx));
    const py = Math.max(0, Math.min(h - 1, cy));
    const idx = (py * w + px) * 4;
    if (data[idx + 3] > 200) {
      rs += data[idx];
      gs += data[idx + 1];
      bs += data[idx + 2];
      sc++;
    }
  }
  const refR = sc > 0 ? rs / sc : 255;
  const refG = sc > 0 ? gs / sc : 255;
  const refB = sc > 0 ? bs / sc : 255;

  const tolSq = tolerance * tolerance * 3;
  const featherTolSq = (tolerance + 22) * (tolerance + 22) * 3;

  const visited = new Uint8Array(w * h);
  const removed = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let sp = 0;

  const colorDistSq = (idx4: number) => {
    const dr = data[idx4] - refR;
    const dg = data[idx4 + 1] - refG;
    const db = data[idx4 + 2] - refB;
    return dr * dr + dg * dg + db * db;
  };

  const pushIfBg = (x: number, y: number) => {
    const p = y * w + x;
    if (visited[p]) return;
    const i4 = p * 4;
    if (data[i4 + 3] === 0) {
      visited[p] = 1;
      removed[p] = 1;
      stack[sp++] = p;
      return;
    }
    if (colorDistSq(i4) <= tolSq) {
      visited[p] = 1;
      removed[p] = 1;
      stack[sp++] = p;
    }
  };

  if (removeInteriorHoles) {
    for (let i = 0; i < w * h; i++) {
      const i4 = i * 4;
      if (data[i4 + 3] > 0 && colorDistSq(i4) <= tolSq) {
        removed[i] = 1;
      }
    }
  } else {
    // Seed all 4 borders
    for (let x = 0; x < w; x++) {
      pushIfBg(x, 0);
      pushIfBg(x, h - 1);
    }
    for (let y = 0; y < h; y++) {
      pushIfBg(0, y);
      pushIfBg(w - 1, y);
    }

    while (sp > 0) {
      const p = stack[--sp];
      const x = p % w;
      const y = (p - x) / w;
      if (x > 0) pushIfBg(x - 1, y);
      if (x < w - 1) pushIfBg(x + 1, y);
      if (y > 0) pushIfBg(x, y - 1);
      if (y < h - 1) pushIfBg(x, y + 1);
    }
  }

  // Apply transparency + subtle 1px anti-aliased edge feather
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const i4 = p * 4;
      if (removed[p]) {
        data[i4 + 3] = 0;
        continue;
      }
      // Check if adjacent to a removed pixel
      const nearBg =
        (x > 0 && removed[p - 1]) ||
        (x < w - 1 && removed[p + 1]) ||
        (y > 0 && removed[p - w]) ||
        (y < h - 1 && removed[p + w]);
      if (nearBg) {
        const dSq = colorDistSq(i4);
        if (dSq <= featherTolSq) {
          const ratio = Math.max(0, Math.min(1, (dSq - tolSq) / Math.max(1, featherTolSq - tolSq)));
          data[i4 + 3] = Math.round(data[i4 + 3] * ratio * 0.85);
        }
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);

  // Tight-crop transparent margins so die-cut sizing & packing are exact
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 24) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return { dataUrl: canvas.toDataURL('image/png'), width: w, height: h };
  }

  const pad = 8;
  const cx = Math.max(0, minX - pad);
  const cy = Math.max(0, minY - pad);
  const cw = Math.min(w - cx, maxX - minX + 1 + pad * 2);
  const ch = Math.min(h - cy, maxY - minY + 1 + pad * 2);

  const cropped = document.createElement('canvas');
  cropped.width = cw;
  cropped.height = ch;
  const cCtx = cropped.getContext('2d');
  if (cCtx) cCtx.drawImage(canvas, cx, cy, cw, ch, 0, 0, cw, ch);

  return { dataUrl: cropped.toDataURL('image/png'), width: cw, height: ch };
}

/**
 * Tight-crops transparent edges of any PNG/image dataUrl so auto-packing stays crisp.
 */
export async function trimTransparentCanvas(
  src: string
): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = await loadImageEl(src);
  const w = img.naturalWidth || 1;
  const h = img.naturalHeight || 1;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { dataUrl: src, width: w, height: h };
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, w, h).data;
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 18) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX || maxY <= minY) return { dataUrl: src, width: w, height: h };
  if (minX <= 2 && minY <= 2 && maxX >= w - 3 && maxY >= h - 3) {
    return { dataUrl: src, width: w, height: h };
  }
  const pad = 6;
  const cx = Math.max(0, minX - pad);
  const cy = Math.max(0, minY - pad);
  const cw = Math.min(w - cx, maxX - minX + 1 + pad * 2);
  const ch = Math.min(h - cy, maxY - minY + 1 + pad * 2);
  const out = document.createElement('canvas');
  out.width = cw;
  out.height = ch;
  out.getContext('2d')?.drawImage(c, cx, cy, cw, ch, 0, 0, cw, ch);
  return { dataUrl: out.toDataURL('image/png'), width: cw, height: ch };
}

/** Renders a crisp high-res emoji sticker onto a tightly trimmed transparent PNG */
export function renderEmojiSticker(emoji: string): { dataUrl: string; width: number; height: number } {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return { dataUrl: '', width: size, height: size };
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '360px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
  ctx.fillText(emoji, size / 2, size / 2 + 18);

  const data = ctx.getImageData(0, 0, size, size).data;
  let minX = size;
  let minY = size;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (data[(y * size + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX) return { dataUrl: c.toDataURL('image/png'), width: size, height: size };
  const pad = 16;
  const cx = Math.max(0, minX - pad);
  const cy = Math.max(0, minY - pad);
  const cw = Math.min(size - cx, maxX - minX + 1 + pad * 2);
  const ch = Math.min(size - cy, maxY - minY + 1 + pad * 2);
  const out = document.createElement('canvas');
  out.width = cw;
  out.height = ch;
  out.getContext('2d')?.drawImage(c, cx, cy, cw, ch, 0, 0, cw, ch);
  return { dataUrl: out.toDataURL('image/png'), width: cw, height: ch };
}

/** Renders a stylized bold text label sticker badge as transparent PNG */
export function renderTextSticker(
  text: string,
  textColor = '#FFFFFF',
  bgColor = '#E11D48',
  fontWeight: '700' | '900' = '900'
): { dataUrl: string; width: number; height: number } {
  const clean = text.trim() || 'STICKER';
  const lines = clean.split('\n').slice(0, 3);
  const fontSize = 110;
  const lineHeight = 128;
  const padX = 56;
  const padY = 40;

  const measure = document.createElement('canvas').getContext('2d');
  if (!measure) return { dataUrl: '', width: 400, height: 200 };
  const font = `${fontWeight} ${fontSize}px Inter, system-ui, -apple-system, sans-serif`;
  measure.font = font;

  let maxLineW = 120;
  for (const line of lines) {
    maxLineW = Math.max(maxLineW, measure.measureText(line).width);
  }

  const w = Math.ceil(maxLineW + padX * 2);
  const h = Math.ceil(lines.length * lineHeight + padY * 2 - 14);
  const r = Math.min(h / 2, 54);

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return { dataUrl: '', width: w, height: h };

  // Pill/rounded badge background if not transparent
  if (bgColor !== 'transparent') {
    ctx.beginPath();
    ctx.roundRect(4, 4, w - 8, h - 8, r);
    ctx.fillStyle = bgColor;
    ctx.fill();
  }

  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = textColor;
  const startY = h / 2 - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, i) => {
    ctx.fillText(line, w / 2, startY + i * lineHeight + 4);
  });

  return { dataUrl: c.toDataURL('image/png'), width: w, height: h };
}

/** Generates a built-in colorful starter sticker pack so users can test immediately */
export function generateSampleStickers(): Array<{
  name: string;
  dataUrl: string;
  width: number;
  height: number;
  kind: 'emoji' | 'text';
  text?: string;
  textColor?: string;
  textBg?: string;
}> {
  const s1 = renderTextSticker('GOOD\nVIBES', '#FFFFFF', '#EC4899', '900');
  const s2 = renderTextSticker('100%\nFRESH', '#0F172A', '#FACC15', '900');
  const s3 = renderTextSticker('MADE WITH\nLOVE', '#FFFFFF', '#6366F1', '900');
  const e1 = renderEmojiSticker('🚀');
  const e2 = renderEmojiSticker('🌈');
  const e3 = renderEmojiSticker('⚡');
  return [
    { name: 'Good Vibes', ...s1, kind: 'text', text: 'GOOD\nVIBES', textColor: '#FFFFFF', textBg: '#EC4899' },
    { name: '100% Fresh', ...s2, kind: 'text', text: '100%\nFRESH', textColor: '#0F172A', textBg: '#FACC15' },
    { name: 'Made With Love', ...s3, kind: 'text', text: 'MADE WITH\nLOVE', textColor: '#FFFFFF', textBg: '#6366F1' },
    { name: 'Rocket', ...e1, kind: 'emoji' },
    { name: 'Rainbow', ...e2, kind: 'emoji' },
    { name: 'Bolt', ...e3, kind: 'emoji' },
  ];
}
