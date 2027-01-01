import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useToolWindowMode } from '../contexts/FocusModeContext';
import { jsPDF } from 'jspdf';
import {
  Download,
  FileText,
  Grid3X3,
  ImagePlus,
  Loader2,
  RefreshCw,
  Shuffle,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  buildMosaicPlan,
  canvasToBlob,
  createDemoMosaicAssets,
  DEFAULT_MOSAIC_SETTINGS,
  downloadBlob,
  extractSelfTilesFromImage,
  loadTileAsset,
  renderMosaicPlanToCanvas,
  type ColorGrade,
  type ExportRes,
  type MosaicMode,
  type MosaicSettings,
  type TileAsset,
  type TileShape,
} from './photoMosaic/engine';

export default function PhotoMosaicMaker() {
  const [mainUrl, setMainUrl] = useState<string | null>(null);
  const [mainImg, setMainImg] = useState<HTMLImageElement | null>(null);
  useToolWindowMode(Boolean(mainImg));
  const [mainName, setMainName] = useState('photo-mosaic');
  const [tileAssets, setTileAssets] = useState<TileAsset[]>([]);
  const [settings, setSettings] = useState<MosaicSettings>(DEFAULT_MOSAIC_SETTINGS);
  const [exportRes, setExportRes] = useState<ExportRes>(2800);

  // Preview interaction states
  const [compareSplit, setCompareSplit] = useState(100); // 0..100 %
  const [zoom, setZoom] = useState(1); // 1, 1.5, 2.5, 4
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const [hoveredTile, setHoveredTile] = useState<{
    col: number;
    row: number;
    name: string;
    rgb: string;
    tileThumb: HTMLCanvasElement | null;
  } | null>(null);

  // Loading & export progress
  const [loadingTiles, setLoadingTiles] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [exportPct, setExportPct] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const hoverThumbRef = useRef<HTMLCanvasElement>(null);
  const tileAssetsRef = useRef<TileAsset[]>([]);
  tileAssetsRef.current = tileAssets;

  useEffect(() => {
    return () => {
      if (mainUrl) URL.revokeObjectURL(mainUrl);
    };
  }, [mainUrl]);

  useEffect(() => {
    return () => {
      tileAssetsRef.current.forEach((t) => {
        if (t.url) URL.revokeObjectURL(t.url);
      });
    };
  }, []);

  // Derive self-slice tiles memoized whenever mainImg changes
  const selfTiles = useMemo(() => {
    if (!mainImg) return [];
    return extractSelfTilesFromImage(mainImg);
  }, [mainImg]);

  const activeTilePool = useMemo(() => {
    if (settings.mode === 'self-slice') return selfTiles;
    if (settings.mode === 'photo-library') return tileAssets;
    return [];
  }, [selfTiles, settings.mode, tileAssets]);

  // Compute mosaic matching plan cleanly when inputs change (NOT on hover/split drag!)
  const mosaicPlan = useMemo(() => {
    if (!mainImg) return null;
    return buildMosaicPlan(mainImg, activeTilePool, settings, 1100);
  }, [mainImg, activeTilePool, settings]);

  // Render preview canvas whenever plan or mainImg changes
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !mainImg || !mosaicPlan) return;
    let cancelled = false;
    void renderMosaicPlanToCanvas(canvas, mainImg, activeTilePool, mosaicPlan, settings).then(() => {
      if (cancelled) return;
    });
    return () => {
      cancelled = true;
    };
  }, [mainImg, activeTilePool, mosaicPlan, settings]);

  // Paint hovered tile preview thumbnail
  useEffect(() => {
    const c = hoverThumbRef.current;
    if (!c || !hoveredTile?.tileThumb) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(hoveredTile.tileThumb, 0, 0, c.width, c.height);
  }, [hoveredTile]);

  const handleMainFile = (file: File | undefined | null) => {
    if (!file || !file.type.startsWith('image/')) {
      setErrorMsg('Please select a valid JPG, PNG, or WebP image.');
      return;
    }
    setErrorMsg(null);
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      if (mainUrl) URL.revokeObjectURL(mainUrl);
      setMainImg(img);
      setMainUrl(url);
      setMainName(file.name.replace(/\.[^.]+$/, '') || 'photo-mosaic');
      setZoom(1);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setErrorMsg('Could not decode this image file. Try a different JPG or PNG.');
    };
    img.src = url;
  };

  const addTilePhotos = async (files: FileList | File[]) => {
    const valid = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (valid.length === 0) return;
    setErrorMsg(null);
    setLoadingTiles(true);
    try {
      const remaining = Math.max(0, 300 - tileAssets.length);
      const batch = valid.slice(0, remaining);
      const loaded: TileAsset[] = [];
      for (const f of batch) {
        try {
          loaded.push(await loadTileAsset(f));
        } catch {
          // skip corrupt files safely
        }
      }
      if (loaded.length > 0) {
        setTileAssets((prev) => [...prev, ...loaded]);
        setSettings((s) => ({ ...s, mode: 'photo-library' }));
      }
    } finally {
      setLoadingTiles(false);
    }
  };

  const removeSingleTile = (id: string) => {
    setTileAssets((prev) => {
      const found = prev.find((t) => t.id === id);
      if (found?.url) URL.revokeObjectURL(found.url);
      return prev.filter((t) => t.id !== id);
    });
  };

  const handleLoadDemo = async () => {
    setLoadingTiles(true);
    setErrorMsg(null);
    try {
      const demo = await createDemoMosaicAssets();
      if (mainUrl) URL.revokeObjectURL(mainUrl);
      setMainUrl(null);
      setMainImg(demo.mainImg);
      setMainName(demo.mainName);
      tileAssets.forEach((t) => {
        if (t.url) URL.revokeObjectURL(t.url);
      });
      setTileAssets(demo.tiles);
      setSettings((s) => ({ ...s, mode: 'photo-library', cols: 38, colorOverlay: 20, tileShape: 'rounded', groutSize: 2 }));
      setCompareSplit(100);
      setZoom(1);
    } finally {
      setLoadingTiles(false);
    }
  };

  const handleExport = async (format: 'png' | 'jpg' | 'webp' | 'pdf') => {
    if (!mainImg) return;
    setExporting(format);
    setExportPct(0);
    setErrorMsg(null);
    try {
      const targetW = format === 'pdf' ? Math.min(exportRes, 3200) : exportRes;
      const exportPlan = buildMosaicPlan(mainImg, activeTilePool, settings, targetW);
      const exportCanvas = document.createElement('canvas');
      await renderMosaicPlanToCanvas(
        exportCanvas,
        mainImg,
        activeTilePool,
        exportPlan,
        settings,
        (pct) => setExportPct(pct)
      );

      if (format === 'pdf') {
        const isLand = exportCanvas.width > exportCanvas.height;
        const pdf = new jsPDF({
          orientation: isLand ? 'landscape' : 'portrait',
          unit: 'mm',
          format: 'a4',
        });
        const pageW = isLand ? 297 : 210;
        const pageH = isLand ? 210 : 297;
        const margin = 8;
        const maxW = pageW - margin * 2;
        const maxH = pageH - margin * 2;
        const ratio = Math.min(maxW / exportCanvas.width, maxH / exportCanvas.height);
        const dw = exportCanvas.width * ratio;
        const dh = exportCanvas.height * ratio;
        pdf.addImage(
          exportCanvas.toDataURL('image/jpeg', 0.94),
          'JPEG',
          (pageW - dw) / 2,
          (pageH - dh) / 2,
          dw,
          dh
        );
        pdf.save(`${mainName}-mosaic-a4.pdf`);
        return;
      }

      const mime = format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg';
      const quality = format === 'png' ? undefined : 0.93;
      const blob = await canvasToBlob(exportCanvas, mime, quality);
      downloadBlob(blob, `${mainName}-mosaic-${targetW}px.${format}`);
    } catch {
      setErrorMsg('Export failed on this resolution. Try 1600px or 2800px.');
    } finally {
      setExporting(null);
      setExportPct(0);
    }
  };

  // Pointer handler for direct drag Before/After split & hover tile inspection
  const updateSplitFromPointer = (clientX: number) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pct = Math.max(0, Math.min(100, ((clientX - rect.left) / Math.max(1, rect.width)) * 100));
    setCompareSplit(Math.round(pct));
  };

  const handleStageMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isDraggingSplit) {
      updateSplitFromPointer(e.clientX);
      return;
    }
    if (!mosaicPlan || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const rx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ry = (e.clientY - rect.top) / Math.max(1, rect.height);
    const col = Math.max(0, Math.min(mosaicPlan.stats.cols - 1, Math.floor(rx * mosaicPlan.stats.cols)));
    const row = Math.max(0, Math.min(mosaicPlan.stats.rows - 1, Math.floor(ry * mosaicPlan.stats.rows)));
    const cell = mosaicPlan.grid[row]?.[col];
    if (!cell) return;
    const tile = cell.tileIndex >= 0 ? activeTilePool[cell.tileIndex] : null;
    setHoveredTile({
      col: col + 1,
      row: row + 1,
      name: tile ? tile.name : `Pixel Tile (${col + 1}, ${row + 1})`,
      rgb: `rgb(${cell.targetR}, ${cell.targetG}, ${cell.targetB})`,
      tileThumb: tile ? tile.thumb : null,
    });
  };

  useEffect(() => {
    if (!isDraggingSplit) return;
    const onMove = (e: PointerEvent) => updateSplitFromPointer(e.clientX);
    const onUp = () => setIsDraggingSplit(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [isDraggingSplit]);

  const origPreviewSrc = useMemo(() => {
    if (mainUrl) return mainUrl;
    if (!mainImg) return '';
    return mainImg.src;
  }, [mainImg, mainUrl]);

  return (
    <div className="space-y-4">
      {errorMsg && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300 px-4 py-2.5 text-xs font-semibold flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} aria-label="Dismiss error">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {!mainImg ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingFile(true);
          }}
          onDragLeave={() => setIsDraggingFile(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingFile(false);
            handleMainFile(e.dataTransfer.files?.[0]);
          }}
          className={`w-full max-w-xl mx-auto border-2 border-dashed rounded-2xl px-6 py-9 text-center transition-all relative space-y-4 ${
            isDraggingFile
              ? 'border-accent bg-accent/10'
              : 'border-border bg-bg-secondary/35 hover:border-accent/60 hover:bg-bg-secondary/60'
          }`}
        >
          <div className="w-14 h-14 mx-auto bg-accent/10 text-accent rounded-2xl flex items-center justify-center">
            <Grid3X3 className="w-7 h-7" />
          </div>
          <div className="space-y-1">
            <h2 className="font-extrabold text-lg sm:text-xl text-text-primary">
              Upload Main Target Photo
            </h2>
            <p className="text-text-secondary text-xs sm:text-sm max-w-md mx-auto">
              Turn any photo into a true multi-photo tile mosaic, self-sliced mosaic, or honeycomb geometric mosaic — with 4K PNG, JPG, WebP, and A4 PDF export.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <label className="btn bp px-5 py-2.5 text-sm gap-2 cursor-pointer">
              <Upload className="w-4 h-4" /> Select Target Photo
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  handleMainFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
            <button
              type="button"
              disabled={loadingTiles}
              onClick={() => void handleLoadDemo()}
              className="btn bs px-4 py-2.5 text-sm gap-2"
            >
              {loadingTiles ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4 text-accent" />}
              Try Demo Mosaic
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-text-muted pt-1">
            <span>• Up to 300 tile photos</span>
            <span>• Honeycomb Hexagon & Diamond</span>
            <span>• Perceptual Color Matching</span>
            <span>• 4K Export & Zoom Inspect</span>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 items-start">
          {/* Right Controls Panel (Scrollable) */}
          <div className="lg:col-span-5 xl:col-span-4 bg-surface border border-border rounded-xl p-3 sm:p-4 space-y-3 shadow-xs order-2 lg:order-2 settings-scroll-pane">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-bold text-base flex items-center gap-2">
                <Sliders className="w-4 h-4 text-accent" /> Mosaic Controls
              </h3>
              <button
                type="button"
                onClick={() => setSettings((s) => ({ ...s, seed: s.seed + 1 }))}
                className="btn bs px-2.5 py-1 text-xs gap-1"
                title="Shuffle tile arrangement"
              >
                <Shuffle className="w-3.5 h-3.5" /> Shuffle
              </button>
            </div>

            {/* 3 Mosaic Modes */}
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'photo-library', label: 'Photo Library', sub: `${tileAssets.length} tiles` },
                  { id: 'self-slice', label: 'Self-Slice', sub: '64 slices' },
                  { id: 'artistic', label: 'Artistic', sub: 'Pixel tiles' },
                ] as { id: MosaicMode; label: string; sub: string }[]
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSettings((s) => ({ ...s, mode: m.id }))}
                  className={`p-2 rounded-xl border text-center transition-all ${
                    settings.mode === m.id
                      ? 'border-accent bg-accent/10 text-accent'
                      : 'border-border bg-bg-secondary/40 text-text-primary hover:border-accent/40'
                  }`}
                >
                  <div className="text-[11px] font-bold leading-tight">{m.label}</div>
                  <div className="text-[10px] text-text-muted mt-0.5">{m.sub}</div>
                </button>
              ))}
            </div>

            {/* Tile Library Manager */}
            {settings.mode === 'photo-library' && (
              <div className="rounded-xl border border-border bg-bg-secondary/40 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold">Tile Photos ({tileAssets.length}/300)</span>
                  <div className="flex gap-1.5">
                    <label className="btn bp px-2.5 py-1 text-xs gap-1 cursor-pointer">
                      {loadingTiles ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImagePlus className="w-3.5 h-3.5" />}
                      Add Tiles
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
                          tileAssets.forEach((t) => {
                            if (t.url) URL.revokeObjectURL(t.url);
                          });
                          setTileAssets([]);
                        }}
                        className="btn bs px-2 py-1 text-xs text-red-500"
                        title="Clear all tiles"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                {tileAssets.length === 0 ? (
                  <p className="text-[11px] text-amber-600 dark:text-amber-400">
                    Upload 10–300 photos for a true photo mosaic, or switch to <strong>Self-Slice</strong> to use your target photo automatically.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pr-0.5">
                    {tileAssets.map((t) => (
                      <div key={t.id} className="relative group w-9 h-9">
                        <img
                          src={t.url || t.thumb.toDataURL()}
                          alt={t.name}
                          className="w-9 h-9 object-cover rounded-md border border-border"
                        />
                        <button
                          type="button"
                          onClick={() => removeSingleTile(t.id)}
                          aria-label={`Remove ${t.name}`}
                          className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-600 text-white hidden group-hover:flex items-center justify-center"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 5 Tile Shapes */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-text-secondary">Tile Shape</label>
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-1">
                {(['square', 'rounded', 'circle', 'hexagon', 'diamond'] as TileShape[]).map((sh) => (
                  <button
                    key={sh}
                    type="button"
                    onClick={() => setSettings((s) => ({ ...s, tileShape: sh }))}
                    className={`py-1.5 px-1 rounded-lg text-[10px] font-bold capitalize border transition-colors ${
                      settings.tileShape === sh
                        ? 'bg-accent text-white border-accent'
                        : 'bg-bg-secondary/50 border-border hover:border-accent/40'
                    }`}
                  >
                    {sh === 'hexagon' ? 'Hex' : sh}
                  </button>
                ))}
              </div>
            </div>

            {/* Sliders */}
            <div className="space-y-2.5 text-xs">
              <div>
                <div className="flex justify-between font-bold mb-1">
                  <span className="text-text-secondary">Grid Density</span>
                  <span className="font-mono">{settings.cols} columns</span>
                </div>
                <input
                  type="range"
                  min={12}
                  max={90}
                  value={settings.cols}
                  onChange={(e) => setSettings((s) => ({ ...s, cols: Number(e.target.value) }))}
                  className="w-full accent-accent"
                />
              </div>

              <div>
                <div className="flex justify-between font-bold mb-1">
                  <span className="text-text-secondary">Original Color Blend</span>
                  <span className="font-mono">{settings.colorOverlay}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={90}
                  value={settings.colorOverlay}
                  onChange={(e) => setSettings((s) => ({ ...s, colorOverlay: Number(e.target.value) }))}
                  className="w-full accent-accent"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex justify-between font-bold mb-1">
                    <span className="text-text-secondary">Grout Gap</span>
                    <span className="font-mono">{settings.groutSize}px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={10}
                    value={settings.groutSize}
                    onChange={(e) => setSettings((s) => ({ ...s, groutSize: Number(e.target.value) }))}
                    className="w-full accent-accent"
                  />
                </div>
                <label className="flex items-center justify-between p-2 rounded-xl border border-border bg-bg-secondary/40 font-bold">
                  <span>Grout</span>
                  <input
                    type="color"
                    value={settings.groutColor}
                    onChange={(e) => setSettings((s) => ({ ...s, groutColor: e.target.value }))}
                    className="w-6 h-6 rounded border border-border cursor-pointer"
                  />
                </label>
              </div>

              {settings.mode !== 'artistic' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex justify-between font-bold mb-1">
                      <span className="text-text-secondary">Anti-Repeat</span>
                      <span className="font-mono">{settings.repeatDistance}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={6}
                      value={settings.repeatDistance}
                      onChange={(e) => setSettings((s) => ({ ...s, repeatDistance: Number(e.target.value) }))}
                      className="w-full accent-accent"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between font-bold mb-1">
                      <span className="text-text-secondary">Max Uses</span>
                      <span className="font-mono">{settings.maxRepeats === 0 ? '∞' : settings.maxRepeats}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={50}
                      value={settings.maxRepeats}
                      onChange={(e) => setSettings((s) => ({ ...s, maxRepeats: Number(e.target.value) }))}
                      className="w-full accent-accent"
                    />
                  </div>
                </div>
              )}

              {/* Color Grade & 3D Bevel */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <label className="font-bold">
                  <span className="text-[11px] text-text-secondary block mb-1">Color Grade</span>
                  <select
                    value={settings.colorGrade}
                    onChange={(e) => setSettings((s) => ({ ...s, colorGrade: e.target.value as ColorGrade }))}
                    className="w-full rounded-lg border border-border bg-bg-secondary px-2 py-1.5 text-xs font-semibold"
                  >
                    <option value="normal">Original</option>
                    <option value="vibrant">Vibrant Pop</option>
                    <option value="bw">Black & White</option>
                    <option value="sepia">Vintage Sepia</option>
                    <option value="cool">Cool Tone</option>
                  </select>
                </label>
                <label className="flex items-center justify-between px-2.5 py-2 mt-4 rounded-lg border border-border bg-bg-secondary/40 font-bold cursor-pointer">
                  <span>3D Gloss</span>
                  <input
                    type="checkbox"
                    checked={settings.bevel3d}
                    onChange={(e) => setSettings((s) => ({ ...s, bevel3d: e.target.checked }))}
                    className="w-4 h-4 accent-accent"
                  />
                </label>
              </div>
            </div>

            {/* Export Options */}
            <div className="rounded-xl border border-border bg-bg-secondary/35 p-3 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-bold">
                <span>Export Resolution</span>
                <select
                  value={exportRes}
                  onChange={(e) => setExportRes(Number(e.target.value) as ExportRes)}
                  className="rounded-lg border border-border bg-surface px-2 py-1 font-mono text-xs"
                >
                  <option value={1600}>HD (1600px)</option>
                  <option value={2800}>Ultra HD (2800px)</option>
                  <option value={4200}>4K Poster (4200px)</option>
                </select>
              </div>

              {exporting && (
                <div className="space-y-1">
                  <div className="h-1.5 w-full bg-border rounded-full overflow-hidden">
                    <div
                      className="h-full bg-accent transition-all duration-150"
                      style={{ width: `${exportPct}%` }}
                    />
                  </div>
                  <div className="text-[10px] font-bold text-accent text-center">
                    Rendering {exporting.toUpperCase()}... {exportPct}%
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={Boolean(exporting)}
                  onClick={() => void handleExport('png')}
                  className="btn bp py-2 text-xs gap-1.5 justify-center"
                >
                  {exporting === 'png' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  PNG
                </button>
                <button
                  type="button"
                  disabled={Boolean(exporting)}
                  onClick={() => void handleExport('jpg')}
                  className="btn bs py-2 text-xs gap-1.5 justify-center"
                >
                  {exporting === 'jpg' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  JPG
                </button>
                <button
                  type="button"
                  disabled={Boolean(exporting)}
                  onClick={() => void handleExport('webp')}
                  className="btn bs py-2 text-xs gap-1.5 justify-center"
                >
                  {exporting === 'webp' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  WebP
                </button>
                <button
                  type="button"
                  disabled={Boolean(exporting)}
                  onClick={() => void handleExport('pdf')}
                  className="btn bs py-2 text-xs gap-1.5 justify-center"
                >
                  {exporting === 'pdf' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
                  A4 PDF
                </button>
              </div>
            </div>
          </div>

          {/* Left Preview Stage (Pinned) */}
          <div className="lg:col-span-7 xl:col-span-8 bg-surface border border-border rounded-xl p-3 sm:p-4 flex flex-col gap-2.5 shadow-xs order-1 lg:order-1 preview-sticky-pane">
            {/* Top Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1 bg-bg-secondary border border-border rounded-lg px-2 py-1">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.1, Number((z - (z <= 0.5 ? 0.1 : 0.25)).toFixed(2))))}
                    className="p-0.5 hover:text-accent"
                    aria-label="Zoom out"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom(1)}
                    title="Reset zoom to 100%"
                    className="font-mono font-bold w-10 text-center hover:text-accent cursor-pointer"
                  >
                    {Math.round(zoom * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(5, Number((z + (z < 0.5 ? 0.1 : 0.25)).toFixed(2))))}
                    className="p-0.5 hover:text-accent"
                    aria-label="Zoom in"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-1.5 text-text-secondary">
                  <span className="font-semibold hidden sm:inline">Compare:</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={compareSplit}
                    onChange={(e) => setCompareSplit(Number(e.target.value))}
                    className="w-24 accent-accent"
                  />
                  <span className="font-mono">{compareSplit}%</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (mainUrl) URL.revokeObjectURL(mainUrl);
                  setMainUrl(null);
                  setMainImg(null);
                  setHoveredTile(null);
                }}
                className="btn bs px-3 py-1.5 text-xs gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Change Photo
              </button>
            </div>

            {/* Live Canvas with Draggable Split & Zoom Inspect */}
            <div className="flex-1 min-h-0 overflow-auto bg-bg-secondary/65 rounded-lg p-1.5 sm:p-2.5 flex items-center justify-center relative">
              <div
                ref={stageRef}
                onMouseMove={handleStageMouseMove}
                onMouseLeave={() => setHoveredTile(null)}
                style={{
                  width: zoom > 1 ? `${zoom * 100}%` : 'auto',
                  maxWidth: zoom > 1 ? 'none' : '100%',
                  transform: zoom < 1 ? `scale(${zoom})` : undefined,
                  transformOrigin: 'center center',
                }}
                className="relative inline-block rounded-lg overflow-hidden shadow-xl select-none cursor-crosshair"
              >
                <canvas
                  ref={previewCanvasRef}
                  className="block max-w-full w-full h-auto"
                  style={{ maxHeight: zoom <= 1 ? 'calc(100dvh - 10rem)' : 'none', width: zoom <= 1 ? 'auto' : '100%' }}
                />

                {/* Original Image Overlay clipped by draggable split slider */}
                {compareSplit < 100 && origPreviewSrc && (
                  <>
                    <div
                      className="absolute inset-0 pointer-events-none overflow-hidden"
                      style={{ clipPath: `inset(0 0 0 ${compareSplit}%)` }}
                    >
                      <img src={origPreviewSrc} alt="Original comparison" className="w-full h-full object-cover" />
                    </div>
                    <button
                      type="button"
                      aria-label="Drag before and after comparison slider"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setIsDraggingSplit(true);
                      }}
                      style={{ left: `${compareSplit}%` }}
                      className="absolute top-0 bottom-0 -translate-x-1/2 w-6 cursor-ew-resize flex items-center justify-center z-20"
                    >
                      <span className="block w-0.5 h-full bg-white shadow" />
                      <span className="absolute w-6 h-6 rounded-full bg-white text-slate-900 shadow-lg border border-black/15 text-[10px] font-black flex items-center justify-center">
                        ↔
                      </span>
                    </button>
                  </>
                )}
              </div>

              {/* Floating Tile Inspector Callout */}
              {hoveredTile && (
                <div className="hidden sm:flex items-center gap-2.5 absolute bottom-3 left-3 bg-slate-900/90 text-white backdrop-blur-xs rounded-xl px-2.5 py-2 shadow-lg pointer-events-none z-30">
                  {hoveredTile.tileThumb ? (
                    <canvas ref={hoverThumbRef} width={44} height={44} className="w-11 h-11 rounded-md border border-white/25" />
                  ) : (
                    <div className="w-11 h-11 rounded-md border border-white/25" style={{ backgroundColor: hoveredTile.rgb }} />
                  )}
                  <div className="text-[11px] leading-tight pr-1">
                    <div className="font-bold max-w-[140px] truncate">{hoveredTile.name}</div>
                    <div className="text-white/70 font-mono">
                      Cell {hoveredTile.col}, {hoveredTile.row}
                    </div>
                    <div className="flex items-center gap-1 text-white/70 font-mono">
                      <span className="w-2.5 h-2.5 rounded-full border border-white/30" style={{ backgroundColor: hoveredTile.rgb }} />
                      {hoveredTile.rgb}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Live Analytics Bar */}
            {mosaicPlan && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
                <div className="rounded-xl border border-border bg-bg-secondary/40 px-2.5 py-2">
                  <div className="font-mono font-extrabold text-text-primary">
                    {mosaicPlan.stats.cols} × {mosaicPlan.stats.rows}
                  </div>
                  <div className="text-[10px] text-text-muted font-semibold">Grid Size</div>
                </div>
                <div className="rounded-xl border border-border bg-bg-secondary/40 px-2.5 py-2">
                  <div className="font-mono font-extrabold text-text-primary">
                    {mosaicPlan.stats.totalTiles.toLocaleString()}
                  </div>
                  <div className="text-[10px] text-text-muted font-semibold">Total Tiles</div>
                </div>
                <div className="rounded-xl border border-border bg-bg-secondary/40 px-2.5 py-2">
                  <div className="font-mono font-extrabold text-text-primary">
                    {mosaicPlan.stats.uniqueTilesUsed.toLocaleString()}
                  </div>
                  <div className="text-[10px] text-text-muted font-semibold">Unique Used</div>
                </div>
                <div className="rounded-xl border border-border bg-bg-secondary/40 px-2.5 py-2">
                  <div className="font-mono font-extrabold text-emerald-600 dark:text-emerald-400">
                    {mosaicPlan.stats.accuracyPct}%
                  </div>
                  <div className="text-[10px] text-text-muted font-semibold">Color Match</div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
