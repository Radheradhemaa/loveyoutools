import { useRef, useState } from 'react';
import { Download, Printer, Upload, Eye, EyeOff } from 'lucide-react';
import StudioShell from './studio-shared/StudioShell';
import { useUndoRedo } from './studio-shared/useUndoRedo';
import {
  downloadSvgElement,
  exportCanvasesToPdf,
  exportSvgToRaster,
  printCanvasImages,
  readImageFileAsDataUrl,
  sanitizeFilename,
  svgElementToCanvas,
} from './studio-shared/exportEngine';

type StampType =
  | 'round'
  | 'rectangular'
  | 'square'
  | 'oval'
  | 'company-seal'
  | 'office'
  | 'name'
  | 'address'
  | 'signature'
  | 'date'
  | 'custom';

type InkColor = '#1e40af' | '#b91c1c' | '#111827' | '#047857';
type StampIcon = 'none' | 'star' | 'check' | 'shield' | 'crown' | 'globe' | 'dots';

interface StampConfig {
  type: StampType;
  topText: string;
  bottomText: string;
  centerText: string;
  subText: string;
  dateText: string;
  inkColor: InkColor;
  customInk: string;
  useCustomInk: boolean;
  fontFamily: string;
  fontSize: number;
  letterSpacing: number;
  borderThickness: number;
  doubleBorder: boolean;
  sizeMm: number;
  inkTexture: boolean;
  showChecker: boolean;
  icon: StampIcon;
  logoUrl: string;
  signatureUrl: string;
}

const STAMP_TYPES: { id: StampType; label: string; shape: 'circle' | 'rect' | 'square' | 'oval' }[] = [
  { id: 'round', label: 'Round Stamp', shape: 'circle' },
  { id: 'company-seal', label: 'Company Seal', shape: 'circle' },
  { id: 'rectangular', label: 'Rectangular Stamp', shape: 'rect' },
  { id: 'square', label: 'Square Stamp', shape: 'square' },
  { id: 'oval', label: 'Oval Stamp', shape: 'oval' },
  { id: 'office', label: 'Office Stamp', shape: 'rect' },
  { id: 'name', label: 'Name Stamp', shape: 'rect' },
  { id: 'address', label: 'Address Stamp', shape: 'rect' },
  { id: 'signature', label: 'Signature Stamp', shape: 'rect' },
  { id: 'date', label: 'Date Stamp', shape: 'circle' },
  { id: 'custom', label: 'Custom Stamp', shape: 'circle' },
];

const INK_SWATCHES: { name: string; color: InkColor }[] = [
  { name: 'Royal Blue', color: '#1e40af' },
  { name: 'Rubber Red', color: '#b91c1c' },
  { name: 'Classic Black', color: '#111827' },
  { name: 'Office Green', color: '#047857' },
];

const FONT_OPTIONS = [
  { label: 'Bold Sans', value: '"Arial Black", Arial, sans-serif' },
  { label: 'Classic Serif', value: 'Georgia, "Times New Roman", serif' },
  { label: 'Clean Sans', value: '"Inter", system-ui, sans-serif' },
  { label: 'Typewriter Mono', value: '"Courier New", monospace' },
];

const INITIAL_STAMP: StampConfig = {
  type: 'round',
  topText: 'BRIGHTWAVE SOLUTIONS PVT. LTD.',
  bottomText: 'PUNE • MAHARASHTRA • INDIA',
  centerText: 'APPROVED',
  subText: 'Authorized Signatory',
  dateText: '25 DEC 2026',
  inkColor: '#1e40af',
  customInk: '#4f46e5',
  useCustomInk: false,
  fontFamily: '"Arial Black", Arial, sans-serif',
  fontSize: 16,
  letterSpacing: 1.6,
  borderThickness: 4,
  doubleBorder: true,
  sizeMm: 45,
  inkTexture: true,
  showChecker: true,
  icon: 'star',
  logoUrl: '',
  signatureUrl: '',
};

const STORAGE_KEY = 'lyt_stamp_designer_v1';

