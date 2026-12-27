export type SpeedUnit = 'Mbps' | 'MB/s' | 'Gbps';
export type ServerMode = 'auto' | 'cloudflare' | 'direct';

export interface SpeedMetrics {
  download: number; // Mbps (decimal: 1 Mbps = 1,000,000 bits/sec)
  upload: number; // Mbps
  ping: number; // ms (unloaded median/trimmed mean)
  pingMin: number; // ms
  pingMax: number; // ms
  jitter: number; // ms
  packetLoss: number; // 0..100 %
  downloadLatency: number; // ms (loaded RTT during download)
  uploadLatency: number; // ms (loaded RTT during upload)
  downloadedBytes: number;
  uploadedBytes: number;
}

export interface HistoryPoint {
  speed: number; // Mbps
  t: number; // seconds from phase start
  kind: 'download' | 'upload';
}

export interface SavedSpeedTest {
  id: string;
  timestamp: number;
  download: number;
  upload: number;
  ping: number;
  jitter: number;
  packetLoss: number;
  serverLabel: string;
  isp: string;
  location: string;
}

export interface ClientInfo {
  ip: string;
  isp: string;
  asn: string;
  city: string;
  region: string;
  country: string;
  countryCode: string;
  postal: string;
  timezone: string;
  location: string;
  serverLabel: string;
  source: 'detecting' | 'ip' | 'gps' | 'manual' | 'fallback';
  accuracyMeters: number | null;
  lat: number | null;
  lon: number | null;
  connectionType: string;
}

export interface LocationSearchResult {
  displayName: string;
  city: string;
  region: string;
  country: string;
  countryCode: string;
  postal: string;
  lat: number;
  lon: number;
}

export const INITIAL_CLIENT_INFO: ClientInfo = {
  ip: 'Detecting...',
  isp: 'Detecting...',
  asn: '',
  city: '',
  region: '',
  country: '',
  countryCode: '',
  postal: '',
  timezone: '',
  location: 'Detecting...',
  serverLabel: 'Auto Edge',
  source: 'detecting',
  accuracyMeters: null,
  lat: null,
  lon: null,
  connectionType: '',
};

export const INITIAL_METRICS: SpeedMetrics = {
  download: 0,
  upload: 0,
  ping: 0,
  pingMin: 0,
  pingMax: 0,
  jitter: 0,
  packetLoss: 0,
  downloadLatency: 0,
  uploadLatency: 0,
  downloadedBytes: 0,
  uploadedBytes: 0,
};

// Verified HTTPS + CORS-enabled endpoints
export const CF_TRACE_URL = 'https://speed.cloudflare.com/cdn-cgi/trace';
export const CF_DOWN_BASE = 'https://speed.cloudflare.com/__down';
export const CF_UP_URL = 'https://speed.cloudflare.com/__up';
export const HTTPBIN_POST_URL = 'https://httpbin.org/post';

const PHASE_DURATION_MS = 6500;
const DOWNLOAD_WARMUP_BYTES = 512_000;
const DOWNLOAD_STREAM_BYTES = 25_000_000;
const SERVER_DOWNLOAD_BYTES = 16 * 1024 * 1024;
const UPLOAD_WARMUP_BYTES = 16 * 1024;
const UPLOAD_CHUNK_FAST = 4 * 1024 * 1024;
const UPLOAD_CHUNK_MED = 2 * 1024 * 1024;
const UPLOAD_CHUNK_SLOW = 512 * 1024;

// Nonlinear gauge ticks so slow, medium, and gigabit connections all read clearly
export const GAUGE_TICKS = [0, 5, 10, 25, 50, 100, 250, 500, 1000];
export const HISTORY_STORAGE_KEY = 'sonupix_speedtest_history_v2';
const SAVED_LOCATION_KEY = 'sonupix_speedtest_location_v1';

export interface SavedExactLocation {
  city: string;
  region: string;
  country: string;
  countryCode: string;
  postal: string;
  location: string;
  lat: number;
  lon: number;
  accuracyMeters: number | null;
  source: 'gps' | 'manual';
  updatedAt: number;
}

export function loadSavedLocation(): SavedExactLocation | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SAVED_LOCATION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedExactLocation;
    if (!parsed || !parsed.location || (parsed.source !== 'gps' && parsed.source !== 'manual')) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveExactLocation(loc: SavedExactLocation | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!loc) window.localStorage.removeItem(SAVED_LOCATION_KEY);
    else window.localStorage.setItem(SAVED_LOCATION_KEY, JSON.stringify(loc));
  } catch {
    // ignore storage quota errors
  }
}

// Map common Cloudflare IATA airport codes to friendly city names for server badge only
const CF_COLO_NAMES: Record<string, string> = {
  DEL: 'New Delhi',
  BOM: 'Mumbai',
  BLR: 'Bengaluru',
  MAA: 'Chennai',
  HYD: 'Hyderabad',
  CCU: 'Kolkata',
  PNQ: 'Pune',
  AMD: 'Ahmedabad',
  COK: 'Kochi',
  SIN: 'Singapore',
  DXB: 'Dubai',
  LHR: 'London',
  FRA: 'Frankfurt',
  AMS: 'Amsterdam',
  CDG: 'Paris',
  IAD: 'Ashburn',
  EWR: 'Newark',
  ORD: 'Chicago',
  DFW: 'Dallas',
  LAX: 'Los Angeles',
  SJC: 'San Jose',
  SEA: 'Seattle',
  MIA: 'Miami',
  YYZ: 'Toronto',
  NRT: 'Tokyo',
  HKG: 'Hong Kong',
  SYD: 'Sydney',
};

export function createAbortError(): Error {
  const err = new Error('Test stopped');
  err.name = 'AbortError';
  return err;
}

export function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string };
  return e.name === 'AbortError' || e.message === 'AbortError';
}

export function withTimeoutSignal(
  parent: AbortSignal,
  timeoutMs: number
): { signal: AbortSignal; cleanup: () => void } {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  const onParentAbort = () => ctrl.abort();
  if (parent.aborted) {
    ctrl.abort();
  } else {
    parent.addEventListener('abort', onParentAbort, { once: true });
  }
  return {
    signal: ctrl.signal,
    cleanup: () => {
      window.clearTimeout(timer);
      parent.removeEventListener('abort', onParentAbort);
    },
  };
}

