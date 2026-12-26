import { useRef, useState } from 'react';
import {
  Download,
  Printer,
  Upload,
  Plus,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Info,
} from 'lucide-react';
import StudioShell from './studio-shared/StudioShell';
import { useUndoRedo } from './studio-shared/useUndoRedo';
import {
  elementToCanvas,
  exportCanvasesToPdf,
  exportElementToImage,
  printCanvasImages,
  readImageFileAsDataUrl,
  sanitizeFilename,
} from './studio-shared/exportEngine';

type CalendarMode = 'monthly' | 'yearly' | 'photo' | 'business' | 'desk' | 'wall' | 'academic';
type ThemeId = 'royal' | 'emerald' | 'saffron' | 'minimal' | 'rose' | 'slate';

interface CalendarEvent {
  id: string;
  month: number; // 0-11
  day: number; // 1-31
  title: string;
  category: 'holiday' | 'birthday' | 'anniversary' | 'event' | 'note';
}

interface CalendarProject {
  mode: CalendarMode;
  year: number;
  month: number; // 0-11
  orientation: 'landscape' | 'portrait';
  weekStart: 'sun' | 'mon';
  theme: ThemeId;
  fontFamily: string;
  titleText: string;
  subtitleText: string;
  monthLabels: string[];
  photoUrl: string;
  logoUrl: string;
  includeNational: boolean;
  includeMaharashtra: boolean;
  includeRegional: boolean;
  highlightWeekends: boolean;
  notesFooter: string;
  events: CalendarEvent[];
}

const DEFAULT_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const THEMES: Record<ThemeId, { label: string; headerBg: string; accent: string; weekendBg: string; badge: string }> = {
  royal: { label: 'Royal Blue', headerBg: 'linear-gradient(135deg,#1e3a8a,#2563eb)', accent: '#1d4ed8', weekendBg: '#eff6ff', badge: '#dbeafe' },
  emerald: { label: 'Emerald', headerBg: 'linear-gradient(135deg,#065f46,#10b981)', accent: '#047857', weekendBg: '#ecfdf5', badge: '#d1fae5' },
  saffron: { label: 'Saffron Gold', headerBg: 'linear-gradient(135deg,#c2410c,#f59e0b)', accent: '#c2410c', weekendBg: '#fff7ed', badge: '#ffedd5' },
  minimal: { label: 'Minimal Dark', headerBg: 'linear-gradient(135deg,#0f172a,#334155)', accent: '#0f172a', weekendBg: '#f1f5f9', badge: '#e2e8f0' },
  rose: { label: 'Rose Classic', headerBg: 'linear-gradient(135deg,#9f1239,#e11d48)', accent: '#be123c', weekendBg: '#fff1f2', badge: '#ffe4e6' },
  slate: { label: 'Teal Studio', headerBg: 'linear-gradient(135deg,#134e4a,#0d9488)', accent: '#0f766e', weekendBg: '#f0fdfa', badge: '#ccfbf1' },
};

const NATIONAL_REF: CalendarEvent[] = [
  { id: 'nat-1', month: 0, day: 26, title: 'Republic Day', category: 'holiday' },
  { id: 'nat-2', month: 7, day: 15, title: 'Independence Day', category: 'holiday' },
  { id: 'nat-3', month: 9, day: 2, title: 'Gandhi Jayanti', category: 'holiday' },
  { id: 'nat-4', month: 11, day: 25, title: 'Christmas Day', category: 'holiday' },
];

const MAHARASHTRA_REF: CalendarEvent[] = [
  { id: 'mh-1', month: 1, day: 19, title: 'Shivaji Maharaj Jayanti (Editable)', category: 'holiday' },
  { id: 'mh-2', month: 3, day: 14, title: 'Dr. Ambedkar Jayanti', category: 'holiday' },
  { id: 'mh-3', month: 4, day: 1, title: 'Maharashtra Day / Labour Day', category: 'holiday' },
];