function renderSvgIcon(icon: StampIcon, x: number, y: number, color: string, size = 18) {
  if (icon === 'none') return null;
  if (icon === 'star') {
    return (
      <polygon
        transform={`translate(${x},${y}) scale(${size / 24})`}
        points="0,-10 2.9,-3.2 10,-3.2 4.2,1.2 6.4,8.2 0,4 -6.4,8.2 -4.2,1.2 -10,-3.2 -2.9,-3.2"
        fill={color}
      />
    );
  }
  if (icon === 'check') {
    return (
      <path
        transform={`translate(${x},${y}) scale(${size / 24})`}
        d="M-8,0 L-2,6 L9,-6"
        fill="none"
        stroke={color}
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    );
  }
  if (icon === 'shield') {
    return (
      <path
        transform={`translate(${x},${y}) scale(${size / 24})`}
        d="M0,-10 L8,-6 V1 C8,6 4,9 0,11 C-4,9 -8,6 -8,1 V-6 Z"
        fill="none"
        stroke={color}
        strokeWidth="2.4"
      />
    );
  }
  if (icon === 'crown') {
    return (
      <path
        transform={`translate(${x},${y}) scale(${size / 24})`}
        d="M-9,6 L-10,-5 L-4,0 L0,-7 L4,0 L10,-5 L9,6 Z"
        fill={color}
      />
    );
  }
  if (icon === 'globe') {
    return (
      <g transform={`translate(${x},${y}) scale(${size / 24})`} fill="none" stroke={color} strokeWidth="2">
        <circle cx="0" cy="0" r="9" />
        <ellipse cx="0" cy="0" rx="4.2" ry="9" />
        <line x1="-9" y1="0" x2="9" y2="0" />
      </g>
    );
  }
  return (
    <g transform={`translate(${x},${y})`} fill={color}>
      <circle cx="-10" cy="0" r="2.6" />
      <circle cx="0" cy="0" r="2.6" />
      <circle cx="10" cy="0" r="2.6" />
    </g>
  );
}