export function formatSpeedValue(mbps: number, unit: SpeedUnit): string {
  if (unit === 'MB/s') return (mbps / 8).toFixed(mbps / 8 >= 100 ? 1 : 2);
  if (unit === 'Gbps') return (mbps / 1000).toFixed(mbps / 1000 >= 1 ? 2 : 3);
  return mbps >= 100 ? mbps.toFixed(1) : mbps.toFixed(2);
}

export function formatSpeedCompact(mbps: number, unit: SpeedUnit): string {
  if (unit === 'MB/s') return (mbps / 8).toFixed(1);
  if (unit === 'Gbps') return (mbps / 1000).toFixed(2);
  return mbps.toFixed(1);
}

export function formatBytesMB(bytes: number): string {
  if (bytes <= 0) return '0 MB';
  const mb = bytes / (1000 * 1000);
  if (mb < 1) return `${(bytes / 1000).toFixed(0)} KB`;
  return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
}

export function speedToGaugeRatio(mbps: number): number {
  const val = Math.max(0, mbps);
  const lastIdx = GAUGE_TICKS.length - 1;
  if (val >= GAUGE_TICKS[lastIdx]) return 1;
  for (let i = 0; i < lastIdx; i++) {
    const lo = GAUGE_TICKS[i];
    const hi = GAUGE_TICKS[i + 1];
    if (val <= hi) {
      const frac = (val - lo) / (hi - lo);
      return (i + frac) / lastIdx;
    }
  }
  return 1;
}

export function detectConnectionType(): string {
  if (typeof navigator === 'undefined') return '';
  const nav = navigator as Navigator & {
    connection?: { effectiveType?: string; type?: string; downlink?: number };
  };
  const conn = nav.connection;
  if (!conn) return '';
  const parts: string[] = [];
  if (conn.type && conn.type !== 'unknown') {
    parts.push(conn.type.charAt(0).toUpperCase() + conn.type.slice(1));
  }
  if (conn.effectiveType) {
    parts.push(conn.effectiveType.toUpperCase());
  }
  return parts.join(' • ');
}

export function parseCfTrace(text: string): { ip?: string; colo?: string; loc?: string } {
  const out: { ip?: string; colo?: string; loc?: string } = {};
  for (const line of text.split('\n')) {
    const idx = line.indexOf('=');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    if (key === 'ip' && val) out.ip = val;
    if (key === 'colo' && val) out.colo = val;
    if (key === 'loc' && val) out.loc = val;
  }
  return out;
}

export function formatServerLabel(colo?: string, base = 'Cloudflare'): string {
  if (!colo) return `${base} Edge`;
  const city = CF_COLO_NAMES[colo.toUpperCase()];
  return city ? `${city} (${colo})` : `${base} (${colo})`;
}

function buildLocationString(city: string, region: string, country: string): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const raw of [city, region, country]) {
    const val = raw.trim();
    if (!val) continue;
    const key = val.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    parts.push(val);
  }
  return parts.join(', ');
}

function countryNameFromCode(code: string): string {
  if (!code || code.length !== 2) return '';
  try {
    const dn = new Intl.DisplayNames(['en'], { type: 'region' });
    return dn.of(code.toUpperCase()) || code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
}

export function loadSavedHistory(): SavedSpeedTest[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 12) : [];
  } catch {
    return [];
  }
}

export function saveHistoryList(items: SavedSpeedTest[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(items.slice(0, 12)));
  } catch {
    // ignore storage quota errors
  }
}

// Compute trimmed steady-state throughput (Mbps) from interval rate samples
export function computeSteadyStateMbps(
  intervals: Array<{ t: number; bytes: number }>,
  fallbackTotalBytes: number,
  fallbackElapsedSec: number,
  skipInitialSec = 1.1
): number {
  const overall = fallbackElapsedSec > 0.05 ? (fallbackTotalBytes * 8) / (fallbackElapsedSec * 1_000_000) : 0;
  if (intervals.length < 4) return overall;

  // Discard initial TCP slow-start ramp-up when test lasted long enough
  const maxT = intervals[intervals.length - 1].t;
  const cutoff = maxT > skipInitialSec + 1.5 ? skipInitialSec : maxT * 0.2;
  const steady = intervals.filter((pt) => pt.t >= cutoff);
  if (steady.length < 3) return overall;

  const rates: number[] = [];
  for (let i = 1; i < steady.length; i++) {
    const dt = steady[i].t - steady[i - 1].t;
    const db = steady[i].bytes - steady[i - 1].bytes;
    if (dt >= 0.08 && db >= 0) {
      rates.push((db * 8) / (dt * 1_000_000));
    }
  }
  if (rates.length < 3) {
    const first = steady[0];
    const last = steady[steady.length - 1];
    const dt = last.t - first.t;
    if (dt > 0.25 && last.bytes > first.bytes) {
      return ((last.bytes - first.bytes) * 8) / (dt * 1_000_000);
    }
    return overall;
  }

  // Drop bottom 15% (TCP stall / GC) and top 10% (burst/buffer spike) — Ookla/M-Lab style steady-state mean
  rates.sort((a, b) => a - b);
  const loIdx = Math.floor(rates.length * 0.15);
  const hiIdx = Math.max(loIdx + 1, Math.ceil(rates.length * 0.9));
  const trimmed = rates.slice(loIdx, hiIdx);
  const trimmedMean = trimmed.reduce((a, b) => a + b, 0) / trimmed.length;

  // Also compute pure byte/time rate over steady window to prevent tiny-bucket drift
  const first = steady[0];
  const last = steady[steady.length - 1];
  const windowDt = last.t - first.t;
  const windowRate =
    windowDt > 0.3 && last.bytes > first.bytes
      ? ((last.bytes - first.bytes) * 8) / (windowDt * 1_000_000)
      : trimmedMean;

  return Math.max(0, windowRate * 0.65 + trimmedMean * 0.35);
}

