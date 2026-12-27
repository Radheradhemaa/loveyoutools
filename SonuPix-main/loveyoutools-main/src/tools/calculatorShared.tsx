import React from 'react';
import { Download } from 'lucide-react';

export type CurrencyCode = 'INR' | 'USD';

export function formatMoney(val: number, currency: CurrencyCode = 'INR', decimals = 0): string {
  const safe = Number.isFinite(val) ? val : 0;
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safe);
}

export function formatCompactMoney(val: number, currency: CurrencyCode = 'INR'): string {
  const safe = Number.isFinite(val) ? val : 0;
  const sym = currency === 'INR' ? '₹' : '$';
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '-' : '';
  if (currency === 'INR') {
    if (abs >= 1e7) return `${sign}${sym}${(abs / 1e7).toFixed(2)} Cr`;
    if (abs >= 1e5) return `${sign}${sym}${(abs / 1e5).toFixed(2)} L`;
    if (abs >= 1e3) return `${sign}${sym}${(abs / 1e3).toFixed(1)}K`;
  } else {
    if (abs >= 1e6) return `${sign}${sym}${(abs / 1e6).toFixed(2)}M`;
    if (abs >= 1e3) return `${sign}${sym}${(abs / 1e3).toFixed(1)}K`;
  }
  return formatMoney(safe, currency, 0);
}

export function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const escape = (cell: string | number) => {
    const s = String(cell ?? '');
    return s.includes(',') || s.includes('"') || s.includes('\n')
      ? `"${s.replace(/"/g, '""')}"`
      : s;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function CurrencyToggle({
  currency,
  onChange,
}: {
  currency: CurrencyCode;
  onChange: (c: CurrencyCode) => void;
}) {
  return (
    <div className="inline-flex items-center bg-bg-secondary border border-border rounded-xl p-0.5 text-xs font-bold">
      <button
        type="button"
        onClick={() => onChange('INR')}
        className={`px-2.5 py-1 rounded-lg transition-colors ${
          currency === 'INR' ? 'bg-accent text-white shadow-xs' : 'text-text-secondary hover:text-text-primary'
        }`}
      >
        ₹ INR
      </button>
      <button
        type="button"
        onClick={() => onChange('USD')}
        className={`px-2.5 py-1 rounded-lg transition-colors ${
          currency === 'USD' ? 'bg-accent text-white shadow-xs' : 'text-text-secondary hover:text-text-primary'
        }`}
      >
        $ USD
      </button>
    </div>
  );
}

export function SliderField({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  prefix = '',
  suffix = '',
  hint,
}: {
  label: string;
  value: number;
  onChange: (val: number) => void;
  min: number;
  max: number;
  step?: number;
  prefix?: string;
  suffix?: string;
  hint?: string;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-semibold text-text-secondary">{label}</label>
        <div className="flex items-center bg-bg-secondary/70 border border-border rounded-lg px-2 py-1 focus-within:border-accent">
          {prefix && <span className="text-xs font-bold text-text-muted mr-1">{prefix}</span>}
          <input
            type="number"
            min={min}
            max={max * 10}
            step={step}
            value={Number.isFinite(value) ? value : 0}
            onChange={(e) => {
              const parsed = parseFloat(e.target.value);
              onChange(Number.isNaN(parsed) ? 0 : Math.max(0, parsed));
            }}
            className="w-24 bg-transparent text-right text-xs font-bold text-text-primary outline-none"
          />
          {suffix && <span className="text-xs font-semibold text-text-muted ml-1">{suffix}</span>}
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={Math.min(max, Math.max(min, value))}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full accent-accent cursor-pointer"
      />
      {hint && <p className="text-[11px] text-text-muted">{hint}</p>}
    </div>
  );
}

export function DonutBreakdown({
  primaryValue,
  secondaryValue,
  primaryLabel,
  secondaryLabel,
  primaryColor = '#e8501a',
  secondaryColor = '#10b981',
  centerTop,
  centerBottom,
}: {
  primaryValue: number;
  secondaryValue: number;
  primaryLabel: string;
  secondaryLabel: string;
  primaryColor?: string;
  secondaryColor?: string;
  centerTop: string;
  centerBottom: string;
}) {
  const total = Math.max(0.0001, primaryValue + secondaryValue);
  const pct1 = Math.max(0, Math.min(100, (primaryValue / total) * 100));
  const pct2 = 100 - pct1;
  const r = 42;
  const c = 2 * Math.PI * r;
  const len1 = (pct1 / 100) * c;
  const len2 = (pct2 / 100) * c;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-4 bg-bg-secondary/40 border border-border rounded-xl p-3.5">
      <div className="relative w-28 h-28 shrink-0">
        <svg viewBox="0 0 110 110" className="w-full h-full -rotate-90">
          <circle cx="55" cy="55" r={r} fill="none" stroke="currentColor" className="text-border" strokeWidth="14" />
          <circle
            cx="55"
            cy="55"
            r={r}
            fill="none"
            stroke={primaryColor}
            strokeWidth="14"
            strokeDasharray={`${len1} ${c}`}
            strokeDashoffset={0}
          />
          <circle
            cx="55"
            cy="55"
            r={r}
            fill="none"
            stroke={secondaryColor}
            strokeWidth="14"
            strokeDasharray={`${len2} ${c}`}
            strokeDashoffset={-len1}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
          <span className="text-[10px] text-text-muted font-medium leading-tight">{centerTop}</span>
          <span className="text-xs font-extrabold text-text-primary leading-tight">{centerBottom}</span>
        </div>
      </div>

      <div className="flex-1 w-full space-y-2 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 font-semibold text-text-secondary">
            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: primaryColor }} />
            {primaryLabel}
          </span>
          <span className="font-bold text-text-primary">{pct1.toFixed(1)}%</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 font-semibold text-text-secondary">
            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: secondaryColor }} />
            {secondaryLabel}
          </span>
          <span className="font-bold text-text-primary">{pct2.toFixed(1)}%</span>
        </div>
      </div>
    </div>
  );
}

export function CsvActionButton({ onClick, label = 'Export CSV' }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" onClick={onClick} className="btn bs px-3 py-1.5 text-xs gap-1.5">
      <Download className="w-3.5 h-3.5" /> {label}
    </button>
  );
}