export default function StampDesigner() {
  const {
    state: cfg,
    set: setCfg,
    undo,
    redo,
    reset,
    saveLocal,
    savedNotice,
    canUndo,
    canRedo,
  } = useUndoRedo<StampConfig>(INITIAL_STAMP, { storageKey: STORAGE_KEY });

  const [zoom, setZoom] = useState(1);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);

  const ink = cfg.useCustomInk ? cfg.customInk : cfg.inkColor;
  const meta = STAMP_TYPES.find((s) => s.id === cfg.type) || STAMP_TYPES[0];
  const isCircular = meta.shape === 'circle';
  const isOval = meta.shape === 'oval';
  const isSquare = meta.shape === 'square';

  const vbW = isCircular || isSquare ? 340 : 420;
  const vbH = isCircular || isSquare ? 340 : isOval ? 250 : 210;
  const cx = vbW / 2;
  const cy = vbH / 2;
  const heightMm = isCircular || isSquare ? cfg.sizeMm : Math.round(cfg.sizeMm * (vbH / vbW));

  const update = <K extends keyof StampConfig>(key: K, value: StampConfig[K]) => {
    setCfg((prev) => ({ ...prev, [key]: value }));
  };

  const flash = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 3000);
  };

  const handlePreset = (type: StampType) => {
    const presets: Record<StampType, Partial<StampConfig>> = {
      round: { topText: 'BRIGHTWAVE SOLUTIONS PVT. LTD.', bottomText: 'PUNE • MAHARASHTRA • INDIA', centerText: 'APPROVED', subText: '' },
      'company-seal': { topText: '★ CORPORATE SEAL ★ BRIGHTWAVE LTD.', bottomText: 'INCORPORATED IN INDIA • EST. 2021', centerText: 'COMMON SEAL', subText: 'REG. NO. 102938', doubleBorder: true, icon: 'shield' },
      rectangular: { topText: 'PAID & VERIFIED', bottomText: 'ACCOUNTS DEPARTMENT', centerText: 'RECEIVED', subText: 'Thank You', doubleBorder: true },
      square: { topText: 'CERTIFIED TRUE COPY', bottomText: 'ORIGINAL VERIFIED', centerText: 'ATTESTED', subText: 'Office Use Only' },
      oval: { topText: 'BRIGHTWAVE ENTERPRISES', bottomText: 'MUMBAI • INDIA', centerText: 'DISPATCHED', subText: 'Quality Checked' },
      office: { topText: 'HEAD OFFICE', bottomText: 'ADMINISTRATION', centerText: 'FOR OFFICE USE ONLY', subText: 'Ref: ___________' },
      name: { topText: 'AARAV MEHTA', bottomText: 'DIRECTOR', centerText: 'AARAV MEHTA', subText: 'Managing Director' },
      address: { topText: 'BRIGHTWAVE SOLUTIONS', bottomText: '204 MG Road, Pune - 411001', centerText: 'Ph: +91 98765 43210', subText: 'hello@brightwave.example' },
      signature: { topText: 'FOR BRIGHTWAVE SOLUTIONS', bottomText: 'AUTHORISED SIGNATORY', centerText: 'Signature', subText: '' },
      date: { topText: 'RECEIVED WITH THANKS', bottomText: 'ACCOUNTS DESK', centerText: cfg.dateText || '25 DEC 2026', subText: 'DATE' },
      custom: { topText: 'YOUR TOP TEXT', bottomText: 'YOUR BOTTOM TEXT', centerText: 'CUSTOM', subText: 'Editable Seal' },
    };
    setCfg((prev) => ({ ...prev, type, ...presets[type] }));
  };

  const handleUpload = async (file: File | undefined, key: 'logoUrl' | 'signatureUrl') => {
    if (!file) return;
    try {
      const url = await readImageFileAsDataUrl(file, 500);
      update(key, url);
      flash(key === 'logoUrl' ? 'Logo loaded into stamp.' : 'Signature image loaded.');
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Failed to load image.');
    }
  };

  const filenameBase = sanitizeFilename(`${cfg.type}-${cfg.centerText}`, 'custom-stamp');

  const handleExport = async (mode: 'svg' | 'png' | 'jpg' | 'pdf' | 'print') => {
    if (!svgRef.current) return;
    setBusy(true);
    try {
      if (mode === 'svg') {
        downloadSvgElement(svgRef.current, `${filenameBase}.svg`);
        flash('Downloaded crisp vector SVG.');
      } else if (mode === 'png') {
        await exportSvgToRaster(svgRef.current, `${filenameBase}-transparent.png`, 'png', vbW * 4, vbH * 4, true);
        flash('Downloaded transparent PNG.');
      } else if (mode === 'jpg') {
        await exportSvgToRaster(svgRef.current, `${filenameBase}.jpg`, 'jpg', vbW * 4, vbH * 4, false);
        flash('Downloaded high-resolution JPG.');
      } else if (mode === 'pdf') {
        const canvas = await svgElementToCanvas(svgRef.current, vbW * 5, vbH * 5, '#ffffff');
        await exportCanvasesToPdf([canvas], `${filenameBase}-${cfg.sizeMm}mm.pdf`, cfg.sizeMm, heightMm);
        flash(`Downloaded exact ${cfg.sizeMm} × ${heightMm} mm PDF.`);
      } else {
        const canvas = await svgElementToCanvas(svgRef.current, vbW * 4, vbH * 4, '#ffffff');
        printCanvasImages([canvas.toDataURL('image/png')], 'Stamp Print', `${cfg.sizeMm}mm ${heightMm}mm`);
      }
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBusy(false);
    }
  };

  const renderSvgContent = () => {
    const filterAttr = cfg.inkTexture ? 'url(#lyt-ink-distress)' : undefined;

    if (isCircular) {
      const rOuter = 148;
      const rInner = rOuter - (cfg.doubleBorder ? 12 : 0);
      const rCenter = 92;
      const rTextTop = 113;
      const rTextBottom = 123;
      return (
        <g filter={filterAttr}>
          <circle cx={cx} cy={cy} r={rOuter} fill="none" stroke={ink} strokeWidth={cfg.borderThickness} />
          {cfg.doubleBorder && (
            <circle cx={cx} cy={cy} r={rInner} fill="none" stroke={ink} strokeWidth={Math.max(1.5, cfg.borderThickness * 0.45)} />
          )}
          <circle cx={cx} cy={cy} r={rCenter} fill="none" stroke={ink} strokeWidth={Math.max(1.4, cfg.borderThickness * 0.4)} />

          <defs>
            <path
              id="lyt-stamp-top-arc"
              d={`M ${cx - rTextTop},${cy} A ${rTextTop},${rTextTop} 0 1,1 ${cx + rTextTop},${cy}`}
              fill="none"
            />
            <path
              id="lyt-stamp-bottom-arc"
              d={`M ${cx - rTextBottom},${cy} A ${rTextBottom},${rTextBottom} 0 1,0 ${cx + rTextBottom},${cy}`}
              fill="none"
            />
          </defs>

          <text
            fill={ink}
            fontFamily={cfg.fontFamily}
            fontSize={cfg.fontSize}
            fontWeight="700"
            letterSpacing={cfg.letterSpacing}
          >
            <textPath href="#lyt-stamp-top-arc" startOffset="50%" textAnchor="middle">
              {cfg.topText}
            </textPath>
          </text>

          <text
            fill={ink}
            fontFamily={cfg.fontFamily}
            fontSize={Math.max(11, cfg.fontSize - 1.5)}
            fontWeight="700"
            letterSpacing={cfg.letterSpacing}
          >
            <textPath href="#lyt-stamp-bottom-arc" startOffset="50%" textAnchor="middle">
              {cfg.bottomText}
            </textPath>
          </text>

          {/* Left/Right separator icons */}
          {cfg.icon !== 'none' && (
            <>
              {renderSvgIcon(cfg.icon, cx - 116, cy, ink, 14)}
              {renderSvgIcon(cfg.icon, cx + 116, cy, ink, 14)}
            </>
          )}

          {/* Center Artwork / Logo / Text */}
          {cfg.logoUrl && (
            <image
              href={cfg.logoUrl}
              x={cx - 28}
              y={cy - 58}
              width="56"
              height="40"
              preserveAspectRatio="xMidYMid meet"
              opacity={0.92}
            />
          )}

          {cfg.type === 'date' ? (
            <>
              <line x1={cx - 72} y1={cy - 22} x2={cx + 72} y2={cy - 22} stroke={ink} strokeWidth="2" />
              <line x1={cx - 72} y1={cy + 22} x2={cx + 72} y2={cy + 22} stroke={ink} strokeWidth="2" />
              <text
                x={cx}
                y={cy + 7}
                textAnchor="middle"
                fill={ink}
                fontFamily={cfg.fontFamily}
                fontSize={Math.max(16, cfg.fontSize + 4)}
                fontWeight="800"
                letterSpacing={1.2}
              >
                {cfg.dateText || cfg.centerText}
              </text>
              {cfg.subText && (
                <text x={cx} y={cy + 42} textAnchor="middle" fill={ink} fontFamily={cfg.fontFamily} fontSize="11" fontWeight="700">
                  {cfg.subText}
                </text>
              )}
            </>
          ) : (
            <>
              <text
                x={cx}
                y={cfg.logoUrl ? cy + 16 : cy + 6}
                textAnchor="middle"
                fill={ink}
                fontFamily={cfg.fontFamily}
                fontSize={Math.max(16, cfg.fontSize + 6)}
                fontWeight="800"
                letterSpacing={Math.max(0.5, cfg.letterSpacing * 0.8)}
              >
                {cfg.centerText}
              </text>
              {cfg.subText && (
                <text
                  x={cx}
                  y={cfg.logoUrl ? cy + 36 : cy + 28}
                  textAnchor="middle"
                  fill={ink}
                  fontFamily={cfg.fontFamily}
                  fontSize="11"
                  fontWeight="700"
                >
                  {cfg.subText}
                </text>
              )}
            </>
          )}
        </g>
      );
    }

    if (isOval) {
      return (
        <g filter={filterAttr}>
          <ellipse cx={cx} cy={cy} rx="188" ry="104" fill="none" stroke={ink} strokeWidth={cfg.borderThickness} />
          {cfg.doubleBorder && (
            <ellipse cx={cx} cy={cy} rx="176" ry="92" fill="none" stroke={ink} strokeWidth={Math.max(1.5, cfg.borderThickness * 0.45)} />
          )}
          <defs>
            <path id="lyt-oval-top" d={`M ${cx - 150},${cy - 8} A 150,76 0 1,1 ${cx + 150},${cy - 8}`} fill="none" />
            <path id="lyt-oval-bot" d={`M ${cx - 152},${cy + 8} A 152,78 0 1,0 ${cx + 152},${cy + 8}`} fill="none" />
          </defs>
          <text fill={ink} fontFamily={cfg.fontFamily} fontSize={cfg.fontSize} fontWeight="700" letterSpacing={cfg.letterSpacing}>
            <textPath href="#lyt-oval-top" startOffset="50%" textAnchor="middle">
              {cfg.topText}
            </textPath>
          </text>
          <text fill={ink} fontFamily={cfg.fontFamily} fontSize={Math.max(11, cfg.fontSize - 2)} fontWeight="700" letterSpacing={cfg.letterSpacing}>
            <textPath href="#lyt-oval-bot" startOffset="50%" textAnchor="middle">
              {cfg.bottomText}
            </textPath>
          </text>
          <text x={cx} y={cy + 8} textAnchor="middle" fill={ink} fontFamily={cfg.fontFamily} fontSize={cfg.fontSize + 9} fontWeight="800" letterSpacing={1.4}>
            {cfg.centerText}
          </text>
          {cfg.subText && (
            <text x={cx} y={cy + 30} textAnchor="middle" fill={ink} fontFamily={cfg.fontFamily} fontSize="11.5" fontWeight="700">
              {cfg.subText}
            </text>
          )}
        </g>
      );
    }

    if (isSquare) {
      return (
        <g filter={filterAttr}>
          <rect x="26" y="26" width={vbW - 52} height={vbH - 52} rx="14" fill="none" stroke={ink} strokeWidth={cfg.borderThickness} />
          {cfg.doubleBorder && (
            <rect x="38" y="38" width={vbW - 76} height={vbH - 76} rx="8" fill="none" stroke={ink} strokeWidth={Math.max(1.5, cfg.borderThickness * 0.45)} />
          )}
          <text x={cx} y="92" textAnchor="middle" fill={ink} fontFamily={cfg.fontFamily} fontSize={Math.max(12, cfg.fontSize - 1)} fontWeight="700" letterSpacing={cfg.letterSpacing}>
            {cfg.topText}
          </text>
          <line x1="60" y1="112" x2={vbW - 60} y2="112" stroke={ink} strokeWidth="2" />
          {cfg.logoUrl ? (
            <image href={cfg.logoUrl} x={cx - 32} y={cy - 44} width="64" height="44" preserveAspectRatio="xMidYMid meet" />
          ) : (
            renderSvgIcon(cfg.icon, cx, cy - 22, ink, 22)
          )}
          <text x={cx} y={cy + 26} textAnchor="middle" fill={ink} fontFamily={cfg.fontFamily} fontSize={cfg.fontSize + 10} fontWeight="800" letterSpacing={1.5}>
            {cfg.centerText}
          </text>
          <line x1="60" y1="226" x2={vbW - 60} y2="226" stroke={ink} strokeWidth="2" />
          <text x={cx} y="256" textAnchor="middle" fill={ink} fontFamily={cfg.fontFamily} fontSize={Math.max(12, cfg.fontSize - 2)} fontWeight="700">
            {cfg.subText || cfg.bottomText}
          </text>
        </g>
      );
    }

    // Rectangular / Office / Name / Address / Signature
    return (
      <g filter={filterAttr}>
        <rect x="18" y="18" width={vbW - 36} height={vbH - 36} rx="10" fill="none" stroke={ink} strokeWidth={cfg.borderThickness} />
        {cfg.doubleBorder && (
          <rect x="28" y="28" width={vbW - 56} height={vbH - 56} rx="6" fill="none" stroke={ink} strokeWidth={Math.max(1.5, cfg.borderThickness * 0.45)} />
        )}
        <text x={cx} y="64" textAnchor="middle" fill={ink} fontFamily={cfg.fontFamily} fontSize={cfg.fontSize} fontWeight="800" letterSpacing={cfg.letterSpacing}>
          {cfg.topText}
        </text>
        <line x1="48" y1="76" x2={vbW - 48} y2="76" stroke={ink} strokeWidth="1.8" />
        {cfg.type === 'signature' && cfg.signatureUrl ? (
          <image href={cfg.signatureUrl} x={cx - 90} y={84} width="180" height="58" preserveAspectRatio="xMidYMid meet" />
        ) : (
          <text
            x={cx}
            y={cfg.type === 'address' ? 112 : 122}
            textAnchor="middle"
            fill={ink}
            fontFamily={cfg.type === 'signature' ? 'Georgia, serif' : cfg.fontFamily}
            fontStyle={cfg.type === 'signature' ? 'italic' : 'normal'}
            fontSize={cfg.type === 'address' ? 17 : cfg.fontSize + 14}
            fontWeight="800"
            letterSpacing={1}
          >
            {cfg.centerText}
          </text>
        )}
        {cfg.subText && (
          <text x={cx} y={144} textAnchor="middle" fill={ink} fontFamily={cfg.fontFamily} fontSize="12.5" fontWeight="700">
            {cfg.subText}
          </text>
        )}
        <line x1="48" y1="154" x2={vbW - 48} y2="154" stroke={ink} strokeWidth="1.8" />
        <text x={cx} y="175" textAnchor="middle" fill={ink} fontFamily={cfg.fontFamily} fontSize={Math.max(11, cfg.fontSize - 3)} fontWeight="700" letterSpacing={0.8}>
          {cfg.bottomText}
        </text>
      </g>
    );
  };

  const leftPanel = (
    <div className="space-y-3 text-xs">
      <div>
        <label className="block text-[11px] font-bold text-text-secondary mb-1.5">Stamp Type (11 Styles)</label>
        <div className="grid grid-cols-2 gap-1.5">
          {STAMP_TYPES.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => handlePreset(s.id)}
              className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold text-left truncate cursor-pointer ${
                cfg.type === s.id ? 'border-accent bg-accent/10 text-accent' : 'border-border hover:border-accent/40'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2 border-t border-border pt-2.5">
        <div>
          <label className="block text-[11px] font-semibold text-text-secondary mb-0.5">
            {isCircular || isOval ? 'Top Curved Text' : 'Header Text'}
          </label>
          <input
            type="text"
            value={cfg.topText}
            onChange={(e) => update('topText', e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-bg-secondary/40 text-xs"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-text-secondary mb-0.5">
            {isCircular || isOval ? 'Bottom Curved Text' : 'Footer Text'}
          </label>
          <input
            type="text"
            value={cfg.bottomText}
            onChange={(e) => update('bottomText', e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-bg-secondary/40 text-xs"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-text-secondary mb-0.5">Center Text</label>
          <input
            type="text"
            value={cfg.centerText}
            onChange={(e) => update('centerText', e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-bg-secondary/40 text-xs"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-text-secondary mb-0.5">Sub Text</label>
          <input
            type="text"
            value={cfg.subText}
            onChange={(e) => update('subText', e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-bg-secondary/40 text-xs"
          />
        </div>
        {cfg.type === 'date' && (
          <div>
            <label className="block text-[11px] font-semibold text-text-secondary mb-0.5">Date Line</label>
            <input
              type="text"
              value={cfg.dateText}
              onChange={(e) => update('dateText', e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-bg-secondary/40 text-xs"
            />
          </div>
        )}
      </div>

      <div className="space-y-2 border-t border-border pt-2.5">
        <label className="block text-[11px] font-bold text-text-secondary">Logo / Signature Upload</label>
        <div className="grid grid-cols-2 gap-1.5">
          <label className="flex flex-col items-center justify-center gap-1 p-2 rounded-lg border border-dashed border-border hover:border-accent cursor-pointer text-[11px] font-semibold">
            <Upload className="w-3.5 h-3.5" />
            <span>{cfg.logoUrl ? 'Change Logo' : 'Center Logo'}</span>
            <input type="file" accept="image/*" className="hidden" onChange={(e) => handleUpload(e.target.files?.[0], 'logoUrl')} />
          </label>
          <label className="flex flex-col items-center justify-center gap-1 p-2 rounded-lg border border-dashed border-border hover:border-accent cursor-pointer text-[11px] font-semibold">
            <Upload className="w-3.5 h-3.5" />
            <span>{cfg.signatureUrl ? 'Change Sign' : 'Signature'}</span>
            <input type="file" accept="image/*" className="hidden" onChange={(e) => handleUpload(e.target.files?.[0], 'signatureUrl')} />
          </label>
        </div>
        {(cfg.logoUrl || cfg.signatureUrl) && (
          <div className="flex gap-3 text-[10px]">
            {cfg.logoUrl && (
              <button type="button" onClick={() => update('logoUrl', '')} className="text-red-600 hover:underline cursor-pointer">
                Clear Logo
              </button>
            )}
            {cfg.signatureUrl && (
              <button type="button" onClick={() => update('signatureUrl', '')} className="text-red-600 hover:underline cursor-pointer">
                Clear Signature
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );

  const rightPanel = (
    <div className="space-y-3 text-xs">
      {/* Ink Color */}
      <div className="space-y-1.5">
        <label className="block text-[11px] font-bold text-text-secondary">Ink Color</label>
        <div className="grid grid-cols-4 gap-1.5">
          {INK_SWATCHES.map((sw) => (
            <button
              key={sw.color}
              type="button"
              onClick={() => setCfg((p) => ({ ...p, inkColor: sw.color, useCustomInk: false }))}
              title={sw.name}
              className={`h-8 rounded-lg border-2 cursor-pointer ${
                !cfg.useCustomInk && cfg.inkColor === sw.color ? 'border-accent ring-2 ring-accent/30' : 'border-transparent'
              }`}
              style={{ background: sw.color }}
            />
          ))}
        </div>
        <label className="flex items-center justify-between border border-border rounded-lg px-2 py-1 mt-1">
          <span className="text-[11px]">Custom Ink</span>
          <input
            type="color"
            value={cfg.customInk}
            onChange={(e) => setCfg((p) => ({ ...p, customInk: e.target.value, useCustomInk: true }))}
            className="w-6 h-5 cursor-pointer"
          />
        </label>
      </div>

      {/* Typography & Icon */}
      <div className="space-y-2 border-t border-border pt-2.5">
        <label className="block text-[11px] font-bold text-text-secondary">Font & Ornament</label>
        <select
          value={cfg.fontFamily}
          onChange={(e) => update('fontFamily', e.target.value)}
          className="w-full px-2 py-1.5 rounded-lg border border-border bg-surface text-xs"
        >
          {FONT_OPTIONS.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-2">
          <span className="text-[10px] w-16 text-text-secondary">Font Size</span>
          <input type="range" min={11} max={24} value={cfg.fontSize} onChange={(e) => update('fontSize', Number(e.target.value))} className="flex-1" />
          <span className="text-[10px] tabular-nums w-6">{cfg.fontSize}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] w-16 text-text-secondary">Spacing</span>
          <input type="range" min={0} max={5} step={0.2} value={cfg.letterSpacing} onChange={(e) => update('letterSpacing', Number(e.target.value))} className="flex-1" />
          <span className="text-[10px] tabular-nums w-6">{cfg.letterSpacing.toFixed(1)}</span>
        </div>
        <select
          value={cfg.icon}
          onChange={(e) => update('icon', e.target.value as StampIcon)}
          className="w-full px-2 py-1.5 rounded-lg border border-border bg-surface text-xs"
        >
          <option value="star">Star Icon</option>
          <option value="check">Check Mark</option>
          <option value="shield">Shield Emblem</option>
          <option value="crown">Crown Emblem</option>
          <option value="globe">Globe Icon</option>
          <option value="dots">Three Dots</option>
          <option value="none">No Icon</option>
        </select>
      </div>

      {/* Border & Size */}
      <div className="space-y-2 border-t border-border pt-2.5">
        <label className="block text-[11px] font-bold text-text-secondary">Border, Texture & Size</label>
        <div className="flex items-center gap-2">
          <span className="text-[10px] w-16 text-text-secondary">Thickness</span>
          <input type="range" min={1.5} max={9} step={0.5} value={cfg.borderThickness} onChange={(e) => update('borderThickness', Number(e.target.value))} className="flex-1" />
          <span className="text-[10px] tabular-nums w-6">{cfg.borderThickness}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] w-16 text-text-secondary">Print (mm)</span>
          <input type="range" min={25} max={90} value={cfg.sizeMm} onChange={(e) => update('sizeMm', Number(e.target.value))} className="flex-1" />
          <span className="text-[10px] tabular-nums w-8">{cfg.sizeMm}</span>
        </div>
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={cfg.doubleBorder} onChange={(e) => update('doubleBorder', e.target.checked)} />
          <span>Double border ring</span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={cfg.inkTexture} onChange={(e) => update('inkTexture', e.target.checked)} />
          <span>Realistic ink distress texture</span>
        </label>
        <button
          type="button"
          onClick={() => update('showChecker', !cfg.showChecker)}
          className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-border bg-bg-secondary/40 text-[11px] font-semibold cursor-pointer"
        >
          {cfg.showChecker ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          {cfg.showChecker ? 'Transparent Grid: ON' : 'White Background Preview'}
        </button>
      </div>

      {/* Exports */}
      <div className="space-y-1.5 border-t border-border pt-2.5">
        <label className="block text-[11px] font-bold text-text-secondary">Download & Print</label>
        <button
          type="button"
          disabled={busy}
          onClick={() => handleExport('png')}
          className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-accent text-white font-bold text-[11px] cursor-pointer disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5" /> Transparent PNG (Hi-Res)
        </button>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => handleExport('svg')}
            className="inline-flex items-center justify-center gap-1 py-1.5 rounded-lg border border-accent text-accent font-bold text-[11px] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Vector SVG
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleExport('jpg')}
            className="inline-flex items-center justify-center gap-1 py-1.5 rounded-lg border border-border bg-bg-secondary/40 font-semibold text-[11px] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> JPG
          </button>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => handleExport('pdf')}
          className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-border bg-surface font-semibold text-[11px] cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" /> Print PDF ({cfg.sizeMm} × {heightMm} mm)
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => handleExport('print')}
          className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-border bg-surface font-semibold text-[11px] cursor-pointer"
        >
          <Printer className="w-3.5 h-3.5" /> Print Stamp
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-3">
      {notice && (
        <div className="px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
          {notice}
        </div>
      )}

      <StudioShell
        leftTitle="Stamp & Text"
        rightTitle="Style & Export"
        leftPanel={leftPanel}
        rightPanel={rightPanel}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        onSave={saveLocal}
        savedNotice={savedNotice}
        onReset={() => reset(INITIAL_STAMP)}
        zoom={zoom}
        onZoomChange={setZoom}
        statusNote={`Vector SVG preview • Print size: ${cfg.sizeMm} × ${heightMm} mm • For design, mockups, and authorized office use only.`}
        centerCanvas={
          <div
            className="rounded-xl p-6 flex items-center justify-center border border-border"
            style={{
              backgroundColor: cfg.showChecker ? '#ffffff' : '#ffffff',
              backgroundImage: cfg.showChecker
                ? 'linear-gradient(45deg, #e2e8f0 25%, transparent 25%), linear-gradient(-45deg, #e2e8f0 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e2e8f0 75%), linear-gradient(-45deg, transparent 75%, #e2e8f0 75%)'
                : 'none',
              backgroundSize: '20px 20px',
              backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
            }}
          >
            <div style={{ transform: `scale(${zoom})`, transformOrigin: 'center', transition: 'transform 120ms ease' }}>
              <svg
                ref={svgRef}
                xmlns="http://www.w3.org/2000/svg"
                viewBox={`0 0 ${vbW} ${vbH}`}
                width={vbW}
                height={vbH}
                className="max-w-full h-auto"
                role="img"
                aria-label="Custom stamp vector preview"
              >
                <defs>
                  <filter id="lyt-ink-distress" x="-10%" y="-10%" width="120%" height="120%">
                    <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" result="noise" />
                    <feDisplacementMap in="SourceGraphic" in2="noise" scale="1.6" xChannelSelector="R" yChannelSelector="G" />
                  </filter>
                </defs>
                {renderSvgContent()}
              </svg>
            </div>
          </div>
        }
      />
    </div>
  );
}