// Fast uncompressible random payload generator (tiles a 256 KB crypto-random block)
export function buildUncompressiblePayload(size: number): Uint8Array {
  const data = new Uint8Array(size);
  const seedSize = Math.min(256 * 1024, size);
  const seed = new Uint8Array(seedSize);
  const step = 65536;
  for (let i = 0; i < seedSize; i += step) {
    window.crypto.getRandomValues(seed.subarray(i, Math.min(i + step, seedSize)));
  }
  for (let offset = 0; offset < size; offset += seedSize) {
    const remaining = size - offset;
    data.set(remaining >= seedSize ? seed : seed.subarray(0, remaining), offset);
  }
  return data;
}

interface GeoCandidate {
  ip?: string;
  city?: string;
  region?: string;
  country?: string;
  countryCode?: string;
  postal?: string;
  isp?: string;
  asn?: string;
  timezone?: string;
  lat?: number | null;
  lon?: number | null;
}

export async function fetchAccurateIpLocation(
  parentSignal: AbortSignal
): Promise<ClientInfo> {
  const connType = detectConnectionType();
  const browserTz = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch {
      return '';
    }
  })();

  // Query Cloudflare trace AND IPv4 ipify in parallel (IPv6 often maps to a distant ISP hub city!)
  const [trace, ipv4Res] = await Promise.all([
    (async () => {
      const { signal, cleanup } = withTimeoutSignal(parentSignal, 3000);
      try {
        const res = await fetch(`${CF_TRACE_URL}?t=${Date.now()}`, { cache: 'no-store', signal });
        if (res.ok) return parseCfTrace(await res.text());
      } catch {
        // ignore
      } finally {
        cleanup();
      }
      return null;
    })(),
    (async () => {
      const { signal, cleanup } = withTimeoutSignal(parentSignal, 3000);
      try {
        const res = await fetch('https://api.ipify.org?format=json', { cache: 'no-store', signal });
        if (res.ok) {
          const data = (await res.json()) as { ip?: string };
          return data?.ip || '';
        }
      } catch {
        // ignore
      } finally {
        cleanup();
      }
      return '';
    })(),
  ]);

  const knownIp = ipv4Res || trace?.ip || '';
  const isIpv6 = knownIp.includes(':');
  const serverLabel = formatServerLabel(trace?.colo);

  const candidates: GeoCandidate[] = [];

  const tryFetchJson = async (url: string, timeoutMs = 3500): Promise<Record<string, any> | null> => {
    if (parentSignal.aborted) return null;
    const { signal, cleanup } = withTimeoutSignal(parentSignal, timeoutMs);
    try {
      const res = await fetch(url, { cache: 'no-store', signal });
      if (!res.ok) return null;
      return (await res.json()) as Record<string, any>;
    } catch {
      return null;
    } finally {
      cleanup();
    }
  };

  // Query 6 independent geo databases in parallel using IPv4 when available for much closer city accuracy
  const ipParam = knownIp && !isIpv6 ? encodeURIComponent(knownIp) : '';
  const [ipWho, ipInfo, geoJs, freeIpApi, ipApi, serverGeo] = await Promise.all([
    tryFetchJson(ipParam ? `https://ipwho.is/${ipParam}` : 'https://ipwho.is/'),
    tryFetchJson(ipParam ? `https://ipinfo.io/${ipParam}/json` : 'https://ipinfo.io/json'),
    tryFetchJson(ipParam ? `https://get.geojs.io/v1/ip/geo/${ipParam}.json` : 'https://get.geojs.io/v1/ip/geo.json'),
    tryFetchJson(ipParam ? `https://freeipapi.com/api/json/${ipParam}` : 'https://freeipapi.com/api/json/'),
    tryFetchJson(ipParam ? `https://ipapi.co/${ipParam}/json/` : 'https://ipapi.co/json/'),
    tryFetchJson(`/api/speedtest/geo?t=${Date.now()}`, 3000),
  ]);

  if (ipWho && ipWho.success !== false) {
    candidates.push({
      ip: String(ipWho.ip || ''),
      city: String(ipWho.city || ''),
      region: String(ipWho.region || ''),
      country: String(ipWho.country || ''),
      countryCode: String(ipWho.country_code || ''),
      postal: String(ipWho.postal || ''),
      isp: String(ipWho.connection?.isp || ipWho.connection?.org || ''),
      asn: ipWho.connection?.asn ? `AS${ipWho.connection.asn}` : '',
      timezone: String(ipWho.timezone?.id || ''),
      lat: typeof ipWho.latitude === 'number' ? ipWho.latitude : null,
      lon: typeof ipWho.longitude === 'number' ? ipWho.longitude : null,
    });
  }

  if (ipInfo && !ipInfo.error && !ipInfo.bogon) {
    const locParts = typeof ipInfo.loc === 'string' ? ipInfo.loc.split(',') : [];
    const lat = locParts.length === 2 ? Number(locParts[0]) : null;
    const lon = locParts.length === 2 ? Number(locParts[1]) : null;
    const orgRaw = String(ipInfo.org || '');
    const asnMatch = /^(AS\d+)\s*(.*)$/.exec(orgRaw);
    const code = String(ipInfo.country || '');
    candidates.push({
      ip: String(ipInfo.ip || ''),
      city: String(ipInfo.city || ''),
      region: String(ipInfo.region || ''),
      country: countryNameFromCode(code) || code,
      countryCode: code,
      postal: String(ipInfo.postal || ''),
      isp: asnMatch ? asnMatch[2].trim() : orgRaw,
      asn: asnMatch ? asnMatch[1] : '',
      timezone: String(ipInfo.timezone || ''),
      lat: lat !== null && Number.isFinite(lat) ? lat : null,
      lon: lon !== null && Number.isFinite(lon) ? lon : null,
    });
  }

  if (geoJs && !geoJs.error) {
    candidates.push({
      ip: String(geoJs.ip || ''),
      city: String(geoJs.city || ''),
      region: String(geoJs.region || ''),
      country: String(geoJs.country || ''),
      countryCode: String(geoJs.country_code || ''),
      isp: String(geoJs.organization_name || geoJs.organization || ''),
      asn: geoJs.asn ? `AS${geoJs.asn}` : '',
      timezone: String(geoJs.timezone || ''),
      lat: Number.isFinite(Number(geoJs.latitude)) ? Number(geoJs.latitude) : null,
      lon: Number.isFinite(Number(geoJs.longitude)) ? Number(geoJs.longitude) : null,
    });
  }

  if (freeIpApi && freeIpApi.ipAddress) {
    candidates.push({
      ip: String(freeIpApi.ipAddress || ''),
      city: String(freeIpApi.cityName || ''),
      region: String(freeIpApi.regionName || ''),
      country: String(freeIpApi.countryName || ''),
      countryCode: String(freeIpApi.countryCode || ''),
      postal: String(freeIpApi.zipCode || ''),
      timezone: Array.isArray(freeIpApi.timeZones) ? String(freeIpApi.timeZones[0] || '') : '',
      lat: typeof freeIpApi.latitude === 'number' ? freeIpApi.latitude : null,
      lon: typeof freeIpApi.longitude === 'number' ? freeIpApi.longitude : null,
    });
  }

  if (ipApi && !ipApi.error) {
    candidates.push({
      ip: String(ipApi.ip || ''),
      city: String(ipApi.city || ''),
      region: String(ipApi.region || ''),
      country: String(ipApi.country_name || ''),
      countryCode: String(ipApi.country_code || ''),
      postal: String(ipApi.postal || ''),
      isp: String(ipApi.org || ''),
      asn: String(ipApi.asn || ''),
      timezone: String(ipApi.timezone || ''),
      lat: typeof ipApi.latitude === 'number' ? ipApi.latitude : null,
      lon: typeof ipApi.longitude === 'number' ? ipApi.longitude : null,
    });
  }

  if (serverGeo && serverGeo.ok) {
    candidates.push({
      ip: String(serverGeo.ip || ''),
      city: String(serverGeo.city || ''),
      region: String(serverGeo.region || ''),
      country: String(serverGeo.country || ''),
      countryCode: String(serverGeo.countryCode || ''),
      postal: String(serverGeo.postal || ''),
      isp: String(serverGeo.isp || ''),
      asn: String(serverGeo.asn || ''),
      timezone: String(serverGeo.timezone || ''),
      lat: typeof serverGeo.lat === 'number' ? serverGeo.lat : null,
      lon: typeof serverGeo.lon === 'number' ? serverGeo.lon : null,
    });
  }

  // Filter out candidates matching wrong country/timezone when we have trusted matches
  const filtered = candidates.filter((c) => {
    if (trace?.loc && c.countryCode && c.countryCode.toUpperCase() !== trace.loc.toUpperCase()) {
      return false;
    }
    return true;
  });
  const pool = filtered.length > 0 ? filtered : candidates;

  // Majority-vote consensus on city so a single provider with an extra postal code can't override agreement
  const cityCounts = new Map<string, number>();
  for (const c of pool) {
    const key = (c.city || '').trim().toLowerCase();
    if (!key) continue;
    cityCounts.set(key, (cityCounts.get(key) || 0) + 1);
  }
  let topCityKey = '';
  let topCityCount = 0;
  for (const [k, cnt] of cityCounts.entries()) {
    if (cnt > topCityCount) {
      topCityKey = k;
      topCityCount = cnt;
    }
  }

  const scoreCandidate = (c: GeoCandidate): number => {
    let s = 0;
    const ck = (c.city || '').trim().toLowerCase();
    if (ck) s += 3;
    if (ck && ck === topCityKey && topCityCount >= 2) s += topCityCount * 4;
    if (c.region) s += 2;
    if (c.country) s += 1;
    if (c.postal) s += 1;
    if (c.isp) s += 1;
    if (knownIp && c.ip === knownIp) s += 2;
    if (browserTz && c.timezone && c.timezone === browserTz) s += 2;
    return s;
  };

  pool.sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
  const best = pool[0];

  const pickFirst = (fn: (c: GeoCandidate) => string): string => {
    for (const c of pool) {
      const v = fn(c).trim();
      if (v) return v;
    }
    return '';
  };

  const ip = knownIp || pickFirst((c) => c.ip || '') || 'Not Detected';
  const city = best?.city || pickFirst((c) => c.city || '');
  const region = best?.region || pickFirst((c) => c.region || '');
  const country =
    best?.country ||
    pickFirst((c) => c.country || '') ||
    (trace?.loc ? countryNameFromCode(trace.loc) : '');
  const countryCode = best?.countryCode || pickFirst((c) => c.countryCode || '') || trace?.loc || '';
  const postal = best?.postal || pickFirst((c) => c.postal || '');
  const isp = best?.isp || pickFirst((c) => c.isp || '') || 'Unknown Provider';
  const asn = best?.asn || pickFirst((c) => c.asn || '');
  const timezone = best?.timezone || pickFirst((c) => c.timezone || '') || browserTz;
  const lat = best?.lat ?? pool.find((c) => c.lat !== null)?.lat ?? null;
  const lon = best?.lon ?? pool.find((c) => c.lon !== null)?.lon ?? null;

  const location =
    buildLocationString(city, region, country) ||
    country ||
    (trace?.loc ? countryNameFromCode(trace.loc) : '') ||
    'Not Detected';

  return {
    ip,
    isp,
    asn,
    city,
    region,
    country,
    countryCode,
    postal,
    timezone,
    location,
    serverLabel,
    source: city || country ? 'ip' : 'fallback',
    accuracyMeters: null,
    lat,
    lon,
    connectionType: connType,
  };
}

