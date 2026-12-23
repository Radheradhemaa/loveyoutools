import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';

function downloadText(content: string, filename: string) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/* ---------------- 1. HTML TO MARKDOWN CONVERTER ---------------- */
function convertHtmlNodeToMd(
  node: Node,
  opts: { bullet: '-' | '*'; atxHeadings: boolean; linkStyle: 'inline' | 'autolink' },
  listDepth = 0
): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent || '').replace(/\s+/g, ' ');
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return '';

  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  if (tag === 'script' || tag === 'style' || tag === 'noscript') return '';

  const childrenMd = () =>
    Array.from(el.childNodes)
      .map((c) => convertHtmlNodeToMd(c, opts, listDepth))
      .join('');

  switch (tag) {
    case 'h1':
    case 'h2':
    case 'h3':
    case 'h4':
    case 'h5':
    case 'h6': {
      const level = Number(tag[1]);
      const text = childrenMd().trim();
      if (!text) return '';
      if (!opts.atxHeadings && (level === 1 || level === 2)) {
        const ch = level === 1 ? '=' : '-';
        return `\n\n${text}\n${ch.repeat(Math.max(3, text.length))}\n\n`;
      }
      return `\n\n${'#'.repeat(level)} ${text}\n\n`;
    }
    case 'p':
    case 'div':
    case 'section':
    case 'article': {
      const text = childrenMd().trim();
      return text ? `\n\n${text}\n\n` : '';
    }
    case 'br':
      return '  \n';
    case 'hr':
      return '\n\n---\n\n';
    case 'strong':
    case 'b': {
      const t = childrenMd().trim();
      return t ? `**${t}**` : '';
    }
    case 'em':
    case 'i': {
      const t = childrenMd().trim();
      return t ? `*${t}*` : '';
    }
    case 'del':
    case 's':
    case 'strike': {
      const t = childrenMd().trim();
      return t ? `~~${t}~~` : '';
    }
    case 'code': {
      if (el.parentElement?.tagName.toLowerCase() === 'pre') {
        return el.textContent || '';
      }
      const txt = (el.textContent || '').trim();
      return txt.includes('`') ? `\`\` ${txt} \`\`` : `\`${txt}\``;
    }
    case 'pre': {
      const codeEl = el.querySelector('code');
      const cls = codeEl?.className || el.className || '';
      const langMatch = cls.match(/language-([a-zA-Z0-9_-]+)/);
      const lang = langMatch ? langMatch[1] : '';
      const body = (codeEl ? codeEl.textContent : el.textContent) || '';
      return `\n\n\`\`\`${lang}\n${body.replace(/^\n+|\n+$/g, '')}\n\`\`\`\n\n`;
    }
    case 'a': {
      const href = el.getAttribute('href') || '';
      const txt = childrenMd().trim() || href;
      if (!href) return txt;
      if (opts.linkStyle === 'autolink' && txt === href) return `<${href}>`;
      const title = el.getAttribute('title');
      return title ? `[${txt}](${href} "${title}")` : `[${txt}](${href})`;
    }
    case 'img': {
      const src = el.getAttribute('src') || '';
      const alt = el.getAttribute('alt') || '';
      return src ? `![${alt}](${src})` : '';
    }
    case 'blockquote': {
      const inner = childrenMd()
        .trim()
        .split('\n')
        .map((l) => `> ${l}`)
        .join('\n');
      return `\n\n${inner}\n\n`;
    }
    case 'ul':
    case 'ol': {
      const items = Array.from(el.children).filter((c) => c.tagName.toLowerCase() === 'li');
      const lines = items.map((li, idx) => {
        const prefix = tag === 'ol' ? `${idx + 1}. ` : `${opts.bullet} `;
        const indent = '  '.repeat(listDepth);
        const content = Array.from(li.childNodes)
          .map((c) => convertHtmlNodeToMd(c, opts, listDepth + 1))
          .join('')
          .replace(/\n{2,}/g, '\n' + indent + '  ')
          .trim();
        return `${indent}${prefix}${content}`;
      });
      return `\n${lines.join('\n')}\n`;
    }
    case 'table': {
      const rows = Array.from(el.querySelectorAll('tr'));
      if (rows.length === 0) return '';
      const matrix = rows.map((tr) =>
        Array.from(tr.children)
          .filter((c) => ['th', 'td'].includes(c.tagName.toLowerCase()))
          .map((cell) => (cell.textContent || '').replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|'))
      );
      const colCount = Math.max(...matrix.map((r) => r.length), 1);
      const normRows = matrix.map((r) => [...r, ...Array(Math.max(0, colCount - r.length)).fill('')]);
      const header = `| ${normRows[0].join(' | ')} |`;
      const sep = `| ${Array(colCount).fill('---').join(' | ')} |`;
      const body = normRows.slice(1).map((r) => `| ${r.join(' | ')} |`).join('\n');
      return `\n\n${header}\n${sep}${body ? `\n${body}` : ''}\n\n`;
    }
    default:
      return childrenMd();
  }
}

