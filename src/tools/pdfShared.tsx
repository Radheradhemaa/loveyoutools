import React, { useState } from 'react';
import { Eye, EyeOff, FileText, Lock, Unlock, Upload, X } from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import { checkIsPdfEncrypted, getDecryptedPdfBytes } from '../utils/pdfDecryption';

pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

export { pdfjsLib };

export interface PaperSizeSpec {
  id: string;
  label: string;
  widthPt: number;
  heightPt: number;
}

export const PAPER_SIZES_PT: PaperSizeSpec[] = [
  { id: 'a4', label: 'A4 (210 × 297 mm)', widthPt: 595.28, heightPt: 841.89 },
  { id: 'letter', label: 'US Letter (8.5 × 11 in)', widthPt: 612, heightPt: 792 },
  { id: 'legal', label: 'US Legal (8.5 × 14 in)', widthPt: 612, heightPt: 1008 },
  { id: 'a3', label: 'A3 (297 × 420 mm)', widthPt: 841.89, heightPt: 1190.55 },
  { id: 'a5', label: 'A5 (148 × 210 mm)', widthPt: 419.53, heightPt: 595.28 },
  { id: 'executive', label: 'Executive (7.25 × 10.5 in)', widthPt: 522, heightPt: 756 },
];

export function sanitizeWinAnsi(text: string): string {
  return text
    .replace(/₹/g, 'Rs. ')
    .replace(/€/g, 'EUR ')
    .replace(/£/g, 'GBP ')
    .replace(/[✓✔]/g, 'Y')
    .replace(/[✗✘]/g, 'X')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/—/g, '-')
    .replace(/–/g, '-')
    .replace(/•/g, '*')
    .replace(/[^\x20-\x7E\xA0-\xFF\r\n]/g, ' ');
}

export function parsePageRange(input: string, maxPages: number): Set<number> {
  const out = new Set<number>();
  const trimmed = input.trim();
  if (!trimmed) {
    for (let i = 1; i <= maxPages; i++) out.add(i);
    return out;
  }
  trimmed.split(',').forEach((part) => {
    const seg = part.trim();
    if (!seg) return;
    if (seg.includes('-')) {
      const [aStr, bStr] = seg.split('-');
      const a = parseInt(aStr, 10);
      const b = parseInt(bStr, 10);
      if (!Number.isNaN(a) && !Number.isNaN(b)) {
        for (let i = Math.max(1, a); i <= Math.min(maxPages, b); i++) out.add(i);
      }
    } else {
      const p = parseInt(seg, 10);
      if (!Number.isNaN(p) && p >= 1 && p <= maxPages) out.add(p);
    }
  });
  return out;
}

export function downloadBytesAsFile(bytes: Uint8Array | BlobPart, filename: string, mime = 'application/pdf') {
  const blob = new Blob([bytes as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function openPdfProxy(bytes: Uint8Array): Promise<pdfjsLib.PDFDocumentProxy> {
  const loadingTask = pdfjsLib.getDocument({
    data: bytes.slice(0),
    cMapUrl: `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/cmaps/`,
    cMapPacked: true,
  });
  return loadingTask.promise;
}

export async function renderProxyPageToCanvas(
  proxy: pdfjsLib.PDFDocumentProxy,
  pageNum: number,
  scale = 1.4
): Promise<{ canvas: HTMLCanvasElement; widthPt: number; heightPt: number }> {
  const page = await proxy.getPage(pageNum);
  const baseVp = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(vp.width));
  canvas.height = Math.max(1, Math.round(vp.height));
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
  }
  return { canvas, widthPt: baseVp.width, heightPt: baseVp.height };
}

export function PdfDropZone({
  title,
  subtitle,
  buttonLabel = 'Select PDF File',
  onFileSelected,
  compact = false,
}: {
  title: string;
  subtitle: string;
  buttonLabel?: string;
  onFileSelected: (file: File) => void;
  compact?: boolean;
}) {
  const [dragging, setDragging] = useState(false);

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const f = e.dataTransfer.files?.[0];
        if (f) onFileSelected(f);
      }}
      className={`w-full ${compact ? '' : 'max-w-lg mx-auto'} border-2 border-dashed rounded-2xl px-5 ${
        compact ? 'py-5' : 'py-8'
      } text-center transition-all cursor-pointer relative group ${
        dragging
          ? 'border-accent bg-accent/10'
          : 'border-border bg-bg-secondary/35 hover:border-accent/60 hover:bg-bg-secondary/60'
      }`}
    >
      <input
        type="file"
        accept=".pdf,application/pdf"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFileSelected(f);
          e.target.value = '';
        }}
        aria-label={title}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
      />
      <div className="flex flex-col items-center">
        <div className="w-11 h-11 bg-accent/10 text-accent rounded-xl mb-3 flex items-center justify-center group-hover:scale-105 transition-transform">
          <FileText className="w-5 h-5" />
        </div>
        <p className="font-bold text-base text-text-primary mb-1">{title}</p>
        <p className="text-text-muted text-xs mb-3.5 max-w-md">{subtitle}</p>
        <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent group-hover:bg-accent-hover text-white text-sm font-semibold shadow-sm transition-colors">
          <Upload className="w-4 h-4" /> {buttonLabel}
        </span>
      </div>
    </div>
  );
}

export function PdfUnlockModal({
  open,
  onClose,
  onUnlock,
  error,
  unlocking,
}: {
  open: boolean;
  onClose: () => void;
  onUnlock: (password: string) => void;
  error: string | null;
  unlocking: boolean;
}) {
  const [pwd, setPwd] = useState('');
  const [show, setShow] = useState(false);
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-surface border border-border rounded-2xl max-w-md w-full p-5 shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-base flex items-center gap-2">
            <Lock className="w-4 h-4 text-accent" /> Password Protected PDF
          </h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-bg-secondary">
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-xs text-text-secondary">
          This PDF is encrypted. Enter the password to unlock and edit it safely in your browser.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onUnlock(pwd);
          }}
          className="space-y-3"
        >
          <div className="relative">
            <input
              type={show ? 'text' : 'password'}
              value={pwd}
              onChange={(e) => setPwd(e.target.value)}
              placeholder="Enter PDF password"
              className="fi w-full pr-10 text-sm"
              autoFocus
            />
            <button
              type="button"
              onClick={() => setShow((v) => !v)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-muted"
            >
              {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          {error && <p className="text-xs text-red-500 font-medium">{error}</p>}
          <button type="submit" disabled={unlocking} className="btn bp w-full gap-2">
            <Unlock className="w-4 h-4" />
            {unlocking ? 'Unlocking...' : 'Unlock PDF'}
          </button>
        </form>
      </div>
    </div>
  );
}

export async function preparePdfBufferWithPrompt(
  file: File,
  onNeedPassword: (file: File, buf: ArrayBuffer) => void,
  onReady: (file: File, buf: ArrayBuffer, bytes: Uint8Array, password?: string) => void,
  onError: (msg: string) => void
) {
  if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
    onError('Please choose a valid PDF file.');
    return;
  }
  try {
    const buf = await file.arrayBuffer();
    const encrypted = await checkIsPdfEncrypted(buf).catch(() => false);
    if (encrypted) {
      onNeedPassword(file, buf);
      return;
    }
    const { bytes, workingPassword } = await getDecryptedPdfBytes(buf);
    onReady(file, buf, bytes, workingPassword);
  } catch (err) {
    onError(err instanceof Error ? err.message : 'Unable to read PDF file.');
  }
}