function getCurrentPositionWithFallback(): Promise<GeolocationPosition> {
  return new Promise<GeolocationPosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      resolve,
      (err) => {
        // Permission denied cannot be retried; timeout or position unavailable falls back to faster Wi-Fi/network fix
        if (err.code === 1) {
          reject(err);
          return;
        }
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: false,
          timeout: 10000,
          maximumAge: 180000,
        });
      },
      {
        enableHighAccuracy: true,
        timeout: 8000,
        maximumAge: 30000,
      }
    );
  });
}

export async function detectPreciseGpsLocation(): Promise<{
  city: string;
  region: string;
  country: string;
  countryCode: string;
  postal: string;
  location: string;
  lat: number;
  lon: number;
  accuracyMeters: number | null;
}> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new Error('Geolocation is not supported on this browser.');
  }

  const position = await getCurrentPositionWithFallback();
  const { latitude, longitude, accuracy } = position.coords;
  const accuracyMeters = Number.isFinite(accuracy) ? Math.round(accuracy) : null;

  const fetchWithTimeout = async (url: string, ms: number): Promise<Record<string, any> | null> => {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), ms);
    try {
      const res = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
      if (!res.ok) return null;
      return (await res.json()) as Record<string, any>;
    } catch {
      return null;
    } finally {
      window.clearTimeout(timer);
    }
  };

  // Query both OpenStreetMap Nominatim (via server proxy) and BigDataCloud in parallel for exact locality/town/PIN
  const [nomProxy, bdc] = await Promise.all([
    fetchWithTimeout(`/api/speedtest/reverse-geo?lat=${latitude}&lon=${longitude}`, 5500),
    fetchWithTimeout(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latitude}&longitude=${longitude}&localityLanguage=en`,
      5500
    ),
  ]);

  let city = '';
  let locality = '';
  let region = '';
  let country = '';
  let countryCode = '';
  let postal = '';

  if (nomProxy && nomProxy.ok) {
    locality = String(nomProxy.locality || '');
    city = String(nomProxy.city || '');
    region = String(nomProxy.region || '');
    country = String(nomProxy.country || '');
    countryCode = String(nomProxy.countryCode || '');
    postal = String(nomProxy.postal || '');
  }

  if (bdc) {
    if (!locality) locality = String(bdc.locality || '');
    if (!city) city = String(bdc.city || bdc.locality || bdc.localityInfo?.administrative?.[2]?.name || '');
    if (!region) region = String(bdc.principalSubdivision || '');
    if (!country) country = String(bdc.countryName || '');
    if (!countryCode) countryCode = String(bdc.countryCode || '');
    if (!postal) postal = String(bdc.postcode || '');
  }

  const primaryPlace = locality && city && locality.toLowerCase() !== city.toLowerCase()
    ? `${locality}, ${city}`
    : city || locality;

  const location =
    buildLocationString(primaryPlace, region, country) || `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;

  return {
    city: primaryPlace || city,
    region,
    country,
    countryCode,
    postal,
    location,
    lat: latitude,
    lon: longitude,
    accuracyMeters,
  };
}

export async function searchExactLocation(query: string): Promise<LocationSearchResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 5500);
  try {
    const res = await fetch(`/api/speedtest/search-location?q=${encodeURIComponent(trimmed)}`, {
      cache: 'no-store',
      signal: ctrl.signal,
    });
    if (res.ok) {
      const data = (await res.json()) as { ok?: boolean; results?: LocationSearchResult[] };
      if (data?.ok && Array.isArray(data.results)) {
        return data.results.filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon));
      }
    }
  } catch {
    // ignore
  } finally {
    window.clearTimeout(timer);
  }
  return [];
}

