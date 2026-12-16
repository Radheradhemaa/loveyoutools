import React, { useMemo, useState } from 'react';
import JSZip from 'jszip';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/* ---------------- 1. JSON TO EXCEL / CSV CONVERTER ---------------- */
function flattenRecord(obj: unknown, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  if (obj === null || obj === undefined) {
    if (prefix) out[prefix] = '';
    return out;
  }
  if (typeof obj !== 'object') {
    out[prefix || 'value'] = String(obj);
    return out;
  }
  if (Array.isArray(obj)) {
    const allPrimitive = obj.every((v) => v === null || typeof v !== 'object');
    if (allPrimitive) {
      out[prefix || 'items'] = obj.map((v) => (v == null ? '' : String(v))).join('; ');
    } else {
      out[prefix || 'items'] = JSON.stringify(obj);
    }
    return out;
  }
  const entries = Object.entries(obj as Record<string, unknown>);
  if (entries.length === 0 && prefix) {
    out[prefix] = '';
    return out;
  }
  for (const [k, v] of entries) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      flattenRecord(v, key, out);
    } else if (Array.isArray(v)) {
      flattenRecord(v, key, out);
    } else {
      out[key] = v === null || v === undefined ? '' : String(v);
    }
  }
  return out;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colIndexToLetter(idx: number): string {
  let n = idx + 1;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

async function buildXlsxBlob(headers: string[], rows: string[][], sheetName = 'Sheet1'): Promise<Blob> {
  const safeSheet = sheetName.replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'Data';
  const zip = new JSZip();

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
  );

  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`
  );

  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${escapeXml(safeSheet)}" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`
  );

  zip.file(
    'xl/styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E40AF"/></patternFill></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
  </cellXfs>
</styleSheet>`
  );

  const allRows = [headers, ...rows];
  const rowXml = allRows
    .map((cells, rIdx) => {
      const rNum = rIdx + 1;
      const cellXml = cells
        .map((val, cIdx) => {
          const ref = `${colIndexToLetter(cIdx)}${rNum}`;
          const styleAttr = rIdx === 0 ? ' s="1"' : '';
          const trimmed = val.trim();
          const isNumeric = rIdx > 0 && trimmed !== '' && /^-?\d+(\.\d+)?$/.test(trimmed) && !/^0\d+/.test(trimmed);
          if (isNumeric) {
            return `<c r="${ref}"${styleAttr}><v>${trimmed}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t xml:space="preserve">${escapeXml(val)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rNum}">${cellXml}</row>`;
    })
    .join('');

  const colWidths = headers
    .map((h, i) => {
      const maxLen = Math.min(48, Math.max(h.length, ...rows.slice(0, 100).map((r) => (r[i] || '').length)) + 4);
      return `<col min="${i + 1}" max="${i + 1}" width="${Math.max(10, maxLen)}" customWidth="1"/>`;
    })
    .join('');

  zip.file(
    'xl/worksheets/sheet1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cols>${colWidths}</cols>
  <sheetData>${rowXml}</sheetData>
</worksheet>`
  );

  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

function JsonToExcelTool() {
  const [jsonInput, setJsonInput] = useState(
    JSON.stringify(
      [
        {
          id: 101,
          name: 'Aarav Sharma',
          department: 'Engineering',
          salary: 125000,
          active: true,
          contact: { email: 'aarav@acme.in', city: 'Bengaluru' },
          skills: ['React', 'TypeScript', 'Node.js'],
        },
        {
          id: 102,
          name: 'Priya Nair',
          department: 'Product Design',
          salary: 112000,
          active: true,
          contact: { email: 'priya@acme.in', city: 'Mumbai' },
          skills: ['Figma', 'Design Systems'],
        },
        {
          id: 103,
          name: 'Vikram Patel',
          department: 'Analytics',
          salary: 98000,
          active: false,
          contact: { email: 'vikram@acme.in', city: 'Pune' },
          skills: ['SQL', 'Python'],
        },
      ],
      null,
      2
    )
  );
  const [flattenNested, setFlattenNested] = useState(true);
  const [delimiter, setDelimiter] = useState<',' | ';' | '\t'>(',');
  const [sheetName, setSheetName] = useState('ExportedData');
  const [includeUtf8Bom, setIncludeUtf8Bom] = useState(true);
  const [copied, setCopied] = useState(false);

  const parsedTable = useMemo(() => {
    if (!jsonInput.trim()) return { headers: [] as string[], rows: [] as string[][], error: null as string | null };
    try {
      let data: unknown = JSON.parse(jsonInput);
      if (!Array.isArray(data)) {
        if (data && typeof data === 'object') {
          const obj = data as Record<string, unknown>;
          const firstArrayKey = Object.keys(obj).find((k) => Array.isArray(obj[k]));
          if (firstArrayKey) {
            data = obj[firstArrayKey];
          } else {
            data = [obj];
          }
        } else {
          data = [{ value: data }];
        }
      }
      const list = data as unknown[];
      if (list.length === 0) return { headers: [], rows: [], error: 'JSON array is empty.' };

      const normalized = list.map((item) => {
        if (item === null || typeof item !== 'object') return { value: String(item ?? '') };
        if (flattenNested) return flattenRecord(item);
        const flat: Record<string, string> = {};
        for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
          flat[k] = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
        }
        return flat;
      });

      const headerSet = new Set<string>();
      normalized.forEach((rec) => Object.keys(rec).forEach((k) => headerSet.add(k)));
      const headers = Array.from(headerSet);
      const rows = normalized.map((rec) => headers.map((h) => rec[h] ?? ''));
      return { headers, rows, error: null };
    } catch (e) {
      return { headers: [], rows: [], error: e instanceof Error ? e.message : 'Invalid JSON' };
    }
  }, [jsonInput, flattenNested]);

  const csvOutput = useMemo(() => {
    if (parsedTable.headers.length === 0) return '';
    const esc = (cell: string) => {
      if (cell.includes('"') || cell.includes('\n') || cell.includes('\r') || cell.includes(delimiter)) {
        return `"${cell.replace(/"/g, '""')}"`;
      }
      return cell;
    };
    return [parsedTable.headers, ...parsedTable.rows].map((row) => row.map(esc).join(delimiter)).join('\n');
  }, [parsedTable, delimiter]);

  const handleDownloadCsv = () => {
    if (!csvOutput) return;
    const prefix = includeUtf8Bom ? '\uFEFF' : '';
    const ext = delimiter === '\t' ? 'tsv' : 'csv';
    downloadBlob(new Blob([prefix + csvOutput], { type: 'text/csv;charset=utf-8' }), `${sheetName || 'data'}.${ext}`);
  };

  const handleDownloadXlsx = async () => {
    if (parsedTable.headers.length === 0) return;
    const blob = await buildXlsxBlob(parsedTable.headers, parsedTable.rows, sheetName);
    downloadBlob(blob, `${sheetName || 'data'}.xlsx`);
  };

  return (
    <div className="space-y-5">
      <div className="bg-surface border border-border rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="flex items-center gap-1.5 cursor-pointer font-medium">
            <input
              type="checkbox"
              checked={flattenNested}
              onChange={(e) => setFlattenNested(e.target.checked)}
              className="accent-accent"
            />
            Flatten nested objects
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer font-medium">
            <input
              type="checkbox"
              checked={includeUtf8Bom}
              onChange={(e) => setIncludeUtf8Bom(e.target.checked)}
              className="accent-accent"
            />
            Excel UTF-8 BOM
          </label>
          <select
            value={delimiter}
            onChange={(e) => setDelimiter(e.target.value as ',' | ';' | '\t')}
            className="fi py-1.5 text-xs"
            aria-label="CSV delimiter"
          >
            <option value=",">Comma (,)</option>
            <option value=";">Semicolon (;)</option>
            <option value={'\t'}>Tab (TSV)</option>
          </select>
          <input
            type="text"
            value={sheetName}
            onChange={(e) => setSheetName(e.target.value)}
            placeholder="Sheet Name"
            className="fi py-1.5 text-xs w-36"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="btn bs text-xs py-2 px-3 gap-1.5 cursor-pointer">
            <Upload className="w-3.5 h-3.5" /> Upload JSON
            <input
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) f.text().then(setJsonInput);
                e.target.value = '';
              }}
            />
          </label>
          <button
            type="button"
            disabled={parsedTable.headers.length === 0}
            onClick={handleDownloadCsv}
            className="btn bs text-xs py-2 px-3 gap-1.5 disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" /> Download CSV
          </button>
          <button
            type="button"
            disabled={parsedTable.headers.length === 0}
            onClick={handleDownloadXlsx}
            className="btn bp text-xs py-2 px-4 gap-1.5 disabled:opacity-40"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> Download Excel (.xlsx)
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 fg">
          <div className="flex items-center justify-between mb-1.5">
            <label className="fl mb-0">Input JSON Array or Object</label>
            <button
              type="button"
              onClick={() => setJsonInput('')}
              className="text-xs text-text-muted hover:text-red-500 flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" /> Clear
            </button>
          </div>
          <textarea
            value={jsonInput}
            onChange={(e) => setJsonInput(e.target.value)}
            className="fta min-h-[380px] font-mono text-xs"
            spellCheck={false}
            placeholder='[{"id": 1, "name": "Item"}]'
          />
        </div>

        <div className="lg:col-span-7 space-y-3">
          <div className="flex items-center justify-between">
            <span className="fl mb-0">
              Live Spreadsheet Preview ({parsedTable.rows.length} rows × {parsedTable.headers.length} columns)
            </span>
            <button
              type="button"
              disabled={!csvOutput}
              onClick={() => {
                navigator.clipboard.writeText(csvOutput);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }}
              className="text-xs text-accent font-semibold flex items-center gap-1 disabled:opacity-40"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied CSV' : 'Copy CSV'}
            </button>
          </div>

          {parsedTable.error ? (
            <div className="bg-red-500/10 border border-red-500/30 text-red-500 rounded-xl p-4 text-xs font-mono flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{parsedTable.error}</span>
            </div>
          ) : parsedTable.headers.length > 0 ? (
            <div className="border border-border rounded-xl overflow-auto max-h-[380px] bg-surface">
              <table className="w-full text-xs border-collapse">
                <thead className="sticky top-0 bg-bg-secondary border-b border-border">
                  <tr>
                    <th className="px-2.5 py-2 text-left text-[10px] text-text-muted font-mono border-r border-border">#</th>
                    {parsedTable.headers.map((h) => (
                      <th key={h} className="px-3 py-2 text-left font-bold whitespace-nowrap border-r border-border">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {parsedTable.rows.slice(0, 200).map((row, ri) => (
                    <tr key={ri} className="border-b border-border/60 hover:bg-bg-secondary/40">
                      <td className="px-2.5 py-1.5 text-[10px] text-text-muted font-mono border-r border-border">{ri + 1}</td>
                      {row.map((cell, ci) => (
                        <td key={ci} className="px-3 py-1.5 whitespace-nowrap max-w-[240px] truncate border-r border-border/60">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="border border-dashed border-border rounded-xl p-10 text-center text-xs text-text-muted">
              Paste valid JSON on the left to preview columns and export to Excel (.xlsx) or CSV.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------------- 2. JSON SCHEMA GENERATOR ---------------- */
function detectStringFormat(s: string): string | undefined {
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(s)) return 'date-time';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return 'date';
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s)) return 'uuid';
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return 'email';
  if (/^https?:\/\/\S+$/i.test(s)) return 'uri';
  if (/^(25[0-5]|2[0-4]\d|[01]?\d\d?)(\.(25[0-5]|2[0-4]\d|[01]?\d\d?)){3}$/.test(s)) return 'ipv4';
  return undefined;
}

function inferSchema(
  value: unknown,
  opts: { markAllRequired: boolean; disallowAdditional: boolean; detectFormats: boolean; includeExamples: boolean }
): Record<string, unknown> {
  if (value === null) return { type: 'null' };
  if (Array.isArray(value)) {
    if (value.length === 0) return { type: 'array', items: {} };
    const itemSchemas = value.map((v) => inferSchema(v, opts));
    const uniqueTypes = Array.from(new Set(itemSchemas.map((s) => JSON.stringify(s))));
    if (uniqueTypes.length === 1) {
      return { type: 'array', items: itemSchemas[0] };
    }
    // Merge object properties across array items when all are objects
    if (value.every((v) => v && typeof v === 'object' && !Array.isArray(v))) {
      const mergedProps: Record<string, unknown> = {};
      const keyCounts = new Map<string, number>();
      value.forEach((item) => {
        Object.entries(item as Record<string, unknown>).forEach(([k, v]) => {
          keyCounts.set(k, (keyCounts.get(k) || 0) + 1);
          if (!mergedProps[k]) mergedProps[k] = inferSchema(v, opts);
        });
      });
      const required = opts.markAllRequired
        ? Array.from(keyCounts.entries())
            .filter(([, cnt]) => cnt === value.length)
            .map(([k]) => k)
        : undefined;
      return {
        type: 'array',
        items: {
          type: 'object',
          properties: mergedProps,
          ...(required && required.length > 0 ? { required } : {}),
          ...(opts.disallowAdditional ? { additionalProperties: false } : {}),
        },
      };
    }
    return {
      type: 'array',
      items: { anyOf: uniqueTypes.map((t) => JSON.parse(t)) },
    };
  }
  if (typeof value === 'object') {
    const props: Record<string, unknown> = {};
    const keys = Object.keys(value as Record<string, unknown>);
    keys.forEach((k) => {
      props[k] = inferSchema((value as Record<string, unknown>)[k], opts);
    });
    return {
      type: 'object',
      properties: props,
      ...(opts.markAllRequired && keys.length > 0 ? { required: keys } : {}),
      ...(opts.disallowAdditional ? { additionalProperties: false } : {}),
    };
  }
  if (typeof value === 'number') {
    return {
      type: Number.isInteger(value) ? 'integer' : 'number',
      ...(opts.includeExamples ? { examples: [value] } : {}),
    };
  }
  if (typeof value === 'boolean') {
    return { type: 'boolean', ...(opts.includeExamples ? { examples: [value] } : {}) };
  }
  if (typeof value === 'string') {
    const fmt = opts.detectFormats ? detectStringFormat(value) : undefined;
    return {
      type: 'string',
      ...(fmt ? { format: fmt } : {}),
      ...(opts.includeExamples && value.length <= 60 ? { examples: [value] } : {}),
    };
  }
  return {};
}

function validateAgainstSchema(data: unknown, schema: Record<string, unknown>, path = '$'): string[] {
  const errs: string[] = [];
  const expectedType = schema.type as string | undefined;
  if (expectedType === 'object') {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      errs.push(`${path}: expected object`);
      return errs;
    }
    const obj = data as Record<string, unknown>;
    const req = (schema.required as string[]) || [];
    req.forEach((k) => {
      if (!(k in obj)) errs.push(`${path}.${k}: missing required property`);
    });
    const props = (schema.properties as Record<string, Record<string, unknown>>) || {};
    if (schema.additionalProperties === false) {
      Object.keys(obj).forEach((k) => {
        if (!(k in props)) errs.push(`${path}.${k}: additional property not allowed`);
      });
    }
    Object.entries(props).forEach(([k, sub]) => {
      if (k in obj) errs.push(...validateAgainstSchema(obj[k], sub, `${path}.${k}`));
    });
  } else if (expectedType === 'array') {
    if (!Array.isArray(data)) {
      errs.push(`${path}: expected array`);
      return errs;
    }
    const items = schema.items as Record<string, unknown> | undefined;
    if (items && !items.anyOf) {
      data.forEach((el, idx) => errs.push(...validateAgainstSchema(el, items, `${path}[${idx}]`)));
    }
  } else if (expectedType === 'integer') {
    if (typeof data !== 'number' || !Number.isInteger(data)) errs.push(`${path}: expected integer`);
  } else if (expectedType === 'number') {
    if (typeof data !== 'number') errs.push(`${path}: expected number`);
  } else if (expectedType === 'boolean') {
    if (typeof data !== 'boolean') errs.push(`${path}: expected boolean`);
  } else if (expectedType === 'string') {
    if (typeof data !== 'string') errs.push(`${path}: expected string`);
  } else if (expectedType === 'null') {
    if (data !== null) errs.push(`${path}: expected null`);
  }
  return errs;
}

function JsonSchemaGeneratorTool() {
  const [sampleJson, setSampleJson] = useState(
    JSON.stringify(
      {
        orderId: '550e8400-e29b-41d4-a716-446655440000',
        customerEmail: 'buyer@example.com',
        createdAt: '2026-04-12T10:30:00Z',
        totalAmount: 149.95,
        paid: true,
        items: [
          { sku: 'BK-01', qty: 2, price: 49.95 },
          { sku: 'PEN-09', qty: 1, price: 50.05 },
        ],
      },
      null,
      2
    )
  );
  const [draft, setDraft] = useState<'2020-12' | 'draft-07'>('2020-12');
  const [title, setTitle] = useState('OrderPayload');
  const [markAllRequired, setMarkAllRequired] = useState(true);
  const [disallowAdditional, setDisallowAdditional] = useState(false);
  const [detectFormats, setDetectFormats] = useState(true);
  const [includeExamples, setIncludeExamples] = useState(false);
  const [copied, setCopied] = useState(false);

  const result = useMemo(() => {
    try {
      const parsed = JSON.parse(sampleJson);
      const body = inferSchema(parsed, {
        markAllRequired,
        disallowAdditional,
        detectFormats,
        includeExamples,
      });
      const schemaObj = {
        $schema:
          draft === '2020-12'
            ? 'https://json-schema.org/draft/2020-12/schema'
            : 'http://json-schema.org/draft-07/schema#',
        ...(title.trim() ? { title: title.trim() } : {}),
        ...body,
      };
      const errs = validateAgainstSchema(parsed, schemaObj);
      return { schemaText: JSON.stringify(schemaObj, null, 2), validationErrors: errs, error: null as string | null };
    } catch (e) {
      return { schemaText: '', validationErrors: [] as string[], error: e instanceof Error ? e.message : 'Invalid JSON' };
    }
  }, [sampleJson, draft, title, markAllRequired, disallowAdditional, detectFormats, includeExamples]);

  return (
    <div className="space-y-4">
      <div className="bg-surface border border-border rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <select value={draft} onChange={(e) => setDraft(e.target.value as '2020-12' | 'draft-07')} className="fi py-1.5 text-xs">
            <option value="2020-12">Draft 2020-12</option>
            <option value="draft-07">Draft-07</option>
          </select>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Schema Title"
            className="fi py-1.5 text-xs w-36"
          />
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={markAllRequired} onChange={(e) => setMarkAllRequired(e.target.checked)} className="accent-accent" />
            Required fields
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={disallowAdditional}
              onChange={(e) => setDisallowAdditional(e.target.checked)}
              className="accent-accent"
            />
            additionalProperties: false
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={detectFormats} onChange={(e) => setDetectFormats(e.target.checked)} className="accent-accent" />
            Infer formats
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={includeExamples} onChange={(e) => setIncludeExamples(e.target.checked)} className="accent-accent" />
            Include examples
          </label>
        </div>

        <button
          type="button"
          disabled={!result.schemaText}
          onClick={() =>
            downloadBlob(new Blob([result.schemaText], { type: 'application/schema+json' }), `${title || 'schema'}.schema.json`)
          }
          className="btn bp text-xs py-2 px-3 gap-1.5 disabled:opacity-40"
        >
          <Download className="w-3.5 h-3.5" /> Download Schema
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="fg">
          <label className="fl">Sample JSON Input</label>
          <textarea
            value={sampleJson}
            onChange={(e) => setSampleJson(e.target.value)}
            className="fta min-h-[420px] font-mono text-xs"
            spellCheck={false}
          />
        </div>

        <div className="fg">
          <div className="flex items-center justify-between mb-1.5">
            <div className="flex items-center gap-2">
              <label className="fl mb-0">Generated JSON Schema</label>
              {!result.error && result.validationErrors.length === 0 && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 bg-emerald-500/10 px-2 py-0.5 rounded-full">
                  <CheckCircle2 className="w-3 h-3" /> Validated against sample
                </span>
              )}
            </div>
            <button
              type="button"
              disabled={!result.schemaText}
              onClick={() => {
                navigator.clipboard.writeText(result.schemaText);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }}
              className="text-xs text-accent font-semibold flex items-center gap-1"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy Schema'}
            </button>
          </div>
          {result.error ? (
            <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-4 text-xs font-mono text-red-500">
              {result.error}
            </div>
          ) : (
            <textarea
              value={result.schemaText}
              readOnly
              className="fta min-h-[420px] font-mono text-xs bg-bg-secondary"
              spellCheck={false}
            />
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------------- 3. XML TO JSON CONVERTER ---------------- */
function coerceScalar(val: string, coerce: boolean): unknown {
  if (!coerce) return val;
  if (val === 'true') return true;
  if (val === 'false') return false;
  if (val === 'null') return null;
  if (/^-?\d+(\.\d+)?$/.test(val) && !/^0\d+/.test(val)) return Number(val);
  return val;
}

function xmlNodeToObj(
  node: Element,
  opts: { attrPrefix: string; ignoreAttrs: boolean; textKey: string; coerceTypes: boolean }
): unknown {
  const obj: Record<string, unknown> = {};
  if (!opts.ignoreAttrs && node.attributes.length > 0) {
    for (let i = 0; i < node.attributes.length; i++) {
      const a = node.attributes[i];
      obj[`${opts.attrPrefix}${a.name}`] = coerceScalar(a.value, opts.coerceTypes);
    }
  }

  const children = Array.from(node.children);
  const directText = Array.from(node.childNodes)
    .filter((n) => n.nodeType === Node.TEXT_NODE || n.nodeType === Node.CDATA_SECTION_NODE)
    .map((n) => n.textContent || '')
    .join('')
    .trim();

  if (children.length === 0) {
    if (Object.keys(obj).length === 0) {
      return directText === '' ? '' : coerceScalar(directText, opts.coerceTypes);
    }
    if (directText !== '') {
      obj[opts.textKey] = coerceScalar(directText, opts.coerceTypes);
    }
    return obj;
  }

  for (const child of children) {
    const childVal = xmlNodeToObj(child, opts);
    const name = child.nodeName;
    if (name in obj) {
      if (Array.isArray(obj[name])) {
        (obj[name] as unknown[]).push(childVal);
      } else {
        obj[name] = [obj[name], childVal];
      }
    } else {
      obj[name] = childVal;
    }
  }

  if (directText !== '') {
    obj[opts.textKey] = coerceScalar(directText, opts.coerceTypes);
  }
  return obj;
}

function jsonToXmlString(val: unknown, tagName = 'root', indent = 0): string {
  const pad = '  '.repeat(indent);
  if (Array.isArray(val)) {
    return val.map((item) => jsonToXmlString(item, tagName, indent)).join('\n');
  }
  if (val !== null && typeof val === 'object') {
    const entries = Object.entries(val as Record<string, unknown>);
    const attrs: string[] = [];
    const childLines: string[] = [];
    let textContent = '';
    for (const [k, v] of entries) {
      if (k.startsWith('@') || k.startsWith('_')) {
        attrs.push(`${k.slice(1)}="${escapeXml(String(v ?? ''))}"`);
      } else if (k === '#text') {
        textContent = escapeXml(String(v ?? ''));
      } else {
        childLines.push(jsonToXmlString(v, k, indent + 1));
      }
    }
    const attrStr = attrs.length > 0 ? ' ' + attrs.join(' ') : '';
    if (childLines.length === 0) {
      return textContent ? `${pad}<${tagName}${attrStr}>${textContent}</${tagName}>` : `${pad}<${tagName}${attrStr}/>`;
    }
    return `${pad}<${tagName}${attrStr}>\n${childLines.join('\n')}\n${pad}</${tagName}>`;
  }
  return `${pad}<${tagName}>${escapeXml(String(val ?? ''))}</${tagName}>`;
}

function XmlToJsonTool() {
  const [direction, setDirection] = useState<'xml2json' | 'json2xml'>('xml2json');
  const [sourceText, setSourceText] = useState(`<?xml version="1.0" encoding="UTF-8"?>
<catalog store="MainBranch">
  <book id="bk101" available="true">
    <author>Gambardella, Matthew</author>
    <title>XML Developer's Guide</title>
    <price>44.95</price>
  </book>
  <book id="bk102" available="false">
    <author>Ralls, Kim</author>
    <title>Midnight Rain</title>
    <price>5.95</price>
  </book>
</catalog>`);
  const [attrPrefix, setAttrPrefix] = useState('@');
  const [ignoreAttrs, setIgnoreAttrs] = useState(false);
  const [coerceTypes, setCoerceTypes] = useState(true);
  const [compact, setCompact] = useState(false);
  const [copied, setCopied] = useState(false);

  const converted = useMemo(() => {
    if (!sourceText.trim()) return { output: '', error: null as string | null };
    if (direction === 'xml2json') {
      try {
        const parser = new DOMParser();
        const doc = parser.parseFromString(sourceText, 'application/xml');
        const parseErr = doc.querySelector('parsererror');
        if (parseErr) {
          return { output: '', error: parseErr.textContent?.trim() || 'Invalid XML syntax.' };
        }
        const root = doc.documentElement;
        const result = {
          [root.nodeName]: xmlNodeToObj(root, {
            attrPrefix,
            ignoreAttrs,
            textKey: '#text',
            coerceTypes,
          }),
        };
        return { output: JSON.stringify(result, null, compact ? 0 : 2), error: null };
      } catch (e) {
        return { output: '', error: e instanceof Error ? e.message : 'Unable to parse XML' };
      }
    } else {
      try {
        const parsed = JSON.parse(sourceText);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && Object.keys(parsed).length === 1) {
          const [rootKey] = Object.keys(parsed);
          return {
            output: `<?xml version="1.0" encoding="UTF-8"?>\n${jsonToXmlString((parsed as Record<string, unknown>)[rootKey], rootKey)}`,
            error: null,
          };
        }
        return { output: `<?xml version="1.0" encoding="UTF-8"?>\n${jsonToXmlString(parsed, 'root')}`, error: null };
      } catch (e) {
        return { output: '', error: e instanceof Error ? e.message : 'Invalid JSON syntax' };
      }
    }
  }, [sourceText, direction, attrPrefix, ignoreAttrs, coerceTypes, compact]);

  const swapDirection = () => {
    const nextDir = direction === 'xml2json' ? 'json2xml' : 'xml2json';
    if (converted.output && !converted.error) {
      setSourceText(converted.output);
    }
    setDirection(nextDir);
  };

  return (
    <div className="space-y-4">
      <div className="bg-surface border border-border rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={swapDirection} className="btn bp text-xs py-2 px-3 gap-1.5">
            <RefreshCw className="w-3.5 h-3.5" />
            {direction === 'xml2json' ? 'Mode: XML → JSON' : 'Mode: JSON → XML'}
          </button>

          {direction === 'xml2json' && (
            <>
              <select
                value={attrPrefix}
                onChange={(e) => setAttrPrefix(e.target.value)}
                className="fi py-1.5 text-xs"
                aria-label="Attribute prefix"
              >
                <option value="@">Attr Prefix: @</option>
                <option value="_">Attr Prefix: _</option>
                <option value="">No Prefix</option>
              </select>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={ignoreAttrs} onChange={(e) => setIgnoreAttrs(e.target.checked)} className="accent-accent" />
                Ignore Attributes
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={coerceTypes} onChange={(e) => setCoerceTypes(e.target.checked)} className="accent-accent" />
                Parse Numbers/Booleans
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={compact} onChange={(e) => setCompact(e.target.checked)} className="accent-accent" />
                Minify JSON
              </label>
            </>
          )}
        </div>

        <button
          type="button"
          disabled={!converted.output}
          onClick={() =>
            downloadBlob(
              new Blob([converted.output], { type: 'text/plain;charset=utf-8' }),
              direction === 'xml2json' ? 'converted.json' : 'converted.xml'
            )
          }
          className="btn bs text-xs py-2 px-3 gap-1.5 disabled:opacity-40"
        >
          <Download className="w-3.5 h-3.5" /> Download {direction === 'xml2json' ? 'JSON' : 'XML'}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="fg">
          <label className="fl">{direction === 'xml2json' ? 'Input XML' : 'Input JSON'}</label>
          <textarea
            value={sourceText}
            onChange={(e) => setSourceText(e.target.value)}
            className="fta min-h-[420px] font-mono text-xs"
            spellCheck={false}
          />
        </div>
        <div className="fg">
          <div className="flex items-center justify-between mb-1.5">
            <label className="fl mb-0">{direction === 'xml2json' ? 'JSON Output' : 'XML Output'}</label>
            <button
              type="button"
              disabled={!converted.output}
              onClick={() => {
                navigator.clipboard.writeText(converted.output);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }}
              className="text-xs text-accent font-semibold flex items-center gap-1"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy Output'}
            </button>
          </div>
          {converted.error ? (
            <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-4 text-xs font-mono text-red-500">
              {converted.error}
            </div>
          ) : (
            <textarea
              value={converted.output}
              readOnly
              className="fta min-h-[420px] font-mono text-xs bg-bg-secondary"
              spellCheck={false}
            />
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------------- 4. SQL QUERY FORMATTER ---------------- */
const SQL_KEYWORDS = new Set([
  'SELECT', 'DISTINCT', 'FROM', 'WHERE', 'AND', 'OR', 'NOT', 'IN', 'IS', 'NULL', 'AS', 'ON', 'USING',
  'INNER', 'LEFT', 'RIGHT', 'FULL', 'CROSS', 'OUTER', 'JOIN', 'GROUP', 'BY', 'HAVING', 'ORDER', 'ASC', 'DESC',
  'LIMIT', 'OFFSET', 'FETCH', 'NEXT', 'ROWS', 'ONLY', 'UNION', 'ALL', 'INTERSECT', 'EXCEPT',
  'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE', 'CREATE', 'TABLE', 'ALTER', 'DROP', 'INDEX', 'VIEW',
  'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'BETWEEN', 'LIKE', 'ILIKE', 'EXISTS', 'WITH', 'RECURSIVE',
  'COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'COALESCE', 'CAST', 'PRIMARY', 'KEY', 'FOREIGN', 'REFERENCES', 'DEFAULT',
]);

const MAJOR_CLAUSES = [
  'SELECT DISTINCT', 'SELECT', 'FROM', 'LEFT OUTER JOIN', 'RIGHT OUTER JOIN', 'FULL OUTER JOIN',
  'LEFT JOIN', 'RIGHT JOIN', 'INNER JOIN', 'CROSS JOIN', 'JOIN', 'WHERE', 'GROUP BY', 'HAVING',
  'ORDER BY', 'LIMIT', 'OFFSET', 'UNION ALL', 'UNION', 'INSERT INTO', 'VALUES', 'UPDATE', 'SET',
  'DELETE FROM', 'WITH', 'RETURNING',
];

function formatSqlQuery(
  raw: string,
  opts: { keywordCase: 'upper' | 'lower' | 'preserve'; indentSpaces: number; minify: boolean }
): string {
  if (!raw.trim()) return '';

  // Protect strings and comments using placeholders
  const tokens: string[] = [];
  let protectedSql = raw.replace(
    /('(?:''|[^'])*'|"(?:""|[^"])*"|`(?:``|[^`])*`|--[^\n]*|\/\*[\s\S]*?\*\/)/g,
    (match) => {
      const idx = tokens.length;
      tokens.push(match);
      return `__SQLTOK_${idx}__`;
    }
  );

  // Normalize whitespace
  protectedSql = protectedSql.replace(/\s+/g, ' ').trim();

  if (opts.minify) {
    protectedSql = protectedSql.replace(/\s*([(),;])\s*/g, '$1 ');
    return protectedSql.replace(/__SQLTOK_(\d+)__/g, (_, i) => tokens[Number(i)]).trim();
  }

  // Apply keyword casing
  protectedSql = protectedSql.replace(/\b([A-Za-z_][A-Za-z0-9_]*)\b/g, (word) => {
    const up = word.toUpperCase();
    if (!SQL_KEYWORDS.has(up)) return word;
    if (opts.keywordCase === 'upper') return up;
    if (opts.keywordCase === 'lower') return word.toLowerCase();
    return word;
  });

  // Insert newlines before major clauses
  const sortedClauses = [...MAJOR_CLAUSES].sort((a, b) => b.length - a.length);
  const clauseRegex = new RegExp(`\\b(${sortedClauses.map((c) => c.replace(/\s+/g, '\\s+')).join('|')})\\b`, 'gi');
  protectedSql = protectedSql.replace(clauseRegex, (m) => `\n${m}`);

  // Break AND / OR inside WHERE/ON
  const indent = ' '.repeat(opts.indentSpaces);
  protectedSql = protectedSql.replace(/\b(AND|OR)\b/gi, (m) => `\n${indent}${m}`);

  // Break commas cleanly after SELECT columns (depth 0 parentheses)
  let out = '';
  let depth = 0;
  let inSelectBlock = false;
  const lines = protectedSql.split('\n').map((l) => l.trim()).filter(Boolean);

  lines.forEach((line, idx) => {
    const upperLine = line.toUpperCase();
    if (upperLine.startsWith('SELECT')) inSelectBlock = true;
    else if (/^(FROM|WHERE|GROUP BY|ORDER BY|HAVING|LIMIT|JOIN|LEFT|RIGHT|INNER|UNION)/.test(upperLine)) {
      inSelectBlock = false;
    }

    if (inSelectBlock && upperLine.startsWith('SELECT')) {
      // Split top-level commas in SELECT list
      const keywordMatch = line.match(/^(SELECT(?:\s+DISTINCT)?)\s+([\s\S]+)$/i);
      if (keywordMatch) {
        const kw = keywordMatch[1];
        const rest = keywordMatch[2];
        const cols: string[] = [];
        let cur = '';
        depth = 0;
        for (const ch of rest) {
          if (ch === '(') depth++;
          else if (ch === ')') depth = Math.max(0, depth - 1);
          if (ch === ',' && depth === 0) {
            cols.push(cur.trim());
            cur = '';
          } else {
            cur += ch;
          }
        }
        if (cur.trim()) cols.push(cur.trim());
        out += `${idx > 0 ? '\n' : ''}${kw}\n${indent}${cols.join(`,\n${indent}`)}`;
        return;
      }
    }

    if (/^(AND|OR)\b/i.test(line)) {
      out += `\n${indent}${line}`;
    } else if (/^(LEFT|RIGHT|INNER|FULL|CROSS)?\s*(OUTER\s+)?JOIN\b/i.test(line)) {
      out += `\n${line}`;
    } else if (line.includes(';')) {
      out += `${idx > 0 ? '\n' : ''}${line.replace(/;\s*/g, ';\n')}`;
    } else {
      out += `${idx > 0 ? '\n' : ''}${line}`;
    }
  });

  return out.replace(/__SQLTOK_(\d+)__/g, (_, i) => tokens[Number(i)]).trim();
}

function SqlQueryFormatterTool() {
  const [sql, setSql] = useState(
    `select u.id, u.full_name, u.email, count(o.id) as total_orders, sum(o.total_amount) as revenue from users u left join orders o on o.user_id = u.id and o.status = 'completed' where u.active = 1 and u.created_at >= '2025-01-01' group by u.id, u.full_name, u.email having count(o.id) >= 2 order by revenue desc limit 25;`
  );
  const [keywordCase, setKeywordCase] = useState<'upper' | 'lower' | 'preserve'>('upper');
  const [indentSpaces, setIndentSpaces] = useState(2);
  const [minify, setMinify] = useState(false);
  const [dialect, setDialect] = useState<'standard' | 'postgres' | 'mysql' | 'tsql'>('postgres');
  const [copied, setCopied] = useState(false);

  const formatted = useMemo(() => formatSqlQuery(sql, { keywordCase, indentSpaces, minify }), [sql, keywordCase, indentSpaces, minify]);

  const stats = useMemo(() => {
    const joins = (sql.match(/\bJOIN\b/gi) || []).length;
    const subqueries = Math.max(0, (sql.match(/\(\s*SELECT\b/gi) || []).length);
    return { chars: formatted.length, lines: formatted ? formatted.split('\n').length : 0, joins, subqueries };
  }, [sql, formatted]);

  return (
    <div className="space-y-4">
      <div className="bg-surface border border-border rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <select value={dialect} onChange={(e) => setDialect(e.target.value as typeof dialect)} className="fi py-1.5 text-xs">
            <option value="postgres">PostgreSQL</option>
            <option value="mysql">MySQL / MariaDB</option>
            <option value="standard">ANSI SQL</option>
            <option value="tsql">SQL Server (T-SQL)</option>
          </select>
          <select
            value={keywordCase}
            onChange={(e) => setKeywordCase(e.target.value as typeof keywordCase)}
            className="fi py-1.5 text-xs"
          >
            <option value="upper">Keywords: UPPERCASE</option>
            <option value="lower">Keywords: lowercase</option>
            <option value="preserve">Keywords: Preserve</option>
          </select>
          <select
            value={indentSpaces}
            onChange={(e) => setIndentSpaces(Number(e.target.value))}
            className="fi py-1.5 text-xs"
          >
            <option value={2}>Indent: 2 spaces</option>
            <option value={4}>Indent: 4 spaces</option>
          </select>
          <label className="flex items-center gap-1.5 cursor-pointer font-medium">
            <input type="checkbox" checked={minify} onChange={(e) => setMinify(e.target.checked)} className="accent-accent" />
            Minify Single Line
          </label>
        </div>

        <div className="flex items-center gap-3 text-text-muted font-mono text-[11px]">
          <span>{stats.lines} lines</span>
          <span>{stats.joins} joins</span>
          {stats.subqueries > 0 && <span>{stats.subqueries} subqueries</span>}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="fg">
          <div className="flex items-center justify-between mb-1.5">
            <label className="fl mb-0">Raw SQL Query</label>
            <button type="button" onClick={() => setSql('')} className="text-xs text-text-muted hover:text-red-500">
              Clear
            </button>
          </div>
          <textarea
            value={sql}
            onChange={(e) => setSql(e.target.value)}
            className="fta min-h-[380px] font-mono text-xs"
            spellCheck={false}
          />
        </div>

        <div className="fg">
          <div className="flex items-center justify-between mb-1.5">
            <label className="fl mb-0">Formatted SQL ({dialect.toUpperCase()})</label>
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={!formatted}
                onClick={() => downloadBlob(new Blob([formatted], { type: 'text/sql' }), 'query.sql')}
                className="text-xs text-text-secondary hover:text-accent font-semibold"
              >
                Download .sql
              </button>
              <button
                type="button"
                disabled={!formatted}
                onClick={() => {
                  navigator.clipboard.writeText(formatted);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
                className="text-xs text-accent font-semibold flex items-center gap-1"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy SQL'}
              </button>
            </div>
          </div>
          <textarea
            value={formatted}
            readOnly
            className="fta min-h-[380px] font-mono text-xs bg-bg-secondary leading-relaxed"
            spellCheck={false}
          />
        </div>
      </div>
    </div>
  );
}

export default function DeveloperDataTools({ toolId }: { toolId: string }) {
  if (toolId === 'json-to-excel-converter') return <JsonToExcelTool />;
  if (toolId === 'json-schema-generator') return <JsonSchemaGeneratorTool />;
  if (toolId === 'xml-to-json-converter') return <XmlToJsonTool />;
  return <SqlQueryFormatterTool />;
}