function HtmlToMarkdownTool() {
  const [htmlInput, setHtmlInput] = useState(`<article>
  <h1>Welcome to LoveYouTools</h1>
  <p>Convert <strong>rich HTML</strong>, <em>lists</em>, code snippets, and <code>tables</code> into clean GitHub-Flavored Markdown.</p>
  <h2>Key Highlights</h2>
  <ul>
    <li>Zero server uploads — 100% browser parsed</li>
    <li>Supports nested lists &amp; <a href="https://example.com">hyperlinks</a></li>
  </ul>
  <blockquote>Clean documentation starts with clean Markdown.</blockquote>
  <pre><code class="language-typescript">const greet = (name: string) => \`Hello, \${name}!\`;</code></pre>
  <table>
    <thead><tr><th>Feature</th><th>Status</th></tr></thead>
    <tbody>
      <tr><td>GFM Tables</td><td>Supported</td></tr>
      <tr><td>Code Fences</td><td>Supported</td></tr>
    </tbody>
  </table>
</article>`);
  const [bullet, setBullet] = useState<'-' | '*'>('-');
  const [atxHeadings, setAtxHeadings] = useState(true);
  const [copied, setCopied] = useState(false);

  const markdown = useMemo(() => {
    if (!htmlInput.trim()) return '';
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(htmlInput, 'text/html');
      const raw = convertHtmlNodeToMd(doc.body, { bullet, atxHeadings, linkStyle: 'inline' });
      return raw.replace(/\n{3,}/g, '\n\n').trim();
    } catch {
      return '';
    }
  }, [htmlInput, bullet, atxHeadings]);

  return (
    <div className="space-y-4">
      <div className="bg-surface border border-border rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <select value={bullet} onChange={(e) => setBullet(e.target.value as '-' | '*')} className="fi py-1.5 text-xs">
            <option value="-">List Marker: -</option>
            <option value="*">List Marker: *</option>
          </select>
          <label className="flex items-center gap-1.5 cursor-pointer font-medium">
            <input type="checkbox" checked={atxHeadings} onChange={(e) => setAtxHeadings(e.target.checked)} className="accent-accent" />
            ATX Headings (# H1)
          </label>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!markdown}
            onClick={() => {
              navigator.clipboard.writeText(markdown);
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            }}
            className="btn bs text-xs py-1.5 px-3 gap-1.5 disabled:opacity-40"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy Markdown'}
          </button>
          <button
            type="button"
            disabled={!markdown}
            onClick={() => downloadText(markdown, 'converted.md')}
            className="btn bp text-xs py-1.5 px-3 gap-1.5 disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" /> Download .md
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="fg">
          <div className="flex items-center justify-between mb-1.5">
            <label className="fl mb-0">HTML Input</label>
            <button type="button" onClick={() => setHtmlInput('')} className="text-xs text-text-muted hover:text-red-500">
              Clear
            </button>
          </div>
          <textarea
            value={htmlInput}
            onChange={(e) => setHtmlInput(e.target.value)}
            className="fta min-h-[410px] font-mono text-xs"
            spellCheck={false}
          />
        </div>
        <div className="fg">
          <label className="fl mb-1.5">Markdown Output</label>
          <textarea
            value={markdown}
            readOnly
            className="fta min-h-[410px] font-mono text-xs bg-bg-secondary"
            spellCheck={false}
          />
        </div>
      </div>
    </div>
  );
}

