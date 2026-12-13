import type { Box, ModelUrls, RecognitionResult } from "ppu-paddle-ocr/web";

export interface ClientOcrWordBox {
  text: string;
  confidence: number;
  bbox: {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  };
}

export interface ClientOcrResult {
  text: string;
  detectedLanguage: string;
  confidence: number;
  words: ClientOcrWordBox[];
  unsupportedByLocalAi?: boolean;
}

type PresetId =
  | "v6-small"
  | "v5-mobile"
  | "v5-latin"
  | "v5-devanagari"
  | "v5-tamil"
  | "v5-telugu"
  | "v5-arabic"
  | "v5-cyrillic"
  | "v5-korean"
  | "v3-japanese";

const TESSERACT_ONLY_SCRIPTS = new Set(["ben", "guj", "pan", "urd"]);

const LANGUAGE_LABELS: Record<string, string> = {
  auto: "Auto-Detect (Browser AI)",
  eng: "English",
  hin: "Hindi (Devanagari)",
  mar: "Marathi (Devanagari)",
  tam: "Tamil",
  tel: "Telugu",
  spa: "Spanish",
  fra: "French",
  deu: "German",
  ita: "Italian",
  por: "Portuguese",
  nld: "Dutch",
  rus: "Russian",
  ara: "Arabic",
  chi_sim: "Chinese (Simplified)",
  chi_tra: "Chinese (Traditional)",
  jpn: "Japanese",
  kor: "Korean",
};

function resolvePresetForLanguage(language: string): PresetId | null {
  if (TESSERACT_ONLY_SCRIPTS.has(language)) return null;
  if (language === "hin" || language === "mar") return "v5-devanagari";
  if (language === "tam") return "v5-tamil";
  if (language === "tel") return "v5-telugu";
  if (language === "ara") return "v5-arabic";
  if (language === "rus") return "v5-cyrillic";
  if (language === "kor") return "v5-korean";
  if (language === "jpn") return "v3-japanese";
  if (
    language === "spa" ||
    language === "fra" ||
    language === "deu" ||
    language === "ita" ||
    language === "por" ||
    language === "nld"
  ) {
    return "v5-latin";
  }
  return "v6-small";
}

type WebPaddleOcrService = import("ppu-paddle-ocr/web").PaddleOcrService;
const webServicePromises = new Map<PresetId, Promise<WebPaddleOcrService>>();

async function initWebServiceForPreset(preset: PresetId): Promise<WebPaddleOcrService> {
  const mod = await import("ppu-paddle-ocr/web");
  const presetModels: Record<PresetId, ModelUrls> = {
    "v6-small": mod.V6_SMALL_MODEL,
    "v5-mobile": mod.V5_MOBILE_MODEL,
    "v5-latin": mod.V5_LATIN_MOBILE_MODEL,
    "v5-devanagari": mod.V5_DEVANAGARI_MOBILE_MODEL,
    "v5-tamil": mod.V5_TAMIL_MOBILE_MODEL,
    "v5-telugu": mod.V5_TELUGU_MOBILE_MODEL,
    "v5-arabic": mod.V5_ARABIC_MOBILE_MODEL,
    "v5-cyrillic": mod.V5_CYRILLIC_MOBILE_MODEL,
    "v5-korean": mod.V5_KOREAN_MOBILE_MODEL,
    "v3-japanese": mod.V3_JAPANESE_MOBILE_MODEL,
  };

  const svc = new mod.PaddleOcrService({
    model: presetModels[preset],
    detection: {
      maxSideLength: "auto",
    },
    recognition: {
      maxCropSourceSideLength: 2400,
      minimumConfidence: 0.42,
    },
    pageOrientation: { enabled: false },
  });
  await svc.initialize();
  return svc;
}

async function getWebOcrService(preset: PresetId): Promise<WebPaddleOcrService> {
  const existing = webServicePromises.get(preset);
  if (existing) return existing;

  const created = (async () => {
    try {
      return await initWebServiceForPreset(preset);
    } catch (err) {
      if (preset === "v6-small") {
        return await initWebServiceForPreset("v5-mobile");
      }
      throw err;
    }
  })().catch((err) => {
    webServicePromises.delete(preset);
    throw err;
  });

  webServicePromises.set(preset, created);
  return created;
}

