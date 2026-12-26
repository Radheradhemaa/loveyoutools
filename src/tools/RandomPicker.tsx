import { useEffect, useState } from 'react';
import {
  Sparkles,
  Copy,
  Check,
  Download,
  Upload,
  RotateCcw,
  Trash2,
  Users,
  Hash,
  Calendar,
  List,
  Trophy,
} from 'lucide-react';
import {
  cryptoRandomInt,
  cryptoShuffle,
  downloadTextFile,
} from './studio-shared/exportEngine';

type PickerMode = 'names' | 'number' | 'teams' | 'list' | 'date' | 'winner' | 'groups';

interface HistoryRecord {
  id: string;
  mode: PickerMode;
  summary: string;
  results: string[];
  timestamp: string;
}

const MODE_META: { id: PickerMode; label: string; icon: typeof Users }[] = [
  { id: 'names', label: 'Name Picker', icon: Users },
  { id: 'winner', label: 'Winner Picker', icon: Trophy },
  { id: 'number', label: 'Number Generator', icon: Hash },
  { id: 'teams', label: 'Team Generator', icon: Users },
  { id: 'groups', label: 'Group Maker', icon: Users },
  { id: 'list', label: 'List Selector', icon: List },
  { id: 'date', label: 'Date Picker', icon: Calendar },
];

const STORAGE_KEY = 'lyt_random_picker_v1';

const SAMPLE_LIST = [
  'Aarav Sharma',
  'Diya Patel',
  'Kabir Joshi',
  'Meera Nair',
  'Rohan Kulkarni',
  'Sneha Deshmukh',
  'Vivaan Verma',
  'Ananya Gupta',
  'Arjun Rao',
  'Priya Menon',
  'Karan Singh',
  'Ishita Roy',
].join('\n');

