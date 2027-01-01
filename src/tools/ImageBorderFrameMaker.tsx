import React, { useEffect, useRef, useState } from 'react';
import { useToolWindowMode } from '../contexts/FocusModeContext';
import PreviewZoomBar from '../components/tool-system/PreviewZoomBar';
import {
  Download,
  Frame,
  RefreshCw,
  Sparkles,
  Type,
  Upload,
} from 'lucide-react';

type FrameStyleId =
  | 'minimal-mat'
  | 'polaroid'
  | 'walnut-wood'
  | 'gold-luxury'
  | 'neon-glow'
  | 'film-strip'
  | 'double-certificate'
  | 'gradient-art';

type AspectFitId = 'original' | '1:1' | '4:5' | '16:9';

const FRAME_STYLES: { id: FrameStyleId; label: string; desc: string }[] = [
  { id: 'minimal-mat', label: 'Gallery Mat', desc: 'Clean white museum passe-partout' },
  { id: 'polaroid', label: 'Polaroid Print', desc: 'Classic instant frame with bottom caption' },
  { id: 'walnut-wood', label: 'Walnut Wood', desc: 'Rich wooden frame with inner mat' },
  { id: 'gold-luxury', label: 'Gold Luxury', desc: 'Metallic gold bevel + cream mat' },
  { id: 'neon-glow', label: 'Neon Glow', desc: 'Vibrant glowing cyberpunk border' },
  { id: 'film-strip', label: '35mm Film Strip', desc: 'Authentic black cinema sprocket border' },
  { id: 'double-certificate', label: 'Classic Double', desc: 'Fine double rule inside frame' },
  { id: 'gradient-art', label: 'Gradient Aura', desc: 'Modern gradient art matte' },
];

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export default function ImageBorderFrameMaker() {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState('framed-photo');
  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
  const [previewZoom, setPreviewZoom] = useState(1);
  useToolWindowMode(Boolean(loadedImg));

  const [frameStyle, setFrameStyle] = useState<FrameStyleId>('polaroid');
  const [aspectFit, setAspectFit] = useState<AspectFitId>('original');
  const [borderSize, setBorderSize] = useState(48);
  const [matPadding, setMatPadding] = useState(32);
  const [innerCornerRadius, setInnerCornerRadius] = useState(8);
  const [frameColor, setFrameColor] = useState('#ffffff');
  const [accentColor, setAccentColor] = useState('#d4af37');
  const [shadowStrength, setShadowStrength] = useState(24);
  const [captionText, setCaptionText] = useState('');
  const [captionColor, setCaptionColor] = useState('#1f2937');
  const [exportFormat, setExportFormat] = useState<'png' | 'jpeg' | 'webp'>('png');
  const [isDragging, setIsDragging] = useState(false);

  const previewCanvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    return () => {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    };
  }, [imageUrl]);

  const handleFile = (file: File | undefined | null) => {
    if (!file || !file.type.startsWith('image/')) return;
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setLoadedImg(img);
      setImageUrl(url);
      setFileName(file.name.replace(/\.[^.]+$/, '') || 'framed-photo');
    };
    img.src = url;
  };

  const applyPresetDefaults = (style: FrameStyleId) => {
    setFrameStyle(style);
    if (style === 'polaroid') {
      setFrameColor('#ffffff');
      setAccentColor('#e5e7eb');
      setBorderSize(44);
      setMatPadding(16);
      setInnerCornerRadius(4);
      setCaptionColor('#1f2937');
    } else if (style === 'walnut-wood') {
      setFrameColor('#5c3a21');
      setAccentColor('#f8f5f0');
      setBorderSize(56);
      setMatPadding(40);
      setInnerCornerRadius(2);
    } else if (style === 'gold-luxury') {
      setFrameColor('#c59b27');
      setAccentColor('#fdfaf2');
      setBorderSize(52);
      setMatPadding(42);
      setInnerCornerRadius(0);
    } else if (style === 'neon-glow') {
      setFrameColor('#090d16');
      setAccentColor('#00f5d4');
      setBorderSize(48);
      setMatPadding(20);
      setInnerCornerRadius(14);
    } else if (style === 'film-strip') {
      setFrameColor('#111111');
      setAccentColor('#e5e7eb');
      setBorderSize(64);
      setMatPadding(14);
      setInnerCornerRadius(4);
      setCaptionColor('#f59e0b');
    } else if (style === 'double-certificate') {
      setFrameColor('#fdfcf7');
      setAccentColor('#1e3a8a');
      setBorderSize(54);
      setMatPadding(28);
      setInnerCornerRadius(0);
    } else if (style === 'gradient-art') {
      setFrameColor('#ff6b6b');
      setAccentColor('#5f27cd');
      setBorderSize(56);
      setMatPadding(24);
      setInnerCornerRadius(16);
    } else {
      setFrameColor('#ffffff');
      setAccentColor('#d1d5db');
      setBorderSize(52);
      setMatPadding(24);
      setInnerCornerRadius(8);
    }
  };

  const renderFrameCanvas = (canvas: HTMLCanvasElement, targetWidth: number) => {
    if (!loadedImg) return;
    const imgW = loadedImg.naturalWidth;
    const imgH = loadedImg.naturalHeight;

    const scale = targetWidth / Math.max(imgW, 800);
    const scaledImgW = Math.round(imgW * scale);
    const scaledImgH = Math.round(imgH * scale);

    const refScale = targetWidth / 1000;
    const outerBorder = Math.round(borderSize * refScale);
    const innerMat = Math.round(matPadding * refScale);
    const extraBottom =
      frameStyle === 'polaroid' || captionText.trim()
        ? Math.round(Math.max(120, scaledImgH * 0.16) * (captionText.trim() || frameStyle === 'polaroid' ? 1 : 0))
        : 0;

    let totalW = scaledImgW + (outerBorder + innerMat) * 2;
    let totalH = scaledImgH + (outerBorder + innerMat) * 2 + extraBottom;

    if (aspectFit !== 'original') {
      const [aw, ah] =
        aspectFit === '1:1' ? [1, 1] : aspectFit === '4:5' ? [4, 5] : [16, 9];
      const desiredRatio = aw / ah;
      if (totalW / totalH < desiredRatio) {
        totalW = Math.round(totalH * desiredRatio);
      } else {
        totalH = Math.round(totalW / desiredRatio);
      }
    }

    canvas.width = totalW;
    canvas.height = totalH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // 1. Draw outer frame surface
    if (frameStyle === 'walnut-wood') {
      const woodGrad = ctx.createLinearGradient(0, 0, totalW, totalH);
      woodGrad.addColorStop(0, '#4a2e19');
      woodGrad.addColorStop(0.3, '#6d4527');
      woodGrad.addColorStop(0.7, '#432814');
      woodGrad.addColorStop(1, '#633d20');
      ctx.fillStyle = woodGrad;
      ctx.fillRect(0, 0, totalW, totalH);

      // Subtle wood bevel highlight
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = Math.max(2, 4 * refScale);
      ctx.strokeRect(2 * refScale, 2 * refScale, totalW - 4 * refScale, totalH - 4 * refScale);
    } else if (frameStyle === 'gold-luxury') {
      const goldGrad = ctx.createLinearGradient(0, 0, totalW, totalH);
      goldGrad.addColorStop(0, '#9b7416');
      goldGrad.addColorStop(0.25, '#f5d76e');
      goldGrad.addColorStop(0.5, '#b8891d');
      goldGrad.addColorStop(0.75, '#f7e18b');
      goldGrad.addColorStop(1, '#8c6711');
      ctx.fillStyle = goldGrad;
      ctx.fillRect(0, 0, totalW, totalH);
    } else if (frameStyle === 'gradient-art') {
      const artGrad = ctx.createLinearGradient(0, 0, totalW, totalH);
      artGrad.addColorStop(0, frameColor);
      artGrad.addColorStop(1, accentColor);
      ctx.fillStyle = artGrad;
      ctx.fillRect(0, 0, totalW, totalH);
    } else {
      ctx.fillStyle = frameColor;
      ctx.fillRect(0, 0, totalW, totalH);
    }

    // 2. Inner mat layer for framed styles
    if (frameStyle === 'walnut-wood' || frameStyle === 'gold-luxury' || frameStyle === 'minimal-mat') {
      const mx = outerBorder;
      const my = outerBorder;
      const mw = totalW - outerBorder * 2;
      const mh = totalH - outerBorder * 2;
      ctx.fillStyle = frameStyle === 'minimal-mat' ? '#ffffff' : accentColor;
      ctx.fillRect(mx, my, mw, mh);

      // Inner bevel
      ctx.strokeStyle = 'rgba(0,0,0,0.12)';
      ctx.lineWidth = Math.max(1.5, 3 * refScale);
      ctx.strokeRect(mx, my, mw, mh);
    }

    // 3. Film strip sprockets
    if (frameStyle === 'film-strip') {
      const holeW = Math.max(16, Math.round(outerBorder * 0.45));
      const holeH = Math.max(12, Math.round(outerBorder * 0.32));
      const step = holeW * 1.9;
      ctx.fillStyle = '#f8fafc';
      for (let x = outerBorder * 0.5; x < totalW - outerBorder * 0.5 - holeW; x += step) {
        roundedRect(ctx, x, outerBorder * 0.34, holeW, holeH, 3 * refScale);
        ctx.fill();
        roundedRect(ctx, x, totalH - outerBorder * 0.34 - holeH, holeW, holeH, 3 * refScale);
        ctx.fill();
      }
    }

    // 4. Double Certificate rules
    if (frameStyle === 'double-certificate') {
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = Math.max(3, 5 * refScale);
      ctx.strokeRect(
        outerBorder * 0.42,
        outerBorder * 0.42,
        totalW - outerBorder * 0.84,
        totalH - outerBorder * 0.84
      );
      ctx.lineWidth = Math.max(1.5, 2 * refScale);
      ctx.strokeRect(
        outerBorder * 0.65,
        outerBorder * 0.65,
        totalW - outerBorder * 1.3,
        totalH - outerBorder * 1.3
      );
    }

    // 5. Image placement centered in remaining inner area
    const availX = outerBorder + innerMat;
    const availY = outerBorder + innerMat;
    const availW = Math.max(40, totalW - (outerBorder + innerMat) * 2);
    const availH = Math.max(40, totalH - (outerBorder + innerMat) * 2 - extraBottom);

    const fitScale = Math.min(availW / imgW, availH / imgH);
    const drawW = Math.round(imgW * fitScale);
    const drawH = Math.round(imgH * fitScale);
    const drawX = Math.round(availX + (availW - drawW) / 2);
    const drawY = Math.round(availY + (availH - drawH) / 2);
    const cornerPx = innerCornerRadius * refScale;

    if (frameStyle === 'neon-glow') {
      ctx.save();
      ctx.shadowColor = accentColor;
      ctx.shadowBlur = Math.max(18, shadowStrength * 1.6 * refScale);
      roundedRect(ctx, drawX, drawY, drawW, drawH, cornerPx);
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = Math.max(4, 6 * refScale);
      ctx.stroke();
      ctx.restore();
    } else if (shadowStrength > 0) {
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.32)';
      ctx.shadowBlur = shadowStrength * refScale;
      ctx.shadowOffsetY = shadowStrength * 0.25 * refScale;
      roundedRect(ctx, drawX, drawY, drawW, drawH, cornerPx);
      ctx.fillStyle = '#000000';
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    roundedRect(ctx, drawX, drawY, drawW, drawH, cornerPx);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(loadedImg, drawX, drawY, drawW, drawH);
    ctx.restore();

    // 6. Optional Polaroid / Frame Caption
    if (captionText.trim()) {
      ctx.save();
      ctx.fillStyle = captionColor;
      const fontSize = Math.max(20, Math.round(36 * refScale));
      ctx.font =
        frameStyle === 'polaroid'
          ? `600 italic ${fontSize}px Georgia, serif`
          : `700 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const capY =
        extraBottom > 0
          ? totalH - outerBorder * 0.5 - extraBottom * 0.45
          : totalH - outerBorder * 0.5;
      ctx.fillText(captionText.trim(), totalW / 2, capY, totalW - outerBorder * 2);
      ctx.restore();
    }
  };

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !loadedImg) return;
    renderFrameCanvas(canvas, 900);
  });

  const handleExport = () => {
    if (!loadedImg) return;
    const exportCanvas = document.createElement('canvas');
    const targetW = Math.max(1600, Math.min(3600, loadedImg.naturalWidth));
    renderFrameCanvas(exportCanvas, targetW);
    const mime =
      exportFormat === 'jpeg'
        ? 'image/jpeg'
        : exportFormat === 'webp'
        ? 'image/webp'
        : 'image/png';
    const url = exportCanvas.toDataURL(mime, 0.96);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName}-framed.${exportFormat === 'jpeg' ? 'jpg' : exportFormat}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      {!loadedImg ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            handleFile(e.dataTransfer.files?.[0]);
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
              handleFile(e.target.files?.[0]);
              e.target.value = '';
            }}
            aria-label="Upload image to frame"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          <div className="flex flex-col items-center">
            <div className="w-11 h-11 bg-accent/10 text-accent rounded-xl mb-3 flex items-center justify-center group-hover:scale-105 transition-transform">
              <Frame className="w-5 h-5" />
            </div>
            <p className="font-bold text-base text-text-primary mb-1">
              Select or Drop an Image
            </p>
            <p className="text-text-muted text-xs mb-3.5">
              Add Polaroid prints, gallery mats, wood/gold frames, neon glows, or 35mm film borders
            </p>
            <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent group-hover:bg-accent-hover text-white text-sm font-semibold shadow-sm transition-colors">
              <Upload className="w-4 h-4" /> Select Image
            </span>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 items-start">
          {/* Right Controls (Scrollable) */}
          <div className="lg:col-span-5 xl:col-span-4 bg-surface border border-border rounded-xl p-3 sm:p-4 space-y-3 shadow-sm order-2 lg:order-2 settings-scroll-pane">
            <h3 className="font-bold text-base flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-accent" /> Frame & Border Studio
            </h3>

            <div className="space-y-1.5">
              <label className="fl">Frame Style</label>
              <div className="grid grid-cols-2 gap-2">
                {FRAME_STYLES.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => applyPresetDefaults(st.id)}
                    className={`p-2 rounded-xl border text-left transition-all ${
                      frameStyle === st.id
                        ? 'border-accent bg-accent/10'
                        : 'border-border bg-bg-secondary/40 hover:border-accent/40'
                    }`}
                  >
                    <p className="text-xs font-bold text-text-primary">{st.label}</p>
                    <p className="text-[10px] text-text-muted truncate">{st.desc}</p>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="fl">Output Canvas Fit</label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {(['original', '1:1', '4:5', '16:9'] as AspectFitId[]).map((fit) => (
                  <button
                    key={fit}
                    type="button"
                    onClick={() => setAspectFit(fit)}
                    className={`py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      aspectFit === fit
                        ? 'bg-accent text-white border-accent'
                        : 'bg-bg-secondary/50 border-border text-text-primary'
                    }`}
                  >
                    {fit === 'original' ? 'Original' : fit}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="fl flex justify-between text-xs mb-1">
                  <span>Frame Size</span>
                  <span>{borderSize}px</span>
                </label>
                <input
                  type="range"
                  min={8}
                  max={140}
                  value={borderSize}
                  onChange={(e) => setBorderSize(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>
              <div>
                <label className="fl flex justify-between text-xs mb-1">
                  <span>Inner Mat</span>
                  <span>{matPadding}px</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={matPadding}
                  onChange={(e) => setMatPadding(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>
              <div>
                <label className="fl flex justify-between text-xs mb-1">
                  <span>Corners</span>
                  <span>{innerCornerRadius}px</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={60}
                  value={innerCornerRadius}
                  onChange={(e) => setInnerCornerRadius(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>
              <div>
                <label className="fl flex justify-between text-xs mb-1">
                  <span>Depth / Glow</span>
                  <span>{shadowStrength}</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={48}
                  value={shadowStrength}
                  onChange={(e) => setShadowStrength(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex items-center justify-between p-2.5 rounded-xl border border-border bg-bg-secondary/40 text-xs font-semibold">
                <span>Frame Color</span>
                <input
                  type="color"
                  value={frameColor}
                  onChange={(e) => setFrameColor(e.target.value)}
                  className="w-8 h-7 rounded border border-border cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between p-2.5 rounded-xl border border-border bg-bg-secondary/40 text-xs font-semibold">
                <span>Mat / Accent</span>
                <input
                  type="color"
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                  className="w-8 h-7 rounded border border-border cursor-pointer"
                />
              </label>
            </div>

            <div className="rounded-xl border border-border bg-bg-secondary/40 p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-text-primary">
                <Type className="w-3.5 h-3.5 text-accent" /> Frame Caption (Optional)
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  className="fi flex-1 text-xs"
                  value={captionText}
                  onChange={(e) => setCaptionText(e.target.value)}
                  placeholder="e.g., Sunset at Goa — Dec 2026"
                />
                <input
                  type="color"
                  value={captionColor}
                  onChange={(e) => setCaptionColor(e.target.value)}
                  className="w-9 h-9 rounded-lg border border-border cursor-pointer"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <select
                className="fi py-2 text-xs font-semibold"
                value={exportFormat}
                onChange={(e) => setExportFormat(e.target.value as 'png' | 'jpeg' | 'webp')}
              >
                <option value="png">PNG</option>
                <option value="jpeg">JPG</option>
                <option value="webp">WebP</option>
              </select>
              <button type="button" onClick={handleExport} className="btn bp flex-1 gap-2">
                <Download className="w-4 h-4" /> Download Framed Image
              </button>
            </div>
          </div>

          {/* Left Preview (Pinned) */}
          <div className="lg:col-span-7 xl:col-span-8 bg-surface border border-border rounded-xl p-3 flex flex-col gap-2.5 shadow-sm order-1 lg:order-1 preview-sticky-pane">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-text-secondary">
                {loadedImg.naturalWidth} × {loadedImg.naturalHeight} px original
              </span>
              <button
                type="button"
                onClick={() => {
                  if (imageUrl) URL.revokeObjectURL(imageUrl);
                  setImageUrl(null);
                  setLoadedImg(null);
                  setPreviewZoom(1);
                }}
                className="btn bs px-2.5 py-1 text-xs gap-1"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Change Photo
              </button>
            </div>

            <PreviewZoomBar zoom={previewZoom} onZoomChange={setPreviewZoom} />

            <div className="flex-1 overflow-auto bg-bg-secondary/60 rounded-xl p-2.5 min-h-[260px] max-h-[calc(100dvh-13rem)] flex items-start justify-center">
              <canvas
                ref={previewCanvasRef}
                style={{
                  transform: `scale(${previewZoom})`,
                  transformOrigin: 'top center',
                }}
                className="max-w-full max-h-[430px] w-auto h-auto rounded-lg shadow-xl transition-transform duration-150"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