function measureEdgeMedianColor(canvas: HTMLCanvasElement): string {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return "#ffffff";
  const w = canvas.width;
  const h = canvas.height;
  const rVals: number[] = [];
  const gVals: number[] = [];
  const bVals: number[] = [];

  const sampleStrip = (sx: number, sy: number, sw: number, sh: number) => {
    const px = ctx.getImageData(sx, sy, sw, sh).data;
    const step = Math.max(1, Math.floor(px.length / 4 / 32));
    for (let i = 0; i < px.length; i += step * 4) {
      rVals.push(px[i]);
      gVals.push(px[i + 1]);
      bVals.push(px[i + 2]);
    }
  };

  sampleStrip(0, 0, w, 1);
  sampleStrip(0, Math.max(0, h - 1), w, 1);
  sampleStrip(0, 0, 1, h);
  sampleStrip(Math.max(0, w - 1), 0, 1, h);

  if (rVals.length === 0) return "#ffffff";
  rVals.sort((a, b) => a - b);
  gVals.sort((a, b) => a - b);
  bVals.sort((a, b) => a - b);
  const mid = Math.floor(rVals.length / 2);
  return `rgb(${rVals[mid]}, ${gVals[mid]}, ${bVals[mid]})`;
}

function detectSkewDegrees(canvas: HTMLCanvasElement): { degrees: number; gain: number } {
  const maxMeasureSide = 820;
  const scale = Math.min(1, maxMeasureSide / Math.max(1, canvas.width, canvas.height));
  const sw = Math.max(16, Math.round(canvas.width * scale));
  const sh = Math.max(16, Math.round(canvas.height * scale));

  const probe = document.createElement("canvas");
  probe.width = sw;
  probe.height = sh;
  const pCtx = probe.getContext("2d", { willReadFrequently: true });
  if (!pCtx) return { degrees: 0, gain: 1 };
  pCtx.drawImage(canvas, 0, 0, canvas.width, canvas.height, 0, 0, sw, sh);
  const rgba = pCtx.getImageData(0, 0, sw, sh).data;

  const ex: number[] = [];
  const ey: number[] = [];
  const halfW = sw / 2;
  const halfH = sh / 2;

  for (let y = 0; y + 1 < sh; y++) {
    const row = y * sw;
    const nextRow = (y + 1) * sw;
    for (let x = 0; x < sw; x++) {
      const idx = (row + x) * 4 + 1;
      const idxNext = (nextRow + x) * 4 + 1;
      if (Math.abs(rgba[idx] - rgba[idxNext]) > 35) {
        ex.push(x - halfW);
        ey.push(y - halfH);
      }
    }
  }

  if (ex.length < 180) return { degrees: 0, gain: 1 };

  const rows = new Float64Array(Math.ceil(Math.hypot(sw, sh)) + 4);
  const scoreAngle = (deg: number): number => {
    const rad = (deg * Math.PI) / 180;
    const sin = Math.sin(rad);
    const cos = Math.cos(rad);
    const mid = rows.length / 2;
    rows.fill(0);
    for (let i = 0; i < ex.length; i++) {
      const bin = Math.floor(mid - ex[i] * sin + ey[i] * cos);
      if (bin >= 0 && bin < rows.length) rows[bin]++;
    }
    let sum = 0;
    for (let i = 0; i < rows.length; i++) sum += rows[i] * rows[i];
    return sum;
  };

  const baseline = Math.max(1, scoreAngle(0));
  let bestDeg = 0;
  let bestScore = baseline;
  for (let deg = -30; deg <= 30; deg += 1) {
    const s = scoreAngle(deg);
    if (s > bestScore) {
      bestScore = s;
      bestDeg = deg;
    }
  }
  for (let deg = bestDeg - 1; deg <= bestDeg + 1; deg += 0.1) {
    const s = scoreAngle(deg);
    if (s > bestScore) {
      bestScore = s;
      bestDeg = deg;
    }
  }
  return { degrees: bestDeg, gain: bestScore / baseline };
}

