import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Code,
  Copy,
  Download,
  Image as ImageIcon,
  RefreshCw,
  Terminal,
  Upload,
} from 'lucide-react';

type RampPreset = 'standard' | 'detailed' | 'blocks' | 'binary' | 'braille' | 'custom';
type ColorMode = 'dark-terminal' | 'light-paper' | 'matrix-green' | 'full-color';

const RAMPS: Record<Exclude<RampPreset, 'custom'>, string> = {
  standard: '@%#*+=-:. ',
  detailed: '$@B%8&WM#*oahkbdpqwmZO0QLCJUYXzcvunxrjft/\\|()1{}[]?-_+~<>i!lI;:,"^`\'. ',
  blocks: '█▓▒░ ',
  binary: '01 ',
  braille: '⣿⣷⣯⣟⡿⢿⣻⣽⣶⣦⣤⣀ ',
};

interface AsciiCell {
  ch: string;
  r: number;
  g: number;
  b: number;
}

export default function ImageToAsciiArt() {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);
  const [fileName, setFileName] = useState('ascii-art');

  const [columns, setColumns] = useState(110);
  const [rampPreset, setRampPreset] = useState<RampPreset>('standard');
  const [customRamp, setCustomRamp] = useState('@#S%?*+;:,. ');
  const [colorMode, setColorMode] = useState<ColorMode>('full-color');
  const [invert, setInvert] = useState(false);
  const [contrast, setContrast] = useState(1.15);
  const [brightness, setBrightness] = useState(0);
  const [charAspect, setCharAspect] = useState(0.54);

  const [copiedText, setCopiedText] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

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
      setImgEl(img);
      setImageUrl(url);
      setFileName(file.name.replace(/\.[^.]+$/, '') || 'ascii-art');
    };
    img.src = url;
  };

  const activeRamp = useMemo(() => {
    const raw = rampPreset === 'custom' ? customRamp || '@#*:. ' : RAMPS[rampPreset];
    return raw.length >= 2 ? raw : '@ ';
  }, [rampPreset, customRamp]);

  const asciiGrid = useMemo<AsciiCell[][]>(() => {
    if (!imgEl) return [];
    const cols = Math.max(24, Math.min(220, columns));
    const rows = Math.max(
      12,
      Math.round((imgEl.naturalHeight / imgEl.naturalWidth) * cols * charAspect)
    );

    const canvas = document.createElement('canvas');
    canvas.width = cols;
    canvas.height = rows;
    const ctx = canvas.getContext('2d');
    if (!ctx) return [];
    ctx.drawImage(imgEl, 0, 0, cols, rows);
    const data = ctx.getImageData(0, 0, cols, rows).data;

    const grid: AsciiCell[][] = [];
    const rampLen = activeRamp.length;

    for (let y = 0; y < rows; y++) {
      const row: AsciiCell[] = [];
      for (let x = 0; x < cols; x++) {
        const idx = (y * cols + x) * 4;
        let r = data[idx];
        let g = data[idx + 1];
        let b = data[idx + 2];
        const a = data[idx + 3] / 255;

        // Composite transparent pixels over dark/light background
        const bg = colorMode === 'light-paper' ? 255 : 15;
        r = Math.round(r * a + bg * (1 - a));
        g = Math.round(g * a + bg * (1 - a));
        b = Math.round(b * a + bg * (1 - a));

        // Apply brightness & contrast
        const adj = (v: number) => Math.max(0, Math.min(255, (v - 128) * contrast + 128 + brightness));
        const ar = adj(r);
        const ag = adj(g);
        const ab = adj(b);

        let lum = (0.2126 * ar + 0.7152 * ag + 0.0722 * ab) / 255;
        if (!invert) lum = 1 - lum;
        // On dark terminal backgrounds, bright pixels map to dense chars
        if (colorMode !== 'light-paper') {
          lum = invert ? 1 - lum : lum;
        }

        const charIndex = Math.max(0, Math.min(rampLen - 1, Math.floor(lum * (rampLen - 0.001))));
        row.push({
          ch: activeRamp[charIndex],
          r: Math.round(ar),
          g: Math.round(ag),
          b: Math.round(ab),
        });
      }
      grid.push(row);
    }
    return grid;
  }, [imgEl, columns, charAspect, activeRamp, contrast, brightness, invert, colorMode]);

  const plainAsciiText = useMemo(
    () => asciiGrid.map((row) => row.map((c) => c.ch).join('')).join('\n'),
    [asciiGrid]
  );

  const handleCopyText = async () => {
    if (!plainAsciiText) return;
    await navigator.clipboard.writeText(plainAsciiText);
    setCopiedText(true);
    setTimeout(() => setCopiedText(false), 1800);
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
  };

  const handleDownloadHtml = () => {
    const bgHex = colorMode === 'light-paper' ? '#ffffff' : '#0b0f17';
    const fgHex =
      colorMode === 'light-paper'
        ? '#111827'
        : colorMode === 'matrix-green'
        ? '#22c55e'
        : '#f8fafc';

    const escapeChar = (ch: string) =>
      ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch;

    const linesHtml = asciiGrid
      .map((row) =>
        colorMode === 'full-color'
          ? row
              .map(
                (c) =>
                  `<span style="color:rgb(${c.r},${c.g},${c.b})">${escapeChar(c.ch)}</span>`
              )
              .join('')
          : row.map((c) => escapeChar(c.ch)).join('')
      )
      .join('\n');

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${fileName} — ASCII Art</title>
<style>
  body { margin: 0; padding: 24px; background: ${bgHex}; color: ${fgHex}; display: flex; justify-content: center; }
  pre { font-family: "JetBrains Mono", Consolas, "Courier New", monospace; font-size: 9px; line-height: 1.05; letter-spacing: 0.04em; margin: 0; white-space: pre; }
</style>
</head>
<body><pre>${linesHtml}</pre></body>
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
  };

  const handleDownloadPng = () => {
    if (asciiGrid.length === 0) return;
    const rows = asciiGrid.length;
    const cols = asciiGrid[0].length;
    const fontSize = Math.max(10, Math.min(20, Math.floor(1800 / cols)));
    const charW = fontSize * 0.62;
    const lineH = fontSize * 1.08;

    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(cols * charW + 40);
    canvas.height = Math.ceil(rows * lineH + 40);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = colorMode === 'light-paper' ? '#ffffff' : '#0b0f17';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.font = `600 ${fontSize}px "JetBrains Mono", Consolas, monospace`;
    ctx.textBaseline = 'top';

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cell = asciiGrid[r][c];
        if (cell.ch === ' ') continue;
        if (colorMode === 'full-color') {
          ctx.fillStyle = `rgb(${cell.r},${cell.g},${cell.b})`;
        } else if (colorMode === 'matrix-green') {
          ctx.fillStyle = '#22c55e';
        } else if (colorMode === 'light-paper') {
          ctx.fillStyle = '#111827';
        } else {
          ctx.fillStyle = '#f8fafc';
        }
        ctx.fillText(cell.ch, 20 + c * charW, 20 + r * lineH);
      }
    }

    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName}-ascii.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {!imgEl ? (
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
            aria-label="Upload image to convert to ASCII art"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          <div className="flex flex-col items-center">
            <div className="w-11 h-11 bg-accent/10 text-accent rounded-xl mb-3 flex items-center justify-center group-hover:scale-105 transition-transform">
              <Terminal className="w-5 h-5" />
            </div>
            <p className="font-bold text-base text-text-primary mb-1">
              Select or Drop an Image
            </p>
            <p className="text-text-muted text-xs mb-3.5">
              Convert photos or logos into crisp monochrome, matrix green, or full-color ASCII art (.txt, .html, .png)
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
              <Terminal className="w-4 h-4 text-accent" /> ASCII Controls
            </h3>

            <div>
              <label className="fl flex justify-between text-xs mb-1">
                <span>Resolution Width</span>
                <span>{columns} chars</span>
              </label>
              <input
                type="range"
                min={30}
                max={200}
                value={columns}
                onChange={(e) => setColumns(Number(e.target.value))}
                className="w-full accent-accent"
              />
            </div>

            <div className="space-y-1.5">
              <label className="fl">Character Set</label>
              <select
                className="fi w-full text-xs font-medium"
                value={rampPreset}
                onChange={(e) => setRampPreset(e.target.value as RampPreset)}
              >
                <option value="standard">Standard (@%#*+=-:. )</option>
                <option value="detailed">Ultra Detailed (70 Symbols)</option>
                <option value="blocks">Shaded Blocks (█▓▒░ )</option>
                <option value="braille">Braille Dots (⣿⣷⣯⣟⡿⢿⣻⣽)</option>
                <option value="binary">Binary Matrix (0 / 1)</option>
                <option value="custom">Custom Characters</option>
              </select>
              {rampPreset === 'custom' && (
                <input
                  type="text"
                  className="fi w-full text-xs font-mono mt-1.5"
                  value={customRamp}
                  onChange={(e) => setCustomRamp(e.target.value)}
                  placeholder="Dark to light characters..."
                />
              )}
            </div>

            <div className="space-y-1.5">
              <label className="fl">Color Style</label>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { id: 'full-color', label: 'Full Color' },
                  { id: 'dark-terminal', label: 'Dark Terminal' },
                  { id: 'matrix-green', label: 'Matrix Green' },
                  { id: 'light-paper', label: 'Light Paper' },
                ].map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setColorMode(c.id as ColorMode)}
                    className={`py-1.5 px-2 rounded-lg text-xs font-semibold border transition-colors ${
                      colorMode === c.id
                        ? 'bg-accent text-white border-accent'
                        : 'bg-bg-secondary/50 border-border'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="fl flex justify-between text-xs mb-1">
                  <span>Contrast</span>
                  <span>{contrast.toFixed(2)}×</span>
                </label>
                <input
                  type="range"
                  min={0.5}
                  max={2.4}
                  step={0.05}
                  value={contrast}
                  onChange={(e) => setContrast(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>
              <div>
                <label className="fl flex justify-between text-xs mb-1">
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
            </div>

            <div>
              <label className="fl flex justify-between text-xs mb-1">
                <span>Font Height Ratio</span>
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

            <label className="flex items-center gap-2.5 p-2.5 rounded-xl border border-border bg-bg-secondary/40 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={invert}
                onChange={(e) => setInvert(e.target.checked)}
                className="accent-accent w-4 h-4"
              />
              <span className="text-xs font-semibold">Invert Light / Dark Polarity</span>
            </label>

            <div className="space-y-2 pt-1">
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => void handleCopyText()} className="btn bs text-xs gap-1.5">
                  {copiedText ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedText ? 'Copied!' : 'Copy Text'}
                </button>
                <button type="button" onClick={handleDownloadTxt} className="btn bs text-xs gap-1.5">
                  <Download className="w-3.5 h-3.5" /> Save .TXT
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={handleDownloadHtml} className="btn bs text-xs gap-1.5">
                  <Code className="w-3.5 h-3.5" /> Save .HTML
                </button>
                <button type="button" onClick={handleDownloadPng} className="btn bp text-xs gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5" /> Save .PNG
                </button>
              </div>
            </div>
          </div>

          {/* Live ASCII Output */}
          <div className="lg:col-span-8 bg-surface border border-border rounded-2xl p-4 sm:p-5 flex flex-col gap-3 shadow-sm order-1 lg:order-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-text-secondary">
                {asciiGrid[0]?.length ?? 0} cols × {asciiGrid.length} rows
              </span>
              <button
                type="button"
                onClick={() => {
                  if (imageUrl) URL.revokeObjectURL(imageUrl);
                  setImageUrl(null);
                  setImgEl(null);
                }}
                className="btn bs px-3 py-1.5 text-xs gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Change Image
              </button>
            </div>

            <div
              className="flex-1 overflow-auto rounded-xl border border-border p-3 sm:p-4 max-h-[600px]"
              style={{
                backgroundColor: colorMode === 'light-paper' ? '#ffffff' : '#0b0f17',
                color:
                  colorMode === 'light-paper'
                    ? '#111827'
                    : colorMode === 'matrix-green'
                    ? '#22c55e'
                    : '#f8fafc',
              }}
            >
              <pre
                className="font-mono whitespace-pre leading-[1.05] tracking-[0.03em] m-0 select-all"
                style={{
                  fontSize: `${Math.max(4, Math.min(11, Math.round(780 / Math.max(30, columns))))}px`,
                }}
              >
                {colorMode === 'full-color'
                  ? asciiGrid.map((row, rIdx) => (
                      <React.Fragment key={rIdx}>
                        {row.map((cell, cIdx) => (
                          <span
                            key={cIdx}
                            style={{ color: `rgb(${cell.r},${cell.g},${cell.b})` }}
                          >
                            {cell.ch}
                          </span>
                        ))}
                        {'\n'}
                      </React.Fragment>
                    ))
                  : plainAsciiText}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
