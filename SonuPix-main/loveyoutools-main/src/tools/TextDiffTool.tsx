import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, Check, Copy, Download, Trash2, Upload } from 'lucide-react';

interface DiffLine {
  type: 'equal' | 'add' | 'remove';
  leftLine?: number;
  rightLine?: number;
  text: string;
}

function computeLineDiff(leftLines: string[], rightLines: string[], ignoreWhitespace: boolean, ignoreCase: boolean): DiffLine[] {
  const norm = (s: string) => {
    let v = ignoreWhitespace ? s.replace(/\s+/g, ' ').trim() : s;
    if (ignoreCase) v = v.toLowerCase();
    return v;
  };

  const n = leftLines.length;
  const m = rightLines.length;

  // Guard huge files cleanly by falling back to quick hash alignment if > 1200x1200
  if (n * m > 1_200_000) {
    const out: DiffLine[] = [];
    const max = Math.max(n, m);
    for (let i = 0; i < max; i++) {
      if (i < n && i < m && norm(leftLines[i]) === norm(rightLines[i])) {
        out.push({ type: 'equal', leftLine: i + 1, rightLine: i + 1, text: rightLines[i] });
      } else {
        if (i < n) out.push({ type: 'remove', leftLine: i + 1, text: leftLines[i] });
        if (i < m) out.push({ type: 'add', rightLine: i + 1, text: rightLines[i] });
      }
    }
    return out;
  }

  // LCS DP table
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    const ni = norm(leftLines[i]);
    for (let j = m - 1; j >= 0; j--) {
      if (ni === norm(rightLines[j])) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (norm(leftLines[i]) === norm(rightLines[j])) {
      out.push({ type: 'equal', leftLine: i + 1, rightLine: j + 1, text: rightLines[j] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ type: 'remove', leftLine: i + 1, text: leftLines[i] });
      i++;
    } else {
      out.push({ type: 'add', rightLine: j + 1, text: rightLines[j] });
      j++;
    }
  }
  while (i < n) {
    out.push({ type: 'remove', leftLine: i + 1, text: leftLines[i] });
    i++;
  }
  while (j < m) {
    out.push({ type: 'add', rightLine: j + 1, text: rightLines[j] });
    j++;
  }
  return out;
}