function straightenCanvas(
  source: HTMLCanvasElement,
  degrees: number,
  bgColor: string
): { canvas: HTMLCanvasElement; mapBoxBack: (box: Box) => Box } {
  const rad = (degrees * Math.PI) / 180;
  const sin = Math.sin(rad);
  const cos = Math.cos(rad);
  const srcW = source.width;
  const srcH = source.height;
  const outW = Math.ceil(srcW * Math.abs(cos) + srcH * Math.abs(sin));
  const outH = Math.ceil(srcW * Math.abs(sin) + srcH * Math.abs(cos));

  const out = document.createElement("canvas");
  out.width = outW;
  out.height = outH;
  const ctx = out.getContext("2d");
  if (!ctx) return { canvas: source, mapBoxBack: (b) => b };

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, outW, outH);
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate(-rad);
  ctx.drawImage(source, -srcW / 2, -srcH / 2);

  const mapPointBack = (px: number, py: number) => {
    const dx = px - outW / 2;
    const dy = py - outH / 2;
    return {
      x: dx * cos - dy * sin + srcW / 2,
      y: dx * sin + dy * cos + srcH / 2,
    };
  };

  const mapBoxBack = (box: Box): Box => {
    const pts = [
      mapPointBack(box.x, box.y),
      mapPointBack(box.x + box.width, box.y),
      mapPointBack(box.x, box.y + box.height),
      mapPointBack(box.x + box.width, box.y + box.height),
    ];
    const minX = Math.max(0, Math.min(...pts.map((p) => p.x)));
    const minY = Math.max(0, Math.min(...pts.map((p) => p.y)));
    const maxX = Math.min(srcW, Math.max(...pts.map((p) => p.x)));
    const maxY = Math.min(srcH, Math.max(...pts.map((p) => p.y)));
    return {
      x: minX,
      y: minY,
      width: Math.max(1, maxX - minX),
      height: Math.max(1, maxY - minY),
    };
  };

  return { canvas: out, mapBoxBack };
}

function upscaleAndPadCanvas(
  source: HTMLCanvasElement,
  bgColor: string
): { canvas: HTMLCanvasElement; scale: number; pad: number } {
  const maxDim = Math.max(source.width, source.height);
  let scale = 1;
  if (maxDim < 1100) {
    scale = Math.min(2.2, 1360 / Math.max(1, maxDim));
  }
  const scaledW = Math.max(1, Math.round(source.width * scale));
  const scaledH = Math.max(1, Math.round(source.height * scale));
  const pad = 24;

  const out = document.createElement("canvas");
  out.width = scaledW + pad * 2;
  out.height = scaledH + pad * 2;
  const ctx = out.getContext("2d");
  if (ctx) {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, source.width, source.height, pad, pad, scaledW, scaledH);
  }
  return { canvas: out, scale, pad };
}

