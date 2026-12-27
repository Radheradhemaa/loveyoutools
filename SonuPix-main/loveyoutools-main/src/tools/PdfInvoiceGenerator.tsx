import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Download,
  FileSpreadsheet,
  ImagePlus,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { downloadBytesAsFile, sanitizeWinAnsi } from './pdfShared';

type DocType = 'INVOICE' | 'TAX INVOICE' | 'ESTIMATE' | 'RECEIPT';
type TemplateStyle = 'modern' | 'corporate' | 'minimal';
type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'GBP' | 'AED';

interface InvoiceItem {
  id: string;
  description: string;
  sku: string;
  qty: number;
  rate: number;
  discountPct: number;
  taxPct: number;
}

interface InvoiceState {
  docType: DocType;
  statusTag: string;
  template: TemplateStyle;
  accentHex: string;
  currency: CurrencyCode;
  splitCgstSgst: boolean;
  showSkuCol: boolean;
  invoiceNumber: string;
  poNumber: string;
  issueDate: string;
  dueDate: string;
  fromName: string;
  fromTaxId: string;
  fromEmail: string;
  fromPhone: string;
  fromAddress: string;
  toName: string;
  toCompany: string;
  toTaxId: string;
  toEmail: string;
  toAddress: string;
  items: InvoiceItem[];
  shippingFee: number;
  extraDiscount: number;
  amountPaid: number;
  bankDetails: string;
  notes: string;
}

const STORAGE_KEY = 'lyt_pdf_invoice_draft_v1';

const CURRENCY_META: Record<CurrencyCode, { symbol: string; pdfPrefix: string; locale: string }> = {
  INR: { symbol: '₹', pdfPrefix: 'Rs. ', locale: 'en-IN' },
  USD: { symbol: '$', pdfPrefix: '$', locale: 'en-US' },
  EUR: { symbol: '€', pdfPrefix: 'EUR ', locale: 'en-IE' },
  GBP: { symbol: '£', pdfPrefix: 'GBP ', locale: 'en-GB' },
  AED: { symbol: 'AED ', pdfPrefix: 'AED ', locale: 'en-AE' },
};

const ACCENT_PRESETS = ['#2563eb', '#0f766e', '#7c3aed', '#dc2626', '#d97706', '#0f172a'];