export async function checkSameOriginSpeedServer(parent: AbortSignal): Promise<boolean> {
  const { signal, cleanup } = withTimeoutSignal(parent, 2000);
  try {
    const res = await fetch(`/api/speedtest/ping?t=${Date.now()}`, { cache: 'no-store', signal });
    return res.ok && res.headers.get('x-speedtest-server') === '1';
  } catch {
    return false;
  } finally {
    cleanup();
  }
}

export async function runPingPhase(
  parent: AbortSignal,
  serverMode: ServerMode,
  useSameOrigin: boolean,
  onProgress: (pct: number, currentPing?: number) => void
): Promise<{
  ping: number;
  pingMin: number;
  pingMax: number;
  jitter: number;
  packetLoss: number;
  targetUrl: string;
  serverLabel: string;
  requireHeader: boolean;
}> {
  const cfCandidate = { url: `${CF_DOWN_BASE}?bytes=0`, label: 'Cloudflare Edge', requireHeader: false };
  const directCandidate = { url: '/api/speedtest/ping', label: 'Direct Server', requireHeader: true };

  const candidates =
    serverMode === 'direct' && useSameOrigin
      ? [directCandidate, cfCandidate]
      : serverMode === 'cloudflare' || !useSameOrigin
        ? [cfCandidate, ...(useSameOrigin ? [directCandidate] : [])]
        : [cfCandidate, directCandidate];

  for (const candidate of candidates) {
    if (parent.aborted) throw createAbortError();
    let warmOk = false;
    {
      const sep = candidate.url.includes('?') ? '&' : '?';
      const { signal, cleanup } = withTimeoutSignal(parent, 3500);
      try {
        const res = await fetch(`${candidate.url}${sep}t=${Date.now()}`, { cache: 'no-store', signal });
        if (res.ok && (!candidate.requireHeader || res.headers.get('x-speedtest-server') === '1')) {
          await res.arrayBuffer();
          warmOk = true;
        }
      } catch {
        if (parent.aborted) throw createAbortError();
      } finally {
        cleanup();
      }
    }
    if (!warmOk) continue;

    const totalSamples = 10;
    const pings: number[] = [];
    let failed = 0;

    for (let i = 0; i < totalSamples; i++) {
      if (parent.aborted) throw createAbortError();
      const sep = candidate.url.includes('?') ? '&' : '?';
      const { signal, cleanup } = withTimeoutSignal(parent, 3000);
      const start = performance.now();
      try {
        const res = await fetch(`${candidate.url}${sep}t=${Date.now()}-${i}`, { cache: 'no-store', signal });
        if (res.ok && (!candidate.requireHeader || res.headers.get('x-speedtest-server') === '1')) {
          await res.arrayBuffer();
          const rtt = performance.now() - start;
          pings.push(rtt);
          onProgress(((i + 1) / totalSamples) * 100, rtt);
        } else {
          failed++;
          onProgress(((i + 1) / totalSamples) * 100);
        }
      } catch {
        if (parent.aborted) throw createAbortError();
        failed++;
        onProgress(((i + 1) / totalSamples) * 100);
      } finally {
        cleanup();
      }
      await new Promise((r) => setTimeout(r, 55));
    }

    if (pings.length > 0) {
      const sorted = [...pings].sort((a, b) => a - b);
      // Use lower 80% trimmed mean so random OS/scheduler spikes don't inflate ping
      const trimCount = sorted.length >= 5 ? Math.max(1, Math.floor(sorted.length * 0.2)) : 0;
      const trimmed = trimCount > 0 ? sorted.slice(0, sorted.length - trimCount) : sorted;
      const avgPing = trimmed.reduce((a, b) => a + b, 0) / trimmed.length;
      const diffs = pings.slice(1).map((p, idx) => Math.abs(p - pings[idx]));
      const jitter = diffs.length > 0 ? diffs.reduce((a, b) => a + b, 0) / diffs.length : 0;
      return {
        ping: avgPing,
        pingMin: sorted[0],
        pingMax: sorted[sorted.length - 1],
        jitter,
        packetLoss: (failed / totalSamples) * 100,
        targetUrl: candidate.url,
        serverLabel: candidate.label,
        requireHeader: candidate.requireHeader,
      };
    }
  }

  return {
    ping: 0,
    pingMin: 0,
    pingMax: 0,
    jitter: 0,
    packetLoss: 0,
    targetUrl: cfCandidate.url,
    serverLabel: 'Cloudflare Edge',
    requireHeader: false,
  };
}

