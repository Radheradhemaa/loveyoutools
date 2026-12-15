import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  Grid3X3,
  ImagePlus,
  RefreshCw,
  Sliders,
  Trash2,
  Upload,
} from 'lucide-react';

type MosaicMode = 'self-tile' | 'photo-library';
type TileShape = 'square' | 'rounded' | 'circle' | 'hexagon';

interface TileAsset {
  id: string;
  url: string;
  img: HTMLImageElement;
  r: number;
  g: number;
  b: number;
}

function loadTileAsset(file: File): Promise<TileAsset> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = 16;
      c.height = 16;
      const ctx = c.getContext('2d');
      let r = 128;
      let g = 128;
      let b = 128;
      if (ctx) {
        ctx.drawImage(img, 0, 0, 16, 16);
        const data = ctx.getImageData(0, 0, 16, 16).data;
        let sr = 0;
        let sg = 0;
        let sb = 0;
        const count = 16 * 16;
        for (let i = 0; i < data.length; i += 4) {
          sr += data[i];
          sg += data[i + 1];
          sb += data[i + 2];
        }
        r = Math.round(sr / count);
        g = Math.round(sg / count);
        b = Math.round(sb / count);
      }
      resolve({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        url,
        img,
        r,
        g,
        b,
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Invalid image'));
    };
    img.src = url;
  });
}

function drawTileClip(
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
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
  } else if (shape === 'hexagon') {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const rx = w * 0.52;
    const ry = h * 0.52;
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI / 3) * i - Math.PI / 6;
      const px = cx + rx * Math.cos(angle);
      const py = cy + ry * Math.sin(angle);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
  } else {
    ctx.rect(x, y, w, h);
  }
  ctx.closePath();
}