const REGIONAL_REF: CalendarEvent[] = [
  { id: 'reg-1', month: 0, day: 14, title: 'Makar Sankranti / Pongal (Approx.)', category: 'holiday' },
  { id: 'reg-2', month: 2, day: 4, title: 'Holi (Editable Festival Ref.)', category: 'holiday' },
  { id: 'reg-3', month: 8, day: 14, title: 'Ganesh Chaturthi (Editable Ref.)', category: 'holiday' },
  { id: 'reg-4', month: 9, day: 20, title: 'Dussehra (Editable Ref.)', category: 'holiday' },
  { id: 'reg-5', month: 10, day: 8, title: 'Diwali (Editable Ref.)', category: 'holiday' },
];

const STORAGE_KEY = 'lyt_calendar_maker_v1';

const INITIAL_CALENDAR: CalendarProject = {
  mode: 'monthly',
  year: 2026,
  month: 0,
  orientation: 'landscape',
  weekStart: 'sun',
  theme: 'royal',
  fontFamily: '"Inter", system-ui, sans-serif',
  titleText: 'My Custom Calendar',
  subtitleText: 'Plan every important day cleanly',
  monthLabels: DEFAULT_MONTHS,
  photoUrl: '',
  logoUrl: '',
  includeNational: true,
  includeMaharashtra: true,
  includeRegional: false,
  highlightWeekends: true,
  notesFooter: 'Birthdays • Goals • Family Events',
  events: [
    { id: 'ev-sample-1', month: 0, day: 12, title: 'Team Planning', category: 'event' },
    { id: 'ev-sample-2', month: 0, day: 20, title: 'Mom Birthday', category: 'birthday' },
  ],
};

