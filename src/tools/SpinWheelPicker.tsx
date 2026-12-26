import { useEffect, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import {
  Plus,
  Trash2,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  Copy,
  Check,
  RotateCcw,
  Shuffle,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { cryptoShuffle, pickRandomIndex } from './studio-shared/exportEngine';

interface WheelEntry {
  id: string;
  label: string;
  weight: number;
  color: string;
}

interface SpinHistoryItem {
  id: string;
  label: string;
  mode: string;
  timestamp: string;
}

const PALETTE = [
  '#2563eb', '#e11d48', '#059669', '#d97706', '#7c3aed',
  '#0891b2', '#db2777', '#65a30d', '#ea580c', '#4f46e5',
  '#0d9488', '#dc2626',
];

const PRESETS: Record<string, { label: string; items: string[] }> = {
  lucky: { label: 'Lucky Draw', items: ['Grand Prize', 'Bonus Voucher', 'Gift Hamper', 'Cashback ₹500', 'Free Shipping', 'Try Again', 'Mystery Box', 'Discount 20%'] },
  giveaway: { label: 'Giveaway', items: ['Entry #101', 'Entry #102', 'Entry #103', 'Entry #104', 'Entry #105', 'Entry #106'] },
  classroom: { label: 'Classroom', items: ['Aarav', 'Diya', 'Kabir', 'Meera', 'Rohan', 'Sneha', 'Vivaan', 'Ananya'] },
  teams: { label: 'Team Selector', items: ['Team Alpha', 'Team Bravo', 'Team Gamma', 'Team Delta'] },
  food: { label: 'Food Decision', items: ['Biryani', 'Pizza', 'Dosa', 'Paneer Tikka', 'Burger', 'Chole Bhature', 'Pasta', 'Momos'] },
  numbers: { label: 'Number Picker', items: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'] },
  yesno: { label: 'Yes / No', items: ['YES', 'NO', 'YES', 'NO', 'MAYBE', 'ASK AGAIN'] },
};

const STORAGE_KEY = 'lyt_spin_wheel_v1';

function buildEntries(labels: string[]): WheelEntry[] {
  return labels.map((label, i) => ({
    id: `w-${i}-${label}`,
    label,
    weight: 1,
    color: PALETTE[i % PALETTE.length],
  }));
}

export default function SpinWheelPicker() {
  const [entries, setEntries] = useState<WheelEntry[]>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.entries) && parsed.entries.length >= 2) return parsed.entries;
      }
    } catch {
      // Ignore storage error
    }
    return buildEntries(PRESETS.lucky.items);
  });

  const [history, setHistory] = useState<SpinHistoryItem[]>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.history)) return parsed.history;
      }
    } catch {
      // Ignore storage error
    }
    return [];
  });

  const [weightedMode, setWeightedMode] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [newLabel, setNewLabel] = useState('');
  const [bulkText, setBulkText] = useState('');
  const [showBulk, setShowBulk] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [rotationDeg, setRotationDeg] = useState(0);
  const [winner, setWinner] = useState<WheelEntry | null>(null);
  const [winnerIndex, setWinnerIndex] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [spinDuration, setSpinDuration] = useState(4.5);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ entries, history: history.slice(0, 50) }));
    } catch {
      // Ignore storage quota error
    }
  }, [entries, history]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const totalWeight = entries.reduce((sum, e) => sum + (weightedMode ? Math.max(0.1, e.weight) : 1), 0);

  // Draw crisp wheel on Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = 500;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = size / 2;
    const cy = size / 2;
    const r = size / 2 - 14;

    ctx.clearRect(0, 0, size, size);

    // Outer metallic ring
    ctx.beginPath();
    ctx.arc(cx, cy, r + 8, 0, Math.PI * 2);
    ctx.fillStyle = '#0f172a';
    ctx.fill();

    if (entries.length === 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = '#e2e8f0';
      ctx.fill();
      ctx.fillStyle = '#475569';
      ctx.font = 'bold 18px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Add entries to spin', cx, cy);
      return;
    }

    const baseRad = (rotationDeg * Math.PI) / 180;
    let startAngle = baseRad - Math.PI / 2;

    entries.forEach((entry) => {
      const w = weightedMode ? Math.max(0.1, entry.weight) : 1;
      const slice = (w / totalWeight) * Math.PI * 2;
      const endAngle = startAngle + slice;

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, startAngle, endAngle);
      ctx.closePath();
      ctx.fillStyle = entry.color;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = entries.length > 30 ? 1 : 2.2;
      ctx.stroke();

      // Label text
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(startAngle + slice / 2);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      const maxFont = entries.length > 24 ? 10 : entries.length > 14 ? 13 : entries.length > 8 ? 15 : 18;
      ctx.font = `700 ${maxFont}px system-ui, sans-serif`;
      const display = entry.label.length > 18 ? `${entry.label.slice(0, 17)}…` : entry.label;
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 3;
      ctx.fillText(display, r - 18, 0);
      ctx.restore();

      startAngle = endAngle;
    });

    // Rim pegs
    entries.forEach((_, idx) => {
      const a = baseRad - Math.PI / 2 + (idx / entries.length) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * (r + 4), cy + Math.sin(a) * (r + 4), 2.5, 0, Math.PI * 2);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
    });

    // Center hub
    ctx.beginPath();
    ctx.arc(cx, cy, 34, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#0f172a';
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.font = '800 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SPIN', cx, cy);
  }, [entries, rotationDeg, weightedMode, totalWeight]);

  const ensureAudio = () => {
    if (!soundOn) return null;
    try {
      if (!audioCtxRef.current) {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (Ctx) audioCtxRef.current = new Ctx();
      }
      if (audioCtxRef.current?.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
      return audioCtxRef.current;
    } catch {
      return null;
    }
  };

  const playTick = () => {
    const ctx = ensureAudio();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(220, ctx.currentTime + 0.045);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.05);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.055);
  };

  const playWin = () => {
    const ctx = ensureAudio();
    if (!ctx) return;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const t = ctx.currentTime + i * 0.09;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.11, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  };

  const spin = () => {
    if (spinning || entries.length < 2) return;
    ensureAudio();
    setWinner(null);
    setSpinning(true);

    const weights = entries.map((e) => (weightedMode ? Math.max(0.1, e.weight) : 1));
    const chosenIdx = pickRandomIndex(weights, weightedMode);
    const totalW = weights.reduce((a, b) => a + b, 0);

    // Angle span of chosen slice relative to wheel top (0 deg)
    let cumDeg = 0;
    for (let i = 0; i < chosenIdx; i++) {
      cumDeg += (weights[i] / totalW) * 360;
    }
    const sliceDeg = (weights[chosenIdx] / totalW) * 360;
    const targetOffsetInsideSlice = cumDeg + sliceDeg * (0.2 + Math.random() * 0.6);

    // Pointer sits at top (12 o'clock = 0 deg after our -PI/2 base offset)
    const desiredMod = (360 - (targetOffsetInsideSlice % 360)) % 360;
    const startRot = rotationDeg;
    const currentMod = ((startRot % 360) + 360) % 360;
    const deltaMod = (desiredMod - currentMod + 360) % 360;
    const extraSpins = 360 * 6;
    const targetRot = startRot + extraSpins + deltaMod;

    const durationMs = spinDuration * 1000;
    const startTime = performance.now();
    let lastBucket = -1;

    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      // Smooth cubic-quint ease-out
      const eased = 1 - Math.pow(1 - t, 4);
      const curr = startRot + (targetRot - startRot) * eased;
      setRotationDeg(curr);

      const bucket = Math.floor((((curr % 360) + 360) % 360) / (360 / Math.max(1, entries.length)));
      if (bucket !== lastBucket && t < 0.96) {
        lastBucket = bucket;
        playTick();
      }

      if (t < 1) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        setSpinning(false);
        const winEntry = entries[chosenIdx];
        setWinner(winEntry);
        setWinnerIndex(chosenIdx);
        setHistory((prev) => [
          {
            id: `h-${Date.now()}`,
            label: winEntry.label,
            mode: weightedMode ? 'Weighted' : 'Equal',
            timestamp: new Date().toLocaleTimeString(),
          },
          ...prev,
        ].slice(0, 50));
        playWin();
        try {
          confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
        } catch {
          // Ignore confetti errors on unsupported browsers
        }
      }
    };
    rafRef.current = requestAnimationFrame(step);
  };

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const addEntry = () => {
    const clean = newLabel.trim();
    if (!clean) return;
    setEntries((prev) => [
      ...prev,
      { id: `w-${Date.now()}-${prev.length}`, label: clean, weight: 1, color: PALETTE[prev.length % PALETTE.length] },
    ]);
    setNewLabel('');
  };

  const applyBulk = () => {
    const lines = bulkText
      .split(/\r?\n|,/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    setEntries(buildEntries(lines));
    setShowBulk(false);
    setBulkText('');
    setWinner(null);
  };

  const removeWinner = () => {
    if (winnerIndex === null) return;
    setEntries((prev) => prev.filter((_, i) => i !== winnerIndex));
    setWinner(null);
    setWinnerIndex(null);
  };

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const copyResults = async () => {
    const text = history.map((h, i) => `${i + 1}. ${h.label} (${h.mode}, ${h.timestamp})`).join('\n');
    try {
      await navigator.clipboard.writeText(text || (winner ? winner.label : ''));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div
      ref={containerRef}
      className={`space-y-4 ${isFullscreen ? 'bg-bg-primary p-6 overflow-auto min-h-screen' : ''}`}
    >
      {/* Top Controls & Presets */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-bg-secondary/60 border border-border rounded-xl p-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {Object.entries(PRESETS).map(([key, preset]) => (
            <button
              key={key}
              type="button"
              disabled={spinning}
              onClick={() => {
                setEntries(buildEntries(preset.items));
                setWinner(null);
              }}
              className="px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-semibold hover:border-accent hover:text-accent cursor-pointer disabled:opacity-50"
            >
              {preset.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSoundOn((s) => !s)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-semibold cursor-pointer"
          >
            {soundOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{soundOn ? 'Sound On' : 'Muted'}</span>
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-semibold cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{isFullscreen ? 'Exit' : 'Fullscreen'}</span>
          </button>
        </div>
      </div>

      {/* Main 3-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-[290px_minmax(0,1fr)_270px] gap-4 items-start">
        {/* Left: Entries & Weights */}
        <section className="bg-surface border border-border rounded-xl p-3 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-text-secondary">
              Entries ({entries.length})
            </h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setEntries((p) => cryptoShuffle(p))}
                className="p-1 rounded border border-border hover:border-accent cursor-pointer"
                title="Shuffle entries"
              >
                <Shuffle className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setShowBulk((b) => !b)}
                className="text-[11px] font-bold text-accent hover:underline cursor-pointer"
              >
                {showBulk ? 'Cancel Bulk' : 'Bulk Paste'}
              </button>
            </div>
          </div>

          {showBulk ? (
            <div className="space-y-2">
              <textarea
                rows={6}
                placeholder="Paste one entry per line (or comma separated)..."
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                className="w-full p-2 rounded-lg border border-border bg-bg-secondary/40 text-xs"
              />
              <button
                type="button"
                onClick={applyBulk}
                className="w-full py-1.5 rounded-lg bg-accent text-white text-xs font-bold cursor-pointer"
              >
                Replace Wheel Entries
              </button>
            </div>
          ) : (
            <>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  placeholder="Add name or prize..."
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addEntry()}
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-border bg-bg-secondary/40 text-xs"
                />
                <button
                  type="button"
                  onClick={addEntry}
                  className="px-2.5 py-1.5 rounded-lg bg-accent text-white font-bold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <div className="p-2 rounded-lg bg-bg-secondary/50 border border-border space-y-1.5 text-xs">
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="font-bold text-text-primary">Weighted Mode</span>
                  <input
                    type="checkbox"
                    checked={weightedMode}
                    onChange={(e) => setWeightedMode(e.target.checked)}
                  />
                </label>
                <p className="text-[10.5px] text-text-muted leading-snug">
                  {weightedMode
                    ? 'Active: Custom weights control each slice size and probability.'
                    : 'Off: Equal probability for every entry using cryptographic randomness.'}
                </p>
              </div>

              <div className="space-y-1.5 max-h-[360px] overflow-y-auto pr-1">
                {entries.map((entry, idx) => (
                  <div key={entry.id} className="flex items-center gap-1.5 bg-bg-secondary/30 border border-border rounded-lg p-1.5">
                    <input
                      type="color"
                      value={entry.color}
                      onChange={(e) =>
                        setEntries((prev) => prev.map((x, i) => (i === idx ? { ...x, color: e.target.value } : x)))
                      }
                      className="w-6 h-6 rounded shrink-0 cursor-pointer"
                    />
                    <input
                      type="text"
                      value={entry.label}
                      onChange={(e) =>
                        setEntries((prev) => prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))
                      }
                      className="flex-1 min-w-0 bg-transparent text-xs font-medium text-text-primary outline-none"
                    />
                    {weightedMode && (
                      <input
                        type="number"
                        min={0.5}
                        max={100}
                        step={0.5}
                        value={entry.weight}
                        onChange={(e) =>
                          setEntries((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, weight: Math.max(0.5, Number(e.target.value) || 1) } : x))
                          )
                        }
                        title="Probability weight"
                        className="w-12 px-1 py-0.5 rounded border border-border bg-surface text-[11px] tabular-nums text-center"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => setEntries((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-text-muted hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>

        {/* Center: Live Wheel */}
        <section className="bg-bg-secondary/40 border border-border rounded-xl p-4 sm:p-6 flex flex-col items-center justify-center gap-4">
          <div className="relative flex items-center justify-center w-full max-w-[440px] aspect-square">
            {/* Top Pointer Arrow */}
            <div
              className="absolute -top-2 left-1/2 -translate-x-1/2 z-20 drop-shadow-md"
              style={{
                width: 0,
                height: 0,
                borderLeft: '16px solid transparent',
                borderRight: '16px solid transparent',
                borderTop: '30px solid #e11d48',
              }}
            />
            <canvas
              ref={canvasRef}
              onClick={spin}
              className="w-full h-full cursor-pointer select-none"
              aria-label="Spin wheel"
            />
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              disabled={spinning || entries.length < 2}
              onClick={spin}
              className="inline-flex items-center gap-2 px-7 py-3 rounded-xl bg-accent text-white text-sm font-extrabold shadow-md hover:opacity-95 disabled:opacity-50 cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              {spinning ? 'Spinning...' : 'SPIN THE WHEEL'}
            </button>
            <button
              type="button"
              disabled={spinning}
              onClick={() => {
                setEntries(buildEntries(PRESETS.lucky.items));
                setHistory([]);
                setWinner(null);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-3 rounded-xl border border-border bg-surface text-xs font-bold cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </button>
          </div>

          {winner && (
            <div className="w-full max-w-md rounded-xl border-2 border-emerald-500/60 bg-emerald-500/10 p-4 text-center space-y-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                <Trophy className="w-4 h-4" /> Winner Selected
              </div>
              <div className="text-2xl font-black text-text-primary break-words">{winner.label}</div>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={spin}
                  className="px-3 py-1.5 rounded-lg bg-accent text-white text-xs font-bold cursor-pointer"
                >
                  Spin Again
                </button>
                <button
                  type="button"
                  onClick={removeWinner}
                  className="px-3 py-1.5 rounded-lg border border-red-400 text-red-600 text-xs font-bold cursor-pointer"
                >
                  Remove Winner
                </button>
                <button
                  type="button"
                  onClick={copyResults}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border bg-surface text-xs font-bold cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          )}

          <div className="flex items-center gap-3 text-xs text-text-secondary">
            <span>Spin Speed:</span>
            <input
              type="range"
              min={2}
              max={8}
              step={0.5}
              value={spinDuration}
              onChange={(e) => setSpinDuration(Number(e.target.value))}
            />
            <span className="tabular-nums font-semibold">{spinDuration}s</span>
          </div>
          <p className="text-[11px] text-text-muted text-center">
            Mode: <strong>{weightedMode ? 'Weighted Probability' : 'Equal Probability'}</strong> • Fair selection via browser <code>crypto.getRandomValues</code>.
          </p>
        </section>

        {/* Right: Winner History */}
        <section className="bg-surface border border-border rounded-xl p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-text-secondary">
              Winner History ({history.length})
            </h2>
            {history.length > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={copyResults}
                  className="text-[11px] font-bold text-accent hover:underline cursor-pointer"
                >
                  {copied ? 'Copied' : 'Copy All'}
                </button>
                <button
                  type="button"
                  onClick={() => setHistory([])}
                  className="text-[11px] font-bold text-red-600 hover:underline cursor-pointer"
                >
                  Clear
                </button>
              </div>
            )}
          </div>
          {history.length === 0 ? (
            <p className="text-xs text-text-muted py-6 text-center">Spin the wheel to record winners here.</p>
          ) : (
            <div className="space-y-1.5 max-h-[420px] overflow-y-auto pr-1">
              {history.map((item, idx) => (
                <div key={item.id} className="p-2 rounded-lg border border-border bg-bg-secondary/30 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-bold text-text-primary truncate">
                      #{history.length - idx} {item.label}
                    </div>
                    <div className="text-[10px] text-text-muted">
                      {item.mode} • {item.timestamp}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
