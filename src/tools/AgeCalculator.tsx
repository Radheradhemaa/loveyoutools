import { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Calculator,
  Info,
  RefreshCw,
  Copy,
  Check,
  Cake,
  Clock,
  Award,
  Sparkles,
  CheckCircle2,
  Hourglass,
  AlertCircle,
} from 'lucide-react';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const WEEKDAYS = [
  'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday',
];

const MILESTONE_YEARS = [
  { years: 18, note: 'Adult / Voting & License Eligibility' },
  { years: 21, note: 'Major Legal Milestone' },
  { years: 25, note: 'Quarter Century' },
  { years: 30, note: '30s Milestone' },
  { years: 40, note: '40s Milestone' },
  { years: 50, note: 'Golden Jubilee (Half Century)' },
  { years: 60, note: 'Senior Citizen Milestone' },
  { years: 65, note: 'Retirement Benchmark' },
];

interface SimpleDate {
  y: number;
  m: number; // 1..12
  d: number; // 1..31
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month1Based: number): number {
  return new Date(year, month1Based, 0).getDate();
}

function toIsoString(sd: SimpleDate): string {
  return `${String(sd.y).padStart(4, '0')}-${String(sd.m).padStart(2, '0')}-${String(sd.d).padStart(2, '0')}`;
}

function parseIsoDate(iso: string): SimpleDate | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1900 || y > 2200 || mo < 1 || mo > 12) return null;
  const maxD = daysInMonth(y, mo);
  if (d < 1 || d > maxD) return null;
  return { y, m: mo, d };
}

function toLocalDate(sd: SimpleDate): Date {
  return new Date(sd.y, sd.m - 1, sd.d, 0, 0, 0, 0);
}

function getTodaySimple(): SimpleDate {
  const now = new Date();
  return { y: now.getFullYear(), m: now.getMonth() + 1, d: now.getDate() };
}

function compareSimple(a: SimpleDate, b: SimpleDate): number {
  if (a.y !== b.y) return a.y - b.y;
  if (a.m !== b.m) return a.m - b.m;
  return a.d - b.d;
}