/* ---------------- 2. JWT DECODER & SIGNATURE VERIFIER ---------------- */
function base64UrlToUint8Array(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64url.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function decodeJwtPart(b64url: string): string {
  const bytes = base64UrlToUint8Array(b64url);
  return new TextDecoder('utf-8').decode(bytes);
}

const SAMPLE_JWT =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.' +
  'eyJzdWIiOiJ1c3JfOTQxODIwIiwibmFtZSI6IkFhcmF2IFNoYXJtYSIsInJvbGUiOiJhZG1pbiIsImlhdCI6MTc0MDAwMDAwMCwiZXhwIjoxOTAwMDAwMDAwfQ.' +
  '9H9zX3uD4qN-y5l_8l8o0qR-2J5jK9q6W4G6kZ6n9mE';

function JwtDecoderTool() {
  const [token, setToken] = useState(SAMPLE_JWT);
  const [secret, setSecret] = useState('');
  const [sigValid, setSigValid] = useState<'idle' | 'valid' | 'invalid' | 'unsupported'>('idle');
  const [copiedPart, setCopiedPart] = useState<string | null>(null);

  const decoded = useMemo(() => {
    const clean = token.trim();
    if (!clean) return { error: null as string | null, header: null, payload: null, signature: '', parts: [] as string[] };
    const parts = clean.split('.');
    if (parts.length !== 3) {
      return {
        error: `JWT must have 3 dot-separated segments (found ${parts.length}).`,
        header: null,
        payload: null,
        signature: '',
        parts,
      };
    }
    try {
      const header = JSON.parse(decodeJwtPart(parts[0])) as Record<string, unknown>;
      const payload = JSON.parse(decodeJwtPart(parts[1])) as Record<string, unknown>;
      return { error: null, header, payload, signature: parts[2], parts };
    } catch (e) {
      return {
        error: e instanceof Error ? e.message : 'Unable to decode Base64URL JSON segments.',
        header: null,
        payload: null,
        signature: '',
        parts,
      };
    }
  }, [token]);

  useEffect(() => {
    let cancelled = false;
    const verify = async () => {
      if (!secret.trim() || !decoded.header || decoded.parts.length !== 3) {
        setSigValid('idle');
        return;
      }
      const alg = String(decoded.header.alg || '');
      const hashAlg = alg === 'HS256' ? 'SHA-256' : alg === 'HS384' ? 'SHA-384' : alg === 'HS512' ? 'SHA-512' : null;
      if (!hashAlg) {
        setSigValid('unsupported');
        return;
      }
      try {
        const key = await crypto.subtle.importKey(
          'raw',
          new TextEncoder().encode(secret),
          { name: 'HMAC', hash: hashAlg },
          false,
          ['verify']
        );
        const data = new TextEncoder().encode(`${decoded.parts[0]}.${decoded.parts[1]}`);
        const sigBytes = base64UrlToUint8Array(decoded.parts[2]);
        const ok = await crypto.subtle.verify(
          'HMAC',
          key,
          sigBytes.buffer.slice(sigBytes.byteOffset, sigBytes.byteOffset + sigBytes.byteLength) as ArrayBuffer,
          data
        );
        if (!cancelled) setSigValid(ok ? 'valid' : 'invalid');
      } catch {
        if (!cancelled) setSigValid('invalid');
      }
    };
    verify();
    return () => {
      cancelled = true;
    };
  }, [secret, decoded]);

  const timeClaims = useMemo(() => {
    if (!decoded.payload) return [];
    const keys: Array<{ key: string; label: string }> = [
      { key: 'iat', label: 'Issued At (iat)' },
      { key: 'nbf', label: 'Not Before (nbf)' },
      { key: 'exp', label: 'Expires At (exp)' },
    ];
    const nowSec = Math.floor(Date.now() / 1000);
    return keys
      .filter((k) => typeof decoded.payload?.[k.key] === 'number')
      .map((k) => {
        const sec = decoded.payload![k.key] as number;
        const d = new Date(sec * 1000);
        const expired = k.key === 'exp' ? sec < nowSec : false;
        return { ...k, sec, formatted: d.toLocaleString(), iso: d.toISOString(), expired };
      });
  }, [decoded.payload]);

  const copyJson = (key: string, val: unknown) => {
    navigator.clipboard.writeText(JSON.stringify(val, null, 2));
    setCopiedPart(key);
    setTimeout(() => setCopiedPart(null), 1600);
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-surface border border-border rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <label className="fl mb-0">Encoded JWT Token</label>
              <button type="button" onClick={() => setToken('')} className="text-xs text-text-muted hover:text-red-500 flex items-center gap-1">
                <Trash2 className="w-3.5 h-3.5" /> Clear
              </button>
            </div>
            <textarea
              value={token}
              onChange={(e) => setToken(e.target.value)}
              className="fta min-h-[190px] font-mono text-xs break-all"
              placeholder="Paste eyJ... JWT here"
              spellCheck={false}
            />
            {decoded.parts.length === 3 && !decoded.error && (
              <div className="p-2.5 rounded-xl bg-bg-secondary/70 border border-border font-mono text-[11px] break-all leading-relaxed">
                <span className="text-rose-500">{decoded.parts[0]}</span>
                <span className="text-text-muted">.</span>
                <span className="text-violet-500">{decoded.parts[1]}</span>
                <span className="text-text-muted">.</span>
                <span className="text-sky-500">{decoded.parts[2]}</span>
              </div>
            )}
          </div>

          <div className="bg-surface border border-border rounded-2xl p-4 space-y-2.5">
            <label className="fl mb-0 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-accent" /> Verify HMAC Signature (HS256/384/512)
            </label>
            <input
              type="text"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder="Enter secret key to verify signature locally..."
              className="fi w-full font-mono text-xs"
            />
            {sigValid === 'valid' && (
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-600">
                <ShieldCheck className="w-4 h-4" /> Signature Verified
              </div>
            )}
            {sigValid === 'invalid' && (
              <div className="flex items-center gap-1.5 text-xs font-semibold text-red-500">
                <ShieldAlert className="w-4 h-4" /> Invalid Signature for this secret
              </div>
            )}
            {sigValid === 'unsupported' && (
              <div className="text-xs text-amber-600">
                Verification supports HMAC (HS256/HS384/HS512). Asymmetric RSA/ECDSA tokens are decoded safely without private key check.
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-7 space-y-4">
          {decoded.error ? (
            <div className="bg-red-500/10 border border-red-500/30 rounded-2xl p-4 text-xs font-mono text-red-500 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{decoded.error}</span>
            </div>
          ) : (
            <>
              <div className="bg-surface border border-border rounded-2xl p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-rose-500 uppercase tracking-wider">Header (Algorithm &amp; Type)</span>
                  <button
                    type="button"
                    disabled={!decoded.header}
                    onClick={() => copyJson('hdr', decoded.header)}
                    className="text-xs text-accent font-semibold flex items-center gap-1"
                  >
                    {copiedPart === 'hdr' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    Copy
                  </button>
                </div>
                <pre className="p-3 rounded-xl bg-bg-secondary font-mono text-xs overflow-x-auto">
                  {decoded.header ? JSON.stringify(decoded.header, null, 2) : ''}
                </pre>
              </div>

              <div className="bg-surface border border-border rounded-2xl p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-violet-500 uppercase tracking-wider">Payload (Claims &amp; Data)</span>
                  <button
                    type="button"
                    disabled={!decoded.payload}
                    onClick={() => copyJson('pay', decoded.payload)}
                    className="text-xs text-accent font-semibold flex items-center gap-1"
                  >
                    {copiedPart === 'pay' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    Copy
                  </button>
                </div>
                <pre className="p-3 rounded-xl bg-bg-secondary font-mono text-xs overflow-x-auto">
                  {decoded.payload ? JSON.stringify(decoded.payload, null, 2) : ''}
                </pre>
              </div>

              {timeClaims.length > 0 && (
                <div className="bg-surface border border-border rounded-2xl p-4 space-y-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-text-muted">Timestamp Inspector</span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {timeClaims.map((tc) => (
                      <div key={tc.key} className="p-2.5 rounded-xl bg-bg-secondary border border-border text-xs">
                        <div className="flex items-center justify-between gap-1 mb-1">
                          <span className="font-bold text-text-primary">{tc.label}</span>
                          {tc.key === 'exp' && (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                tc.expired ? 'bg-red-500/15 text-red-500' : 'bg-emerald-500/15 text-emerald-600'
                              }`}
                            >
                              {tc.expired ? 'EXPIRED' : 'ACTIVE'}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-text-secondary">{tc.formatted}</div>
                        <div className="text-[10px] text-text-muted font-mono mt-0.5">{tc.iso}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------------- 3. CRON EXPRESSION BUILDER ---------------- */
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function expandCronPart(expr: string, min: number, max: number): Set<number> | null {
  const out = new Set<number>();
  const parts = expr.split(',');
  for (const raw of parts) {
    const part = raw.trim();
    if (!part) return null;
    if (part === '*') {
      for (let i = min; i <= max; i++) out.add(i);
      continue;
    }
    const stepMatch = part.match(/^(\*|\d+-\d+)\/(\d+)$/);
    if (stepMatch) {
      const step = parseInt(stepMatch[2], 10);
      if (step <= 0) return null;
      let start = min;
      let end = max;
      if (stepMatch[1] !== '*') {
        const [a, b] = stepMatch[1].split('-').map(Number);
        start = Math.max(min, a);
        end = Math.min(max, b);
      }
      for (let i = start; i <= end; i += step) out.add(i);
      continue;
    }
    const rangeMatch = part.match(/^(\d+)-(\d+)$/);
    if (rangeMatch) {
      const a = parseInt(rangeMatch[1], 10);
      const b = parseInt(rangeMatch[2], 10);
      if (a > b || a < min || b > max) return null;
      for (let i = a; i <= b; i++) out.add(i);
      continue;
    }
    if (/^\d+$/.test(part)) {
      const v = parseInt(part, 10);
      if (v < min || v > max) return null;
      out.add(v);
      continue;
    }
    return null;
  }
  return out;
}

function describeCron(fields: string[]): string {
  if (fields.length !== 5) return 'Custom cron schedule';
  const [min, hr, dom, mon, dow] = fields;
  const parts: string[] = [];
  if (min === '*' && hr === '*') parts.push('Every minute');
  else if (min.startsWith('*/') && hr === '*') parts.push(`Every ${min.slice(2)} minutes`);
  else if (hr.startsWith('*/')) parts.push(`At minute ${min}, every ${hr.slice(2)} hours`);
  else if (min === '0' && hr === '*') parts.push('At the start of every hour');
  else parts.push(`At ${hr === '*' ? 'every hour' : hr.padStart(2, '0')}:${min === '*' ? 'every minute' : min.padStart(2, '0')}`);

  if (dom !== '*') parts.push(`on day ${dom} of the month`);
  if (mon !== '*') parts.push(`in month ${mon}`);
  if (dow !== '*') {
    if (dow === '1-5') parts.push('on weekdays (Mon–Fri)');
    else if (dow === '0,6' || dow === '6,0') parts.push('on weekends (Sat–Sun)');
    else parts.push(`on day-of-week ${dow}`);
  }
  return parts.join(', ');
}

function computeNextRuns(expr: string, count = 8, useUtc = false): Date[] {
  const segs = expr.trim().split(/\s+/);
  if (segs.length !== 5) return [];
  const mins = expandCronPart(segs[0], 0, 59);
  const hrs = expandCronPart(segs[1], 0, 23);
  const doms = expandCronPart(segs[2], 1, 31);
  const mons = expandCronPart(segs[3], 1, 12);
  const dows = expandCronPart(segs[4], 0, 6);
  if (!mins || !hrs || !doms || !mons || !dows) return [];

  const runs: Date[] = [];
  const cur = new Date();
  cur.setSeconds(0, 0);
  cur.setMinutes(cur.getMinutes() + 1);

  const maxIterations = 60 * 24 * 366;
  for (let iter = 0; iter < maxIterations && runs.length < count; iter++) {
    const m = useUtc ? cur.getUTCMonth() + 1 : cur.getMonth() + 1;
    const d = useUtc ? cur.getUTCDate() : cur.getDate();
    const w = useUtc ? cur.getUTCDay() : cur.getDay();
    const h = useUtc ? cur.getUTCHours() : cur.getHours();
    const mn = useUtc ? cur.getUTCMinutes() : cur.getMinutes();

    if (mons.has(m) && doms.has(d) && dows.has(w) && hrs.has(h) && mins.has(mn)) {
      runs.push(new Date(cur.getTime()));
    }
    cur.setMinutes(cur.getMinutes() + 1);
  }
  return runs;
}

const CRON_PRESETS = [
  { label: 'Every 5 min', expr: '*/5 * * * *' },
  { label: 'Hourly', expr: '0 * * * *' },
  { label: 'Daily 9:00 AM', expr: '0 9 * * *' },
  { label: 'Weekdays 8:30 AM', expr: '30 8 * * 1-5' },
  { label: 'Sunday Midnight', expr: '0 0 * * 0' },
  { label: '1st of Month', expr: '0 0 1 * *' },
];

function CronExpressionBuilderTool() {
  const [expr, setExpr] = useState('30 9 * * 1-5');
  const [useUtc, setUseUtc] = useState(false);
  const [copied, setCopied] = useState(false);

  const fields = expr.trim().split(/\s+/);
  const isValid = fields.length === 5 && computeNextRuns(expr, 1, useUtc).length >= 0 && (() => {
    if (fields.length !== 5) return false;
    return Boolean(
      expandCronPart(fields[0], 0, 59) &&
        expandCronPart(fields[1], 0, 23) &&
        expandCronPart(fields[2], 1, 31) &&
        expandCronPart(fields[3], 1, 12) &&
        expandCronPart(fields[4], 0, 6)
    );
  })();

  const updateField = (idx: number, val: string) => {
    const padded = [...fields];
    while (padded.length < 5) padded.push('*');
    padded[idx] = val || '*';
    setExpr(padded.slice(0, 5).join(' '));
  };

  const nextRuns = useMemo(() => (isValid ? computeNextRuns(expr, 8, useUtc) : []), [expr, isValid, useUtc]);

  return (
    <div className="space-y-5">
      {/* Presets & Main Expression */}
      <div className="bg-surface border border-border rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap gap-2">
          {CRON_PRESETS.map((p) => (
            <button
              key={p.expr}
              type="button"
              onClick={() => setExpr(p.expr)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                expr.trim() === p.expr
                  ? 'bg-accent text-white border-accent'
                  : 'bg-bg-secondary border-border hover:border-accent/60'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <input
            type="text"
            value={expr}
            onChange={(e) => setExpr(e.target.value)}
            className="fi flex-1 min-w-[220px] font-mono text-lg font-bold tracking-widest text-center"
            aria-label="Cron Expression"
          />
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(expr.trim());
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            }}
            className="btn bp py-2.5 px-4 text-xs gap-1.5"
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            {copied ? 'Copied' : 'Copy Cron'}
          </button>
        </div>

        <div
          className={`p-3 rounded-xl text-sm font-medium flex items-center gap-2 ${
            isValid
              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20'
              : 'bg-red-500/10 text-red-500 border border-red-500/20'
          }`}
        >
          {isValid ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{isValid ? describeCron(fields) : 'Invalid 5-field cron expression (expected: min hour dom month dow)'}</span>
        </div>
      </div>

      {/* Interactive Field Builders */}
      <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
        {[
          { idx: 0, title: 'Minute (0-59)', presets: ['*', '0', '*/5', '*/15', '30'] },
          { idx: 1, title: 'Hour (0-23)', presets: ['*', '0', '*/2', '9', '18'] },
          { idx: 2, title: 'Day of Month (1-31)', presets: ['*', '1', '15', '*/2', '1-5'] },
          { idx: 3, title: 'Month (1-12)', presets: ['*', '1', '1,6', '*/3', '1-6'] },
          { idx: 4, title: 'Weekday (0-6)', presets: ['*', '1-5', '0,6', '1', '5'] },
        ].map((cfg) => (
          <div key={cfg.idx} className="bg-surface border border-border rounded-2xl p-3 space-y-2">
            <label className="text-[11px] font-bold text-text-muted block">{cfg.title}</label>
            <input
              type="text"
              value={fields[cfg.idx] || '*'}
              onChange={(e) => updateField(cfg.idx, e.target.value)}
              className="fi w-full font-mono text-xs text-center font-bold"
            />
            <div className="flex flex-wrap gap-1">
              {cfg.presets.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => updateField(cfg.idx, p)}
                  className="px-2 py-0.5 rounded bg-bg-secondary hover:bg-accent/15 text-[10px] font-mono border border-border"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Reference + Next Runs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-surface border border-border rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5">
              <CalendarClock className="w-4 h-4 text-accent" /> Next 8 Scheduled Runs
            </h3>
            <label className="text-xs flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={useUtc} onChange={(e) => setUseUtc(e.target.checked)} className="accent-accent" />
              UTC Timezone
            </label>
          </div>
          {nextRuns.length === 0 ? (
            <p className="text-xs text-text-muted py-6 text-center">No upcoming runs found within the next 365 days.</p>
          ) : (
            <ol className="space-y-1.5 text-xs font-mono">
              {nextRuns.map((d, idx) => (
                <li key={idx} className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-bg-secondary/60 border border-border">
                  <span className="text-text-muted">#{idx + 1}</span>
                  <span className="font-semibold text-text-primary">
                    {useUtc ? d.toUTCString() : d.toLocaleString()}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>

        <div className="bg-surface border border-border rounded-2xl p-4 space-y-2.5 text-xs">
          <h3 className="font-bold uppercase tracking-wider">Quick Syntax Reference</h3>
          <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
            <div className="p-2 rounded bg-bg-secondary border border-border"><strong>*</strong> — Any value</div>
            <div className="p-2 rounded bg-bg-secondary border border-border"><strong>*/N</strong> — Every N steps</div>
            <div className="p-2 rounded bg-bg-secondary border border-border"><strong>A-B</strong> — Inclusive range</div>
            <div className="p-2 rounded bg-bg-secondary border border-border"><strong>A,B</strong> — Multiple values</div>
          </div>
          <p className="text-text-muted pt-1">
            Months: {MONTH_NAMES.map((m, i) => `${i + 1}=${m}`).join(', ')}
          </p>
          <p className="text-text-muted">
            Weekdays: {DOW_NAMES.map((d, i) => `${i}=${d}`).join(', ')}
          </p>
        </div>
      </div>
    </div>
  );
}

/* ---------------- 4. UPGRADED REGEX TESTER ---------------- */
const REGEX_PRESETS = [
  { label: 'Email', pattern: '[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}', sample: 'Reach support@loveyoutools.in or admin@acme-corp.org today.' },
  { label: 'URL', pattern: 'https?://[\\w.-]+(?:/[\\w./?%&=-]*)?', sample: 'Visit https://loveyoutools.in/tools or http://example.com/docs?v=2.' },
  { label: 'IPv4', pattern: '\\b(?:25[0-5]|2[0-4]\\d|[01]?\\d\\d?)(?:\\.(?:25[0-5]|2[0-4]\\d|[01]?\\d\\d?)){3}\\b', sample: 'Server IPs: 192.168.1.1, 10.0.0.42, invalid 999.1.1.1' },
  { label: 'Date (YYYY-MM-DD)', pattern: '\\b(\\d{4})-(\\d{2})-(\\d{2})\\b', sample: 'Launch dates: 2026-04-15 and 2026-12-31.' },
  { label: 'Hex Color', pattern: '#(?:[0-9a-fA-F]{3}){1,2}\\b', sample: 'Palette: #e8501a, #2563eb, #fff, invalid #12345z' },
];

function UpgradedRegexTester() {
  const [pattern, setPattern] = useState(REGEX_PRESETS[0].pattern);
  const [flags, setFlags] = useState({ g: true, i: true, m: false, s: false, u: false });
  const [testText, setTestText] = useState(REGEX_PRESETS[0].sample);
  const [replaceWith, setReplaceWith] = useState('[REDACTED]');
  const [showReplace, setShowReplace] = useState(false);
  const [copied, setCopied] = useState(false);

  const flagStr = (Object.keys(flags) as Array<keyof typeof flags>).filter((f) => flags[f]).join('');

  const analysis = useMemo(() => {
    if (!pattern) return { error: null as string | null, matches: [] as Array<{ match: string; index: number; end: number; groups: string[] }>, replaced: testText };
    try {
      const re = new RegExp(pattern, flagStr);
      const matches: Array<{ match: string; index: number; end: number; groups: string[] }> = [];
      if (flagStr.includes('g')) {
        let m: RegExpExecArray | null;
        let guard = 0;
        while ((m = re.exec(testText)) !== null && guard++ < 2000) {
          matches.push({ match: m[0], index: m.index, end: m.index + m[0].length, groups: m.slice(1) });
          if (m[0].length === 0) re.lastIndex++;
        }
      } else {
        const m = re.exec(testText);
        if (m) matches.push({ match: m[0], index: m.index, end: m.index + m[0].length, groups: m.slice(1) });
      }
      const replaced = testText.replace(new RegExp(pattern, flagStr), replaceWith);
      return { error: null, matches, replaced };
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Invalid regular expression', matches: [], replaced: testText };
    }
  }, [pattern, flagStr, testText, replaceWith]);

  const highlightedParts = useMemo(() => {
    if (analysis.error || analysis.matches.length === 0) return null;
    const nodes: Array<{ text: string; matched: boolean; idx?: number }> = [];
    let cursor = 0;
    analysis.matches.forEach((m, i) => {
      if (m.index > cursor) nodes.push({ text: testText.slice(cursor, m.index), matched: false });
      if (m.end > m.index) nodes.push({ text: testText.slice(m.index, m.end), matched: true, idx: i });
      cursor = Math.max(cursor, m.end);
    });
    if (cursor < testText.length) nodes.push({ text: testText.slice(cursor), matched: false });
    return nodes;
  }, [testText, analysis]);

  return (
    <div className="space-y-5">
      <div className="bg-surface border border-border rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-bold text-text-muted uppercase mr-1">Presets:</span>
          {REGEX_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => {
                setPattern(p.pattern);
                setTestText(p.sample);
              }}
              className="px-2.5 py-1 rounded-lg bg-bg-secondary hover:bg-accent/15 text-xs font-semibold border border-border"
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-8 fg">
            <label className="fl">Regular Expression</label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted font-mono font-bold">/</span>
              <input
                type="text"
                value={pattern}
                onChange={(e) => setPattern(e.target.value)}
                className="fi w-full pl-6 pr-16 font-mono text-sm"
                spellCheck={false}
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-accent font-mono text-xs font-bold">/{flagStr}</span>
            </div>
          </div>

          <div className="md:col-span-4 fg">
            <label className="fl">Flags</label>
            <div className="flex gap-1.5">
              {(['g', 'i', 'm', 's', 'u'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFlags((prev) => ({ ...prev, [f]: !prev[f] }))}
                  className={`flex-1 py-2 rounded-lg font-mono text-xs font-bold border ${
                    flags[f] ? 'bg-accent text-white border-accent' : 'bg-bg-secondary border-border text-text-muted'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
          {['\\d+', '\\w+', '\\s+', '[a-zA-Z]+', '(\\w+)', '^...$', '\\b...\\b', '(?=...)'].map((tok) => (
            <button
              key={tok}
              type="button"
              onClick={() => setPattern((prev) => prev + tok)}
              className="px-2 py-0.5 rounded bg-bg-secondary border border-border hover:border-accent text-text-secondary"
            >
              +{tok}
            </button>
          ))}
          <label className="ml-auto flex items-center gap-1.5 font-sans text-xs font-semibold cursor-pointer">
            <input type="checkbox" checked={showReplace} onChange={(e) => setShowReplace(e.target.checked)} className="accent-accent" />
            Find &amp; Replace Mode
          </label>
        </div>

        {analysis.error && (
          <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-500 font-mono text-xs">
            {analysis.error}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="space-y-3">
          <div className="fg">
            <div className="flex items-center justify-between mb-1.5">
              <label className="fl mb-0">Test String</label>
              <span className="text-xs font-semibold text-accent">{analysis.matches.length} match(es)</span>
            </div>
            <textarea
              value={testText}
              onChange={(e) => setTestText(e.target.value)}
              className="fta min-h-[160px] font-mono text-xs"
              spellCheck={false}
            />
          </div>

          <div className="fg">
            <label className="fl mb-1.5">Highlighted Matches</label>
            <div className="p-3.5 rounded-xl border border-border bg-bg-secondary/60 font-mono text-xs whitespace-pre-wrap break-words min-h-[110px] leading-relaxed">
              {highlightedParts
                ? highlightedParts.map((part, idx) =>
                    part.matched ? (
                      <mark
                        key={idx}
                        className="bg-amber-300/60 dark:bg-amber-500/40 text-text-primary rounded px-0.5 border-b-2 border-accent"
                      >
                        {part.text}
                      </mark>
                    ) : (
                      <span key={idx}>{part.text}</span>
                    )
                  )
                : testText}
            </div>
          </div>

          {showReplace && (
            <div className="bg-surface border border-border rounded-2xl p-3 space-y-2">
              <div className="flex items-center gap-2">
                <label className="text-xs font-bold shrink-0">Replace with:</label>
                <input
                  type="text"
                  value={replaceWith}
                  onChange={(e) => setReplaceWith(e.target.value)}
                  placeholder="Replacement (supports $1, $2...)"
                  className="fi flex-1 font-mono text-xs"
                />
              </div>
              <pre className="p-2.5 rounded-xl bg-bg-secondary font-mono text-xs whitespace-pre-wrap break-all">
                {analysis.replaced}
              </pre>
            </div>
          )}
        </div>

        <div className="fg">
          <div className="flex items-center justify-between mb-1.5">
            <label className="fl mb-0">Matches &amp; Capture Groups</label>
            <button
              type="button"
              disabled={analysis.matches.length === 0}
              onClick={() => {
                navigator.clipboard.writeText(JSON.stringify(analysis.matches, null, 2));
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }}
              className="text-xs text-accent font-semibold flex items-center gap-1 disabled:opacity-40"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied JSON' : 'Copy Matches'}
            </button>
          </div>
          <div className="border border-border rounded-xl p-3 bg-bg-secondary/40 min-h-[300px] max-h-[430px] overflow-y-auto space-y-2 font-mono text-xs">
            {analysis.matches.length === 0 ? (
              <p className="text-center text-text-muted py-12">No matches found.</p>
            ) : (
              analysis.matches.map((m, idx) => (
                <div key={idx} className="bg-surface border border-border rounded-xl p-2.5 space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="font-bold text-accent">Match #{idx + 1}</span>
                    <span className="text-text-muted">Index {m.index}–{m.end}</span>
                  </div>
                  <div className="p-1.5 rounded bg-bg-secondary break-all font-semibold">{m.match || '(empty string)'}</div>
                  {m.groups.length > 0 && (
                    <div className="pt-1 border-t border-border/60 space-y-0.5 text-[11px]">
                      {m.groups.map((g, gi) => (
                        <div key={gi} className="text-text-secondary">
                          Group ${gi + 1}: <span className="font-semibold text-text-primary">{g ?? '(undefined)'}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function DeveloperWebSecurityTools({ toolId }: { toolId: string }) {
  if (toolId === 'html-to-markdown-converter') return <HtmlToMarkdownTool />;
  if (toolId === 'jwt-decoder') return <JwtDecoderTool />;
  if (toolId === 'cron-expression-builder') return <CronExpressionBuilderTool />;
  return <UpgradedRegexTester />;
}
