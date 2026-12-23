import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Check,
  Copy,
  Download,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';

function downloadCsvOrText(content: string, filename: string, bom = false) {
  const blob = new Blob([(bom ? '\uFEFF' : '') + content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function parseDelimitedText(text: string, delimiter = ','): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const s = text.replace(/^\uFEFF/, '');

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const next = s[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(cell);
        cell = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function stringifyDelimited(rows: string[][], delimiter = ','): string {
  const esc = (v: string) =>
    v.includes('"') || v.includes('\n') || v.includes('\r') || v.includes(delimiter)
      ? `"${v.replace(/"/g, '""')}"`
      : v;
  return rows.map((r) => r.map(esc).join(delimiter)).join('\n');
}

/* ---------------- 1. CSV DATA CLEANER ---------------- */
function CsvDataCleanerTool() {
  const [rawCsv, setRawCsv] = useState(`  Name ,  Email  , City ,  Amount , Status
"  Aarav   Sharma ", AARAV@EXAMPLE.COM , " mumbai ", " 12,500 ", active
,,,
"Priya Nair", priya@example.com, "", , pending
"  Aarav   Sharma ", aarav@example.com , "Mumbai ", "12500", active
"Rohan Verma", rohan@example.com , "<b>Delhi</b>", " 8,200 ", `);

  const [delimiter, setDelimiter] = useState<',' | ';' | '\t'>(',');
  const [trimCells, setTrimCells] = useState(true);
  const [collapseSpaces, setCollapseSpaces] = useState(true);
  const [removeEmptyRows, setRemoveEmptyRows] = useState(true);
  const [stripHtml, setStripHtml] = useState(true);
  const [deduplicate, setDeduplicate] = useState(true);
  const [caseMode, setCaseMode] = useState<'none' | 'title' | 'lower' | 'upper'>('none');
  const [fillMissing, setFillMissing] = useState('N/A');
  const [lowercaseEmails, setLowercaseEmails] = useState(true);
  const [copied, setCopied] = useState(false);

  const cleaned = useMemo(() => {
    const parsed = parseDelimitedText(rawCsv, delimiter);
    if (parsed.length === 0) return { rows: [] as string[][], csv: '', stats: { origRows: 0, finalRows: 0, cellsModified: 0 } };

    const maxCols = Math.max(...parsed.map((r) => r.length), 1);
    let cellsModified = 0;

    const cleanCell = (val: string, rowIdx: number) => {
      let next = val;
      if (stripHtml) next = next.replace(/<[^>]*>/g, '');
      if (trimCells) next = next.trim();
      if (collapseSpaces) next = next.replace(/[ \t]{2,}/g, ' ');

      if (rowIdx > 0) {
        if (lowercaseEmails && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next)) {
          next = next.toLowerCase();
        } else if (caseMode === 'lower') {
          next = next.toLowerCase();
        } else if (caseMode === 'upper') {
          next = next.toUpperCase();
        } else if (caseMode === 'title') {
          next = next.replace(/\w\S*/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
        }
        if (next === '' && fillMissing !== '') {
          next = fillMissing;
        }
      }
      if (next !== val) cellsModified++;
      return next;
    };

    let rows = parsed.map((r, rIdx) => {
      const padded = [...r, ...Array(Math.max(0, maxCols - r.length)).fill('')];
      return padded.map((c) => cleanCell(c, rIdx));
    });

    if (removeEmptyRows) {
      rows = rows.filter((r, idx) => idx === 0 || r.some((c) => c.trim() !== '' && c !== fillMissing));
    }

    if (deduplicate && rows.length > 1) {
      const seen = new Set<string>();
      const header = rows[0];
      const uniqueBody: string[][] = [];
      for (let i = 1; i < rows.length; i++) {
        const key = rows[i].map((c) => c.toLowerCase()).join('\u0001');
        if (!seen.has(key)) {
          seen.add(key);
          uniqueBody.push(rows[i]);
        }
      }
      rows = [header, ...uniqueBody];
    }

    return {
      rows,
      csv: stringifyDelimited(rows, delimiter),
      stats: { origRows: parsed.length, finalRows: rows.length, cellsModified },
    };
  }, [rawCsv, delimiter, trimCells, collapseSpaces, removeEmptyRows, stripHtml, deduplicate, caseMode, fillMissing, lowercaseEmails]);

  return (
    <div className="space-y-4">
      <div className="bg-surface border border-border rounded-2xl p-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <select value={delimiter} onChange={(e) => setDelimiter(e.target.value as ',' | ';' | '\t')} className="fi py-1.5 text-xs">
              <option value=",">Comma (,)</option>
              <option value=";">Semicolon (;)</option>
              <option value={'\t'}>Tab (TSV)</option>
            </select>
            <select value={caseMode} onChange={(e) => setCaseMode(e.target.value as typeof caseMode)} className="fi py-1.5 text-xs">
              <option value="none">Keep Casing</option>
              <option value="title">Title Case Cells</option>
              <option value="lower">lowercase Cells</option>
              <option value="upper">UPPERCASE Cells</option>
            </select>
            <div className="flex items-center gap-1.5">
              <span className="text-text-muted">Empty cells →</span>
              <input
                type="text"
                value={fillMissing}
                onChange={(e) => setFillMissing(e.target.value)}
                placeholder="Keep blank"
                className="fi py-1.5 text-xs w-24"
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label className="btn bs text-xs py-1.5 px-3 gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5" /> Upload CSV
              <input
                type="file"
                accept=".csv,.tsv,.txt"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) f.text().then(setRawCsv);
                  e.target.value = '';
                }}
              />
            </label>
            <button
              type="button"
              disabled={!cleaned.csv}
              onClick={() => downloadCsvOrText(cleaned.csv, 'cleaned-data.csv', true)}
              className="btn bp text-xs py-1.5 px-3 gap-1.5 disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" /> Download Clean CSV
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 pt-1">
          {[
            { label: 'Trim whitespace', val: trimCells, set: setTrimCells },
            { label: 'Collapse extra spaces', val: collapseSpaces, set: setCollapseSpaces },
            { label: 'Remove blank rows', val: removeEmptyRows, set: setRemoveEmptyRows },
            { label: 'Strip HTML tags', val: stripHtml, set: setStripHtml },
            { label: 'Normalize emails', val: lowercaseEmails, set: setLowercaseEmails },
            { label: 'Remove duplicate rows', val: deduplicate, set: setDeduplicate },
          ].map((opt) => (
            <label key={opt.label} className="flex items-center gap-1.5 cursor-pointer font-medium">
              <input type="checkbox" checked={opt.val} onChange={(e) => opt.set(e.target.checked)} className="accent-accent" />
              {opt.label}
            </label>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 fg">
          <div className="flex items-center justify-between mb-1.5">
            <label className="fl mb-0">Messy CSV Input ({cleaned.stats.origRows} rows)</label>
            <button type="button" onClick={() => setRawCsv('')} className="text-xs text-text-muted hover:text-red-500">
              Clear
            </button>
          </div>
          <textarea
            value={rawCsv}
            onChange={(e) => setRawCsv(e.target.value)}
            className="fta min-h-[340px] font-mono text-xs"
            spellCheck={false}
          />
        </div>

        <div className="lg:col-span-7 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="fl mb-0">
              Cleaned Preview ({cleaned.stats.finalRows} rows • {cleaned.stats.cellsModified} cell edits)
            </span>
            <button
              type="button"
              disabled={!cleaned.csv}
              onClick={() => {
                navigator.clipboard.writeText(cleaned.csv);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }}
              className="text-xs text-accent font-semibold flex items-center gap-1"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied CSV' : 'Copy CSV'}
            </button>
          </div>

          <div className="border border-border rounded-xl overflow-auto max-h-[340px] bg-surface">
            {cleaned.rows.length > 0 ? (
              <table className="w-full text-xs border-collapse">
                <thead className="sticky top-0 bg-bg-secondary border-b border-border">
                  <tr>
                    {cleaned.rows[0].map((h, i) => (
                      <th key={i} className="px-3 py-2 text-left font-bold border-r border-border whitespace-nowrap">
                        {h || `Col ${i + 1}`}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {cleaned.rows.slice(1, 150).map((r, ri) => (
                    <tr key={ri} className="border-b border-border/60">
                      {r.map((cell, ci) => (
                        <td key={ci} className="px-3 py-1.5 border-r border-border/60 whitespace-nowrap">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="p-8 text-center text-xs text-text-muted">Paste or upload CSV data to clean.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- 2. DUPLICATE ROW REMOVER ---------------- */
function DuplicateRowRemoverTool() {
  const [mode, setMode] = useState<'csv' | 'lines'>('csv');
  const [input, setInput] = useState(`ID,Email,Plan
101,alex@acme.com,Pro
102,sara@acme.com,Starter
103,ALEX@ACME.COM,Pro
104,dev@acme.com,Enterprise
105,sara@acme.com,Starter`);
  const [keyColIndex, setKeyColIndex] = useState<number>(-1); // -1 = all columns
  const [keepStrategy, setKeepStrategy] = useState<'first' | 'last' | 'unique-only'>('first');
  const [ignoreCase, setIgnoreCase] = useState(true);
  const [trimValues, setTrimValues] = useState(true);
  const [activeTab, setActiveTab] = useState<'cleaned' | 'removed'>('cleaned');
  const [copied, setCopied] = useState(false);

  const parsedCsv = useMemo(() => (mode === 'csv' ? parseDelimitedText(input, ',') : []), [input, mode]);
  const headers = parsedCsv[0] || [];

  const result = useMemo(() => {
    if (!input.trim()) return { cleanedText: '', removedText: '', total: 0, kept: 0, removedCount: 0 };

    const norm = (s: string) => {
      let v = trimValues ? s.trim() : s;
      if (ignoreCase) v = v.toLowerCase();
      return v;
    };

    if (mode === 'lines') {
      const lines = input.split(/\r?\n/).filter((l) => l.length > 0);
      const counts = new Map<string, number>();
      lines.forEach((l) => {
        const k = norm(l);
        counts.set(k, (counts.get(k) || 0) + 1);
      });

      const kept: string[] = [];
      const removed: string[] = [];

      if (keepStrategy === 'unique-only') {
        lines.forEach((l) => {
          if (counts.get(norm(l)) === 1) kept.push(l);
          else removed.push(l);
        });
      } else {
        const ordered = keepStrategy === 'last' ? [...lines].reverse() : lines;
        const seen = new Set<string>();
        ordered.forEach((l) => {
          const k = norm(l);
          if (!seen.has(k)) {
            seen.add(k);
            kept.push(l);
          } else {
            removed.push(l);
          }
        });
        if (keepStrategy === 'last') {
          kept.reverse();
          removed.reverse();
        }
      }

      return {
        cleanedText: kept.join('\n'),
        removedText: removed.join('\n'),
        total: lines.length,
        kept: kept.length,
        removedCount: removed.length,
      };
    }

    // CSV mode
    if (parsedCsv.length <= 1) {
      return { cleanedText: input, removedText: '', total: 0, kept: 0, removedCount: 0 };
    }
    const headerRow = parsedCsv[0];
    const body = parsedCsv.slice(1);
    const keyForRow = (row: string[]) =>
      keyColIndex >= 0 ? norm(row[keyColIndex] || '') : row.map(norm).join('\u0001');

    const counts = new Map<string, number>();
    body.forEach((r) => {
      const k = keyForRow(r);
      counts.set(k, (counts.get(k) || 0) + 1);
    });

    const keptRows: string[][] = [];
    const removedRows: string[][] = [];

    if (keepStrategy === 'unique-only') {
      body.forEach((r) => {
        if (counts.get(keyForRow(r)) === 1) keptRows.push(r);
        else removedRows.push(r);
      });
    } else {
      const ordered = keepStrategy === 'last' ? [...body].reverse() : body;
      const seen = new Set<string>();
      ordered.forEach((r) => {
        const k = keyForRow(r);
        if (!seen.has(k)) {
          seen.add(k);
          keptRows.push(r);
        } else {
          removedRows.push(r);
        }
      });
      if (keepStrategy === 'last') {
        keptRows.reverse();
        removedRows.reverse();
      }
    }

    return {
      cleanedText: stringifyDelimited([headerRow, ...keptRows], ','),
      removedText: removedRows.length > 0 ? stringifyDelimited([headerRow, ...removedRows], ',') : '',
      total: body.length,
      kept: keptRows.length,
      removedCount: removedRows.length,
    };
  }, [input, mode, parsedCsv, keyColIndex, keepStrategy, ignoreCase, trimValues]);

  return (
    <div className="space-y-4">
      <div className="bg-surface border border-border rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-xl bg-bg-secondary p-1 border border-border">
            <button
              type="button"
              onClick={() => setMode('csv')}
              className={`px-3 py-1.5 rounded-lg font-semibold ${mode === 'csv' ? 'bg-accent text-white' : 'text-text-secondary'}`}
            >
              CSV Columns Mode
            </button>
            <button
              type="button"
              onClick={() => setMode('lines')}
              className={`px-3 py-1.5 rounded-lg font-semibold ${mode === 'lines' ? 'bg-accent text-white' : 'text-text-secondary'}`}
            >
              Plain Lines Mode
            </button>
          </div>

          {mode === 'csv' && headers.length > 0 && (
            <select
              value={keyColIndex}
              onChange={(e) => setKeyColIndex(Number(e.target.value))}
              className="fi py-1.5 text-xs"
            >
              <option value={-1}>Match: All Columns</option>
              {headers.map((h, i) => (
                <option key={i} value={i}>
                  Match Column: {h || `Col ${i + 1}`}
                </option>
              ))}
            </select>
          )}

          <select
            value={keepStrategy}
            onChange={(e) => setKeepStrategy(e.target.value as typeof keepStrategy)}
            className="fi py-1.5 text-xs"
          >
            <option value="first">Keep First Occurrence</option>
            <option value="last">Keep Last Occurrence</option>
            <option value="unique-only">Drop All Duplicates</option>
          </select>

          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={ignoreCase} onChange={(e) => setIgnoreCase(e.target.checked)} className="accent-accent" />
            Ignore case
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={trimValues} onChange={(e) => setTrimValues(e.target.checked)} className="accent-accent" />
            Trim whitespace
          </label>
        </div>

        <button
          type="button"
          disabled={!result.cleanedText}
          onClick={() => downloadCsvOrText(result.cleanedText, mode === 'csv' ? 'deduplicated.csv' : 'deduplicated.txt')}
          className="btn bp text-xs py-1.5 px-3 gap-1.5 disabled:opacity-40"
        >
          <Download className="w-3.5 h-3.5" /> Export Unique
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="fg">
          <div className="flex items-center justify-between mb-1.5">
            <label className="fl mb-0">Input Data ({result.total} records)</label>
            <button type="button" onClick={() => setInput('')} className="text-xs text-text-muted hover:text-red-500">
              Clear
            </button>
          </div>
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            className="fta min-h-[340px] font-mono text-xs"
            spellCheck={false}
          />
        </div>

        <div className="fg">
          <div className="flex items-center justify-between mb-1.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('cleaned')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold ${
                  activeTab === 'cleaned' ? 'bg-emerald-500/15 text-emerald-600' : 'text-text-muted'
                }`}
              >
                Unique Kept ({result.kept})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('removed')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold ${
                  activeTab === 'removed' ? 'bg-red-500/15 text-red-500' : 'text-text-muted'
                }`}
              >
                Removed Duplicates ({result.removedCount})
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(activeTab === 'cleaned' ? result.cleanedText : result.removedText);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }}
              className="text-xs text-accent font-semibold flex items-center gap-1"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              Copy
            </button>
          </div>
          <textarea
            value={activeTab === 'cleaned' ? result.cleanedText : result.removedText || 'No duplicate rows detected.'}
            readOnly
            className="fta min-h-[340px] font-mono text-xs bg-bg-secondary"
            spellCheck={false}
          />
        </div>
      </div>
    </div>
  );
}

/* ---------------- 3. EXCEL FORMULA GENERATOR ---------------- */
type FormulaCategory = 'conditional' | 'lookup' | 'if_logic' | 'text' | 'date' | 'dynamic';

interface ConditionRule {
  id: string;
  range: string;
  op: '=' | '>' | '<' | '>=' | '<=' | '<>' | 'contains';
  value: string;
}

function formatExcelCriterion(op: ConditionRule['op'], val: string): string {
  const clean = val.trim();
  if (op === 'contains') return `"*${clean}*"`;
  const isNum = /^-?\d+(\.\d+)?$/.test(clean);
  if (op === '=') return isNum ? clean : `"${clean}"`;
  return `"${op}${clean}"`;
}

function ExcelFormulaGeneratorTool() {
  const [category, setCategory] = useState<FormulaCategory>('conditional');
  const [platform, setPlatform] = useState<'excel' | 'sheets'>('excel');
  const [condFunc, setCondFunc] = useState<'SUMIFS' | 'COUNTIFS' | 'AVERAGEIFS'>('SUMIFS');
  const [targetRange, setTargetRange] = useState('C2:C100');
  const [rules, setRules] = useState<ConditionRule[]>([
    { id: 'r1', range: 'A2:A100', op: '=', value: 'Electronics' },
    { id: 'r2', range: 'B2:B100', op: '>=', value: '500' },
  ]);

  // Lookup state
  const [lookupMode, setLookupMode] = useState<'xlookup' | 'vlookup' | 'index_match'>('xlookup');
  const [lookupKey, setLookupKey] = useState('E2');
  const [lookupRange, setLookupRange] = useState('A2:A100');
  const [returnRange, setReturnRange] = useState('D2:D100');
  const [vlookupTable, setVlookupTable] = useState('A2:D100');
  const [vlookupCol, setVlookupCol] = useState(4);
  const [ifNotFound, setIfNotFound] = useState('Not Found');

  // IF logic state
  const [ifCell, setIfCell] = useState('B2');
  const [ifOp, setIfOp] = useState<'<' | '>' | '>=' | '='>('>=');
  const [ifThreshold, setIfThreshold] = useState('75');
  const [ifTrue, setIfTrue] = useState('Pass');
  const [ifFalse, setIfFalse] = useState('Review');

  // Text / Date / Dynamic state
  const [textOp, setTextOp] = useState<'textjoin' | 'clean_title' | 'extract_domain' | 'split_first'>('textjoin');
  const [textCell, setTextCell] = useState('A2');
  const [textCellEnd, setTextCellEnd] = useState('C2');
  const [dateOp, setDateOp] = useState<'days_between' | 'workdays' | 'age_years' | 'month_end'>('workdays');
  const [dateStart, setDateStart] = useState('A2');
  const [dateEnd, setDateEnd] = useState('B2');
  const [dynOp, setDynOp] = useState<'filter' | 'unique_sort'>('filter');
  const [copied, setCopied] = useState(false);

  const formulaResult = useMemo(() => {
    let formula = '';
    let explanation = '';

    if (category === 'conditional') {
      const pairs = rules.map((r) => `${r.range}, ${formatExcelCriterion(r.op, r.value)}`).join(', ');
      if (condFunc === 'COUNTIFS') {
        formula = `=COUNTIFS(${pairs})`;
        explanation = `Counts rows where ${rules.map((r) => `${r.range} ${r.op} ${r.value}`).join(' AND ')}.`;
      } else {
        formula = `=${condFunc}(${targetRange}, ${pairs})`;
        explanation = `${condFunc === 'SUMIFS' ? 'Sums' : 'Averages'} values in ${targetRange} matching ${rules.length} rule(s).`;
      }
    } else if (category === 'lookup') {
      if (lookupMode === 'xlookup') {
        formula = `=XLOOKUP(${lookupKey}, ${lookupRange}, ${returnRange}, "${ifNotFound}")`;
        explanation = `Finds ${lookupKey} inside ${lookupRange} and returns the matching row from ${returnRange}, defaulting to "${ifNotFound}".`;
      } else if (lookupMode === 'vlookup') {
        formula = `=IFERROR(VLOOKUP(${lookupKey}, ${vlookupTable}, ${vlookupCol}, FALSE), "${ifNotFound}")`;
        explanation = `Searches the first column of ${vlookupTable} for an exact match of ${lookupKey} and returns column #${vlookupCol}.`;
      } else {
        formula = `=IFERROR(INDEX(${returnRange}, MATCH(${lookupKey}, ${lookupRange}, 0)), "${ifNotFound}")`;
        explanation = `Works in any Excel version without column-order limits using INDEX + MATCH.`;
      }
    } else if (category === 'if_logic') {
      const tVal = /^-?\d+(\.\d+)?$/.test(ifThreshold) ? ifThreshold : `"${ifThreshold}"`;
      formula = `=IF(${ifCell}${ifOp}${tVal}, "${ifTrue}", "${ifFalse}")`;
      explanation = `Checks whether ${ifCell} ${ifOp} ${ifThreshold}; returns "${ifTrue}" if true, otherwise "${ifFalse}".`;
    } else if (category === 'text') {
      if (textOp === 'textjoin') {
        formula = `=TEXTJOIN(", ", TRUE, ${textCell}:${textCellEnd})`;
        explanation = `Joins non-empty cells from ${textCell}:${textCellEnd} separated by a comma and space.`;
      } else if (textOp === 'clean_title') {
        formula = `=PROPER(TRIM(CLEAN(${textCell})))`;
        explanation = `Strips non-printable characters, collapses extra spaces, and converts ${textCell} to Title Case.`;
      } else if (textOp === 'extract_domain') {
        formula =
          platform === 'excel'
            ? `=TEXTAFTER(${textCell}, "@")`
            : `=REGEXEXTRACT(${textCell}, "@(.+)$")`;
        explanation = `Extracts the email domain after "@" from ${textCell}.`;
      } else {
        formula = `=LEFT(${textCell}, FIND(" ", ${textCell}&" ")-1)`;
        explanation = `Safely extracts the first word from ${textCell} even if there is no space.`;
      }
    } else if (category === 'date') {
      if (dateOp === 'days_between') {
        formula = `=DATEDIF(${dateStart}, ${dateEnd}, "D")`;
        explanation = `Calculates exact calendar days between ${dateStart} and ${dateEnd}.`;
      } else if (dateOp === 'workdays') {
        formula = `=NETWORKDAYS(${dateStart}, ${dateEnd})`;
        explanation = `Counts working business days (excluding Sat & Sun) between ${dateStart} and ${dateEnd}.`;
      } else if (dateOp === 'age_years') {
        formula = `=DATEDIF(${dateStart}, TODAY(), "Y")`;
        explanation = `Calculates completed years from birth/start date in ${dateStart} until today.`;
      } else {
        formula = `=EOMONTH(${dateStart}, 0)`;
        explanation = `Returns the last calendar day of the month for the date in ${dateStart}.`;
      }
    } else {
      if (dynOp === 'filter') {
        const first = rules[0] || { range: 'A2:A100', op: '=', value: 'Active' };
        const condExpr =
          first.op === 'contains'
            ? `ISNUMBER(SEARCH("${first.value}", ${first.range}))`
            : `${first.range}${first.op}${formatExcelCriterion('=', first.value)}`;
        formula = `=FILTER(${targetRange}, ${condExpr}, "No Matches")`;
        explanation = `Dynamically spills all rows in ${targetRange} matching ${first.range} ${first.op} ${first.value}.`;
      } else {
        formula = `=SORT(UNIQUE(FILTER(${targetRange}, ${targetRange}<>"")))`;
        explanation = `Extracts a sorted, deduplicated list of non-blank values from ${targetRange}.`;
      }
    }
    return { formula, explanation };
  }, [
    category,
    platform,
    condFunc,
    targetRange,
    rules,
    lookupMode,
    lookupKey,
    lookupRange,
    returnRange,
    vlookupTable,
    vlookupCol,
    ifNotFound,
    ifCell,
    ifOp,
    ifThreshold,
    ifTrue,
    ifFalse,
    textOp,
    textCell,
    textCellEnd,
    dateOp,
    dateStart,
    dateEnd,
    dynOp,
  ]);

  return (
    <div className="space-y-5">
      <div className="bg-surface border border-border rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'conditional', label: 'Conditional (SUMIFS/COUNTIFS)' },
              { id: 'lookup', label: 'Lookup (XLOOKUP/VLOOKUP)' },
              { id: 'if_logic', label: 'IF Condition' },
              { id: 'text', label: 'Text Cleanup' },
              { id: 'date', label: 'Date & Workdays' },
              { id: 'dynamic', label: 'Dynamic Arrays' },
            ] as const
          ).map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                category === c.id ? 'bg-accent text-white border-accent' : 'bg-bg-secondary border-border hover:border-accent/60'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div className="inline-flex rounded-xl bg-bg-secondary p-1 border border-border text-xs">
          <button
            type="button"
            onClick={() => setPlatform('excel')}
            className={`px-2.5 py-1 rounded-lg font-semibold ${platform === 'excel' ? 'bg-accent text-white' : 'text-text-secondary'}`}
          >
            Microsoft Excel
          </button>
          <button
            type="button"
            onClick={() => setPlatform('sheets')}
            className={`px-2.5 py-1 rounded-lg font-semibold ${platform === 'sheets' ? 'bg-accent text-white' : 'text-text-secondary'}`}
          >
            Google Sheets
          </button>
        </div>
      </div>

      {/* Rule Inputs */}
      <div className="bg-surface border border-border rounded-2xl p-5 space-y-4 text-xs">
        {category === 'conditional' && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="fl">Function</label>
                <select value={condFunc} onChange={(e) => setCondFunc(e.target.value as typeof condFunc)} className="fi w-full text-xs">
                  <option value="SUMIFS">SUMIFS (Sum matching criteria)</option>
                  <option value="COUNTIFS">COUNTIFS (Count matching criteria)</option>
                  <option value="AVERAGEIFS">AVERAGEIFS (Average matching criteria)</option>
                </select>
              </div>
              {condFunc !== 'COUNTIFS' && (
                <div>
                  <label className="fl">Sum / Average Range</label>
                  <input type="text" value={targetRange} onChange={(e) => setTargetRange(e.target.value)} className="fi w-full font-mono text-xs" />
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-text-muted uppercase">Criteria Rules (AND logic)</span>
                <button
                  type="button"
                  onClick={() =>
                    setRules((prev) => [
                      ...prev,
                      { id: `r-${Date.now()}`, range: 'D2:D100', op: '=', value: 'Paid' },
                    ])
                  }
                  className="btn bs text-xs py-1 px-2.5 gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Rule
                </button>
              </div>
              {rules.map((r) => (
                <div key={r.id} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    type="text"
                    value={r.range}
                    onChange={(e) => setRules((prev) => prev.map((x) => (x.id === r.id ? { ...x, range: e.target.value } : x)))}
                    placeholder="Criteria Range"
                    className="fi col-span-4 font-mono text-xs"
                  />
                  <select
                    value={r.op}
                    onChange={(e) => setRules((prev) => prev.map((x) => (x.id === r.id ? { ...x, op: e.target.value as ConditionRule['op'] } : x)))}
                    className="fi col-span-3 text-xs"
                  >
                    <option value="=">Equals (=)</option>
                    <option value="contains">Contains (*x*)</option>
                    <option value=">">Greater (&gt;)</option>
                    <option value=">=">Greater/Equal (&gt;=)</option>
                    <option value="<">Less (&lt;)</option>
                    <option value="<=">Less/Equal (&lt;=)</option>
                    <option value="<>">Not Equal (&lt;&gt;)</option>
                  </select>
                  <input
                    type="text"
                    value={r.value}
                    onChange={(e) => setRules((prev) => prev.map((x) => (x.id === r.id ? { ...x, value: e.target.value } : x)))}
                    placeholder="Value"
                    className="fi col-span-4 text-xs"
                  />
                  <button
                    type="button"
                    disabled={rules.length <= 1}
                    onClick={() => setRules((prev) => prev.filter((x) => x.id !== r.id))}
                    className="col-span-1 p-2 text-red-500 disabled:opacity-30"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {category === 'lookup' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="fl">Lookup Formula Type</label>
              <select value={lookupMode} onChange={(e) => setLookupMode(e.target.value as typeof lookupMode)} className="fi w-full text-xs">
                <option value="xlookup">XLOOKUP (Modern)</option>
                <option value="vlookup">VLOOKUP + IFERROR</option>
                <option value="index_match">INDEX / MATCH (Classic)</option>
              </select>
            </div>
            <div>
              <label className="fl">Lookup Value Cell</label>
              <input type="text" value={lookupKey} onChange={(e) => setLookupKey(e.target.value)} className="fi w-full font-mono text-xs" />
            </div>
            <div>
              <label className="fl">If Not Found Text</label>
              <input type="text" value={ifNotFound} onChange={(e) => setIfNotFound(e.target.value)} className="fi w-full text-xs" />
            </div>
            {lookupMode === 'vlookup' ? (
              <>
                <div>
                  <label className="fl">Table Range</label>
                  <input type="text" value={vlookupTable} onChange={(e) => setVlookupTable(e.target.value)} className="fi w-full font-mono text-xs" />
                </div>
                <div>
                  <label className="fl">Column Index #</label>
                  <input type="number" min={1} value={vlookupCol} onChange={(e) => setVlookupCol(Math.max(1, Number(e.target.value) || 1))} className="fi w-full text-xs" />
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="fl">Lookup Column Range</label>
                  <input type="text" value={lookupRange} onChange={(e) => setLookupRange(e.target.value)} className="fi w-full font-mono text-xs" />
                </div>
                <div>
                  <label className="fl">Return Column Range</label>
                  <input type="text" value={returnRange} onChange={(e) => setReturnRange(e.target.value)} className="fi w-full font-mono text-xs" />
                </div>
              </>
            )}
          </div>
        )}

        {category === 'if_logic' && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div>
              <label className="fl">Test Cell</label>
              <input type="text" value={ifCell} onChange={(e) => setIfCell(e.target.value)} className="fi w-full font-mono text-xs" />
            </div>
            <div>
              <label className="fl">Operator</label>
              <select value={ifOp} onChange={(e) => setIfOp(e.target.value as typeof ifOp)} className="fi w-full text-xs">
                <option value=">=">&gt;=</option>
                <option value=">">&gt;</option>
                <option value="<">&lt;</option>
                <option value="=">=</option>
              </select>
            </div>
            <div>
              <label className="fl">Compare Value</label>
              <input type="text" value={ifThreshold} onChange={(e) => setIfThreshold(e.target.value)} className="fi w-full text-xs" />
            </div>
            <div>
              <label className="fl">Result if True</label>
              <input type="text" value={ifTrue} onChange={(e) => setIfTrue(e.target.value)} className="fi w-full text-xs" />
            </div>
            <div>
              <label className="fl">Result if False</label>
              <input type="text" value={ifFalse} onChange={(e) => setIfFalse(e.target.value)} className="fi w-full text-xs" />
            </div>
          </div>
        )}

        {category === 'text' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="fl">Text Operation</label>
              <select value={textOp} onChange={(e) => setTextOp(e.target.value as typeof textOp)} className="fi w-full text-xs">
                <option value="textjoin">Join Range with Comma</option>
                <option value="clean_title">Trim &amp; Title Case</option>
                <option value="extract_domain">Extract Email Domain</option>
                <option value="split_first">Extract First Word</option>
              </select>
            </div>
            <div>
              <label className="fl">Start / Source Cell</label>
              <input type="text" value={textCell} onChange={(e) => setTextCell(e.target.value)} className="fi w-full font-mono text-xs" />
            </div>
            {textOp === 'textjoin' && (
              <div>
                <label className="fl">End Cell</label>
                <input type="text" value={textCellEnd} onChange={(e) => setTextCellEnd(e.target.value)} className="fi w-full font-mono text-xs" />
              </div>
            )}
          </div>
        )}

        {category === 'date' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="fl">Date Calculation</label>
              <select value={dateOp} onChange={(e) => setDateOp(e.target.value as typeof dateOp)} className="fi w-full text-xs">
                <option value="workdays">Business Workdays (NETWORKDAYS)</option>
                <option value="days_between">Total Days Between (DATEDIF)</option>
                <option value="age_years">Age / Years Since Date</option>
                <option value="month_end">End of Month Date (EOMONTH)</option>
              </select>
            </div>
            <div>
              <label className="fl">Start Date Cell</label>
              <input type="text" value={dateStart} onChange={(e) => setDateStart(e.target.value)} className="fi w-full font-mono text-xs" />
            </div>
            {(dateOp === 'workdays' || dateOp === 'days_between') && (
              <div>
                <label className="fl">End Date Cell</label>
                <input type="text" value={dateEnd} onChange={(e) => setDateEnd(e.target.value)} className="fi w-full font-mono text-xs" />
              </div>
            )}
          </div>
        )}

        {category === 'dynamic' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="fl">Dynamic Array Function</label>
              <select value={dynOp} onChange={(e) => setDynOp(e.target.value as typeof dynOp)} className="fi w-full text-xs">
                <option value="filter">FILTER Rows Dynamically</option>
                <option value="unique_sort">SORT + UNIQUE Clean List</option>
              </select>
            </div>
            <div>
              <label className="fl">Data Range</label>
              <input type="text" value={targetRange} onChange={(e) => setTargetRange(e.target.value)} className="fi w-full font-mono text-xs" />
            </div>
          </div>
        )}
      </div>

      {/* Generated Formula Output */}
      <div className="bg-surface border-2 border-accent/30 rounded-2xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-accent flex items-center gap-1.5">
            <Sparkles className="w-4 h-4" /> Generated {platform === 'excel' ? 'Excel' : 'Google Sheets'} Formula
          </span>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(formulaResult.formula);
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            }}
            className="btn bp text-xs py-1.5 px-3 gap-1.5"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied!' : 'Copy Formula'}
          </button>
        </div>
        <div className="p-4 rounded-xl bg-bg-secondary font-mono text-sm sm:text-base font-bold break-all select-all border border-border">
          {formulaResult.formula}
        </div>
        <p className="text-xs text-text-secondary">{formulaResult.explanation}</p>
      </div>
    </div>
  );
}

/* ---------------- 4. MARKDOWN TABLE GENERATOR ---------------- */
type AlignMode = 'left' | 'center' | 'right';

function MarkdownTableGeneratorTool() {
  const [headers, setHeaders] = useState<string[]>(['Tool Name', 'Category', 'Speed', 'Free']);
  const [alignments, setAlignments] = useState<AlignMode[]>(['left', 'left', 'right', 'center']);
  const [rows, setRows] = useState<string[][]>([
    ['JSON to Excel', 'Data', '12 ms', 'Yes'],
    ['JWT Decoder', 'Security', '4 ms', 'Yes'],
    ['SQL Formatter', 'Database', '9 ms', 'Yes'],
  ]);
  const [prettyPad, setPrettyPad] = useState(true);
  const [importText, setImportText] = useState('');
  const [showImport, setShowImport] = useState(false);
  const [copied, setCopied] = useState(false);

  const addColumn = () => {
    setHeaders((prev) => [...prev, `Column ${prev.length + 1}`]);
    setAlignments((prev) => [...prev, 'left']);
    setRows((prev) => prev.map((r) => [...r, '']));
  };

  const removeColumn = (colIdx: number) => {
    if (headers.length <= 1) return;
    setHeaders((prev) => prev.filter((_, i) => i !== colIdx));
    setAlignments((prev) => prev.filter((_, i) => i !== colIdx));
    setRows((prev) => prev.map((r) => r.filter((_, i) => i !== colIdx)));
  };

  const addRow = () => {
    setRows((prev) => [...prev, Array(headers.length).fill('')]);
  };

  const removeRow = (rowIdx: number) => {
    if (rows.length <= 1) return;
    setRows((prev) => prev.filter((_, i) => i !== rowIdx));
  };

  const sortByColumn = (colIdx: number) => {
    setRows((prev) =>
      [...prev].sort((a, b) => (a[colIdx] || '').localeCompare(b[colIdx] || '', undefined, { numeric: true }))
    );
  };

  const transposeTable = () => {
    const matrix = [headers, ...rows];
    const colCount = headers.length;
    const transposed: string[][] = Array.from({ length: colCount }, (_, c) =>
      matrix.map((r) => r[c] ?? '')
    );
    setHeaders(transposed[0]);
    setAlignments(Array(transposed[0].length).fill('left'));
    setRows(transposed.slice(1).length > 0 ? transposed.slice(1) : [Array(transposed[0].length).fill('')]);
  };

  const handleImportCsvOrTsv = () => {
    if (!importText.trim()) return;
    const delim = importText.includes('\t') ? '\t' : ',';
    const parsed = parseDelimitedText(importText.trim(), delim).filter((r) => r.some((c) => c.trim() !== ''));
    if (parsed.length === 0) return;
    const maxCols = Math.max(...parsed.map((r) => r.length), 1);
    const hdr = [...parsed[0], ...Array(Math.max(0, maxCols - parsed[0].length)).fill('')];
    const body = parsed.slice(1).map((r) => [...r, ...Array(Math.max(0, maxCols - r.length)).fill('')]);
    setHeaders(hdr);
    setAlignments(Array(maxCols).fill('left'));
    setRows(body.length > 0 ? body : [Array(maxCols).fill('')]);
    setShowImport(false);
    setImportText('');
  };

  const markdown = useMemo(() => {
    const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
    const widths = headers.map((h, ci) =>
      Math.max(3, esc(h).length, ...rows.map((r) => esc(r[ci] || '').length))
    );
    const padCell = (val: string, ci: number) => {
      const clean = esc(val);
      if (!prettyPad) return clean;
      const diff = Math.max(0, widths[ci] - clean.length);
      if (alignments[ci] === 'right') return ' '.repeat(diff) + clean;
      if (alignments[ci] === 'center') {
        const left = Math.floor(diff / 2);
        return ' '.repeat(left) + clean + ' '.repeat(diff - left);
      }
      return clean + ' '.repeat(diff);
    };

    const sepCell = (ci: number) => {
      const w = prettyPad ? widths[ci] : 3;
      const al = alignments[ci];
      if (al === 'center') return `:${'-'.repeat(Math.max(1, w - 2))}:`;
      if (al === 'right') return `${'-'.repeat(Math.max(2, w - 1))}:`;
      return `:${'-'.repeat(Math.max(2, w - 1))}`;
    };

    const headerLine = `| ${headers.map((h, ci) => padCell(h, ci)).join(' | ')} |`;
    const sepLine = `| ${headers.map((_, ci) => sepCell(ci)).join(' | ')} |`;
    const bodyLines = rows.map((r) => `| ${headers.map((_, ci) => padCell(r[ci] || '', ci)).join(' | ')} |`);
    return [headerLine, sepLine, ...bodyLines].join('\n');
  }, [headers, rows, alignments, prettyPad]);

  return (
    <div className="space-y-4">
      <div className="bg-surface border border-border rounded-2xl p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={addColumn} className="btn bs text-xs py-1.5 px-3 gap-1">
            <Plus className="w-3.5 h-3.5" /> Add Column
          </button>
          <button type="button" onClick={addRow} className="btn bs text-xs py-1.5 px-3 gap-1">
            <Plus className="w-3.5 h-3.5" /> Add Row
          </button>
          <button type="button" onClick={transposeTable} className="btn bs text-xs py-1.5 px-3 gap-1">
            <ArrowUpDown className="w-3.5 h-3.5" /> Transpose
          </button>
          <button type="button" onClick={() => setShowImport((v) => !v)} className="btn bs text-xs py-1.5 px-3">
            Import CSV / Excel Paste
          </button>
          <label className="flex items-center gap-1.5 cursor-pointer ml-1">
            <input type="checkbox" checked={prettyPad} onChange={(e) => setPrettyPad(e.target.checked)} className="accent-accent" />
            Aligned Padding
          </label>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(markdown);
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            }}
            className="btn bs text-xs py-1.5 px-3 gap-1"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            Copy Markdown
          </button>
          <button
            type="button"
            onClick={() => downloadCsvOrText(markdown, 'table.md')}
            className="btn bp text-xs py-1.5 px-3 gap-1"
          >
            <Download className="w-3.5 h-3.5" /> Download .md
          </button>
        </div>
      </div>

      {showImport && (
        <div className="bg-surface border border-accent/40 rounded-2xl p-4 space-y-2.5 text-xs">
          <label className="fl mb-0">Paste CSV or Excel/Sheets tab-separated cells</label>
          <textarea
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            rows={4}
            className="fta w-full font-mono text-xs"
            placeholder={'Name,Role,City\nAarav,Engineer,Bengaluru'}
          />
          <div className="flex gap-2">
            <button type="button" onClick={handleImportCsvOrTsv} className="btn bp text-xs py-1.5 px-3">
              Load into Table
            </button>
            <button type="button" onClick={() => setShowImport(false)} className="btn bs text-xs py-1.5 px-3">
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Interactive Table Editor */}
      <div className="border border-border rounded-2xl overflow-x-auto bg-surface">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="bg-bg-secondary/70 border-b border-border">
              <th className="w-8 px-2 py-2 text-text-muted">#</th>
              {headers.map((h, ci) => (
                <th key={ci} className="p-2 border-r border-border min-w-[140px]">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        value={h}
                        onChange={(e) => setHeaders((prev) => prev.map((v, i) => (i === ci ? e.target.value : v)))}
                        className="fi flex-1 py-1 px-2 text-xs font-bold"
                      />
                      <button
                        type="button"
                        onClick={() => removeColumn(ci)}
                        disabled={headers.length <= 1}
                        className="p-1 text-red-500 disabled:opacity-30"
                        title="Delete column"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-1 text-[10px]">
                      <div className="inline-flex rounded bg-surface border border-border overflow-hidden">
                        {(['left', 'center', 'right'] as AlignMode[]).map((al) => (
                          <button
                            key={al}
                            type="button"
                            onClick={() => setAlignments((prev) => prev.map((v, i) => (i === ci ? al : v)))}
                            className={`px-1.5 py-0.5 uppercase font-bold ${
                              alignments[ci] === al ? 'bg-accent text-white' : 'text-text-muted'
                            }`}
                          >
                            {al[0]}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => sortByColumn(ci)}
                        className="px-1.5 py-0.5 rounded bg-surface border border-border hover:border-accent text-text-secondary"
                        title="Sort rows by this column"
                      >
                        Sort
                      </button>
                    </div>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, ri) => (
              <tr key={ri} className="border-b border-border/60">
                <td className="px-2 py-1.5 text-center">
                  <button
                    type="button"
                    onClick={() => removeRow(ri)}
                    disabled={rows.length <= 1}
                    className="text-text-muted hover:text-red-500 disabled:opacity-30"
                    title="Delete row"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </td>
                {headers.map((_, ci) => (
                  <td key={ci} className="p-1.5 border-r border-border/60">
                    <input
                      type="text"
                      value={row[ci] || ''}
                      onChange={(e) =>
                        setRows((prev) =>
                          prev.map((r, rIdx) => (rIdx === ri ? r.map((v, cIdx) => (cIdx === ci ? e.target.value : v)) : r))
                        )
                      }
                      className={`fi w-full py-1 px-2 text-xs ${
                        alignments[ci] === 'center' ? 'text-center' : alignments[ci] === 'right' ? 'text-right' : 'text-left'
                      }`}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Markdown Source + Live Rendered Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="fg">
          <label className="fl">Generated Markdown Output</label>
          <textarea value={markdown} readOnly className="fta min-h-[190px] font-mono text-xs bg-bg-secondary" spellCheck={false} />
        </div>
        <div className="fg">
          <label className="fl">Rendered Table Preview</label>
          <div className="border border-border rounded-xl p-3 bg-surface overflow-x-auto min-h-[190px]">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b-2 border-border">
                  {headers.map((h, ci) => (
                    <th key={ci} className="py-2 px-3 font-bold" style={{ textAlign: alignments[ci] }}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, ri) => (
                  <tr key={ri} className="border-b border-border/60">
                    {headers.map((_, ci) => (
                      <td key={ci} className="py-1.5 px-3" style={{ textAlign: alignments[ci] }}>
                        {r[ci]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function DataSpreadsheetTools({ toolId }: { toolId: string }) {
  if (toolId === 'csv-data-cleaner') return <CsvDataCleanerTool />;
  if (toolId === 'duplicate-row-remover') return <DuplicateRowRemoverTool />;
  if (toolId === 'excel-formula-generator') return <ExcelFormulaGeneratorTool />;
  return <MarkdownTableGeneratorTool />;
}