async function probeLoadedLatency(
  parent: AbortSignal,
  url: string,
  requireHeader: boolean
): Promise<number | null> {
  const sep = url.includes('?') ? '&' : '?';
  const { signal, cleanup } = withTimeoutSignal(parent, 2500);
  const t0 = performance.now();
  try {
    const res = await fetch(`${url}${sep}load=1&t=${Date.now()}`, { cache: 'no-store', signal });
    if (res.ok && (!requireHeader || res.headers.get('x-speedtest-server') === '1')) {
      await res.arrayBuffer();
      return performance.now() - t0;
    }
  } catch {
    // ignore loaded-ping error
  } finally {
    cleanup();
  }
  return null;
}

export async function runDownloadPhase(
  parent: AbortSignal,
  serverMode: ServerMode,
  useSameOrigin: boolean,
  pingTargetUrl: string,
  pingRequireHeader: boolean,
  onProgress: (speedMbps: number, progressPct: number, elapsedSec: number, loadedBytes: number) => void
): Promise<{
  speed: number;
  peakSpeed: number;
  totalBytes: number;
  loadedLatency: number;
  serverLabel: string;
}> {
  const cfMirror = {
    buildUrl: (bytes: number, seq: number) => `${CF_DOWN_BASE}?bytes=${bytes}&t=${Date.now()}-${seq}`,
    chunkBytes: DOWNLOAD_STREAM_BYTES,
    label: 'Cloudflare Edge',
    requireHeader: false,
  };
  const directMirror = {
    buildUrl: (bytes: number, seq: number) => `/api/speedtest/download?bytes=${bytes}&t=${Date.now()}-${seq}`,
    chunkBytes: SERVER_DOWNLOAD_BYTES,
    label: 'Direct Server',
    requireHeader: true,
  };

  const mirrors =
    serverMode === 'direct' && useSameOrigin
      ? [directMirror, cfMirror]
      : serverMode === 'cloudflare' || !useSameOrigin
        ? [cfMirror, ...(useSameOrigin ? [directMirror] : [])]
        : [cfMirror, directMirror];

  let lastError: unknown = null;

  for (const mirror of mirrors) {
    if (parent.aborted) throw createAbortError();
    try {
      // Quick warm-up to ramp TCP congestion window & choose optimal parallel stream count
      let warmMbps = 20;
      {
        const { signal, cleanup } = withTimeoutSignal(parent, 4500);
        const t0 = performance.now();
        try {
          const warm = await fetch(mirror.buildUrl(DOWNLOAD_WARMUP_BYTES, 0), { cache: 'no-store', signal });
          if (!warm.ok || (mirror.requireHeader && warm.headers.get('x-speedtest-server') !== '1')) {
            throw new Error(`HTTP ${warm.status}`);
          }
          const buf = await warm.arrayBuffer();
          const dt = Math.max(0.02, (performance.now() - t0) / 1000);
          warmMbps = (buf.byteLength * 8) / (dt * 1_000_000);
        } finally {
          cleanup();
        }
      }

      const streamCount = warmMbps >= 100 ? 6 : warmMbps >= 20 ? 4 : 2;
      const localAbort = new AbortController();
      const onParentAbort = () => localAbort.abort();
      parent.addEventListener('abort', onParentAbort, { once: true });

      const startTime = performance.now();
      const deadline = startTime + PHASE_DURATION_MS;
      let totalBytes = 0;
      let seq = 1;
      let peakSpeed = 0;
      let lastEmit = 0;
      const rollingSamples: Array<{ t: number; b: number }> = [{ t: startTime, b: 0 }];
      const steadyIntervals: Array<{ t: number; bytes: number }> = [{ t: 0, bytes: 0 }];
      const loadedPings: number[] = [];

      // Measure loaded latency (bufferbloat) gently during the saturated download window
      const latencyTimer = window.setInterval(() => {
        if (localAbort.signal.aborted || parent.aborted) return;
        void probeLoadedLatency(localAbort.signal, pingTargetUrl, pingRequireHeader).then((rtt) => {
          if (rtt !== null && rtt > 0) loadedPings.push(rtt);
        });
      }, 1400);

      const stopTimer = window.setTimeout(() => localAbort.abort(), PHASE_DURATION_MS);

      const worker = async () => {
        while (!localAbort.signal.aborted && !parent.aborted && performance.now() < deadline) {
          let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
          try {
            const res = await fetch(mirror.buildUrl(mirror.chunkBytes, seq++), {
              cache: 'no-store',
              signal: localAbort.signal,
            });
            if (!res.ok || (mirror.requireHeader && res.headers.get('x-speedtest-server') !== '1')) {
              if (totalBytes === 0) throw new Error(`HTTP ${res.status}`);
              break;
            }
            if (!res.body) throw new Error('ReadableStream unavailable');
            reader = res.body.getReader();
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              const now = performance.now();
              totalBytes += value.byteLength;
              rollingSamples.push({ t: now, b: totalBytes });
              while (rollingSamples.length > 2 && now - rollingSamples[0].t > 1000) {
                rollingSamples.shift();
              }

              if (now - lastEmit >= 90 && now - startTime >= 80) {
                lastEmit = now;
                const elapsedSec = (now - startTime) / 1000;
                const winDt = (now - rollingSamples[0].t) / 1000;
                const winDb = totalBytes - rollingSamples[0].b;
                const instMbps =
                  winDt >= 0.14 && winDb > 0
                    ? (winDb * 8) / (winDt * 1_000_000)
                    : (totalBytes * 8) / (elapsedSec * 1_000_000);
                if (instMbps > peakSpeed) peakSpeed = instMbps;
                steadyIntervals.push({ t: elapsedSec, bytes: totalBytes });
                const pct = Math.min(100, ((now - startTime) / PHASE_DURATION_MS) * 100);
                onProgress(instMbps, pct, elapsedSec, totalBytes);
              }
            }
          } catch (err) {
            if (parent.aborted) throw createAbortError();
            if (localAbort.signal.aborted) break;
            if (totalBytes === 0) throw err;
            break;
          } finally {
            reader?.releaseLock();
          }
        }
      };

      try {
        await Promise.all(Array.from({ length: streamCount }, () => worker()));
      } finally {
        window.clearTimeout(stopTimer);
        window.clearInterval(latencyTimer);
        parent.removeEventListener('abort', onParentAbort);
      }

      if (parent.aborted) throw createAbortError();
      const elapsedSec = Math.max(0.05, (performance.now() - startTime) / 1000);
      if (totalBytes <= 0) throw new Error('No download bytes received');

      const finalMbps = computeSteadyStateMbps(steadyIntervals, totalBytes, elapsedSec, 1.2);
      const loadedLatency =
        loadedPings.length > 0 ? loadedPings.reduce((a, b) => a + b, 0) / loadedPings.length : 0;
      onProgress(finalMbps, 100, elapsedSec, totalBytes);
      return {
        speed: finalMbps,
        peakSpeed: Math.max(peakSpeed, finalMbps),
        totalBytes,
        loadedLatency,
        serverLabel: mirror.label,
      };
    } catch (err) {
      if (parent.aborted || isAbortError(err)) throw createAbortError();
      lastError = err;
    }
  }

  throw lastError || new Error('All download servers failed');
}