/** Exact calendar diff (years, months, days) assuming start <= end. */
function calendarDiff(start: SimpleDate, end: SimpleDate): { years: number; months: number; days: number } {
  let years = end.y - start.y;
  let months = end.m - start.m;
  let days = end.d - start.d;

  if (days < 0) {
    months -= 1;
    const prevMo = end.m === 1 ? 12 : end.m - 1;
    const prevYr = end.m === 1 ? end.y - 1 : end.y;
    days += daysInMonth(prevYr, prevMo);
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  return { years, months, days };
}

function diffDaysExact(start: SimpleDate, end: SimpleDate): number {
  // Use UTC midnight to avoid DST 23h/25h rounding bugs
  const msA = Date.UTC(start.y, start.m - 1, start.d);
  const msB = Date.UTC(end.y, end.m - 1, end.d);
  return Math.round((msB - msA) / 86_400_000);
}

function addYearsSafe(sd: SimpleDate, yearsToAdd: number): { date: SimpleDate; leapAdjusted: boolean } {
  const targetYear = sd.y + yearsToAdd;
  if (sd.m === 2 && sd.d === 29 && !isLeapYear(targetYear)) {
    return { date: { y: targetYear, m: 3, d: 1 }, leapAdjusted: true };
  }
  return { date: { y: targetYear, m: sd.m, d: sd.d }, leapAdjusted: false };
}

function addMonthsSafe(sd: SimpleDate, monthsToAdd: number): SimpleDate {
  const total = sd.y * 12 + (sd.m - 1) + monthsToAdd;
  const y = Math.floor(total / 12);
  const m = (total % 12) + 1;
  const d = Math.min(sd.d, daysInMonth(y, m));
  return { y, m, d };
}

function formatDMY(sd: SimpleDate): string {
  return `${String(sd.d).padStart(2, '0')}/${String(sd.m).padStart(2, '0')}/${sd.y}`;
}

function formatLongDate(sd: SimpleDate): string {
  return `${String(sd.d).padStart(2, '0')} ${MONTH_NAMES[sd.m - 1]} ${sd.y}`;
}

function formatWeekday(sd: SimpleDate): string {
  return WEEKDAYS[toLocalDate(sd).getDay()];
}

function getZodiacSign(m: number, d: number): { name: string; symbol: string } {
  if ((m === 3 && d >= 21) || (m === 4 && d <= 19)) return { name: 'Aries', symbol: '♈' };
  if ((m === 4 && d >= 20) || (m === 5 && d <= 20)) return { name: 'Taurus', symbol: '♉' };
  if ((m === 5 && d >= 21) || (m === 6 && d <= 20)) return { name: 'Gemini', symbol: '♊' };
  if ((m === 6 && d >= 21) || (m === 7 && d <= 22)) return { name: 'Cancer', symbol: '♋' };
  if ((m === 7 && d >= 23) || (m === 8 && d <= 22)) return { name: 'Leo', symbol: '♌' };
  if ((m === 8 && d >= 23) || (m === 9 && d <= 22)) return { name: 'Virgo', symbol: '♍' };
  if ((m === 9 && d >= 23) || (m === 10 && d <= 22)) return { name: 'Libra', symbol: '♎' };
  if ((m === 10 && d >= 23) || (m === 11 && d <= 21)) return { name: 'Scorpio', symbol: '♏' };
  if ((m === 11 && d >= 22) || (m === 12 && d <= 21)) return { name: 'Sagittarius', symbol: '♐' };
  if ((m === 12 && d >= 22) || (m === 1 && d <= 19)) return { name: 'Capricorn', symbol: '♑' };
  if ((m === 1 && d >= 20) || (m === 2 && d <= 18)) return { name: 'Aquarius', symbol: '♒' };
  return { name: 'Pisces', symbol: '♓' };
}

function getGeneration(year: number): string {
  if (year >= 2013) return 'Gen Alpha';
  if (year >= 1997) return 'Gen Z';
  if (year >= 1981) return 'Millennial (Gen Y)';
  if (year >= 1965) return 'Gen X';
  if (year >= 1946) return 'Baby Boomer';
  return 'Silent Generation';
}

function DatePartsPicker({
  label,
  valueIso,
  onChangeIso,
  maxYear,
  minYear = 1900,
}: {
  label: string;
  valueIso: string;
  onChangeIso: (iso: string) => void;
  maxYear: number;
  minYear?: number;
}) {
  const parsed = parseIsoDate(valueIso);
  const [draftY, setDraftY] = useState(parsed?.y ?? 2000);
  const [draftM, setDraftM] = useState(parsed?.m ?? 1);
  const [draftD, setDraftD] = useState(parsed?.d ?? 1);

  useEffect(() => {
    const next = parseIsoDate(valueIso);
    if (next) {
      setDraftY(next.y);
      setDraftM(next.m);
      setDraftD(next.d);
    }
  }, [valueIso]);

  const updateParts = (y: number, m: number, d: number) => {
    const safeY = Math.max(minYear, Math.min(maxYear, y));
    const safeM = Math.max(1, Math.min(12, m));
    const maxD = daysInMonth(safeY, safeM);
    const safeD = Math.max(1, Math.min(maxD, d));
    setDraftY(safeY);
    setDraftM(safeM);
    setDraftD(safeD);
    onChangeIso(toIsoString({ y: safeY, m: safeM, d: safeD }));
  };

  const maxDayForSelected = daysInMonth(draftY, draftM);
  const yearsList = useMemo(() => {
    const out: number[] = [];
    for (let y = maxYear; y >= minYear; y--) out.push(y);
    return out;
  }, [minYear, maxYear]);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-bold text-text-secondary">{label}</label>
        {parsed && (
          <span className="text-[11px] font-mono font-bold text-accent bg-accent/10 px-2 py-0.5 rounded-md">
            {formatDMY(parsed)}
          </span>
        )}
      </div>

      {/* Explicit Date / Month / Year selectors */}
      <div className="grid grid-cols-3 gap-1.5">
        <div>
          <span className="block text-[10px] font-semibold text-text-muted mb-0.5">Date (Day)</span>
          <select
            value={parsed ? parsed.d : ''}
            onChange={(e) => {
              const val = Number(e.target.value);
              if (val) updateParts(draftY, draftM, val);
            }}
            aria-label={`${label} day`}
            className="fi w-full text-xs py-2 px-2 font-semibold"
          >
            {!parsed && <option value="">DD</option>}
            {Array.from({ length: maxDayForSelected }, (_, i) => i + 1).map((day) => (
              <option key={day} value={day}>
                {String(day).padStart(2, '0')}
              </option>
            ))}
          </select>
        </div>
        <div>
          <span className="block text-[10px] font-semibold text-text-muted mb-0.5">Month</span>
          <select
            value={parsed ? parsed.m : ''}
            onChange={(e) => {
              const val = Number(e.target.value);
              if (val) updateParts(draftY, val, draftD);
            }}
            aria-label={`${label} month`}
            className="fi w-full text-xs py-2 px-1.5 font-semibold"
          >
            {!parsed && <option value="">Month</option>}
            {MONTH_NAMES.map((mn, idx) => (
              <option key={mn} value={idx + 1}>
                {String(idx + 1).padStart(2, '0')} - {mn.slice(0, 3)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <span className="block text-[10px] font-semibold text-text-muted mb-0.5">Year</span>
          <select
            value={parsed ? parsed.y : ''}
            onChange={(e) => {
              const val = Number(e.target.value);
              if (val) updateParts(val, draftM, draftD);
            }}
            aria-label={`${label} year`}
            className="fi w-full text-xs py-2 px-2 font-semibold"
          >
            {!parsed && <option value="">YYYY</option>}
            {yearsList.map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Synced native calendar picker */}
      <div className="relative">
        <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted w-3.5 h-3.5 pointer-events-none" />
        <input
          type="date"
          value={valueIso}
          onChange={(e) => onChangeIso(e.target.value)}
          className="fi pl-9 w-full text-xs py-2"
          aria-label={`${label} calendar picker`}
          min={`${minYear}-01-01`}
          max={`${maxYear}-12-31`}
        />
      </div>
    </div>
  );
}

export default function AgeCalculator() {
  const todayIso = toIsoString(getTodaySimple());
  const currentYear = getTodaySimple().y;

  const [dob, setDob] = useState('');
  const [targetDate, setTargetDate] = useState(todayIso);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);

  const isTargetToday = targetDate === todayIso;

  // Live tick for seconds counter when target date is today
  useEffect(() => {
    if (!dob || !isTargetToday) return;
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [dob, isTargetToday]);

  const parsedDob = useMemo(() => parseIsoDate(dob), [dob]);
  const parsedTarget = useMemo(() => parseIsoDate(targetDate), [targetDate]);
  const isInvalidOrder = Boolean(parsedDob && parsedTarget && compareSimple(parsedDob, parsedTarget) > 0);

  const details = useMemo(() => {
    if (!parsedDob || !parsedTarget || compareSimple(parsedDob, parsedTarget) > 0) return null;

    const exact = calendarDiff(parsedDob, parsedTarget);
    const totalDays = diffDaysExact(parsedDob, parsedTarget);
    const totalWeeks = Math.floor(totalDays / 7);
    const remWeekDays = totalDays % 7;
    const totalMonths = exact.years * 12 + exact.months;
    const totalHours = totalDays * 24;
    const totalMinutes = totalHours * 60;
    const totalSeconds = totalMinutes * 60;

    // Last birthday & Next birthday
    let lastBday = addYearsSafe(parsedDob, exact.years).date;
    if (compareSimple(lastBday, parsedTarget) > 0) {
      lastBday = addYearsSafe(parsedDob, Math.max(0, exact.years - 1)).date;
    }
    const isBirthdayToday =
      parsedDob.m === parsedTarget.m &&
      parsedDob.d === parsedTarget.d &&
      compareSimple(parsedDob, parsedTarget) <= 0;

    const nextAgeYears = exact.years + 1;
    let nextBdayRes = addYearsSafe(parsedDob, exact.years);
    if (compareSimple(nextBdayRes.date, parsedTarget) <= 0) {
      nextBdayRes = addYearsSafe(parsedDob, nextAgeYears);
    }
    const nextBday = nextBdayRes.date;
    const nextBdayCountdown = calendarDiff(parsedTarget, nextBday);
    const nextBirthdayDays = diffDaysExact(parsedTarget, nextBday);
    const yearSpanDays = Math.max(1, diffDaysExact(lastBday, nextBday));
    const daysSinceLastBday = Math.max(0, diffDaysExact(lastBday, parsedTarget));
    const yearProgressPct = isBirthdayToday
      ? 100
      : Math.min(100, Math.round((daysSinceLastBday / yearSpanDays) * 100));

    // Next half-birthday
    let halfBday = addMonthsSafe(parsedDob, exact.years * 12 + 6);
    if (compareSimple(halfBday, parsedTarget) < 0) {
      halfBday = addMonthsSafe(parsedDob, (exact.years + 1) * 12 + 6);
    }
    const daysToHalfBday = diffDaysExact(parsedTarget, halfBday);

    // Exact 18th Birthday (18 ki age completion)
    const turn18Info = addYearsSafe(parsedDob, 18);
    const turn18Date = turn18Info.date;
    const turn18Completed = compareSimple(turn18Date, parsedTarget) <= 0;
    const turn18IsToday = compareSimple(turn18Date, parsedTarget) === 0;
    const turn18Diff = turn18Completed
      ? calendarDiff(turn18Date, parsedTarget)
      : calendarDiff(parsedTarget, turn18Date);
    const turn18TotalDays = Math.abs(diffDaysExact(parsedTarget, turn18Date));

    // Milestones table
    const milestones = MILESTONE_YEARS.map((ms) => {
      const info = addYearsSafe(parsedDob, ms.years);
      const completed = compareSimple(info.date, parsedTarget) <= 0;
      const diffDays = Math.abs(diffDaysExact(parsedTarget, info.date));
      const diffYmd = completed
        ? calendarDiff(info.date, parsedTarget)
        : calendarDiff(parsedTarget, info.date);
      return {
        ...ms,
        date: info.date,
        leapAdjusted: info.leapAdjusted,
        completed,
        diffDays,
        diffYmd,
      };
    });

    const zodiac = getZodiacSign(parsedDob.m, parsedDob.d);
    const generation = getGeneration(parsedDob.y);
    const leapBirthYear = isLeapYear(parsedDob.y);
    const bornOnLeapDay = parsedDob.m === 2 && parsedDob.d === 29;

    return {
      exact,
      totalMonths,
      totalWeeks,
      remWeekDays,
      totalDays,
      totalHours,
      totalMinutes,
      totalSeconds,
      isBirthdayToday,
      nextBday,
      nextBdayCountdown,
      nextBirthdayDays,
      nextAgeYears: exact.years + (isBirthdayToday ? 0 : 1),
      yearProgressPct,
      halfBday,
      daysToHalfBday,
      turn18Date,
      turn18LeapAdjusted: turn18Info.leapAdjusted,
      turn18Completed,
      turn18IsToday,
      turn18Diff,
      turn18TotalDays,
      milestones,
      zodiac,
      generation,
      leapBirthYear,
      bornOnLeapDay,
    };
  }, [parsedDob, parsedTarget]);

  // Live seconds elapsed inside today (when target is today)
  const extraSecondsToday = useMemo(() => {
    if (!details || !isTargetToday) return 0;
    const now = new Date(nowTick);
    return now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
  }, [details, isTargetToday, nowTick]);

  const liveSeconds = details ? details.totalSeconds + extraSecondsToday : 0;
  const liveMinutes = details ? Math.floor(liveSeconds / 60) : 0;
  const liveHours = details ? Math.floor(liveMinutes / 60) : 0;

  const clear = () => {
    setDob('');
    setTargetDate(todayIso);
    setCopied(false);
  };

  const handleCopySummary = () => {
    if (!details || !parsedDob || !parsedTarget) return;
    const lines = [
      `Date of Birth: ${formatLongDate(parsedDob)} (${formatDMY(parsedDob)}, ${formatWeekday(parsedDob)})`,
      `As of Date: ${formatLongDate(parsedTarget)} (${formatDMY(parsedTarget)}, ${formatWeekday(parsedTarget)})`,
      `Exact Age: ${details.exact.years} Years, ${details.exact.months} Months, ${details.exact.days} Days`,
      `Total Months: ${details.totalMonths.toLocaleString()} months (${details.exact.days} days)`,
      `Total Weeks: ${details.totalWeeks.toLocaleString()} weeks (${details.remWeekDays} days)`,
      `Total Days: ${details.totalDays.toLocaleString()} days`,
      `Total Hours: ${liveHours.toLocaleString()} hours`,
      `18 Years Completion Date: ${formatLongDate(details.turn18Date)} (${formatDMY(details.turn18Date)}, ${formatWeekday(details.turn18Date)}) - ${
        details.turn18Completed
          ? `Completed (${details.turn18Diff.years}Y ${details.turn18Diff.months}M ${details.turn18Diff.days}D ago)`
          : `${details.turn18Diff.years}Y ${details.turn18Diff.months}M ${details.turn18Diff.days}D remaining`
      }`,
      `Next Birthday: ${formatLongDate(details.nextBday)} (${formatWeekday(details.nextBday)}) - ${details.nextBirthdayDays} days left`,
      `Zodiac Sign: ${details.zodiac.name} | Generation: ${details.generation}`,
    ];
    navigator.clipboard.writeText(lines.join('\n')).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    }).catch(() => {});
  };

  return (
    <div className="tool-layout-container">
      {/* Left Controls (Sidebar) */}
      <aside className="tool-sidebar">
        <div className="sidebar-content custom-scrollbar p-5 sm:p-6 space-y-6">
          <div className="flex items-center justify-between">
            <h3 className="font-black text-[10px] uppercase tracking-widest flex items-center gap-2 text-text-muted">
              <Calendar className="w-4 h-4 text-accent" /> Age Settings
            </h3>
            <button
              type="button"
              onClick={clear}
              className="p-1.5 text-text-muted hover:text-accent hover:bg-accent/10 rounded-md transition-colors"
              title="Reset"
              aria-label="Reset dates"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-5">
            <DatePartsPicker
              label="Date of Birth"
              valueIso={dob}
              onChangeIso={setDob}
              maxYear={currentYear}
              minYear={1900}
            />

            <div className="pt-4 border-t border-border/70">
              <DatePartsPicker
                label="Calculate Age As Of"
                valueIso={targetDate}
                onChangeIso={setTargetDate}
                maxYear={currentYear + 100}
                minYear={1900}
              />
              {targetDate !== todayIso && (
                <button
                  type="button"
                  onClick={() => setTargetDate(todayIso)}
                  className="mt-2 text-[11px] font-bold text-accent hover:underline"
                >
                  Reset to Today ({formatDMY(getTodaySimple())})
                </button>
              )}
            </div>
          </div>

          {isInvalidOrder && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-red-600 text-xs font-semibold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>Date of Birth cannot be after the calculation date.</span>
            </div>
          )}

          <div className="pt-5 border-t border-border">
            <div className="bg-accent/5 border border-accent/10 rounded-xl p-4">
              <h4 className="font-bold text-xs flex items-center gap-2 text-accent mb-1.5">
                <Info className="w-4 h-4" /> Exact Date Format
              </h4>
              <p className="text-[11px] text-text-secondary leading-relaxed">
                Pick <strong>Date (Day)</strong>, <strong>Month</strong>, and <strong>Year</strong> separately or use the calendar picker — all dates show clearly in <strong>DD/MM/YYYY</strong> format with timezone-safe leap-year math.
              </p>
            </div>
          </div>
        </div>
      </aside>

      {/* Right Preview */}
      <main className="tool-main-preview">
        <div className="preview-content-wrapper p-4 lg:p-6 flex flex-col h-full overflow-y-auto">
          <div className="flex-1 bg-bg-secondary/30 border border-border rounded-2xl p-4 sm:p-6 lg:p-8 flex flex-col justify-center relative overflow-hidden shadow-inner">
            <div className="absolute top-0 right-0 p-4 opacity-5 pointer-events-none">
              <Calculator className="w-32 h-32" />
            </div>

            {details && parsedDob && parsedTarget ? (
              <div className="w-full max-w-3xl mx-auto space-y-5 relative z-10 animate-in fade-in zoom-in-95 duration-300">
                {/* Header Row + Copy */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-left">
                    <h4 className="text-xs font-black text-text-muted uppercase tracking-widest">
                      Complete Age Report
                    </h4>
                    <p className="text-xs text-text-secondary mt-0.5">
                      DOB: <strong className="text-text-primary">{formatLongDate(parsedDob)}</strong> ({formatWeekday(parsedDob)}) &rarr; As of{' '}
                      <strong className="text-text-primary">{formatLongDate(parsedTarget)}</strong> ({formatWeekday(parsedTarget)})
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopySummary}
                    className="h-8 px-3 rounded-lg bg-surface border border-border hover:border-accent text-xs font-bold flex items-center gap-1.5 shadow-xs transition-colors"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-accent" />}
                    {copied ? 'Copied!' : 'Copy Summary'}
                  </button>
                </div>

                {/* Primary Exact Age Card: Years / Months / Days */}
                <div className="bg-surface p-5 sm:p-6 rounded-2xl border border-border shadow-md">
                  <div className="grid grid-cols-3 gap-3 sm:gap-4 text-center">
                    {[
                      { value: details.exact.years, label: details.exact.years === 1 ? 'Year' : 'Years', cls: 'text-accent' },
                      { value: details.exact.months, label: details.exact.months === 1 ? 'Month' : 'Months', cls: 'text-text-primary' },
                      { value: details.exact.days, label: details.exact.days === 1 ? 'Day' : 'Days', cls: 'text-text-primary' },
                    ].map((unit) => (
                      <div key={unit.label} className="rounded-xl bg-bg-secondary/60 border border-border/70 py-4 px-2">
                        <div className={`text-3xl sm:text-5xl font-black leading-none ${unit.cls}`}>
                          {unit.value}
                        </div>
                        <div className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-text-muted mt-1.5">
                          {unit.label}
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className="text-center text-xs sm:text-sm font-semibold text-text-secondary mt-3.5">
                    You are exactly{' '}
                    <span className="text-accent font-extrabold">
                      {details.exact.years} {details.exact.years === 1 ? 'Year' : 'Years'}, {details.exact.months}{' '}
                      {details.exact.months === 1 ? 'Month' : 'Months'}, and {details.exact.days}{' '}
                      {details.exact.days === 1 ? 'Day' : 'Days'}
                    </span>{' '}
                    old.
                  </p>
                </div>

                {/* Highlighted 18 Years Age Completion Card */}
                <div
                  className={`rounded-2xl border p-4 sm:p-5 shadow-sm text-left ${
                    details.turn18Completed
                      ? 'bg-emerald-500/8 border-emerald-500/30'
                      : 'bg-amber-500/8 border-amber-500/35'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          details.turn18Completed
                            ? 'bg-emerald-500/15 text-emerald-600'
                            : 'bg-amber-500/15 text-amber-600'
                        }`}
                      >
                        {details.turn18Completed ? (
                          <CheckCircle2 className="w-5 h-5" />
                        ) : (
                          <Hourglass className="w-5 h-5" />
                        )}
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h5 className="text-xs font-black uppercase tracking-wider text-text-secondary">
                            18 Years Age Completion Date
                          </h5>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                              details.turn18Completed
                                ? 'bg-emerald-600 text-white'
                                : 'bg-amber-500 text-white'
                            }`}
                          >
                            {details.turn18IsToday
                              ? 'Turns 18 Today!'
                              : details.turn18Completed
                              ? '18+ Completed'
                              : 'Upcoming'}
                          </span>
                        </div>
                        <div className="text-xl sm:text-2xl font-black text-text-primary mt-1">
                          {formatLongDate(details.turn18Date)}
                        </div>
                        <div className="text-xs font-semibold text-text-secondary mt-0.5">
                          <span className="font-mono">{formatDMY(details.turn18Date)}</span> &bull; {formatWeekday(details.turn18Date)}
                          {details.turn18LeapAdjusted && (
                            <span className="ml-1.5 text-[11px] text-amber-700 font-medium">
                              (adjusted from 29 Feb for non-leap year)
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-left sm:text-right bg-surface/80 border border-border rounded-xl px-3.5 py-2.5 shrink-0">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-text-muted">
                        {details.turn18IsToday
                          ? 'Status'
                          : details.turn18Completed
                          ? 'Completed Ago'
                          : 'Time Remaining'}
                      </div>
                      <div className="text-sm font-black text-text-primary mt-0.5">
                        {details.turn18IsToday
                          ? 'Happy 18th Birthday!'
                          : `${details.turn18Diff.years}Y ${details.turn18Diff.months}M ${details.turn18Diff.days}D`}
                      </div>
                      {!details.turn18IsToday && (
                        <div className="text-[11px] text-text-muted font-mono">
                          {details.turn18TotalDays.toLocaleString()} {details.turn18TotalDays === 1 ? 'day' : 'days'}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Detailed Totals Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-left">
                  {[
                    {
                      label: 'Total Months',
                      value: details.totalMonths.toLocaleString(),
                      sub: `${details.exact.days} extra ${details.exact.days === 1 ? 'day' : 'days'}`,
                    },
                    {
                      label: 'Total Weeks',
                      value: details.totalWeeks.toLocaleString(),
                      sub: `${details.remWeekDays} extra ${details.remWeekDays === 1 ? 'day' : 'days'}`,
                    },
                    {
                      label: 'Total Days',
                      value: details.totalDays.toLocaleString(),
                      sub: 'Exact calendar days',
                    },
                    {
                      label: 'Total Hours',
                      value: liveHours.toLocaleString(),
                      sub: isTargetToday ? 'Live count' : '24h × total days',
                    },
                    {
                      label: 'Total Minutes',
                      value: liveMinutes.toLocaleString(),
                      sub: isTargetToday ? 'Live count' : '60m × total hours',
                    },
                    {
                      label: 'Total Seconds',
                      value: liveSeconds.toLocaleString(),
                      sub: isTargetToday ? 'Updating every second' : '60s × total minutes',
                    },
                  ].map((item) => (
                    <div key={item.label} className="bg-surface p-3.5 rounded-xl border border-border shadow-xs">
                      <div className="text-[10px] text-text-muted font-bold uppercase tracking-wider mb-1">
                        {item.label}
                      </div>
                      <div className="text-lg sm:text-xl font-black text-text-primary tabular-nums">
                        {item.value}
                      </div>
                      <div className="text-[10px] text-text-muted mt-0.5">{item.sub}</div>
                    </div>
                  ))}
                </div>

                {/* Next Birthday + Personal Birth Info */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-left">
                  <div className="bg-surface p-4 rounded-2xl border border-border shadow-xs space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h5 className="text-xs font-black uppercase tracking-wider text-text-muted flex items-center gap-1.5">
                        <Cake className="w-4 h-4 text-accent" /> Next Birthday
                      </h5>
                      <span className="text-[11px] font-bold text-emerald-600 bg-emerald-500/10 px-2 py-0.5 rounded-full">
                        {details.isBirthdayToday ? 'Today!' : `Turning ${details.nextAgeYears}`}
                      </span>
                    </div>
                    <div>
                      <div className="text-base font-black text-text-primary">
                        {details.isBirthdayToday
                          ? 'Happy Birthday Today!'
                          : `${formatLongDate(details.nextBday)} (${formatWeekday(details.nextBday)})`}
                      </div>
                      <div className="text-xs text-text-secondary mt-0.5">
                        {details.isBirthdayToday
                          ? `Celebrating ${details.exact.years} amazing years.`
                          : `${details.nextBdayCountdown.months} months, ${details.nextBdayCountdown.days} days left (${details.nextBirthdayDays.toLocaleString()} total days)`}
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between text-[10px] font-bold text-text-muted mb-1">
                        <span>Current year progress</span>
                        <span>{details.yearProgressPct}%</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-bg-secondary overflow-hidden border border-border/50">
                        <div
                          className="h-full bg-accent rounded-full transition-all duration-500"
                          style={{ width: `${details.yearProgressPct}%` }}
                        />
                      </div>
                    </div>
                    <div className="text-[11px] text-text-muted flex items-center gap-1.5 pt-1 border-t border-border/60">
                      <Clock className="w-3.5 h-3.5" />
                      Next Half-Birthday: <strong className="text-text-secondary">{formatDMY(details.halfBday)}</strong> ({details.daysToHalfBday} days)
                    </div>
                  </div>

                  <div className="bg-surface p-4 rounded-2xl border border-border shadow-xs space-y-2.5">
                    <h5 className="text-xs font-black uppercase tracking-wider text-text-muted flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-accent" /> Birth Date Insights
                    </h5>
                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                      <div className="p-2.5 rounded-xl bg-bg-secondary/60 border border-border/60">
                        <div className="text-[10px] text-text-muted font-bold uppercase">Born On</div>
                        <div className="font-black text-text-primary mt-0.5">{formatWeekday(parsedDob)}</div>
                      </div>
                      <div className="p-2.5 rounded-xl bg-bg-secondary/60 border border-border/60">
                        <div className="text-[10px] text-text-muted font-bold uppercase">Zodiac Sign</div>
                        <div className="font-black text-text-primary mt-0.5">
                          {details.zodiac.symbol} {details.zodiac.name}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-xl bg-bg-secondary/60 border border-border/60">
                        <div className="text-[10px] text-text-muted font-bold uppercase">Generation</div>
                        <div className="font-black text-text-primary mt-0.5">{details.generation}</div>
                      </div>
                      <div className="p-2.5 rounded-xl bg-bg-secondary/60 border border-border/60">
                        <div className="text-[10px] text-text-muted font-bold uppercase">Birth Year</div>
                        <div className="font-black text-text-primary mt-0.5">
                          {parsedDob.y} ({details.leapBirthYear ? 'Leap Year' : 'Common'})
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Life Milestones Timeline */}
                <div className="bg-surface rounded-2xl border border-border shadow-xs overflow-hidden text-left">
                  <div className="px-4 py-3 border-b border-border bg-bg-secondary/40 flex items-center justify-between">
                    <h5 className="text-xs font-black uppercase tracking-wider text-text-secondary flex items-center gap-1.5">
                      <Award className="w-4 h-4 text-accent" /> Age Completion Milestones
                    </h5>
                    <span className="text-[10px] text-text-muted font-semibold">Exact Date &bull; Day &bull; Status</span>
                  </div>
                  <div className="divide-y divide-border/70">
                    {details.milestones.map((ms) => {
                      const is18 = ms.years === 18;
                      return (
                        <div
                          key={ms.years}
                          className={`px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
                            is18 ? 'bg-accent/5' : ''
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`px-2 py-0.5 rounded-md font-black text-[11px] shrink-0 ${
                                is18
                                  ? 'bg-accent text-white'
                                  : ms.completed
                                  ? 'bg-emerald-500/15 text-emerald-700'
                                  : 'bg-bg-secondary text-text-secondary border border-border'
                              }`}
                            >
                              {ms.years} Yrs
                            </span>
                            <div className="min-w-0">
                              <div className="font-bold text-text-primary">
                                {formatLongDate(ms.date)}{' '}
                                <span className="font-mono text-[11px] text-text-muted">({formatDMY(ms.date)})</span>
                              </div>
                              <div className="text-[10px] text-text-muted truncate">
                                {formatWeekday(ms.date)} &bull; {ms.note}
                              </div>
                            </div>
                          </div>
                          <span
                            className={`text-[11px] font-bold shrink-0 ${
                              ms.completed ? 'text-emerald-600' : 'text-amber-600'
                            }`}
                          >
                            {ms.completed
                              ? ms.diffDays === 0
                                ? 'Today!'
                                : `Completed (${ms.diffYmd.years}Y ${ms.diffYmd.months}M ago)`
                              : `In ${ms.diffYmd.years}Y ${ms.diffYmd.months}M ${ms.diffYmd.days}D`}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-text-muted flex flex-col items-center text-center relative z-10 py-12">
                <div className="w-20 h-20 rounded-full bg-border/30 flex items-center justify-center mb-5 shadow-inner">
                  <Calendar className="w-10 h-10 opacity-40" />
                </div>
                <h4 className="text-xl font-bold text-text-primary mb-2">
                  {isInvalidOrder ? 'Check Your Selected Dates' : 'Enter Your Date of Birth'}
                </h4>
                <p className="max-w-xs text-sm">
                  {isInvalidOrder
                    ? 'Please pick a Date of Birth that is earlier than or equal to the calculation date.'
                    : 'Select your Day, Month, and Year on the left to view your exact age, full timeline, and 18th birthday completion date.'}
                </p>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