function todayIso(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

function createSampleState(): InvoiceState {
  return {
    docType: 'TAX INVOICE',
    statusTag: 'UNPAID',
    template: 'modern',
    accentHex: '#2563eb',
    currency: 'INR',
    splitCgstSgst: true,
    showSkuCol: true,
    invoiceNumber: 'INV-2026-0142',
    poNumber: 'PO-8841',
    issueDate: todayIso(0),
    dueDate: todayIso(15),
    fromName: 'Apex Creative Studio Pvt. Ltd.',
    fromTaxId: '27AABCA9421K1Z8',
    fromEmail: 'billing@apexstudio.in',
    fromPhone: '+91 98201 44510',
    fromAddress: '402 Skyline Business Park, Bandra East\nMumbai, Maharashtra 400051',
    toName: 'Rohan Malhotra',
    toCompany: 'Veridian Logistics India',
    toTaxId: '07AAACV3120L1Z2',
    toEmail: 'accounts@veridian.co.in',
    toAddress: 'Plot 18, Sector 44\nGurugram, Haryana 122003',
    items: [
      {
        id: 'it-1',
        description: 'UI/UX Brand Design & Interactive Prototype',
        sku: '998314',
        qty: 1,
        rate: 32000,
        discountPct: 0,
        taxPct: 18,
      },
      {
        id: 'it-2',
        description: 'Frontend React & Responsive Architecture',
        sku: '998313',
        qty: 2,
        rate: 18500,
        discountPct: 5,
        taxPct: 18,
      },
      {
        id: 'it-3',
        description: 'Cloud Deployment & Performance Audit',
        sku: '998316',
        qty: 1,
        rate: 7500,
        discountPct: 0,
        taxPct: 18,
      },
    ],
    shippingFee: 0,
    extraDiscount: 0,
    amountPaid: 15000,
    bankDetails: 'Bank: HDFC Bank • A/C: 50200048192011 • IFSC: HDFC0000142\nUPI ID: apexstudio@hdfcbank',
    notes: 'Thank you for your business! Please remit payment within 15 days and reference Invoice #INV-2026-0142.',
  };
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0');
  const r = parseInt(full.slice(0, 2), 16) || 37;
  const g = parseInt(full.slice(2, 4), 16) || 99;
  const b = parseInt(full.slice(4, 6), 16) || 235;
  return [r / 255, g / 255, b / 255];
}

function calcLine(item: InvoiceItem) {
  const gross = Math.max(0, item.qty) * Math.max(0, item.rate);
  const disc = gross * (Math.min(100, Math.max(0, item.discountPct)) / 100);
  const taxable = gross - disc;
  const tax = taxable * (Math.max(0, item.taxPct) / 100);
  return { gross, disc, taxable, tax, total: taxable + tax };
}

export default function PdfInvoiceGenerator() {
  const [state, setState] = useState<InvoiceState>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<InvoiceState>;
        return { ...createSampleState(), ...parsed };
      }
    } catch {
      // ignore storage failure
    }
    return createSampleState();
  });

  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);
  const [logoMime, setLogoMime] = useState<'png' | 'jpg'>('png');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore quota failure
    }
  }, [state]);

  const totals = useMemo(() => {
    let subtotalGross = 0;
    let lineDiscount = 0;
    let taxableTotal = 0;
    let taxTotal = 0;
    state.items.forEach((it) => {
      const c = calcLine(it);
      subtotalGross += c.gross;
      lineDiscount += c.disc;
      taxableTotal += c.taxable;
      taxTotal += c.tax;
    });
    const grandTotal = Math.max(
      0,
      taxableTotal + taxTotal + Math.max(0, state.shippingFee) - Math.max(0, state.extraDiscount)
    );
    const balanceDue = Math.max(0, grandTotal - Math.max(0, state.amountPaid));
    return { subtotalGross, lineDiscount, taxableTotal, taxTotal, grandTotal, balanceDue };
  }, [state.items, state.shippingFee, state.extraDiscount, state.amountPaid]);

  const curMeta = CURRENCY_META[state.currency];
  const fmtUi = (n: number) =>
    `${curMeta.symbol}${n.toLocaleString(curMeta.locale, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  const fmtPdf = (n: number) =>
    `${curMeta.pdfPrefix}${n.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const updateField = <K extends keyof InvoiceState>(key: K, value: InvoiceState[K]) => {
    setState((prev) => ({ ...prev, [key]: value }));
  };

  const updateItem = (id: string, patch: Partial<InvoiceItem>) => {
    setState((prev) => ({
      ...prev,
      items: prev.items.map((it) => (it.id === id ? { ...it, ...patch } : it)),
    }));
  };

  const addItem = () => {
    setState((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        {
          id: `it-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          description: 'New Service / Product',
          sku: '',
          qty: 1,
          rate: 1000,
          discountPct: 0,
          taxPct: prev.currency === 'INR' ? 18 : 0,
        },
      ],
    }));
  };

  const duplicateItem = (item: InvoiceItem) => {
    setState((prev) => {
      const idx = prev.items.findIndex((i) => i.id === item.id);
      const next = [...prev.items];
      next.splice(idx + 1, 0, {
        ...item,
        id: `it-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      });
      return { ...prev, items: next };
    });
  };

  const moveItem = (index: number, delta: -1 | 1) => {
    setState((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.items.length) return prev;
      const next = [...prev.items];
      [next[index], next[target]] = [next[target], next[index]];
      return { ...prev, items: next };
    });
  };

  const removeItem = (id: string) => {
    setState((prev) => ({
      ...prev,
      items: prev.items.length > 1 ? prev.items.filter((i) => i.id !== id) : prev.items,
    }));
  };

  const handleLogoUpload = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLogoDataUrl(reader.result);
        setLogoMime(file.type.includes('png') ? 'png' : 'jpg');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleDownloadPdf = async () => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const doc = await PDFDocument.create();
      const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
      const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

      const pageW = 595.28; // A4 pt
      const pageH = 841.89;
      const marginX = 40;
      const contentW = pageW - marginX * 2;
      const [ar, ag, ab] = hexToRgbTuple(state.accentHex);
      const accent = rgb(ar, ag, ab);
      const dark = rgb(0.09, 0.12, 0.18);
      const muted = rgb(0.42, 0.46, 0.54);
      const borderCol = rgb(0.87, 0.89, 0.93);
      const tintBg = rgb(0.965, 0.975, 0.99);

      let page = doc.addPage([pageW, pageH]);
      let y = pageH - 42;

      const wrapLines = (text: string, maxWidth: number, fontSize: number, bold = false): string[] => {
        const f = bold ? fontBold : fontRegular;
        const clean = sanitizeWinAnsi(text);
        const paras = clean.split(/\r?\n/);
        const lines: string[] = [];
        for (const para of paras) {
          if (!para.trim()) {
            lines.push('');
            continue;
          }
          const words = para.split(/\s+/);
          let cur = '';
          for (const w of words) {
            const candidate = cur ? `${cur} ${w}` : w;
            if (f.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
              cur = candidate;
            } else {
              if (cur) lines.push(cur);
              cur = w;
            }
          }
          if (cur) lines.push(cur);
        }
        return lines;
      };

      const drawRight = (txt: string, rightX: number, ypos: number, size: number, bold = false, color = dark) => {
        const f = bold ? fontBold : fontRegular;
        const safe = sanitizeWinAnsi(txt);
        const w = f.widthOfTextAtSize(safe, size);
        page.drawText(safe, { x: rightX - w, y: ypos, size, font: f, color });
      };

      // Top header design
      if (state.template === 'corporate') {
        page.drawRectangle({ x: 0, y: pageH - 104, width: pageW, height: 104, color: accent });
        y = pageH - 36;
      } else if (state.template === 'modern') {
        page.drawRectangle({ x: 0, y: pageH - 10, width: pageW, height: 10, color: accent });
        y = pageH - 42;
      } else {
        y = pageH - 42;
      }

      const headerTextColor = state.template === 'corporate' ? rgb(1, 1, 1) : dark;
      const headerSubColor = state.template === 'corporate' ? rgb(0.92, 0.94, 0.98) : muted;

      let leftStartX = marginX;
      if (logoDataUrl) {
        try {
          const base64 = logoDataUrl.split(',')[1];
          const raw = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
          const embeddedLogo = logoMime === 'png' ? await doc.embedPng(raw) : await doc.embedJpg(raw);
          const maxLogoH = 44;
          const scale = Math.min(1, maxLogoH / embeddedLogo.height, 110 / embeddedLogo.width);
          const lw = embeddedLogo.width * scale;
          const lh = embeddedLogo.height * scale;
          page.drawImage(embeddedLogo, { x: marginX, y: y - lh + 10, width: lw, height: lh });
          leftStartX = marginX + lw + 12;
        } catch {
          // skip unreadable logo
        }
      }

      page.drawText(sanitizeWinAnsi(state.fromName || 'Your Business'), {
        x: leftStartX,
        y,
        size: 15,
        font: fontBold,
        color: headerTextColor,
      });

      const fromMeta = [state.fromTaxId ? `Tax ID: ${state.fromTaxId}` : '', state.fromPhone, state.fromEmail]
        .filter(Boolean)
        .join('  |  ');
      if (fromMeta) {
        page.drawText(sanitizeWinAnsi(fromMeta), {
          x: leftStartX,
          y: y - 16,
          size: 8.5,
          font: fontRegular,
          color: headerSubColor,
        });
      }

      drawRight(state.docType, pageW - marginX, y, 20, true, state.template === 'corporate' ? rgb(1, 1, 1) : accent);
      if (state.statusTag.trim()) {
        drawRight(
          `[${state.statusTag.toUpperCase()}]`,
          pageW - marginX,
          y - 18,
          9,
          true,
          state.template === 'corporate' ? rgb(0.95, 0.95, 0.95) : muted
        );
      }

      y = state.template === 'corporate' ? pageH - 126 : y - 54;

      // Bill From / Bill To / Meta Grid
      const colW = (contentW - 20) / 3;
      const fromLines = wrapLines(state.fromAddress, colW, 8.5);
      const toLines = wrapLines(
        [state.toCompany, state.toName, state.toTaxId ? `Tax ID: ${state.toTaxId}` : '', state.toAddress, state.toEmail]
          .filter(Boolean)
          .join('\n'),
        colW,
        8.5
      );

      page.drawText('FROM', { x: marginX, y, size: 8, font: fontBold, color: accent });
      page.drawText('BILL TO', { x: marginX + colW + 10, y, size: 8, font: fontBold, color: accent });
      page.drawText('INVOICE DETAILS', { x: marginX + (colW + 10) * 2, y, size: 8, font: fontBold, color: accent });

      const startBlockY = y - 13;
      fromLines.forEach((ln, idx) => {
        page.drawText(ln, { x: marginX, y: startBlockY - idx * 12, size: 8.5, font: fontRegular, color: muted });
      });
      toLines.forEach((ln, idx) => {
        page.drawText(ln, {
          x: marginX + colW + 10,
          y: startBlockY - idx * 12,
          size: 8.5,
          font: idx === 0 ? fontBold : fontRegular,
          color: idx === 0 ? dark : muted,
        });
      });

      const metaRows: [string, string][] = [
        ['Invoice #:', state.invoiceNumber],
        ...(state.poNumber.trim() ? [['PO / Ref:', state.poNumber] as [string, string]] : []),
        ['Issue Date:', state.issueDate],
        ['Due Date:', state.dueDate],
      ];
      metaRows.forEach(([k, v], idx) => {
        const my = startBlockY - idx * 13;
        const mx = marginX + (colW + 10) * 2;
        page.drawText(k, { x: mx, y: my, size: 8.5, font: fontRegular, color: muted });
        drawRight(v, pageW - marginX, my, 8.5, true, dark);
      });

      const blockLines = Math.max(fromLines.length, toLines.length, metaRows.length);
      y = startBlockY - blockLines * 12 - 20;

      // Table Header
      const drawTableHeader = (currY: number) => {
        page.drawRectangle({
          x: marginX,
          y: currY - 18,
          width: contentW,
          height: 22,
          color: state.template === 'minimal' ? tintBg : accent,
        });
        const hdrCol = state.template === 'minimal' ? dark : rgb(1, 1, 1);
        const textY = currY - 11;
        page.drawText('#', { x: marginX + 6, y: textY, size: 8, font: fontBold, color: hdrCol });
        page.drawText('DESCRIPTION', { x: marginX + 24, y: textY, size: 8, font: fontBold, color: hdrCol });
        if (state.showSkuCol) {
          page.drawText('HSN/SKU', { x: marginX + 225, y: textY, size: 8, font: fontBold, color: hdrCol });
        }
        drawRight('QTY', marginX + 308, textY, 8, true, hdrCol);
        drawRight('RATE', marginX + 372, textY, 8, true, hdrCol);
        drawRight('DISC%', marginX + 414, textY, 8, true, hdrCol);
        drawRight('TAX%', marginX + 454, textY, 8, true, hdrCol);
        drawRight('AMOUNT', pageW - marginX - 6, textY, 8, true, hdrCol);
        return currY - 24;
      };

      y = drawTableHeader(y);

      const descMaxW = state.showSkuCol ? 192 : 248;
      state.items.forEach((it, idx) => {
        const c = calcLine(it);
        const lines = wrapLines(it.description || 'Item', descMaxW, 8.5);
        const rowH = Math.max(22, lines.length * 11 + 10);

        if (y - rowH < 120) {
          page = doc.addPage([pageW, pageH]);
          y = pageH - 42;
          y = drawTableHeader(y);
        }

        if (idx % 2 === 1) {
          page.drawRectangle({ x: marginX, y: y - rowH + 4, width: contentW, height: rowH, color: tintBg });
        }

        const baseLineY = y - 12;
        page.drawText(`${idx + 1}`, { x: marginX + 6, y: baseLineY, size: 8.5, font: fontRegular, color: muted });
        lines.forEach((ln, li) => {
          page.drawText(ln, {
            x: marginX + 24,
            y: baseLineY - li * 11,
            size: 8.5,
            font: li === 0 ? fontBold : fontRegular,
            color: dark,
          });
        });

        if (state.showSkuCol && it.sku.trim()) {
          page.drawText(sanitizeWinAnsi(it.sku), {
            x: marginX + 225,
            y: baseLineY,
            size: 8,
            font: fontRegular,
            color: muted,
          });
        }
        drawRight(String(it.qty), marginX + 308, baseLineY, 8.5, false, dark);
        drawRight(fmtPdf(it.rate), marginX + 372, baseLineY, 8.5, false, dark);
        drawRight(`${it.discountPct}%`, marginX + 414, baseLineY, 8.5, false, muted);
        drawRight(`${it.taxPct}%`, marginX + 454, baseLineY, 8.5, false, muted);
        drawRight(fmtPdf(c.total), pageW - marginX - 6, baseLineY, 8.5, true, dark);

        page.drawLine({
          start: { x: marginX, y: y - rowH + 4 },
          end: { x: pageW - marginX, y: y - rowH + 4 },
          thickness: 0.5,
          color: borderCol,
        });

        y -= rowH;
      });

      y -= 14;
      if (y < 185) {
        page = doc.addPage([pageW, pageH]);
        y = pageH - 46;
      }

      // Bottom left: Bank & Notes | Bottom right: Totals Box
      const leftBottomW = contentW * 0.52;
      const bankLines = state.bankDetails.trim() ? wrapLines(state.bankDetails, leftBottomW, 8) : [];
      const noteLines = state.notes.trim() ? wrapLines(state.notes, leftBottomW, 8) : [];
      let ly = y;
      if (bankLines.length > 0) {
        page.drawText('PAYMENT / BANK DETAILS', { x: marginX, y: ly, size: 8, font: fontBold, color: accent });
        ly -= 12;
        bankLines.forEach((ln) => {
          page.drawText(ln, { x: marginX, y: ly, size: 8, font: fontRegular, color: muted });
          ly -= 11;
        });
        ly -= 8;
      }
      if (noteLines.length > 0) {
        page.drawText('TERMS & NOTES', { x: marginX, y: ly, size: 8, font: fontBold, color: accent });
        ly -= 12;
        noteLines.forEach((ln) => {
          page.drawText(ln, { x: marginX, y: ly, size: 8, font: fontRegular, color: muted });
          ly -= 11;
        });
      }

      const sumX = marginX + contentW * 0.58;
      const sumW = contentW * 0.42;
      let sy = y;
      const summaryRows: Array<{ label: string; value: string; bold?: boolean }> = [
        { label: 'Taxable Subtotal', value: fmtPdf(totals.taxableTotal) },
      ];
      if (state.splitCgstSgst && state.currency === 'INR' && totals.taxTotal > 0) {
        summaryRows.push({ label: 'CGST (50%)', value: fmtPdf(totals.taxTotal / 2) });
        summaryRows.push({ label: 'SGST (50%)', value: fmtPdf(totals.taxTotal / 2) });
      } else {
        summaryRows.push({ label: 'Total Tax', value: fmtPdf(totals.taxTotal) });
      }
      if (state.shippingFee > 0) {
        summaryRows.push({ label: 'Shipping / Handling', value: fmtPdf(state.shippingFee) });
      }
      if (state.extraDiscount > 0) {
        summaryRows.push({ label: 'Additional Discount', value: `- ${fmtPdf(state.extraDiscount)}` });
      }

      summaryRows.forEach((r) => {
        page.drawText(r.label, { x: sumX, y: sy, size: 8.5, font: fontRegular, color: muted });
        drawRight(r.value, sumX + sumW, sy, 8.5, true, dark);
        sy -= 15;
      });

      page.drawRectangle({ x: sumX - 6, y: sy - 10, width: sumW + 12, height: 24, color: accent });
      page.drawText('GRAND TOTAL', { x: sumX, y: sy - 2, size: 9.5, font: fontBold, color: rgb(1, 1, 1) });
      drawRight(fmtPdf(totals.grandTotal), sumX + sumW, sy - 2, 10, true, rgb(1, 1, 1));
      sy -= 26;

      if (state.amountPaid > 0) {
        page.drawText('Amount Paid', { x: sumX, y: sy, size: 8.5, font: fontRegular, color: muted });
        drawRight(`- ${fmtPdf(state.amountPaid)}`, sumX + sumW, sy, 8.5, true, dark);
        sy -= 15;
        page.drawText('BALANCE DUE', { x: sumX, y: sy, size: 9, font: fontBold, color: accent });
        drawRight(fmtPdf(totals.balanceDue), sumX + sumW, sy, 9.5, true, accent);
      }

      const outBytes = await doc.save();
      const safeFile = (state.invoiceNumber || 'invoice').replace(/[^a-zA-Z0-9_-]/g, '_');
      downloadBytesAsFile(outBytes, `${safeFile}.pdf`);
      setStatusMsg(`Downloaded ${safeFile}.pdf`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate invoice PDF.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-bg-secondary/50 border border-border rounded-2xl p-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-accent/10 text-accent flex items-center justify-center">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <div>
            <p className="text-sm font-bold text-text-primary">Live A4 Invoice &amp; Tax Builder</p>
            <p className="text-xs text-text-muted">Auto-saved locally • GST/CGST/SGST support • Instant vector PDF</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setState(createSampleState())}
            className="btn bs text-xs py-2 px-3 gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset Sample
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={busy}
            className="btn bp text-sm py-2 px-4 gap-2"
          >
            <Download className="w-4 h-4" />
            {busy ? 'Generating PDF...' : 'Download Invoice PDF'}
          </button>
        </div>
      </div>

      {(statusMsg || errorMsg) && (
        <div
          className={`text-xs font-medium px-4 py-2.5 rounded-xl border ${
            errorMsg
              ? 'bg-red-500/10 border-red-500/30 text-red-500'
              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600'
          }`}
        >
          {errorMsg || statusMsg}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Editor Column */}
        <div className="xl:col-span-7 space-y-4">
          {/* Style, Logo & Document Meta */}
          <div className="bg-surface border border-border rounded-2xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold">Template, Branding &amp; Currency</h3>
              <div className="flex items-center gap-1.5">
                {ACCENT_PRESETS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => updateField('accentHex', hex)}
                    aria-label={`Select color ${hex}`}
                    className={`w-6 h-6 rounded-full border-2 transition-transform ${
                      state.accentHex === hex ? 'border-text-primary scale-110' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
                <input
                  type="color"
                  value={state.accentHex}
                  onChange={(e) => updateField('accentHex', e.target.value)}
                  className="w-7 h-7 rounded cursor-pointer border border-border bg-transparent"
                  title="Custom accent color"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div>
                <label className="text-[11px] font-semibold text-text-muted block mb-1">Document Type</label>
                <select
                  value={state.docType}
                  onChange={(e) => updateField('docType', e.target.value as DocType)}
                  className="fi w-full text-xs"
                >
                  <option value="TAX INVOICE">Tax Invoice</option>
                  <option value="INVOICE">Invoice</option>
                  <option value="ESTIMATE">Estimate / Quote</option>
                  <option value="RECEIPT">Payment Receipt</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-text-muted block mb-1">Layout Style</label>
                <select
                  value={state.template}
                  onChange={(e) => updateField('template', e.target.value as TemplateStyle)}
                  className="fi w-full text-xs"
                >
                  <option value="modern">Modern Accent</option>
                  <option value="corporate">Corporate Header</option>
                  <option value="minimal">Minimal Clean</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-text-muted block mb-1">Currency</label>
                <select
                  value={state.currency}
                  onChange={(e) => updateField('currency', e.target.value as CurrencyCode)}
                  className="fi w-full text-xs"
                >
                  <option value="INR">INR (₹)</option>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GBP">GBP (£)</option>
                  <option value="AED">AED</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-text-muted block mb-1">Status Badge</label>
                <input
                  type="text"
                  value={state.statusTag}
                  onChange={(e) => updateField('statusTag', e.target.value)}
                  placeholder="PAID / UNPAID"
                  className="fi w-full text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2">
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/png,image/jpeg"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleLogoUpload(f);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  className="btn bs text-xs py-1.5 px-3 gap-1.5"
                >
                  <ImagePlus className="w-3.5 h-3.5" /> {logoDataUrl ? 'Change Logo' : 'Upload Logo'}
                </button>
                {logoDataUrl && (
                  <button
                    type="button"
                    onClick={() => setLogoDataUrl(null)}
                    className="text-xs text-red-500 hover:underline flex items-center gap-1"
                  >
                    <X className="w-3.5 h-3.5" /> Remove
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={state.showSkuCol}
                    onChange={(e) => updateField('showSkuCol', e.target.checked)}
                    className="accent-accent"
                  />
                  Show HSN/SKU
                </label>
                {state.currency === 'INR' && (
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={state.splitCgstSgst}
                      onChange={(e) => updateField('splitCgstSgst', e.target.checked)}
                      className="accent-accent"
                    />
                    Split CGST + SGST
                  </label>
                )}
              </div>
            </div>
          </div>

          {/* Invoice Metadata & Parties */}
          <div className="bg-surface border border-border rounded-2xl p-4 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div>
                <label className="text-[11px] font-semibold text-text-muted block mb-1">Invoice #</label>
                <input
                  type="text"
                  value={state.invoiceNumber}
                  onChange={(e) => updateField('invoiceNumber', e.target.value)}
                  className="fi w-full text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-text-muted block mb-1">PO / Reference</label>
                <input
                  type="text"
                  value={state.poNumber}
                  onChange={(e) => updateField('poNumber', e.target.value)}
                  className="fi w-full text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-text-muted block mb-1">Issue Date</label>
                <input
                  type="date"
                  value={state.issueDate}
                  onChange={(e) => updateField('issueDate', e.target.value)}
                  className="fi w-full text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-text-muted block mb-1">Due Date</label>
                <input
                  type="date"
                  value={state.dueDate}
                  onChange={(e) => updateField('dueDate', e.target.value)}
                  className="fi w-full text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
              <div className="space-y-2 p-3 rounded-xl bg-bg-secondary/40 border border-border">
                <p className="text-xs font-bold text-accent">From (Your Business)</p>
                <input
                  type="text"
                  value={state.fromName}
                  onChange={(e) => updateField('fromName', e.target.value)}
                  placeholder="Business / Freelancer Name"
                  className="fi w-full text-xs"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={state.fromTaxId}
                    onChange={(e) => updateField('fromTaxId', e.target.value)}
                    placeholder="GSTIN / Tax ID"
                    className="fi w-full text-xs"
                  />
                  <input
                    type="text"
                    value={state.fromPhone}
                    onChange={(e) => updateField('fromPhone', e.target.value)}
                    placeholder="Phone"
                    className="fi w-full text-xs"
                  />
                </div>
                <input
                  type="email"
                  value={state.fromEmail}
                  onChange={(e) => updateField('fromEmail', e.target.value)}
                  placeholder="Email"
                  className="fi w-full text-xs"
                />
                <textarea
                  rows={2}
                  value={state.fromAddress}
                  onChange={(e) => updateField('fromAddress', e.target.value)}
                  placeholder="Business Address"
                  className="fi w-full text-xs resize-none"
                />
              </div>

              <div className="space-y-2 p-3 rounded-xl bg-bg-secondary/40 border border-border">
                <p className="text-xs font-bold text-accent">Bill To (Client)</p>
                <input
                  type="text"
                  value={state.toCompany}
                  onChange={(e) => updateField('toCompany', e.target.value)}
                  placeholder="Client Company"
                  className="fi w-full text-xs"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={state.toName}
                    onChange={(e) => updateField('toName', e.target.value)}
                    placeholder="Contact Person"
                    className="fi w-full text-xs"
                  />
                  <input
                    type="text"
                    value={state.toTaxId}
                    onChange={(e) => updateField('toTaxId', e.target.value)}
                    placeholder="Client GSTIN / VAT"
                    className="fi w-full text-xs"
                  />
                </div>
                <input
                  type="email"
                  value={state.toEmail}
                  onChange={(e) => updateField('toEmail', e.target.value)}
                  placeholder="Client Email"
                  className="fi w-full text-xs"
                />
                <textarea
                  rows={2}
                  value={state.toAddress}
                  onChange={(e) => updateField('toAddress', e.target.value)}
                  placeholder="Client Billing Address"
                  className="fi w-full text-xs resize-none"
                />
              </div>
            </div>
          </div>

          {/* Line Items */}
          <div className="bg-surface border border-border rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">Line Items ({state.items.length})</h3>
              <button type="button" onClick={addItem} className="btn bp text-xs py-1.5 px-3 gap-1">
                <Plus className="w-3.5 h-3.5" /> Add Line Item
              </button>
            </div>

            <div className="space-y-2.5">
              {state.items.map((item, idx) => {
                const c = calcLine(item);
                return (
                  <div key={item.id} className="p-3 rounded-xl border border-border bg-bg-secondary/30 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-text-muted w-5">#{idx + 1}</span>
                      <input
                        type="text"
                        value={item.description}
                        onChange={(e) => updateItem(item.id, { description: e.target.value })}
                        placeholder="Item or service description"
                        className="fi flex-1 min-w-[180px] text-xs"
                      />
                      {state.showSkuCol && (
                        <input
                          type="text"
                          value={item.sku}
                          onChange={(e) => updateItem(item.id, { sku: e.target.value })}
                          placeholder="HSN / SKU"
                          className="fi w-24 text-xs"
                        />
                      )}
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveItem(idx, -1)}
                          disabled={idx === 0}
                          className="p-1.5 rounded hover:bg-bg-secondary disabled:opacity-30"
                          title="Move up"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveItem(idx, 1)}
                          disabled={idx === state.items.length - 1}
                          className="p-1.5 rounded hover:bg-bg-secondary disabled:opacity-30"
                          title="Move down"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => duplicateItem(item)}
                          className="p-1.5 rounded hover:bg-bg-secondary"
                          title="Duplicate item"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeItem(item.id)}
                          disabled={state.items.length <= 1}
                          className="p-1.5 rounded hover:bg-red-500/10 text-red-500 disabled:opacity-30"
                          title="Remove item"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-center">
                      <div>
                        <label className="text-[10px] text-text-muted block">Qty</label>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={item.qty}
                          onChange={(e) => updateItem(item.id, { qty: Number(e.target.value) || 0 })}
                          className="fi w-full text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-text-muted block">Rate</label>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={item.rate}
                          onChange={(e) => updateItem(item.id, { rate: Number(e.target.value) || 0 })}
                          className="fi w-full text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-text-muted block">Disc %</label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="any"
                          value={item.discountPct}
                          onChange={(e) => updateItem(item.id, { discountPct: Number(e.target.value) || 0 })}
                          className="fi w-full text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-text-muted block">Tax %</label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="any"
                          value={item.taxPct}
                          onChange={(e) => updateItem(item.id, { taxPct: Number(e.target.value) || 0 })}
                          className="fi w-full text-xs"
                        />
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] text-text-muted block">Line Total</span>
                        <span className="text-xs font-bold text-text-primary">{fmtUi(c.total)}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Adjustments & Payment Notes */}
          <div className="bg-surface border border-border rounded-2xl p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-text-muted block mb-1">Shipping / Extra Fee</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={state.shippingFee}
                  onChange={(e) => updateField('shippingFee', Number(e.target.value) || 0)}
                  className="fi w-full text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-text-muted block mb-1">Extra Discount</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={state.extraDiscount}
                  onChange={(e) => updateField('extraDiscount', Number(e.target.value) || 0)}
                  className="fi w-full text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-text-muted block mb-1">Advance / Amount Paid</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={state.amountPaid}
                  onChange={(e) => updateField('amountPaid', Number(e.target.value) || 0)}
                  className="fi w-full text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-text-muted block mb-1">Bank / UPI Payment Details</label>
                <textarea
                  rows={3}
                  value={state.bankDetails}
                  onChange={(e) => updateField('bankDetails', e.target.value)}
                  className="fi w-full text-xs resize-none"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-text-muted block mb-1">Terms &amp; Notes</label>
                <textarea
                  rows={3}
                  value={state.notes}
                  onChange={(e) => updateField('notes', e.target.value)}
                  className="fi w-full text-xs resize-none"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Live A4 Sheet Preview Column */}
        <div className="xl:col-span-5 xl:sticky xl:top-20 space-y-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-bold uppercase tracking-wider text-text-muted">Live A4 Document Preview</span>
            <span className="text-xs font-semibold text-accent">Balance Due: {fmtUi(totals.balanceDue)}</span>
          </div>

          <div className="bg-white text-slate-900 rounded-xl shadow-lg border border-slate-200 overflow-hidden text-[11px] leading-snug">
            {/* Header Bar */}
            {state.template === 'modern' && (
              <div className="h-2 w-full" style={{ backgroundColor: state.accentHex }} />
            )}

            <div
              className="p-5 flex items-start justify-between gap-3"
              style={
                state.template === 'corporate'
                  ? { backgroundColor: state.accentHex, color: '#ffffff' }
                  : undefined
              }
            >
              <div className="flex items-start gap-3">
                {logoDataUrl && (
                  <img src={logoDataUrl} alt="Company Logo" className="h-10 w-auto max-w-[90px] object-contain rounded" />
                )}
                <div>
                  <h4 className="text-sm font-extrabold">{state.fromName || 'Your Business'}</h4>
                  <p className={`text-[10px] ${state.template === 'corporate' ? 'text-white/85' : 'text-slate-500'}`}>
                    {[state.fromTaxId ? `GST/Tax: ${state.fromTaxId}` : '', state.fromPhone, state.fromEmail]
                      .filter(Boolean)
                      .join(' • ')}
                  </p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div
                  className="text-base font-black tracking-tight"
                  style={state.template === 'corporate' ? { color: '#fff' } : { color: state.accentHex }}
                >
                  {state.docType}
                </div>
                {state.statusTag && (
                  <span
                    className={`inline-block mt-0.5 px-2 py-0.5 rounded text-[9px] font-bold ${
                      state.template === 'corporate' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {state.statusTag.toUpperCase()}
                  </span>
                )}
              </div>
            </div>

            <div className="p-5 space-y-4">
              {/* Parties + Meta */}
              <div className="grid grid-cols-3 gap-3 text-[10px]">
                <div>
                  <div className="font-bold uppercase text-[9px] mb-1" style={{ color: state.accentHex }}>
                    From
                  </div>
                  <p className="whitespace-pre-line text-slate-600">{state.fromAddress}</p>
                </div>
                <div>
                  <div className="font-bold uppercase text-[9px] mb-1" style={{ color: state.accentHex }}>
                    Bill To
                  </div>
                  <p className="font-bold text-slate-900">{state.toCompany || state.toName}</p>
                  {state.toCompany && state.toName && <p className="text-slate-700">{state.toName}</p>}
                  {state.toTaxId && <p className="text-slate-500">Tax ID: {state.toTaxId}</p>}
                  <p className="whitespace-pre-line text-slate-600">{state.toAddress}</p>
                </div>
                <div className="space-y-0.5">
                  <div className="font-bold uppercase text-[9px] mb-1" style={{ color: state.accentHex }}>
                    Details
                  </div>
                  <div className="flex justify-between gap-1">
                    <span className="text-slate-500">Invoice #:</span>
                    <span className="font-bold">{state.invoiceNumber}</span>
                  </div>
                  {state.poNumber && (
                    <div className="flex justify-between gap-1">
                      <span className="text-slate-500">PO #:</span>
                      <span className="font-semibold">{state.poNumber}</span>
                    </div>
                  )}
                  <div className="flex justify-between gap-1">
                    <span className="text-slate-500">Issued:</span>
                    <span>{state.issueDate}</span>
                  </div>
                  <div className="flex justify-between gap-1">
                    <span className="text-slate-500">Due:</span>
                    <span className="font-semibold">{state.dueDate}</span>
                  </div>
                </div>
              </div>

              {/* Line Items Table */}
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <table className="w-full text-[10px] border-collapse">
                  <thead>
                    <tr
                      style={
                        state.template === 'minimal'
                          ? { backgroundColor: '#f1f5f9', color: '#0f172a' }
                          : { backgroundColor: state.accentHex, color: '#ffffff' }
                      }
                    >
                      <th className="text-left py-1.5 px-2 font-bold">Item</th>
                      <th className="text-right py-1.5 px-1.5 font-bold">Qty</th>
                      <th className="text-right py-1.5 px-1.5 font-bold">Rate</th>
                      <th className="text-right py-1.5 px-1.5 font-bold">Tax</th>
                      <th className="text-right py-1.5 px-2 font-bold">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {state.items.map((it, idx) => {
                      const c = calcLine(it);
                      return (
                        <tr key={it.id} className={idx % 2 === 1 ? 'bg-slate-50' : 'bg-white'}>
                          <td className="py-1.5 px-2 border-t border-slate-100">
                            <div className="font-semibold text-slate-900">{it.description}</div>
                            {state.showSkuCol && it.sku && (
                              <div className="text-[9px] text-slate-400">HSN/SKU: {it.sku}</div>
                            )}
                          </td>
                          <td className="py-1.5 px-1.5 text-right border-t border-slate-100">{it.qty}</td>
                          <td className="py-1.5 px-1.5 text-right border-t border-slate-100">{fmtUi(it.rate)}</td>
                          <td className="py-1.5 px-1.5 text-right border-t border-slate-100">{it.taxPct}%</td>
                          <td className="py-1.5 px-2 text-right font-semibold border-t border-slate-100">
                            {fmtUi(c.total)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Totals & Notes */}
              <div className="grid grid-cols-12 gap-3 pt-1">
                <div className="col-span-6 space-y-2 text-[9.5px] text-slate-600">
                  {state.bankDetails && (
                    <div>
                      <div className="font-bold uppercase text-[8.5px]" style={{ color: state.accentHex }}>
                        Payment Details
                      </div>
                      <p className="whitespace-pre-line">{state.bankDetails}</p>
                    </div>
                  )}
                  {state.notes && (
                    <div>
                      <div className="font-bold uppercase text-[8.5px]" style={{ color: state.accentHex }}>
                        Notes
                      </div>
                      <p className="whitespace-pre-line">{state.notes}</p>
                    </div>
                  )}
                </div>

                <div className="col-span-6 space-y-1 text-[10px]">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Taxable Subtotal</span>
                    <span className="font-semibold">{fmtUi(totals.taxableTotal)}</span>
                  </div>
                  {state.splitCgstSgst && state.currency === 'INR' && totals.taxTotal > 0 ? (
                    <>
                      <div className="flex justify-between">
                        <span className="text-slate-500">CGST (50%)</span>
                        <span className="font-semibold">{fmtUi(totals.taxTotal / 2)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">SGST (50%)</span>
                        <span className="font-semibold">{fmtUi(totals.taxTotal / 2)}</span>
                      </div>
                    </>
                  ) : (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Tax</span>
                      <span className="font-semibold">{fmtUi(totals.taxTotal)}</span>
                    </div>
                  )}
                  {state.shippingFee > 0 && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Shipping</span>
                      <span className="font-semibold">{fmtUi(state.shippingFee)}</span>
                    </div>
                  )}
                  {state.extraDiscount > 0 && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Extra Discount</span>
                      <span className="font-semibold">- {fmtUi(state.extraDiscount)}</span>
                    </div>
                  )}
                  <div
                    className="flex justify-between items-center px-2.5 py-1.5 rounded text-white font-bold text-[11px] mt-1"
                    style={{ backgroundColor: state.accentHex }}
                  >
                    <span>Grand Total</span>
                    <span>{fmtUi(totals.grandTotal)}</span>
                  </div>
                  {state.amountPaid > 0 && (
                    <>
                      <div className="flex justify-between pt-0.5">
                        <span className="text-slate-500">Paid</span>
                        <span>- {fmtUi(state.amountPaid)}</span>
                      </div>
                      <div className="flex justify-between font-bold" style={{ color: state.accentHex }}>
                        <span>Balance Due</span>
                        <span>{fmtUi(totals.balanceDue)}</span>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