function getMonthGrid(year: number, month: number, weekStart: 'sun' | 'mon') {
  const firstDay = new Date(year, month, 1).getDay(); // 0=Sun..6=Sat
  const offset = weekStart === 'sun' ? firstDay : (firstDay + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = [];
  for (let i = 0; i < offset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

const CAT_BADGE: Record<CalendarEvent['category'], string> = {
  holiday: 'bg-rose-100 text-rose-800 border-rose-200',
  birthday: 'bg-amber-100 text-amber-800 border-amber-200',
  anniversary: 'bg-pink-100 text-pink-800 border-pink-200',
  event: 'bg-blue-100 text-blue-800 border-blue-200',
  note: 'bg-emerald-100 text-emerald-800 border-emerald-200',
};

export default function CalendarMaker() {
  const {
    state: cal,
    set: setCal,
    undo,
    redo,
    reset,
    saveLocal,
    savedNotice,
    canUndo,
    canRedo,
  } = useUndoRedo<CalendarProject>(INITIAL_CALENDAR, { storageKey: STORAGE_KEY });

  const [zoom, setZoom] = useState(0.9);
  const [leftTab, setLeftTab] = useState<'setup' | 'events' | 'months'>('setup');
  const [selectedDay, setSelectedDay] = useState<number>(1);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<CalendarEvent['category']>('event');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const previewRef = useRef<HTMLDivElement>(null);
  const batchMonthRef = useRef<HTMLDivElement>(null);
  const [batchMonth, setBatchMonth] = useState<number | null>(null);

  const theme = THEMES[cal.theme];
  const dayNames = cal.weekStart === 'sun'
    ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
    : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  const allEvents = [
    ...(cal.includeNational ? NATIONAL_REF : []),
    ...(cal.includeMaharashtra ? MAHARASHTRA_REF : []),
    ...(cal.includeRegional ? REGIONAL_REF : []),
    ...cal.events,
  ];

  const eventsFor = (m: number, d: number) => allEvents.filter((e) => e.month === m && e.day === d);
  const monthEvents = allEvents.filter((e) => e.month === cal.month).sort((a, b) => a.day - b.day);

  const update = <K extends keyof CalendarProject>(k: K, v: CalendarProject[K]) => {
    setCal((prev) => ({ ...prev, [k]: v }));
  };

  const flash = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 3200);
  };

  const handleUpload = async (file: File | undefined, key: 'photoUrl' | 'logoUrl') => {
    if (!file) return;
    try {
      const url = await readImageFileAsDataUrl(file, 1100);
      update(key, url);
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Upload failed.');
    }
  };

  const addEvent = () => {
    if (!newTitle.trim()) return;
    const ev: CalendarEvent = {
      id: `ev-${Date.now()}`,
      month: cal.month,
      day: Math.max(1, Math.min(31, selectedDay)),
      title: newTitle.trim(),
      category: newCategory,
    };
    setCal((prev) => ({ ...prev, events: [...prev.events, ev] }));
    setNewTitle('');
    flash(`Added "${ev.title}" on ${cal.monthLabels[cal.month]} ${ev.day}.`);
  };

  const deleteEvent = (id: string) => {
    setCal((prev) => ({ ...prev, events: prev.events.filter((e) => e.id !== id) }));
  };

  const fileBase = sanitizeFilename(`${cal.titleText}-${cal.year}`, 'calendar');
  const pageW = cal.orientation === 'landscape' ? 297 : 210;
  const pageH = cal.orientation === 'landscape' ? 210 : 297;
  const canvasW = cal.orientation === 'landscape' ? 840 : 620;
  const canvasH = cal.orientation === 'landscape' ? 594 : 876;

  const handleExportSingle = async (format: 'png' | 'jpg' | 'pdf' | 'print') => {
    if (!previewRef.current) return;
    setBusy(format.toUpperCase());
    try {
      if (format === 'png' || format === 'jpg') {
        await exportElementToImage(previewRef.current, `${fileBase}-${cal.month + 1}.${format}`, format, 2.5, false);
      } else if (format === 'pdf') {
        const canvas = await elementToCanvas(previewRef.current, 2.4, '#ffffff');
        await exportCanvasesToPdf([canvas], `${fileBase}-${cal.month + 1}.pdf`, pageW, pageH);
      } else {
        const canvas = await elementToCanvas(previewRef.current, 2.2, '#ffffff');
        printCanvasImages([canvas.toDataURL('image/jpeg', 0.94)], `${cal.titleText} ${cal.year}`, `A4 ${cal.orientation}`);
      }
      flash(`Calendar exported (${format.toUpperCase()}).`);
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleExportFullYearPdf = async () => {
    setBusy('12-PAGE PDF');
    try {
      const canvases: HTMLCanvasElement[] = [];
      for (let m = 0; m < 12; m++) {
        setBatchMonth(m);
        await new Promise((r) => window.setTimeout(r, 90));
        if (batchMonthRef.current) {
          const c = await elementToCanvas(batchMonthRef.current, 2, '#ffffff');
          canvases.push(c);
        }
      }
      setBatchMonth(null);
      if (canvases.length > 0) {
        await exportCanvasesToPdf(canvases, `${fileBase}-full-year.pdf`, pageW, pageH);
        flash('Downloaded 12-month printable A4 PDF.');
      }
    } catch (err) {
      setBatchMonth(null);
      flash(err instanceof Error ? err.message : 'Full year PDF failed.');
    } finally {
      setBusy(null);
    }
  };

  const renderMonthSheet = (m: number, refObj?: React.RefObject<HTMLDivElement | null>, interactive = false) => {
    const cells = getMonthGrid(cal.year, m, cal.weekStart);
    const list = allEvents.filter((e) => e.month === m).sort((a, b) => a.day - b.day);
    const showPhoto = Boolean(cal.photoUrl) && (cal.mode === 'photo' || cal.mode === 'wall' || cal.mode === 'desk' || cal.mode === 'monthly');

    return (
      <div
        ref={refObj}
        style={{
          width: `${canvasW}px`,
          minHeight: `${canvasH}px`,
          fontFamily: cal.fontFamily,
          background: '#ffffff',
          color: '#0f172a',
          border: '1px solid #cbd5e1',
          borderRadius: '10px',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 12px 30px -12px rgba(15,23,42,0.18)',
        }}
      >
        {/* Header */}
        <div
          style={{
            background: theme.headerBg,
            color: '#ffffff',
            padding: showPhoto ? '14px 20px' : '18px 24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div className="flex items-center gap-3">
            {cal.logoUrl && (
              <img src={cal.logoUrl} alt="Logo" className="w-11 h-11 rounded-lg bg-white p-1 object-contain" />
            )}
            <div>
              <div className="text-[11px] font-bold uppercase tracking-widest opacity-85">
                {cal.titleText || 'Custom Calendar'} {cal.mode === 'academic' ? `• Academic ${cal.year}–${cal.year + 1}` : ''}
              </div>
              <div className="text-3xl font-black leading-tight tracking-tight">
                {cal.monthLabels[m]} <span className="font-semibold opacity-90">{cal.year}</span>
              </div>
            </div>
          </div>
          {cal.subtitleText && (
            <div className="text-right text-xs font-medium opacity-90 max-w-[220px]">{cal.subtitleText}</div>
          )}
        </div>

        {/* Optional Photo Banner */}
        {showPhoto && (
          <div style={{ height: cal.orientation === 'portrait' ? '220px' : '145px', overflow: 'hidden' }}>
            <img src={cal.photoUrl} alt="Calendar banner" className="w-full h-full object-cover" />
          </div>
        )}

        {/* Day Headings */}
        <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50">
          {dayNames.map((dn, idx) => {
            const isWknd = cal.weekStart === 'sun' ? idx === 0 || idx === 6 : idx >= 5;
            return (
              <div
                key={dn}
                className="py-2 text-center text-xs font-extrabold uppercase tracking-wider"
                style={{ color: isWknd ? '#be123c' : theme.accent }}
              >
                {dn}
              </div>
            );
          })}
        </div>

        {/* Date Grid */}
        <div className="grid grid-cols-7 flex-1">
          {cells.map((day, i) => {
            const col = i % 7;
            const isWknd = cal.weekStart === 'sun' ? col === 0 || col === 6 : col >= 5;
            const evs = day ? eventsFor(m, day) : [];
            const isSel = interactive && day === selectedDay && m === cal.month;
            return (
              <button
                key={i}
                type="button"
                disabled={!day || !interactive}
                onClick={() => day && interactive && setSelectedDay(day)}
                className="border-r border-b border-slate-200 p-1.5 text-left flex flex-col justify-start min-h-[62px] align-top"
                style={{
                  background: !day
                    ? '#f8fafc'
                    : isSel
                      ? theme.badge
                      : cal.highlightWeekends && isWknd
                        ? theme.weekendBg
                        : '#ffffff',
                  cursor: day && interactive ? 'pointer' : 'default',
                }}
              >
                {day && (
                  <>
                    <div
                      className="text-sm font-extrabold leading-none mb-1"
                      style={{ color: isWknd ? '#be123c' : '#0f172a' }}
                    >
                      {day}
                    </div>
                    <div className="space-y-0.5 w-full overflow-hidden">
                      {evs.slice(0, 2).map((ev) => (
                        <div
                          key={ev.id}
                          className={`text-[8.5px] leading-tight px-1 py-0.5 rounded border truncate font-semibold ${CAT_BADGE[ev.category]}`}
                          title={ev.title}
                        >
                          {ev.title}
                        </div>
                      ))}
                      {evs.length > 2 && (
                        <div className="text-[8px] font-bold text-slate-500">+{evs.length - 2} more</div>
                      )}
                    </div>
                  </>
                )}
              </button>
            );
          })}
        </div>

        {/* Footer Notes & Month Events Summary */}
        <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[10px]">
          <div className="flex flex-wrap gap-2">
            {list.slice(0, 4).map((ev) => (
              <span key={ev.id} className="font-semibold text-slate-700">
                <strong style={{ color: theme.accent }}>{ev.day}:</strong> {ev.title}
              </span>
            ))}
          </div>
          <div className="text-slate-500 font-medium">{cal.notesFooter}</div>
        </div>
      </div>
    );
  };

  const renderYearlySheet = () => (
    <div
      ref={previewRef}
      style={{
        width: `${canvasW}px`,
        fontFamily: cal.fontFamily,
        background: '#ffffff',
        color: '#0f172a',
        border: '1px solid #cbd5e1',
        borderRadius: '10px',
        overflow: 'hidden',
        padding: '18px',
      }}
    >
      <div
        className="rounded-lg px-5 py-3 mb-3 flex items-center justify-between text-white"
        style={{ background: theme.headerBg }}
      >
        <div className="flex items-center gap-3">
          {cal.logoUrl && <img src={cal.logoUrl} alt="Logo" className="w-9 h-9 rounded bg-white p-0.5 object-contain" />}
          <div>
            <div className="text-xl font-black leading-none">{cal.year} Full Year Calendar</div>
            <div className="text-[11px] opacity-90">{cal.titleText}</div>
          </div>
        </div>
        <div className="text-[11px] opacity-90">{cal.subtitleText}</div>
      </div>
      <div className={`grid gap-3 ${cal.orientation === 'landscape' ? 'grid-cols-4' : 'grid-cols-3'}`}>
        {Array.from({ length: 12 }, (_, m) => {
          const cells = getMonthGrid(cal.year, m, cal.weekStart);
          return (
            <div key={m} className="border border-slate-200 rounded-md p-2">
              <div className="text-xs font-extrabold mb-1" style={{ color: theme.accent }}>
                {cal.monthLabels[m]}
              </div>
              <div className="grid grid-cols-7 gap-0.5 text-[8px] font-bold text-slate-500 mb-0.5 text-center">
                {dayNames.map((d) => (
                  <div key={d}>{d[0]}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-0.5 text-[8.5px] text-center">
                {cells.map((d, i) => {
                  const hasEv = d ? eventsFor(m, d).length > 0 : false;
                  const col = i % 7;
                  const isWknd = cal.weekStart === 'sun' ? col === 0 || col === 6 : col >= 5;
                  return (
                    <div
                      key={i}
                      className="rounded-xs py-0.5 tabular-nums font-semibold"
                      style={{
                        background: hasEv ? theme.badge : 'transparent',
                        color: hasEv ? theme.accent : isWknd ? '#be123c' : '#334155',
                      }}
                    >
                      {d || ''}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-2.5 text-[9.5px] text-slate-500 flex items-center justify-between">
        <span>{cal.notesFooter}</span>
        <span>Highlighted dates indicate editable holidays/events</span>
      </div>
    </div>
  );

  const leftPanel = (
    <div className="space-y-3 text-xs">
      <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-bg-secondary border border-border">
        {(['setup', 'events', 'months'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setLeftTab(t)}
            className={`py-1.5 rounded-md text-[11px] font-bold capitalize cursor-pointer ${
              leftTab === t ? 'bg-surface text-accent shadow-xs' : 'text-text-secondary'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {leftTab === 'setup' && (
        <div className="space-y-2.5">
          <div>
            <label className="block text-[11px] font-bold text-text-secondary mb-1">Calendar Style</label>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['monthly', 'Monthly'],
                  ['yearly', 'Full Year'],
                  ['photo', 'Photo'],
                  ['business', 'Business'],
                  ['desk', 'Desk'],
                  ['wall', 'Wall'],
                  ['academic', 'Academic'],
                ] as [CalendarMode, string][]
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => update('mode', m)}
                  className={`py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                    cal.mode === m ? 'border-accent bg-accent/10 text-accent' : 'border-border'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] font-semibold text-text-secondary">Year</label>
              <input
                type="number"
                min={2020}
                max={2040}
                value={cal.year}
                onChange={(e) => update('year', Number(e.target.value) || 2026)}
                className="w-full px-2 py-1.5 rounded-lg border border-border bg-surface text-xs"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-text-secondary">Month</label>
              <select
                value={cal.month}
                onChange={(e) => update('month', Number(e.target.value))}
                className="w-full px-2 py-1.5 rounded-lg border border-border bg-surface text-xs"
              >
                {cal.monthLabels.map((lbl, idx) => (
                  <option key={idx} value={idx}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-text-secondary mb-0.5">Title</label>
            <input
              type="text"
              value={cal.titleText}
              onChange={(e) => update('titleText', e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-text-secondary mb-0.5">Subtitle</label>
            <input
              type="text"
              value={cal.subtitleText}
              onChange={(e) => update('subtitleText', e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex flex-col items-center justify-center gap-1 p-2 rounded-lg border border-dashed border-border hover:border-accent cursor-pointer text-[11px] font-semibold">
              <Upload className="w-3.5 h-3.5" />
              <span>{cal.photoUrl ? 'Change Photo' : 'Header Photo'}</span>
              <input type="file" accept="image/*" className="hidden" onChange={(e) => handleUpload(e.target.files?.[0], 'photoUrl')} />
            </label>
            <label className="flex flex-col items-center justify-center gap-1 p-2 rounded-lg border border-dashed border-border hover:border-accent cursor-pointer text-[11px] font-semibold">
              <Upload className="w-3.5 h-3.5" />
              <span>{cal.logoUrl ? 'Change Logo' : 'Brand Logo'}</span>
              <input type="file" accept="image/*" className="hidden" onChange={(e) => handleUpload(e.target.files?.[0], 'logoUrl')} />
            </label>
          </div>
        </div>
      )}

      {leftTab === 'events' && (
        <div className="space-y-2.5">
          <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[10.5px] text-amber-800 dark:text-amber-300 flex gap-1.5">
            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>Holiday toggles are <strong>editable reference dates</strong> only — verify official government notifications for your region.</span>
          </div>
          <div className="space-y-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={cal.includeNational} onChange={(e) => update('includeNational', e.target.checked)} />
              <span>Indian National Holidays (Editable Ref.)</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={cal.includeMaharashtra} onChange={(e) => update('includeMaharashtra', e.target.checked)} />
              <span>Maharashtra Holidays (Editable Ref.)</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={cal.includeRegional} onChange={(e) => update('includeRegional', e.target.checked)} />
              <span>Regional Festivals (Approx. Ref.)</span>
            </label>
          </div>

          <div className="border-t border-border pt-2 space-y-1.5">
            <div className="text-[11px] font-bold text-text-secondary">
              Add Event ({cal.monthLabels[cal.month]} {selectedDay})
            </div>
            <div className="flex gap-1.5">
              <input
                type="number"
                min={1}
                max={31}
                value={selectedDay}
                onChange={(e) => setSelectedDay(Number(e.target.value) || 1)}
                className="w-14 px-2 py-1 rounded border border-border bg-surface text-xs"
              />
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as CalendarEvent['category'])}
                className="flex-1 px-2 py-1 rounded border border-border bg-surface text-xs"
              >
                <option value="event">Event</option>
                <option value="birthday">Birthday</option>
                <option value="anniversary">Anniversary</option>
                <option value="holiday">Holiday</option>
                <option value="note">Note</option>
              </select>
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                placeholder="Event title..."
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addEvent()}
                className="flex-1 px-2 py-1.5 rounded border border-border bg-surface text-xs"
              />
              <button
                type="button"
                onClick={addEvent}
                className="px-2.5 py-1.5 rounded bg-accent text-white font-bold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="space-y-1 max-h-48 overflow-y-auto">
            {monthEvents.map((ev) => {
              const isCustom = cal.events.some((c) => c.id === ev.id);
              return (
                <div key={ev.id} className="flex items-center justify-between gap-1.5 px-2 py-1 rounded border border-border bg-bg-secondary/30">
                  <span className="truncate text-[11px]">
                    <strong>{ev.day}:</strong> {ev.title}
                  </span>
                  {isCustom && (
                    <button type="button" onClick={() => deleteEvent(ev.id)} className="text-red-600 cursor-pointer shrink-0">
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {leftTab === 'months' && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-bold text-text-secondary">Custom Month Names</div>
          {cal.monthLabels.map((lbl, idx) => (
            <input
              key={idx}
              type="text"
              value={lbl}
              onChange={(e) => {
                const next = [...cal.monthLabels];
                next[idx] = e.target.value;
                update('monthLabels', next);
              }}
              className="w-full px-2 py-1 rounded border border-border bg-surface text-xs"
            />
          ))}
        </div>
      )}
    </div>
  );

  const rightPanel = (
    <div className="space-y-3 text-xs">
      <div className="space-y-1.5">
        <label className="block text-[11px] font-bold text-text-secondary">Color Theme</label>
        <div className="grid grid-cols-2 gap-1.5">
          {(Object.keys(THEMES) as ThemeId[]).map((tid) => (
            <button
              key={tid}
              type="button"
              onClick={() => update('theme', tid)}
              className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                cal.theme === tid ? 'border-accent bg-accent/10 text-accent' : 'border-border'
              }`}
            >
              <span className="w-3.5 h-3.5 rounded-full shrink-0" style={{ background: THEMES[tid].headerBg }} />
              <span className="truncate">{THEMES[tid].label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2 border-t border-border pt-2.5">
        <label className="block text-[11px] font-bold text-text-secondary">Layout Options</label>
        <div className="grid grid-cols-2 gap-1.5">
          {(['landscape', 'portrait'] as const).map((o) => (
            <button
              key={o}
              type="button"
              onClick={() => update('orientation', o)}
              className={`py-1.5 rounded-lg border text-[11px] font-semibold capitalize cursor-pointer ${
                cal.orientation === o ? 'border-accent bg-accent/10 text-accent' : 'border-border'
              }`}
            >
              A4 {o}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {(['sun', 'mon'] as const).map((ws) => (
            <button
              key={ws}
              type="button"
              onClick={() => update('weekStart', ws)}
              className={`py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                cal.weekStart === ws ? 'border-accent bg-accent/10 text-accent' : 'border-border'
              }`}
            >
              Start: {ws === 'sun' ? 'Sunday' : 'Monday'}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={cal.highlightWeekends} onChange={(e) => update('highlightWeekends', e.target.checked)} />
          <span>Highlight weekends</span>
        </label>
        <div>
          <label className="block text-[10px] font-semibold text-text-secondary mb-0.5">Footer Note</label>
          <input
            type="text"
            value={cal.notesFooter}
            onChange={(e) => update('notesFooter', e.target.value)}
            className="w-full px-2 py-1 rounded border border-border bg-surface text-xs"
          />
        </div>
      </div>

      <div className="space-y-1.5 border-t border-border pt-2.5">
        <label className="block text-[11px] font-bold text-text-secondary">Download & Print</label>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() => handleExportSingle('png')}
            className="inline-flex items-center justify-center gap-1 py-2 rounded-lg bg-accent text-white font-bold text-[11px] cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" /> PNG
          </button>
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() => handleExportSingle('jpg')}
            className="inline-flex items-center justify-center gap-1 py-2 rounded-lg bg-slate-800 text-white font-bold text-[11px] cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" /> JPG
          </button>
        </div>
        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={() => handleExportSingle('pdf')}
          className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border border-accent text-accent font-bold text-[11px] cursor-pointer disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5" /> Current View PDF (A4)
        </button>
        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={handleExportFullYearPdf}
          className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border border-border bg-bg-secondary/40 font-bold text-[11px] cursor-pointer disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5" /> {busy === '12-PAGE PDF' ? 'Rendering 12 Months...' : 'Full-Year 12-Page PDF'}
        </button>
        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={() => handleExportSingle('print')}
          className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-border bg-surface font-semibold text-[11px] cursor-pointer"
        >
          <Printer className="w-3.5 h-3.5" /> Print Calendar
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
        leftTitle="Setup & Events"
        rightTitle="Theme & Export"
        leftPanel={leftPanel}
        rightPanel={rightPanel}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        onSave={saveLocal}
        savedNotice={savedNotice}
        onReset={() => reset(INITIAL_CALENDAR)}
        zoom={zoom}
        onZoomChange={setZoom}
        statusNote="Click any date cell in the preview to select it and add birthdays, anniversaries, or notes. Holidays are editable reference dates."
        toolbarExtra={
          cal.mode !== 'yearly' && (
            <div className="inline-flex items-center gap-1 bg-surface border border-border rounded-lg px-1 py-0.5">
              <button
                type="button"
                onClick={() => update('month', (cal.month + 11) % 12)}
                className="p-1 hover:bg-bg-secondary rounded cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="text-xs font-bold min-w-[92px] text-center">
                {cal.monthLabels[cal.month]} {cal.year}
              </span>
              <button
                type="button"
                onClick={() => update('month', (cal.month + 1) % 12)}
                className="p-1 hover:bg-bg-secondary rounded cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )
        }
        centerCanvas={
          <div className="w-full overflow-x-auto flex justify-center py-2">
            <div style={{ transform: `scale(${zoom})`, transformOrigin: 'top center' }}>
              {cal.mode === 'yearly' ? renderYearlySheet() : renderMonthSheet(cal.month, previewRef, true)}
            </div>

            {batchMonth !== null && (
              <div style={{ position: 'fixed', left: '-9999px', top: 0 }} aria-hidden="true">
                {renderMonthSheet(batchMonth, batchMonthRef, false)}
              </div>
            )}
          </div>
        }
      />
    </div>
  );
}