function sendXhrUpload(
  url: string,
  body: ArrayBuffer,
  signal: AbortSignal,
  setOctetContentType: boolean,
  requireHeader: boolean,
  onLoadedDelta: (deltaBytes: number) => void
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    if (signal.aborted) {
      resolve(false);
      return;
    }
    const xhr = new XMLHttpRequest();
    let prevLoaded = 0;
    let settled = false;

    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      resolve(ok);
    };

    const onAbort = () => {
      xhr.abort();
      done(false);
    };
    signal.addEventListener('abort', onAbort, { once: true });

    xhr.timeout = 12000;
    xhr.upload.onprogress = (e) => {
      if (!e.lengthComputable) return;
      const delta = e.loaded - prevLoaded;
      if (delta > 0) {
        prevLoaded = e.loaded;
        onLoadedDelta(delta);
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        if (requireHeader && xhr.getResponseHeader('x-speedtest-server') !== '1') {
          done(false);
          return;
        }
        const rem = body.byteLength - prevLoaded;
        if (rem > 0) {
          prevLoaded = body.byteLength;
          onLoadedDelta(rem);
        }
        done(true);
      } else {
        done(false);
      }
    };
    xhr.onerror = () => done(false);
    xhr.ontimeout = () => done(false);
    xhr.onabort = () => done(false);

    xhr.open('POST', url, true);
    if (setOctetContentType) {
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    }
    xhr.send(body);
  });
}