export default function PhotoMosaicMaker() {
  const [mainUrl, setMainUrl] = useState<string | null>(null);
  const [mainImg, setMainImg] = useState<HTMLImageElement | null>(null);
  const [mainName, setMainName] = useState('photo-mosaic');
  const [tileAssets, setTileAssets] = useState<TileAsset[]>([]);

  const [mode, setMode] = useState<MosaicMode>('self-tile');
  const [cols, setCols] = useState(36);
  const [tileShape, setTileShape] = useState<TileShape>('square');
  const [groutSize, setGroutSize] = useState(2);
  const [groutColor, setGroutColor] = useState('#111827');
  const [colorOverlay, setColorOverlay] = useState(35); // % original image color blend
  const [repeatDistance, setRepeatDistance] = useState(2); // diversity penalty for photo library
  const [compareSplit, setCompareSplit] = useState(100); // 0..100 slider
  const [isDragging, setIsDragging] = useState(false);

  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const tileAssetsRef = useRef<TileAsset[]>([]);
  tileAssetsRef.current = tileAssets;

  useEffect(() => {
    return () => {
      if (mainUrl) URL.revokeObjectURL(mainUrl);
    };
  }, [mainUrl]);

  useEffect(() => {
    return () => {
      tileAssetsRef.current.forEach((t) => URL.revokeObjectURL(t.url));
    };
  }, []);

  const handleMainFile = (file: File | undefined | null) => {
    if (!file || !file.type.startsWith('image/')) return;
    if (mainUrl) URL.revokeObjectURL(mainUrl);
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setMainImg(img);
      setMainUrl(url);
      setMainName(file.name.replace(/\.[^.]+$/, '') || 'photo-mosaic');
    };
    img.src = url;
  };

  const addTilePhotos = async (files: FileList | File[]) => {
    const valid = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (valid.length === 0) return;
    const loaded: TileAsset[] = [];
    for (const f of valid.slice(0, 60)) {
      try {
        loaded.push(await loadTileAsset(f));
      } catch {
        // Skip invalid
      }
    }
    if (loaded.length > 0) {
      setTileAssets((prev) => [...prev, ...loaded]);
      setMode('photo-library');
    }
  };

  const renderMosaicToCanvas = (canvas: HTMLCanvasElement, targetWidth: number, splitPct = 100) => {
    if (!mainImg) return;
    const aspect = mainImg.naturalHeight / mainImg.naturalWidth;
    const outW = targetWidth;
    const outH = Math.max(120, Math.round(targetWidth * aspect));

    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const tileW = outW / cols;
    const rows = Math.max(6, Math.round(outH / tileW));
    const tileH = outH / rows;

    // Sample main image at grid resolution
    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = cols;
    sampleCanvas.height = rows;
    const sCtx = sampleCanvas.getContext('2d');
    if (!sCtx) return;
    sCtx.drawImage(mainImg, 0, 0, cols, rows);
    const pixels = sCtx.getImageData(0, 0, cols, rows).data;

    // Background grout
    ctx.fillStyle = groutColor;
    ctx.fillRect(0, 0, outW, outH);

    const gap = (groutSize * outW) / 1200;
    const useLibrary = mode === 'photo-library' && tileAssets.length > 0;
    const recentGrid: number[][] = Array.from({ length: rows }, () => new Array(cols).fill(-1));

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = (r * cols + c) * 4;
        const pr = pixels[idx];
        const pg = pixels[idx + 1];
        const pb = pixels[idx + 2];

        const x = c * tileW + gap / 2;
        const y = r * tileH + gap / 2;
        const w = Math.max(2, tileW - gap);
        const h = Math.max(2, tileH - gap);

        ctx.save();
        drawTileClip(ctx, tileShape, x, y, w, h);
        ctx.clip();

        if (useLibrary) {
          // Pick closest RGB tile photo with neighbor diversity penalty
          let bestIdx = 0;
          let bestScore = Infinity;
          for (let t = 0; t < tileAssets.length; t++) {
            const tile = tileAssets[t];
            const dr = tile.r - pr;
            const dg = tile.g - pg;
            const db = tile.b - pb;
            let dist = dr * dr + dg * dg + db * db;

            if (tileAssets.length > 3 && repeatDistance > 0) {
              for (let rr = Math.max(0, r - repeatDistance); rr <= r; rr++) {
                for (let cc = Math.max(0, c - repeatDistance); cc <= Math.min(cols - 1, c + repeatDistance); cc++) {
                  if (recentGrid[rr][cc] === t) {
                    dist += 18000;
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
          const chosen = tileAssets[bestIdx].img;
          const scale = Math.max(w / chosen.naturalWidth, h / chosen.naturalHeight);
          const dw = chosen.naturalWidth * scale;
          const dh = chosen.naturalHeight * scale;
          ctx.drawImage(chosen, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);

          if (colorOverlay > 0) {
            ctx.fillStyle = `rgba(${pr}, ${pg}, ${pb}, ${colorOverlay / 100})`;
            ctx.fillRect(x, y, w, h);
          }
        } else if (mode === 'self-tile') {
          // Self-Tile Artistic Mosaic: solid color base + micro texture from main photo
          ctx.fillStyle = `rgb(${pr}, ${pg}, ${pb})`;
          ctx.fillRect(x, y, w, h);

          if (colorOverlay < 95) {
            const srcTileW = mainImg.naturalWidth / cols;
            const srcTileH = mainImg.naturalHeight / rows;
            ctx.globalAlpha = 1 - colorOverlay / 100;
            ctx.drawImage(
              mainImg,
              c * srcTileW,
              r * srcTileH,
              srcTileW,
              srcTileH,
              x,
              y,
              w,
              h
            );
            ctx.globalAlpha = 1;
          }
        }
        ctx.restore();
      }
    }

    // Optional Before / After comparison divider for preview
    if (splitPct < 100) {
      const splitX = (outW * splitPct) / 100;
      ctx.save();
      ctx.beginPath();
      ctx.rect(splitX, 0, outW - splitX, outH);
      ctx.clip();
      ctx.drawImage(mainImg, 0, 0, outW, outH);
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(splitX, 0);
      ctx.lineTo(splitX, outH);
      ctx.stroke();
      ctx.restore();
    }
  };

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !mainImg) return;
    renderMosaicToCanvas(canvas, 960, compareSplit);
  });

  const handleExport = () => {
    if (!mainImg) return;
    const exportCanvas = document.createElement('canvas');
    renderMosaicToCanvas(exportCanvas, 2800, 100);
    const url = exportCanvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${mainName}-mosaic.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {!mainImg ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            handleMainFile(e.dataTransfer.files?.[0]);
          }}
          className={`w-full max-w-lg mx-auto border-2 border-dashed rounded-2xl px-5 py-7 text-center transition-all cursor-pointer relative group ${
            isDragging
              ? 'border-accent bg-accent/10'
              : 'border-border bg-bg-secondary/35 hover:border-accent/60 hover:bg-bg-secondary/60'
          }`}
        >
          <input
            type="file"
            accept="image/*"
            onChange={(e) => {
              handleMainFile(e.target.files?.[0]);
              e.target.value = '';
            }}
            aria-label="Upload main target photo for mosaic"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          <div className="flex flex-col items-center">
            <div className="w-11 h-11 bg-accent/10 text-accent rounded-xl mb-3 flex items-center justify-center group-hover:scale-105 transition-transform">
              <Grid3X3 className="w-5 h-5" />
            </div>
            <p className="font-bold text-base text-text-primary mb-1">
              Upload Main Target Photo
            </p>
            <p className="text-text-muted text-xs mb-3.5">
              Turn any photo into a geometric tile mosaic or a true multi-photo mosaic built from your tile collection
            </p>
            <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent group-hover:bg-accent-hover text-white text-sm font-semibold shadow-sm transition-colors">
              <Upload className="w-4 h-4" /> Select Target Photo
            </span>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
          {/* Controls */}
          <div className="lg:col-span-5 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm order-2 lg:order-1">
            <h3 className="font-bold text-base flex items-center gap-2">
              <Sliders className="w-4 h-4 text-accent" /> Mosaic Settings
            </h3>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMode('self-tile')}
                className={`p-2.5 rounded-xl border text-left transition-all ${
                  mode === 'self-tile'
                    ? 'border-accent bg-accent/10'
                    : 'border-border bg-bg-secondary/40'
                }`}
              >
                <p className="text-xs font-bold">Artistic Pixel Tiles</p>
                <p className="text-[10px] text-text-muted">Single-photo geometric tiles</p>
              </button>
              <button
                type="button"
                onClick={() => setMode('photo-library')}
                className={`p-2.5 rounded-xl border text-left transition-all ${
                  mode === 'photo-library'
                    ? 'border-accent bg-accent/10'
                    : 'border-border bg-bg-secondary/40'
                }`}
              >
                <p className="text-xs font-bold">Photo Library Mosaic</p>
                <p className="text-[10px] text-text-muted">{tileAssets.length} tile photos loaded</p>
              </button>
            </div>

            {mode === 'photo-library' && (
              <div className="rounded-xl border border-border bg-bg-secondary/40 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold">
                    Tile Photos ({tileAssets.length})
                  </span>
                  <div className="flex gap-1.5">
                    <label className="btn bp px-2.5 py-1 text-xs gap-1 cursor-pointer">
                      <ImagePlus className="w-3.5 h-3.5" /> Add Tiles
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files) void addTilePhotos(e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    {tileAssets.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          tileAssets.forEach((t) => URL.revokeObjectURL(t.url));
                          setTileAssets([]);
                        }}
                        className="btn bs px-2 py-1 text-xs text-red-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                {tileAssets.length === 0 ? (
                  <p className="text-[11px] text-amber-600">
                    Upload 5–60 photos to match each cell by color automatically.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto">
                    {tileAssets.map((t) => (
                      <img
                        key={t.id}
                        src={t.url}
                        alt="Tile"
                        className="w-8 h-8 object-cover rounded border border-border"
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="fl">Tile Shape</label>
              <div className="grid grid-cols-4 gap-1.5">
                {(['square', 'rounded', 'circle', 'hexagon'] as TileShape[]).map((sh) => (
                  <button
                    key={sh}
                    type="button"
                    onClick={() => setTileShape(sh)}
                    className={`py-1.5 rounded-lg text-xs font-semibold capitalize border transition-colors ${
                      tileShape === sh
                        ? 'bg-accent text-white border-accent'
                        : 'bg-bg-secondary/50 border-border'
                    }`}
                  >
                    {sh}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="fl flex justify-between text-xs mb-1">
                  <span>Grid Density (Columns)</span>
                  <span>{cols} tiles wide</span>
                </label>
                <input
                  type="range"
                  min={12}
                  max={80}
                  value={cols}
                  onChange={(e) => setCols(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>

              <div>
                <label className="fl flex justify-between text-xs mb-1">
                  <span>Color Tint Blend</span>
                  <span>{colorOverlay}%</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={90}
                  value={colorOverlay}
                  onChange={(e) => setColorOverlay(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="fl flex justify-between text-xs mb-1">
                    <span>Grout Gap</span>
                    <span>{groutSize}px</span>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={10}
                    value={groutSize}
                    onChange={(e) => setGroutSize(Number(e.target.value))}
                    className="w-full accent-accent"
                  />
                </div>
                <label className="flex items-center justify-between p-2 rounded-xl border border-border bg-bg-secondary/40 text-xs font-semibold">
                  <span>Grout Color</span>
                  <input
                    type="color"
                    value={groutColor}
                    onChange={(e) => setGroutColor(e.target.value)}
                    className="w-7 h-7 rounded border border-border cursor-pointer"
                  />
                </label>
              </div>

              {mode === 'photo-library' && (
                <div>
                  <label className="fl flex justify-between text-xs mb-1">
                    <span>Anti-Repeat Spacing</span>
                    <span>{repeatDistance} cells</span>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={4}
                    value={repeatDistance}
                    onChange={(e) => setRepeatDistance(Number(e.target.value))}
                    className="w-full accent-accent"
                  />
                </div>
              )}
            </div>

            <button type="button" onClick={handleExport} className="btn bp w-full gap-2">
              <Download className="w-4 h-4" /> Download 2800px Mosaic PNG
            </button>
          </div>

          {/* Preview */}
          <div className="lg:col-span-7 bg-surface border border-border rounded-2xl p-4 sm:p-5 flex flex-col gap-3 shadow-sm order-1 lg:order-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-text-secondary">
                <span>Split Compare:</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={compareSplit}
                  onChange={(e) => setCompareSplit(Number(e.target.value))}
                  className="w-28 accent-accent"
                />
                <span>{compareSplit}%</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (mainUrl) URL.revokeObjectURL(mainUrl);
                  setMainUrl(null);
                  setMainImg(null);
                }}
                className="btn bs px-3 py-1.5 text-xs gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Change Target Photo
              </button>
            </div>

            <div className="flex-1 flex items-center justify-center bg-bg-secondary/60 rounded-xl p-4 min-h-[340px]">
              <canvas
                ref={previewCanvasRef}
                className="max-w-full max-h-[560px] w-auto h-auto rounded-lg shadow-xl"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