function cleanTextFragment(raw: string): string {
  return raw
    .replace(/\uFB00/g, "ff")
    .replace(/\uFB01/g, "fi")
    .replace(/\uFB02/g, "fl")
    .replace(/\uFB03/g, "ffi")
    .replace(/\uFB04/g, "ffl")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\u00A0/g, " ")
    .replace(/([a-zA-Z0-9._%+-]+)[®©]([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g, "$1@$2")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function isUsefulItem(item: RecognitionResult): boolean {
  const text = item.text.trim();
  if (!text) return false;
  if (item.confidence < 0.42) return false;
  const hasAlnum = /[\p{L}\p{N}]/u.test(text);
  if (!hasAlnum && item.confidence < 0.72) return false;
  return true;
}

interface MappedItem {
  text: string;
  confidence: number;
  origBox: Box;
  workBox: Box;
}

function formatRecognizedLayout(
  items: MappedItem[],
  layoutMode: "auto" | "block" | "sparse" | "line",
  origW: number,
  origH: number
): { text: string; confidence: number; words: ClientOcrWordBox[] } {
  if (items.length === 0) return { text: "", confidence: 100, words: [] };

  const sortedByY = [...items].sort((a, b) => a.workBox.y - b.workBox.y);
  const rows: MappedItem[][] = [];

  for (const item of sortedByY) {
    const itemMidY = item.workBox.y + item.workBox.height / 2;
    let placed = false;
    for (let r = rows.length - 1; r >= 0; r--) {
      const row = rows[r];
      const refY =
        row.reduce((s, it) => s + it.workBox.y + it.workBox.height / 2, 0) / row.length;
      const refH = row.reduce((s, it) => s + it.workBox.height, 0) / row.length;
      const tol = Math.max(8, Math.min(refH, item.workBox.height) * 0.62);
      if (Math.abs(itemMidY - refY) <= tol) {
        row.push(item);
        placed = true;
        break;
      }
    }
    if (!placed) rows.push([item]);
  }

  for (const row of rows) row.sort((a, b) => a.workBox.x - b.workBox.x);
  rows.sort((a, b) => a[0].workBox.y - b[0].workBox.y);

  const rowMetrics = rows.map((row) => {
    const top = Math.min(...row.map((r) => r.workBox.y));
    const bottom = Math.max(...row.map((r) => r.workBox.y + r.workBox.height));
    const avgH = row.reduce((s, r) => s + r.workBox.height, 0) / row.length;
    return { row, top, bottom, height: Math.max(8, bottom - top), avgH };
  });

  const sortedHeights = [...rowMetrics].map((m) => m.avgH).sort((a, b) => a - b);
  const medianRowH = sortedHeights[Math.floor(sortedHeights.length / 2)] || 20;

  const multiColRowCount = rows.filter((row) => {
    if (row.length < 2) return false;
    const avgH = row.reduce((s, r) => s + r.workBox.height, 0) / row.length;
    for (let i = 1; i < row.length; i++) {
      const prevEnd = row[i - 1].workBox.x + row[i - 1].workBox.width;
      if (row[i].workBox.x - prevEnd > avgH * 2.1) return true;
    }
    return false;
  }).length;
  const looksTabular = layoutMode === "sparse" || multiColRowCount >= 2;

  const formattedLines: string[] = [];
  for (let i = 0; i < rowMetrics.length; i++) {
    const { row, top, avgH } = rowMetrics[i];
    if (i > 0 && layoutMode !== "line") {
      const vGap = top - rowMetrics[i - 1].bottom;
      if (vGap > medianRowH * 1.45 && layoutMode !== "block") {
        formattedLines.push("");
      }
    }
    let lineStr = row[0].text;
    for (let j = 1; j < row.length; j++) {
      const prev = row[j - 1];
      const curr = row[j];
      const gap = curr.workBox.x - (prev.workBox.x + prev.workBox.width);
      const separator =
        layoutMode === "line" || layoutMode === "block"
          ? " "
          : gap > avgH * 2.2 && (looksTabular || gap > avgH * 3.0)
            ? " | "
            : " ";
      lineStr += separator + curr.text;
    }
    formattedLines.push(lineStr.trim());
  }

  const finalText =
    layoutMode === "line"
      ? formattedLines.filter(Boolean).join(" ").replace(/\s+/g, " ").trim()
      : formattedLines.join("\n").replace(/\n{3,}/g, "\n\n").trim();

  const avgConfidence = Math.round(
    (items.reduce((sum, it) => sum + it.confidence, 0) / items.length) * 100
  );

  const words: ClientOcrWordBox[] = [];
  const invW = 1 / Math.max(1, origW);
  const invH = 1 / Math.max(1, origH);

  for (const row of rows) {
    for (const item of row) {
      const b = item.origBox;
      const nx0 = Math.max(0, Math.min(1, b.x * invW));
      const ny0 = Math.max(0, Math.min(1, b.y * invH));
      const nx1 = Math.max(0, Math.min(1, (b.x + b.width) * invW));
      const ny1 = Math.max(0, Math.min(1, (b.y + b.height) * invH));
      if (nx1 <= nx0 || ny1 <= ny0) continue;

      const tokens = item.text.split(/\s+/).filter(Boolean);
      const confPct = Math.round(item.confidence * 100);
      if (tokens.length <= 1) {
        words.push({
          text: item.text,
          confidence: confPct,
          bbox: { x0: nx0, y0: ny0, x1: nx1, y1: ny1 },
        });
      } else {
        const totalChars = Math.max(1, item.text.length);
        const totalWidth = nx1 - nx0;
        let cursor = 0;
        for (const token of tokens) {
          const idx = item.text.indexOf(token, cursor);
          const startIdx = idx >= 0 ? idx : cursor;
          const endIdx = startIdx + token.length;
          cursor = endIdx;
          const wx0 = nx0 + (startIdx / totalChars) * totalWidth;
          const wx1 = nx0 + (endIdx / totalChars) * totalWidth;
          words.push({
            text: token,
            confidence: confPct,
            bbox: { x0: wx0, y0: ny0, x1: Math.max(wx0 + 0.002, wx1), y1: ny1 },
          });
        }
      }
    }
  }

  return {
    text: finalText,
    confidence: Math.max(0, Math.min(100, avgConfidence)),
    words,
  };
}

function detectLanguageLabel(requestedLang: string, text: string): string {
  if (requestedLang && requestedLang !== "auto") {
    return LANGUAGE_LABELS[requestedLang] || requestedLang;
  }
  if (/[\u0900-\u097F]/.test(text)) return "Devanagari / Mixed";
  if (/[\u0600-\u06FF]/.test(text)) return "Arabic / Mixed";
  if (/[\u0400-\u04FF]/.test(text)) return "Cyrillic / Mixed";
  if (/[\u4E00-\u9FFF]/.test(text)) return "Chinese / Mixed";
  if (/[\u3040-\u30FF]/.test(text)) return "Japanese";
  if (/[\uAC00-\uD7AF]/.test(text)) return "Korean";
  if (/[\u0B80-\u0BFF]/.test(text)) return "Tamil";
  if (/[\u0C00-\u0C7F]/.test(text)) return "Telugu";
  return text ? "English / Auto (Local AI)" : "None";
}

export async function extractTextWithClientAi(params: {
  imageDataUrl: string;
  language?: string;
  layoutMode?: "auto" | "block" | "sparse" | "line";
  deepVerify?: boolean;
}): Promise<ClientOcrResult> {
  const language = params.language || "auto";
  const layoutMode = params.layoutMode || "auto";
  const deepVerify = params.deepVerify ?? true;

  const preset = resolvePresetForLanguage(language);
  if (!preset) {
    return {
      text: "",
      detectedLanguage: language,
      confidence: 0,
      words: [],
      unsupportedByLocalAi: true,
    };
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Could not decode image for browser AI Vision."));
    el.src = params.imageDataUrl;
  });

  const origW = Math.max(1, img.naturalWidth || img.width);
  const origH = Math.max(1, img.naturalHeight || img.height);
  const rawCanvas = document.createElement("canvas");
  rawCanvas.width = origW;
  rawCanvas.height = origH;
  rawCanvas.getContext("2d")?.drawImage(img, 0, 0, origW, origH);

  let workingCanvas: HTMLCanvasElement = rawCanvas;
  const service = await getWebOcrService(preset);

  const bgColor = measureEdgeMedianColor(workingCanvas);

  let mapDeskewBack: ((box: Box) => Box) | null = null;
  if (deepVerify) {
    const skew = detectSkewDegrees(workingCanvas);
    if (Math.abs(skew.degrees) >= 0.8 && Math.abs(skew.degrees) <= 30 && skew.gain >= 1.25) {
      const straightened = straightenCanvas(workingCanvas, skew.degrees, bgColor);
      workingCanvas = straightened.canvas;
      mapDeskewBack = straightened.mapBoxBack;
    }
  }

  const prepped = upscaleAndPadCanvas(workingCanvas, bgColor);
  const blob = await new Promise<Blob>((resolve, reject) => {
    prepped.canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Failed to encode canvas for OCR."))),
      "image/png"
    );
  });
  const arrayBuffer = await blob.arrayBuffer();
  const rawResult = await service.recognize(arrayBuffer, { flatten: true, noCache: false });

  const usefulItems = rawResult.results.filter(isUsefulItem);
  const mappedItems: MappedItem[] = [];

  for (const item of usefulItems) {
    const cleaned = cleanTextFragment(item.text);
    if (!cleaned) continue;

    const unpaddedBox: Box = {
      x: Math.max(0, (item.box.x - prepped.pad) / prepped.scale),
      y: Math.max(0, (item.box.y - prepped.pad) / prepped.scale),
      width: Math.max(1, item.box.width / prepped.scale),
      height: Math.max(1, item.box.height / prepped.scale),
    };

    const orientedBox = mapDeskewBack ? mapDeskewBack(unpaddedBox) : unpaddedBox;
    const clampedBox: Box = {
      x: Math.max(0, Math.min(origW, orientedBox.x)),
      y: Math.max(0, Math.min(origH, orientedBox.y)),
      width: Math.max(1, Math.min(origW, orientedBox.width)),
      height: Math.max(1, Math.min(origH, orientedBox.height)),
    };

    mappedItems.push({
      text: cleaned,
      confidence: item.confidence,
      origBox: clampedBox,
      workBox: unpaddedBox,
    });
  }

  const formatted = formatRecognizedLayout(mappedItems, layoutMode, origW, origH);

  return {
    text: formatted.text,
    detectedLanguage: detectLanguageLabel(language, formatted.text),
    confidence: formatted.confidence,
    words: formatted.words,
  };
}