export async function runUploadPhase(
  parent: AbortSignal,
  serverMode: ServerMode,
  useSameOrigin: boolean,
  estimatedDownloadMbps: number,
  pingTargetUrl: string,
  pingRequireHeader: boolean,
  onProgress: (speedMbps: number, progressPct: number, elapsedSec: number, uploadedBytes: number) => void
): Promise<{
  speed: number;
  peakSpeed: number;
  totalBytes: number;
  loadedLatency: number;
}> {
  const cfEp = {
    url: CF_UP_URL,
    setContentType: false,
    requireHeader: false,
    label: 'Cloudflare Edge',
    maxBytes: UPLOAD_CHUNK_FAST,
  };
  const directEp = {
    url: '/api/speedtest/upload',
    setContentType: true,
    requireHeader: true,
    label: 'Direct Server',
    maxBytes: UPLOAD_CHUNK_FAST,
  };
  const httpbinEp = {
    url: HTTPBIN_POST_URL,
    setContentType: true,
    requireHeader: false,
    label: 'HTTPBin Mirror',
    maxBytes: UPLOAD_CHUNK_SLOW,
  };

  const endpoints =
    serverMode === 'direct' && useSameOrigin
      ? [directEp, cfEp, httpbinEp]
      : serverMode === 'cloudflare' || !useSameOrigin
        ? [cfEp, ...(useSameOrigin ? [directEp] : []), httpbinEp]
        : [cfEp, directEp, httpbinEp];

  const chunkSize =
    estimatedDownloadMbps >= 80
      ? UPLOAD_CHUNK_FAST
      : estimatedDownloadMbps >= 15
        ? UPLOAD_CHUNK_MED
        : UPLOAD_CHUNK_SLOW;
  const streamCount = estimatedDownloadMbps >= 80 ? 4 : estimatedDownloadMbps >= 15 ? 3 : 2;

  const warmBuf = buildUncompressiblePayload(UPLOAD_WARMUP_BYTES).buffer as ArrayBuffer;
  const payloadCache = new Map<number, ArrayBuffer>();
  const getPayload = (bytes: number): ArrayBuffer => {
    let existing = payloadCache.get(bytes);
    if (!existing) {
      const arr = buildUncompressiblePayload(bytes);
      existing = arr.buffer.slice(arr.byteOffset, arr.byteOffset + arr.byteLength) as ArrayBuffer;
      payloadCache.set(bytes, existing);
    }
    return existing;
  };

  let lastError: unknown = null;

  for (const ep of endpoints) {
    if (parent.aborted) throw createAbortError();
    try {
      // Warm-up handshake removes DNS/TCP/TLS connect delay before the timed upload window starts
      let warmOk = false;
      {
        const { signal, cleanup } = withTimeoutSignal(parent, 5000);
        try {
          warmOk = await sendXhrUpload(
            ep.url,
            warmBuf,
            signal,
            ep.setContentType,
            ep.requireHeader,
            () => {}
          );
        } finally {
          cleanup();
        }
      }
      if (!warmOk) continue;

      const body = getPayload(Math.min(chunkSize, ep.maxBytes));
      const localAbort = new AbortController();
      const onParentAbort = () => localAbort.abort();
      parent.addEventListener('abort', onParentAbort, { once: true });

      const startTime = performance.now();
      const deadline = startTime + PHASE_DURATION_MS;
      let totalUploaded = 0;
      let successCount = 0;
      let peakSpeed = 0;
      let lastEmit = 0;
      const rollingSamples: Array<{ t: number; b: number }> = [{ t: startTime, b: 0 }];
      const steadyIntervals: Array<{ t: number; bytes: number }> = [{ t: 0, bytes: 0 }];
      const loadedPings: number[] = [];

      const onDelta = (delta: number) => {
        const now = performance.now();
        totalUploaded += delta;
        rollingSamples.push({ t: now, b: totalUploaded });
        while (rollingSamples.length > 2 && now - rollingSamples[0].t > 1100) {
          rollingSamples.shift();
        }
        if (now - lastEmit >= 90 && now - startTime >= 80) {
          lastEmit = now;
          const elapsedSec = (now - startTime) / 1000;
          const winDt = (now - rollingSamples[0].t) / 1000;
          const winDb = totalUploaded - rollingSamples[0].b;
          const instMbps =
            winDt >= 0.14 && winDb > 0
              ? (winDb * 8) / (winDt * 1_000_000)
              : (totalUploaded * 8) / (elapsedSec * 1_000_000);
          if (instMbps > peakSpeed) peakSpeed = instMbps;
          steadyIntervals.push({ t: elapsedSec, bytes: totalUploaded });
          const pct = Math.min(100, ((now - startTime) / PHASE_DURATION_MS) * 100);
          onProgress(instMbps, pct, elapsedSec, totalUploaded);
        }
      };

      const latencyTimer = window.setInterval(() => {
        if (localAbort.signal.aborted || parent.aborted) return;
        void probeLoadedLatency(localAbort.signal, pingTargetUrl, pingRequireHeader).then((rtt) => {
          if (rtt !== null && rtt > 0) loadedPings.push(rtt);
        });
      }, 1500);

      const stopTimer = window.setTimeout(() => localAbort.abort(), PHASE_DURATION_MS);

      const worker = async () => {
        while (!localAbort.signal.aborted && !parent.aborted && performance.now() < deadline) {
          const ok = await sendXhrUpload(
            ep.url,
            body,
            localAbort.signal,
            ep.setContentType,
            ep.requireHeader,
            onDelta
          );
          if (ok) {
            successCount++;
          } else if (successCount === 0 && !localAbort.signal.aborted) {
            break;
          } else if (!localAbort.signal.aborted) {
            break;
          }
        }
      };

      try {
        const effStreams = ep.maxBytes <= UPLOAD_CHUNK_SLOW ? 1 : streamCount;
        await Promise.all(Array.from({ length: effStreams }, () => worker()));
      } finally {
        window.clearTimeout(stopTimer);
        window.clearInterval(latencyTimer);
        parent.removeEventListener('abort', onParentAbort);
      }

      if (parent.aborted) throw createAbortError();
      const elapsedSec = Math.max(0.05, (performance.now() - startTime) / 1000);
      if (totalUploaded > 0 && successCount > 0) {
        const finalMbps = computeSteadyStateMbps(steadyIntervals, totalUploaded, elapsedSec, 1.0);
        const loadedLatency =
          loadedPings.length > 0 ? loadedPings.reduce((a, b) => a + b, 0) / loadedPings.length : 0;
        onProgress(finalMbps, 100, elapsedSec, totalUploaded);
        return {
          speed: finalMbps,
          peakSpeed: Math.max(peakSpeed, finalMbps),
          totalBytes: totalUploaded,
          loadedLatency,
        };
      }
      lastError = new Error(`Upload failed on ${ep.label}`);
    } catch (err) {
      if (parent.aborted || isAbortError(err)) throw createAbortError();
      lastError = err;
    }
  }

  throw lastError || new Error('All upload servers failed');
}

export function getQualityRating(metrics: SpeedMetrics): {
  label: string;
  color: string;
  bg: string;
  summary: string;
} {
  const { download, upload, ping, packetLoss } = metrics;
  if (download <= 0) {
    return { label: 'Ready', color: 'text-text-muted', bg: 'bg-bg-secondary', summary: 'Run a test to rate your connection.' };
  }
  if (download >= 100 && upload >= 20 && ping <= 40 && packetLoss < 1) {
    return { label: 'Excellent', color: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500/10', summary: 'Ideal for 4K streaming, competitive gaming, and fast cloud backups.' };
  }
  if (download >= 40 && upload >= 10 && ping <= 70 && packetLoss < 2) {
    return { label: 'Very Good', color: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-500/10', summary: 'Great for HD/4K streaming, video calls, and multi-device use.' };
  }
  if (download >= 15 && ping <= 110) {
    return { label: 'Good', color: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500/10', summary: 'Smooth for browsing, Full HD streaming, and standard meetings.' };
  }
  return { label: 'Fair', color: 'text-red-600 dark:text-red-400', bg: 'bg-red-500/10', summary: 'Basic browsing works; HD video or large uploads may feel slow.' };
}