export default function RandomPicker() {
  const [mode, setMode] = useState<PickerMode>('names');
  const [rawText, setRawText] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed.rawText === 'string') return parsed.rawText;
      }
    } catch {
      // Ignore error
    }
    return SAMPLE_LIST;
  });

  const [history, setHistory] = useState<HistoryRecord[]>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.history)) return parsed.history;
      }
    } catch {
      // Ignore error
    }
    return [];
  });

  const [deduplicate, setDeduplicate] = useState(true);
  const [excludePicked, setExcludePicked] = useState(false);
  const [excludedSet, setExcludedSet] = useState<string[]>([]);
  const [pickCount, setPickCount] = useState(1);

  // Number options
  const [minNum, setMinNum] = useState(1);
  const [maxNum, setMaxNum] = useState(100);
  const [uniqueNums, setUniqueNums] = useState(true);

  // Team / Group options
  const [teamCount, setTeamCount] = useState(3);
  const [groupSize, setGroupSize] = useState(4);

  // Date options
  const [startDate, setStartDate] = useState('2026-01-01');
  const [endDate, setEndDate] = useState('2026-12-31');
  const [weekdaysOnly, setWeekdaysOnly] = useState(false);

  // Output
  const [results, setResults] = useState<string[]>([]);
  const [teamResults, setTeamResults] = useState<string[][]>([]);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ rawText, history: history.slice(0, 50) }));
    } catch {
      // Ignore storage error
    }
  }, [rawText, history]);

  const parseEntries = () => {
    const split = rawText
      .split(/\r?\n|,/)
      .map((s) => s.trim())
      .filter(Boolean);
    const deduped = deduplicate ? Array.from(new Set(split)) : split;
    if (!excludePicked) return deduped;
    const ex = new Set(excludedSet);
    return deduped.filter((item) => !ex.has(item));
  };

  const handleFileUpload = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '').replace(/^\uFEFF/, '');
      setRawText(content);
      setError(null);
    };
    reader.readAsText(file);
  };

  const pushHistory = (summary: string, list: string[]) => {
    setHistory((prev) => [
      {
        id: `rp-${Date.now()}`,
        mode,
        summary,
        results: list,
        timestamp: new Date().toLocaleTimeString(),
      },
      ...prev,
    ].slice(0, 50));
  };

  const runPicker = () => {
    setError(null);
    setTeamResults([]);

    if (mode === 'number') {
      const lo = Math.min(minNum, maxNum);
      const hi = Math.max(minNum, maxNum);
      const range = hi - lo + 1;
      const count = Math.max(1, Math.min(500, pickCount));
      if (uniqueNums && count > range) {
        setError(`Cannot pick ${count} unique numbers from a range of ${range}.`);
        return;
      }
      let out: number[] = [];
      if (uniqueNums) {
        const pool = new Set<number>();
        while (pool.size < count) {
          pool.add(cryptoRandomInt(lo, hi));
        }
        out = Array.from(pool);
      } else {
        for (let i = 0; i < count; i++) out.push(cryptoRandomInt(lo, hi));
      }
      const strOut = out.map(String);
      setResults(strOut);
      pushHistory(`Numbers (${lo}–${hi})`, strOut);
      return;
    }

    if (mode === 'date') {
      const d1 = new Date(`${startDate}T00:00:00`);
      const d2 = new Date(`${endDate}T00:00:00`);
      if (Number.isNaN(d1.getTime()) || Number.isNaN(d2.getTime())) {
        setError('Please enter valid start and end dates.');
        return;
      }
      const start = d1 <= d2 ? d1 : d2;
      const end = d1 <= d2 ? d2 : d1;
      const candidates: string[] = [];
      const cursor = new Date(start);
      let safety = 0;
      while (cursor <= end && safety < 5000) {
        const day = cursor.getDay();
        if (!weekdaysOnly || (day !== 0 && day !== 6)) {
          candidates.push(cursor.toISOString().slice(0, 10));
        }
        cursor.setDate(cursor.getDate() + 1);
        safety += 1;
      }
      if (candidates.length === 0) {
        setError('No matching dates found in that range.');
        return;
      }
      const picked = cryptoShuffle(candidates).slice(0, Math.min(pickCount, candidates.length));
      setResults(picked);
      pushHistory(`Random Date${picked.length > 1 ? 's' : ''}`, picked);
      return;
    }

    const pool = parseEntries();
    if (pool.length === 0) {
      setError('No eligible entries left. Add items or clear excluded entries.');
      return;
    }

    if (mode === 'teams') {
      const shuffled = cryptoShuffle(pool);
      const n = Math.max(2, Math.min(teamCount, shuffled.length));
      const buckets: string[][] = Array.from({ length: n }, () => []);
      shuffled.forEach((item, idx) => buckets[idx % n].push(item));
      setTeamResults(buckets);
      const flat = buckets.map((b, i) => `Team ${i + 1}: ${b.join(', ')}`);
      setResults(flat);
      pushHistory(`${n} Balanced Teams`, flat);
      return;
    }

    if (mode === 'groups') {
      const shuffled = cryptoShuffle(pool);
      const size = Math.max(2, groupSize);
      const buckets: string[][] = [];
      for (let i = 0; i < shuffled.length; i += size) {
        buckets.push(shuffled.slice(i, i + size));
      }
      setTeamResults(buckets);
      const flat = buckets.map((b, i) => `Group ${i + 1}: ${b.join(', ')}`);
      setResults(flat);
      pushHistory(`Groups of ${size}`, flat);
      return;
    }

    // names / winner / list
    const count = Math.max(1, Math.min(pickCount, pool.length));
    const picked = cryptoShuffle(pool).slice(0, count);
    setResults(picked);
    if (excludePicked) {
      setExcludedSet((prev) => Array.from(new Set([...prev, ...picked])));
    }
    pushHistory(`${MODE_META.find((m) => m.id === mode)?.label} (${picked.length})`, picked);
  };

  const copyResults = async () => {
    if (results.length === 0) return;
    try {
      await navigator.clipboard.writeText(results.join('\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore error
    }
  };

  const exportFile = (fmt: 'txt' | 'csv') => {
    if (results.length === 0) return;
    if (fmt === 'txt') {
      downloadTextFile(results.join('\n'), `random-picker-${mode}.txt`, 'text/plain;charset=utf-8');
    } else {
      const csv = ['Index,Result', ...results.map((r, i) => `${i + 1},"${r.replace(/"/g, '""')}"`)].join('\n');
      downloadTextFile(csv, `random-picker-${mode}.csv`, 'text/csv;charset=utf-8');
    }
  };

  const availableCount = parseEntries().length;

  return (
    <div className="space-y-4">
      {/* Mode Bar */}
      <div className="flex flex-wrap gap-1.5 bg-bg-secondary/60 border border-border rounded-xl p-2">
        {MODE_META.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setMode(id);
              setError(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
              mode === id
                ? 'bg-accent text-white shadow-xs'
                : 'bg-surface border border-border text-text-primary hover:border-accent/50'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_270px] gap-4 items-start">
        {/* Left: Input & Settings */}
        <section className="bg-surface border border-border rounded-xl p-4 space-y-3">
          {mode === 'number' ? (
            <div className="space-y-3 text-xs">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-text-secondary">Number Range</h2>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-text-secondary mb-0.5">Minimum</label>
                  <input
                    type="number"
                    value={minNum}
                    onChange={(e) => setMinNum(Number(e.target.value))}
                    className="w-full px-2.5 py-2 rounded-lg border border-border bg-bg-secondary/40 text-sm font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-text-secondary mb-0.5">Maximum</label>
                  <input
                    type="number"
                    value={maxNum}
                    onChange={(e) => setMaxNum(Number(e.target.value))}
                    className="w-full px-2.5 py-2 rounded-lg border border-border bg-bg-secondary/40 text-sm font-semibold"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-text-secondary mb-0.5">How many numbers?</label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={pickCount}
                  onChange={(e) => setPickCount(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full px-2.5 py-2 rounded-lg border border-border bg-bg-secondary/40 text-sm font-semibold"
                />
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={uniqueNums} onChange={(e) => setUniqueNums(e.target.checked)} />
                <span>Unique numbers (no repeats)</span>
              </label>
            </div>
          ) : mode === 'date' ? (
            <div className="space-y-3 text-xs">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-text-secondary">Date Range</h2>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-text-secondary mb-0.5">Start Date</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-border bg-bg-secondary/40 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-text-secondary mb-0.5">End Date</label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-border bg-bg-secondary/40 text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-text-secondary mb-0.5">How many dates?</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={pickCount}
                  onChange={(e) => setPickCount(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full px-2.5 py-2 rounded-lg border border-border bg-bg-secondary/40 text-sm font-semibold"
                />
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={weekdaysOnly} onChange={(e) => setWeekdaysOnly(e.target.checked)} />
                <span>Weekdays only (Monday – Friday)</span>
              </label>
            </div>
          ) : (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-text-secondary">
                  Entries ({availableCount} ready)
                </h2>
                <label className="inline-flex items-center gap-1 text-[11px] font-bold text-accent hover:underline cursor-pointer">
                  <Upload className="w-3.5 h-3.5" /> Import CSV/TXT
                  <input type="file" accept=".txt,.csv,text/plain,text/csv" className="hidden" onChange={(e) => handleFileUpload(e.target.files?.[0])} />
                </label>
              </div>
              <textarea
                rows={9}
                placeholder="Paste one name or item per line (or comma separated)..."
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                className="w-full p-2.5 rounded-lg border border-border bg-bg-secondary/40 text-xs leading-relaxed"
              />
              <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={deduplicate} onChange={(e) => setDeduplicate(e.target.checked)} />
                  <span>Remove duplicates</span>
                </label>
                {(mode === 'names' || mode === 'winner' || mode === 'list') && (
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={excludePicked} onChange={(e) => setExcludePicked(e.target.checked)} />
                    <span>Exclude already picked</span>
                  </label>
                )}
              </div>
              {excludedSet.length > 0 && (
                <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px]">
                  <span>{excludedSet.length} excluded</span>
                  <button type="button" onClick={() => setExcludedSet([])} className="font-bold text-amber-700 hover:underline cursor-pointer">
                    Restore All
                  </button>
                </div>
              )}

              {mode === 'teams' ? (
                <div>
                  <label className="block text-[11px] font-semibold text-text-secondary mb-0.5">Number of Teams</label>
                  <input
                    type="number"
                    min={2}
                    max={25}
                    value={teamCount}
                    onChange={(e) => setTeamCount(Math.max(2, Number(e.target.value) || 2))}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-bg-secondary/40 text-xs font-bold"
                  />
                </div>
              ) : mode === 'groups' ? (
                <div>
                  <label className="block text-[11px] font-semibold text-text-secondary mb-0.5">Members per Group</label>
                  <input
                    type="number"
                    min={2}
                    max={50}
                    value={groupSize}
                    onChange={(e) => setGroupSize(Math.max(2, Number(e.target.value) || 2))}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-bg-secondary/40 text-xs font-bold"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] font-semibold text-text-secondary mb-0.5">How many to pick?</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={pickCount}
                    onChange={(e) => setPickCount(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-bg-secondary/40 text-xs font-bold"
                  />
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="p-2 rounded-lg bg-red-500/10 border border-red-500/30 text-red-700 dark:text-red-300 text-xs font-semibold">
              {error}
            </div>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              onClick={runPicker}
              className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-accent text-white text-sm font-extrabold hover:opacity-95 cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              {mode === 'teams' ? 'Generate Teams' : mode === 'groups' ? 'Make Groups' : 'Pick Randomly'}
            </button>
            <button
              type="button"
              onClick={() => {
                setResults([]);
                setTeamResults([]);
                setExcludedSet([]);
                setError(null);
              }}
              className="px-3 py-2.5 rounded-xl border border-border bg-surface text-text-secondary hover:text-text-primary cursor-pointer"
              title="Reset output"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
          <p className="text-[10.5px] text-text-muted text-center">
            Uses browser <code>crypto.getRandomValues</code> for unbiased random selection.
          </p>
        </section>

        {/* Center: Results */}
        <section className="bg-surface border border-border rounded-xl p-4 space-y-3 min-h-[340px]">
          <div className="flex items-center justify-between border-b border-border pb-2">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-text-secondary">Result</h2>
            {results.length > 0 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={copyResults}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border text-[11px] font-bold cursor-pointer"
                >
                  {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() => exportFile('csv')}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border text-[11px] font-bold cursor-pointer"
                >
                  <Download className="w-3 h-3" /> CSV
                </button>
                <button
                  type="button"
                  onClick={() => exportFile('txt')}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border text-[11px] font-bold cursor-pointer"
                >
                  <Download className="w-3 h-3" /> TXT
                </button>
              </div>
            )}
          </div>

          {results.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center text-text-muted gap-2">
              <Sparkles className="w-8 h-8 opacity-40" />
              <p className="text-xs">Click <strong>Pick Randomly</strong> to generate your result.</p>
            </div>
          ) : teamResults.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {teamResults.map((members, idx) => (
                <div key={idx} className="rounded-xl border border-border bg-bg-secondary/35 p-3 space-y-1.5">
                  <div className="text-xs font-extrabold text-accent">
                    {mode === 'teams' ? `Team ${idx + 1}` : `Group ${idx + 1}`} ({members.length})
                  </div>
                  <ul className="space-y-0.5 text-xs text-text-primary">
                    {members.map((m, mi) => (
                      <li key={mi} className="flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-accent/70 shrink-0" />
                        <span>{m}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-2">
              {results.map((r, i) => (
                <div
                  key={i}
                  className="px-4 py-3 rounded-xl border border-accent/30 bg-accent/5 flex items-center gap-3"
                >
                  <span className="w-7 h-7 rounded-full bg-accent text-white text-xs font-black flex items-center justify-center shrink-0">
                    {i + 1}
                  </span>
                  <span className="text-lg font-extrabold text-text-primary break-words">{r}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Right: History */}
        <section className="bg-surface border border-border rounded-xl p-3 space-y-2.5">
          <div className="flex items-center justify-between border-b border-border pb-2">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-text-secondary">
              History ({history.length})
            </h2>
            {history.length > 0 && (
              <button
                type="button"
                onClick={() => setHistory([])}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" /> Clear
              </button>
            )}
          </div>
          {history.length === 0 ? (
            <p className="text-xs text-text-muted py-6 text-center">Saved locally in your browser.</p>
          ) : (
            <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
              {history.map((h) => (
                <div key={h.id} className="p-2 rounded-lg border border-border bg-bg-secondary/30 text-xs space-y-0.5">
                  <div className="font-bold text-text-primary">{h.summary}</div>
                  <div className="text-[11px] text-text-secondary line-clamp-2">{h.results.join(', ')}</div>
                  <div className="text-[10px] text-text-muted">{h.timestamp}</div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