export default function TextDiffTool() {
  const [original, setOriginal] = useState(`server {
  listen 80;
  server_name example.com;
  root /var/www/app;
  index index.html;
  gzip off;
}`);
  const [modified, setModified] = useState(`server {
  listen 443 ssl http2;
  server_name example.com www.example.com;
  root /var/www/app/dist;
  index index.html;
  gzip on;
  add_header X-Frame-Options SAMEORIGIN;
}`);
  const [viewMode, setViewMode] = useState<'split' | 'unified'>('split');
  const [ignoreWhitespace, setIgnoreWhitespace] = useState(false);
  const [ignoreCase, setIgnoreCase] = useState(false);
  const [showOnlyChanges, setShowOnlyChanges] = useState(false);
  const [copied, setCopied] = useState(false);

  const diffRows = useMemo(() => {
    const left = original.split(/\r?\n/);
    const right = modified.split(/\r?\n/);
    return computeLineDiff(left, right, ignoreWhitespace, ignoreCase);
  }, [original, modified, ignoreWhitespace, ignoreCase]);

  const stats = useMemo(() => {
    let added = 0;
    let removed = 0;
    let unchanged = 0;
    diffRows.forEach((r) => {
      if (r.type === 'add') added++;
      else if (r.type === 'remove') removed++;
      else unchanged++;
    });
    return { added, removed, unchanged };
  }, [diffRows]);

  const splitPairs = useMemo(() => {
    const pairs: Array<{ left: DiffLine | null; right: DiffLine | null }> = [];
    let i = 0;
    while (i < diffRows.length) {
      const cur = diffRows[i];
      if (cur.type === 'equal') {
        pairs.push({ left: cur, right: cur });
        i++;
      } else if (cur.type === 'remove') {
        const removals: DiffLine[] = [];
        while (i < diffRows.length && diffRows[i].type === 'remove') {
          removals.push(diffRows[i]);
          i++;
        }
        const additions: DiffLine[] = [];
        while (i < diffRows.length && diffRows[i].type === 'add') {
          additions.push(diffRows[i]);
          i++;
        }
        const max = Math.max(removals.length, additions.length);
        for (let k = 0; k < max; k++) {
          pairs.push({ left: removals[k] || null, right: additions[k] || null });
        }
      } else {
        pairs.push({ left: null, right: cur });
        i++;
      }
    }
    return showOnlyChanges ? pairs.filter((p) => p.left?.type !== 'equal') : pairs;
  }, [diffRows, showOnlyChanges]);

  const unifiedText = useMemo(
    () =>
      diffRows
        .map((r) => (r.type === 'add' ? `+ ${r.text}` : r.type === 'remove' ? `- ${r.text}` : `  ${r.text}`))
        .join('\n'),
    [diffRows]
  );

  const handleDownloadPatch = () => {
    const patch = `--- original\n+++ modified\n${unifiedText}\n`;
    const blob = new Blob([patch], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'changes.diff';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  return (
    <div className="space-y-5">
      <div className="bg-surface border border-border rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-xl bg-bg-secondary p-1 border border-border">
            <button
              type="button"
              onClick={() => setViewMode('split')}
              className={`px-3 py-1.5 rounded-lg font-semibold ${viewMode === 'split' ? 'bg-accent text-white' : 'text-text-secondary'}`}
            >
              Side-by-Side
            </button>
            <button
              type="button"
              onClick={() => setViewMode('unified')}
              className={`px-3 py-1.5 rounded-lg font-semibold ${viewMode === 'unified' ? 'bg-accent text-white' : 'text-text-secondary'}`}
            >
              Unified Diff
            </button>
          </div>

          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={ignoreWhitespace}
              onChange={(e) => setIgnoreWhitespace(e.target.checked)}
              className="accent-accent"
            />
            Ignore whitespace
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={ignoreCase}
              onChange={(e) => setIgnoreCase(e.target.checked)}
              className="accent-accent"
            />
            Ignore case
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={showOnlyChanges}
              onChange={(e) => setShowOnlyChanges(e.target.checked)}
              className="accent-accent"
            />
            Only changed lines
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const tmp = original;
              setOriginal(modified);
              setModified(tmp);
            }}
            className="btn bs text-xs py-1.5 px-3 gap-1.5"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" /> Swap
          </button>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(unifiedText);
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            }}
            className="btn bs text-xs py-1.5 px-3 gap-1.5"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            Copy Patch
          </button>
          <button type="button" onClick={handleDownloadPatch} className="btn bp text-xs py-1.5 px-3 gap-1.5">
            <Download className="w-3.5 h-3.5" /> Export .diff
          </button>
        </div>
      </div>

      {/* Inputs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="fg">
          <div className="flex items-center justify-between mb-1.5">
            <label className="fl mb-0">Original Text</label>
            <div className="flex items-center gap-2">
              <label className="text-xs text-accent cursor-pointer flex items-center gap-1 font-semibold">
                <Upload className="w-3.5 h-3.5" /> Load file
                <input
                  type="file"
                  accept=".txt,.json,.js,.ts,.css,.html,.md,.csv,.xml,.sql,.log"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) f.text().then(setOriginal);
                    e.target.value = '';
                  }}
                />
              </label>
              <button type="button" onClick={() => setOriginal('')} className="text-xs text-text-muted hover:text-red-500">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <textarea
            value={original}
            onChange={(e) => setOriginal(e.target.value)}
            className="fta min-h-[190px] font-mono text-xs"
            spellCheck={false}
          />
        </div>

        <div className="fg">
          <div className="flex items-center justify-between mb-1.5">
            <label className="fl mb-0">Changed Text</label>
            <div className="flex items-center gap-2">
              <label className="text-xs text-accent cursor-pointer flex items-center gap-1 font-semibold">
                <Upload className="w-3.5 h-3.5" /> Load file
                <input
                  type="file"
                  accept=".txt,.json,.js,.ts,.css,.html,.md,.csv,.xml,.sql,.log"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) f.text().then(setModified);
                    e.target.value = '';
                  }}
                />
              </label>
              <button type="button" onClick={() => setModified('')} className="text-xs text-text-muted hover:text-red-500">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <textarea
            value={modified}
            onChange={(e) => setModified(e.target.value)}
            className="fta min-h-[190px] font-mono text-xs"
            spellCheck={false}
          />
        </div>
      </div>

      {/* Summary Badges */}
      <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
        <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-600">+ {stats.added} added</span>
        <span className="px-2.5 py-1 rounded-full bg-red-500/15 text-red-600">- {stats.removed} removed</span>
        <span className="px-2.5 py-1 rounded-full bg-bg-secondary text-text-secondary border border-border">
          {stats.unchanged} unchanged lines
        </span>
      </div>

      {/* Rendered Diff Output */}
      <div className="border border-border rounded-2xl overflow-hidden bg-surface font-mono text-xs">
        {viewMode === 'split' ? (
          <div className="overflow-x-auto max-h-[420px]">
            <table className="w-full border-collapse">
              <tbody>
                {splitPairs.length === 0 ? (
                  <tr>
                    <td className="p-6 text-center text-text-muted">No differences found.</td>
                  </tr>
                ) : (
                  splitPairs.map((pair, idx) => (
                    <tr key={idx} className="border-b border-border/40">
                      <td className="w-9 px-2 py-1 text-right text-[10px] text-text-muted bg-bg-secondary/50 select-none border-r border-border/50">
                        {pair.left?.leftLine ?? ''}
                      </td>
                      <td
                        className={`w-1/2 px-2.5 py-1 whitespace-pre-wrap break-all border-r border-border ${
                          pair.left?.type === 'remove'
                            ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                            : !pair.left
                              ? 'bg-bg-secondary/30'
                              : ''
                        }`}
                      >
                        {pair.left ? `${pair.left.type === 'remove' ? '- ' : '  '}${pair.left.text}` : ''}
                      </td>
                      <td className="w-9 px-2 py-1 text-right text-[10px] text-text-muted bg-bg-secondary/50 select-none border-r border-border/50">
                        {pair.right?.rightLine ?? ''}
                      </td>
                      <td
                        className={`w-1/2 px-2.5 py-1 whitespace-pre-wrap break-all ${
                          pair.right?.type === 'add'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : !pair.right
                              ? 'bg-bg-secondary/30'
                              : ''
                        }`}
                      >
                        {pair.right ? `${pair.right.type === 'add' ? '+ ' : '  '}${pair.right.text}` : ''}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-auto max-h-[420px]">
            {(showOnlyChanges ? diffRows.filter((r) => r.type !== 'equal') : diffRows).map((r, idx) => (
              <div
                key={idx}
                className={`flex items-start px-3 py-1 border-b border-border/30 whitespace-pre-wrap break-all ${
                  r.type === 'add'
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : r.type === 'remove'
                      ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                      : ''
                }`}
              >
                <span className="w-8 shrink-0 text-[10px] text-text-muted select-none">{r.leftLine ?? ''}</span>
                <span className="w-8 shrink-0 text-[10px] text-text-muted select-none">{r.rightLine ?? ''}</span>
                <span className="w-5 shrink-0 font-bold select-none">
                  {r.type === 'add' ? '+' : r.type === 'remove' ? '-' : ' '}
                </span>
                <span className="flex-1">{r.text}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
