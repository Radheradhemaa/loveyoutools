import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  Activity,
  RefreshCw,
  Globe,
  Server,
  Info,
  Zap,
  ShieldCheck,
  AlertCircle,
  MapPin,
  LocateFixed,
  Copy,
  Check,
  Download,
  Trash2,
  History,
  Tv,
  Gamepad2,
  Video,
  HardDriveDownload,
  Gauge,
  Search,
  X,
} from 'lucide-react';
import {
  type SpeedUnit,
  type ServerMode,
  type SpeedMetrics,
  type HistoryPoint,
  type SavedSpeedTest,
  type ClientInfo,
  type LocationSearchResult,
  INITIAL_CLIENT_INFO,
  INITIAL_METRICS,
  GAUGE_TICKS,
  isAbortError,
  formatSpeedValue,
  formatSpeedCompact,
  formatBytesMB,
  speedToGaugeRatio,
  loadSavedHistory,
  saveHistoryList,
  loadSavedLocation,
  saveExactLocation,
  fetchAccurateIpLocation,
  detectPreciseGpsLocation,
  searchExactLocation,
  checkSameOriginSpeedServer,
  runPingPhase,
  runDownloadPhase,
  runUploadPhase,
  getQualityRating,
} from '../lib/speedTestEngine';

interface TestProgress {
  phase: 'idle' | 'preparing' | 'ping' | 'download' | 'upload' | 'complete';
  progress: number; // 0..100
  currentSpeed: number; // Mbps
}

function SpeedTrendChart({
  data,
  unit,
  title,
  color,
  fillId,
}: {
  data: HistoryPoint[];
  unit: SpeedUnit;
  title: string;
  color: string;
  fillId: string;
}) {
  if (data.length === 0) {
    return (
      <div className="h-28 rounded-xl bg-bg-secondary/60 border border-border/60 flex items-center justify-center text-xs text-text-muted">
        Waiting for {title.toLowerCase()} samples...
      </div>
    );
  }

  const maxSpeed = Math.max(10, ...data.map((d) => d.speed));
  const width = 360;
  const height = 100;
  const padY = 8;
  const innerH = height - padY * 2;
  const stepX = data.length > 1 ? width / (data.length - 1) : width;

  const coords = data.map((pt, i) => {
    const x = data.length > 1 ? i * stepX : width / 2;
    const y = padY + innerH * (1 - Math.min(1, pt.speed / maxSpeed));
    return { x, y };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  const areaPath =
    data.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${height} L ${coords[0].x.toFixed(1)} ${height} Z`
      : `M 0 ${height} L ${width} ${height} Z`;

  return (
    <div className="rounded-xl bg-bg-secondary/50 border border-border/70 p-3">
      <div className="flex items-center justify-between text-xs mb-2">
        <span className="font-bold text-text-primary">{title}</span>
        <span className="tabular-nums text-text-muted">
          Peak {formatSpeedCompact(Math.max(...data.map((d) => d.speed)), unit)} {unit}
        </span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-24 overflow-visible" role="img" aria-label={`${title} speed trend chart`}>
        <defs>
          <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.35" />
            <stop offset="100%" stopColor={color} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((frac) => (
          <line
            key={frac}
            x1="0"
            y1={padY + innerH * frac}
            x2={width}
            y2={padY + innerH * frac}
            stroke="currentColor"
            strokeOpacity="0.1"
            strokeDasharray="4 4"
            className="text-text-muted"
          />
        ))}
        <path d={areaPath} fill={`url(#${fillId})`} />
        <path d={linePath} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        {coords.length > 0 && (
          <circle
            cx={coords[coords.length - 1].x}
            cy={coords[coords.length - 1].y}
            r="3.5"
            fill={color}
          />
        )}
      </svg>
    </div>
  );
}

export default function InternetSpeedTest() {
  const [metrics, setMetrics] = useState<SpeedMetrics>(INITIAL_METRICS);
  const [progress, setProgress] = useState<TestProgress>({
    phase: 'idle',
    progress: 0,
    currentSpeed: 0,
  });
  const [dlHistory, setDlHistory] = useState<HistoryPoint[]>([]);
  const [ulHistory, setUlHistory] = useState<HistoryPoint[]>([]);
  const [dlPeak, setDlPeak] = useState(0);
  const [ulPeak, setUlPeak] = useState(0);
  const [clientInfo, setClientInfo] = useState<ClientInfo>(INITIAL_CLIENT_INFO);
  const [unit, setUnit] = useState<SpeedUnit>('Mbps');
  const [serverMode, setServerMode] = useState<ServerMode>('auto');
  const [directAvailable, setDirectAvailable] = useState(false);
  const [savedHistory, setSavedHistory] = useState<SavedSpeedTest[]>(() => loadSavedHistory());
  const [isRefreshingLocation, setIsRefreshingLocation] = useState(false);
  const [isDetectingGps, setIsDetectingGps] = useState(false);
  const [locationNote, setLocationNote] = useState<string | null>(null);
  const [showLocationSearch, setShowLocationSearch] = useState(false);
  const [locationQuery, setLocationQuery] = useState('');
  const [searchResults, setSearchResults] = useState<LocationSearchResult[]>([]);
  const [isSearchingLocation, setIsSearchingLocation] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const locationAbortRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef(true);

  const applyGpsResult = useCallback((gps: Awaited<ReturnType<typeof detectPreciseGpsLocation>>) => {
    saveExactLocation({
      city: gps.city,
      region: gps.region,
      country: gps.country,
      countryCode: gps.countryCode,
      postal: gps.postal,
      location: gps.location,
      lat: gps.lat,
      lon: gps.lon,
      accuracyMeters: gps.accuracyMeters,
      source: 'gps',
      updatedAt: Date.now(),
    });
    setClientInfo((prev) => ({
      ...prev,
      city: gps.city || prev.city,
      region: gps.region || prev.region,
      country: gps.country || prev.country,
      countryCode: gps.countryCode || prev.countryCode,
      postal: gps.postal || prev.postal,
      location: gps.location,
      lat: gps.lat,
      lon: gps.lon,
      accuracyMeters: gps.accuracyMeters,
      source: 'gps',
    }));
    const accText = gps.accuracyMeters !== null ? ` (±${gps.accuracyMeters} m)` : '';
    setLocationNote(`Exact GPS locked${accText}.`);
  }, []);

  const loadIpLocation = useCallback(async (forceResetSaved = false) => {
    locationAbortRef.current?.abort();
    const ctrl = new AbortController();
    locationAbortRef.current = ctrl;
    setIsRefreshingLocation(true);
    if (forceResetSaved) {
      saveExactLocation(null);
      setLocationNote('Switched back to IP-based location.');
    } else {
      setLocationNote(null);
    }
    try {
      const info = await fetchAccurateIpLocation(ctrl.signal);
      if (!isMountedRef.current || ctrl.signal.aborted) return;
      const saved = forceResetSaved ? null : loadSavedLocation();
      if (saved) {
        setClientInfo({
          ...info,
          city: saved.city,
          region: saved.region,
          country: saved.country,
          countryCode: saved.countryCode,
          postal: saved.postal,
          location: saved.location,
          lat: saved.lat,
          lon: saved.lon,
          accuracyMeters: saved.accuracyMeters,
          source: saved.source,
        });
      } else {
        setClientInfo(info);
      }
    } finally {
      if (isMountedRef.current && !ctrl.signal.aborted) {
        setIsRefreshingLocation(false);
      }
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    const probeCtrl = new AbortController();

    const saved = loadSavedLocation();
    if (saved) {
      setClientInfo((prev) => ({
        ...prev,
        city: saved.city,
        region: saved.region,
        country: saved.country,
        countryCode: saved.countryCode,
        postal: saved.postal,
        location: saved.location,
        lat: saved.lat,
        lon: saved.lon,
        accuracyMeters: saved.accuracyMeters,
        source: saved.source,
      }));
    }

    void loadIpLocation(false);
    void checkSameOriginSpeedServer(probeCtrl.signal).then((ok) => {
      if (isMountedRef.current) setDirectAvailable(ok);
    });

    // Silently refresh exact GPS if no manual pin is saved and permission is already granted
    if (
      saved?.source !== 'manual' &&
      typeof navigator !== 'undefined' &&
      navigator.permissions?.query
    ) {
      void navigator.permissions
        .query({ name: 'geolocation' as PermissionName })
        .then((status) => {
          if (status.state === 'granted' && isMountedRef.current) {
            void detectPreciseGpsLocation()
              .then((gps) => {
                if (isMountedRef.current && loadSavedLocation()?.source !== 'manual') {
                  applyGpsResult(gps);
                }
              })
              .catch(() => {
                // Keep IP or previously saved location silently
              });
          }
        })
        .catch(() => {
          // Permissions API not supported for geolocation in this browser
        });
    }

    return () => {
      isMountedRef.current = false;
      probeCtrl.abort();
      locationAbortRef.current?.abort();
      abortControllerRef.current?.abort();
    };
  }, [loadIpLocation, applyGpsResult]);

  const handleDetectExactGps = async () => {
    setIsDetectingGps(true);
    setLocationNote(null);
    setShowLocationSearch(false);
    try {
      const gps = await detectPreciseGpsLocation();
      if (!isMountedRef.current) return;
      applyGpsResult(gps);
    } catch (err) {
      if (!isMountedRef.current) return;
      const geoErr = err as { code?: number; message?: string };
      if (geoErr?.code === 1) {
        setLocationNote('GPS blocked by browser/frame. Click Set City / PIN below to lock your exact location.');
        setShowLocationSearch(true);
      } else {
        setLocationNote('Could not get exact GPS fix. Try Set City / PIN to lock your exact location.');
      }
    } finally {
      if (isMountedRef.current) setIsDetectingGps(false);
    }
  };

  const handleSearchLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = locationQuery.trim();
    if (q.length < 2) {
      setLocationNote('Enter at least 2 characters (city, area, or PIN code).');
      return;
    }
    setIsSearchingLocation(true);
    setLocationNote(null);
    try {
      const results = await searchExactLocation(q);
      if (!isMountedRef.current) return;
      setSearchResults(results);
      if (results.length === 0) {
        setLocationNote('No matching location found. Try a nearby city or postal code.');
      }
    } finally {
      if (isMountedRef.current) setIsSearchingLocation(false);
    }
  };

  const handleSelectSearchResult = (item: LocationSearchResult) => {
    const locationStr =
      [item.city, item.region, item.country].filter(Boolean).join(', ') || item.displayName;
    const savedCity = item.city || item.displayName.split(',')[0]?.trim() || locationStr;
    saveExactLocation({
      city: savedCity,
      region: item.region,
      country: item.country,
      countryCode: item.countryCode,
      postal: item.postal,
      location: locationStr,
      lat: item.lat,
      lon: item.lon,
      accuracyMeters: null,
      source: 'manual',
      updatedAt: Date.now(),
    });
    setClientInfo((prev) => ({
      ...prev,
      city: savedCity,
      region: item.region,
      country: item.country,
      countryCode: item.countryCode,
      postal: item.postal,
      location: locationStr,
      lat: item.lat,
      lon: item.lon,
      accuracyMeters: null,
      source: 'manual',
    }));
    setShowLocationSearch(false);
    setSearchResults([]);
    setLocationQuery('');
    setLocationNote('Exact location saved.');
  };

  const startTest = async () => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const { signal } = controller;

    setError(null);
    setNotice(null);
    setMetrics(INITIAL_METRICS);
    setDlHistory([]);
    setUlHistory([]);
    setDlPeak(0);
    setUlPeak(0);

    try {
      setProgress({ phase: 'preparing', progress: 0, currentSpeed: 0 });
      const useSameOrigin = await checkSameOriginSpeedServer(signal);
      if (isMountedRef.current) setDirectAvailable(useSameOrigin);
      if (signal.aborted) return;

      // Phase 1: Ping, Jitter & Packet Loss
      setProgress({ phase: 'ping', progress: 0, currentSpeed: 0 });
      const pingRes = await runPingPhase(signal, serverMode, useSameOrigin, (pct) => {
        if (!signal.aborted) setProgress((p) => ({ ...p, progress: pct }));
      });
      if (signal.aborted) return;

      setMetrics((prev) => ({
        ...prev,
        ping: pingRes.ping,
        pingMin: pingRes.pingMin,
        pingMax: pingRes.pingMax,
        jitter: pingRes.jitter,
        packetLoss: pingRes.packetLoss,
      }));

      // Phase 2: Multi-stream Download + Loaded Latency
      setProgress({ phase: 'download', progress: 0, currentSpeed: 0 });
      const dlRes = await runDownloadPhase(
        signal,
        serverMode,
        useSameOrigin,
        pingRes.targetUrl,
        pingRes.requireHeader,
        (speed, pct, elapsedSec, loadedBytes) => {
          if (!signal.aborted) {
            setProgress((p) => ({ ...p, progress: pct, currentSpeed: speed }));
            setDlPeak((prev) => Math.max(prev, speed));
            setMetrics((prev) => ({ ...prev, downloadedBytes: loadedBytes }));
            setDlHistory((h) => [...h, { speed, t: elapsedSec, kind: 'download' as const }].slice(-70));
          }
        }
      );
      if (signal.aborted) return;

      setMetrics((prev) => ({
        ...prev,
        download: dlRes.speed,
        downloadLatency: dlRes.loadedLatency,
        downloadedBytes: dlRes.totalBytes,
      }));
      setDlPeak(dlRes.peakSpeed);

      const usedServerLabel =
        dlRes.serverLabel === 'Cloudflare Edge' && clientInfo.serverLabel.includes('(')
          ? clientInfo.serverLabel
          : dlRes.serverLabel;

      setClientInfo((prev) => ({
        ...prev,
        serverLabel:
          dlRes.serverLabel === 'Cloudflare Edge' && prev.serverLabel.includes('(')
            ? prev.serverLabel
            : dlRes.serverLabel,
      }));

      // Phase 3: Multi-stream Upload + Loaded Latency
      setProgress({ phase: 'upload', progress: 0, currentSpeed: 0 });
      let finalUpload = 0;
      try {
        const ulRes = await runUploadPhase(
          signal,
          serverMode,
          useSameOrigin,
          dlRes.speed,
          pingRes.targetUrl,
          pingRes.requireHeader,
          (speed, pct, elapsedSec, uploadedBytes) => {
            if (!signal.aborted) {
              setProgress((p) => ({ ...p, progress: pct, currentSpeed: speed }));
              setUlPeak((prev) => Math.max(prev, speed));
              setMetrics((prev) => ({ ...prev, uploadedBytes }));
              setUlHistory((h) => [...h, { speed, t: elapsedSec, kind: 'upload' as const }].slice(-70));
            }
          }
        );
        if (signal.aborted) return;
        finalUpload = ulRes.speed;
        setUlPeak(ulRes.peakSpeed);
        setMetrics((prev) => ({
          ...prev,
          upload: ulRes.speed,
          uploadLatency: ulRes.loadedLatency,
          uploadedBytes: ulRes.totalBytes,
        }));
      } catch (uploadErr) {
        if (signal.aborted || isAbortError(uploadErr)) return;
        setNotice('Upload test could not reach a server on this network. Ping and download results are shown.');
      }

      setProgress({ phase: 'complete', progress: 100, currentSpeed: 0 });

      const entry: SavedSpeedTest = {
        id: `${Date.now()}`,
        timestamp: Date.now(),
        download: dlRes.speed,
        upload: finalUpload,
        ping: pingRes.ping,
        jitter: pingRes.jitter,
        packetLoss: pingRes.packetLoss,
        serverLabel: usedServerLabel,
        isp: clientInfo.isp,
        location: clientInfo.location,
      };
      setSavedHistory((prev) => {
        const next = [entry, ...prev].slice(0, 12);
        saveHistoryList(next);
        return next;
      });
    } catch (err) {
      if (signal.aborted || isAbortError(err)) return;
      setError('Speed test failed. Please check your internet connection and try again.');
      setProgress({ phase: 'idle', progress: 0, currentSpeed: 0 });
    }
  };

  const cancelTest = () => {
    abortControllerRef.current?.abort();
    setProgress({ phase: 'idle', progress: 0, currentSpeed: 0 });
  };

  const handleCopyResult = async () => {
    const lines = [
      `Internet Speed Test Result`,
      `Download: ${formatSpeedValue(metrics.download, unit)} ${unit}`,
      `Upload: ${formatSpeedValue(metrics.upload, unit)} ${unit}`,
      `Ping: ${metrics.ping.toFixed(0)} ms (Jitter: ${metrics.jitter.toFixed(1)} ms, Loss: ${metrics.packetLoss.toFixed(0)}%)`,
      `Location: ${clientInfo.location} (${
        clientInfo.source === 'gps'
          ? 'Exact GPS'
          : clientInfo.source === 'manual'
            ? 'Saved Pin'
            : 'IP'
      })`,
      `ISP: ${clientInfo.isp}${clientInfo.asn ? ` (${clientInfo.asn})` : ''}`,
      `Server: ${clientInfo.serverLabel}`,
      `IP: ${clientInfo.ip}`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleExportCsv = () => {
    const rows = [
      ['Date', 'Download (Mbps)', 'Upload (Mbps)', 'Ping (ms)', 'Jitter (ms)', 'Packet Loss (%)', 'Server', 'ISP', 'Location'],
      ...savedHistory.map((item) => [
        new Date(item.timestamp).toISOString(),
        item.download.toFixed(2),
        item.upload.toFixed(2),
        item.ping.toFixed(1),
        item.jitter.toFixed(1),
        item.packetLoss.toFixed(1),
        item.serverLabel,
        item.isp,
        item.location,
      ]),
    ];
    const csv = rows
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `speed-test-history-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleClearHistory = () => {
    setSavedHistory([]);
    saveHistoryList([]);
  };

  const isRunning = progress.phase !== 'idle' && progress.phase !== 'complete';
  const rating = useMemo(() => getQualityRating(metrics), [metrics]);

  const suitability = useMemo(() => {
    const { download, upload, ping, jitter, packetLoss } = metrics;
    const ready = download > 0;
    return [
      {
        label: '4K Streaming',
        icon: <Tv className="w-4 h-4" />,
        status: !ready ? '—' : download >= 25 ? 'Smooth' : download >= 10 ? 'HD Only' : 'Limited',
        ok: ready && download >= 25,
      },
      {
        label: 'Online Gaming',
        icon: <Gamepad2 className="w-4 h-4" />,
        status: !ready ? '—' : ping <= 45 && jitter <= 15 && packetLoss < 1 ? 'Optimal' : ping <= 90 ? 'Playable' : 'High Lag',
        ok: ready && ping <= 45 && jitter <= 15 && packetLoss < 1,
      },
      {
        label: 'HD Video Calls',
        icon: <Video className="w-4 h-4" />,
        status: !ready ? '—' : download >= 10 && upload >= 4 && ping <= 100 ? 'Clear' : 'Fair',
        ok: ready && download >= 10 && upload >= 4 && ping <= 100,
      },
      {
        label: 'Large Downloads',
        icon: <HardDriveDownload className="w-4 h-4" />,
        status: !ready ? '—' : download >= 100 ? 'Very Fast' : download >= 30 ? 'Fast' : 'Moderate',
        ok: ready && download >= 30,
      },
    ];
  }, [metrics]);

  const renderGauge = () => {
    const displayMbps =
      progress.phase === 'download' || progress.phase === 'upload'
        ? progress.currentSpeed
        : progress.phase === 'complete'
          ? metrics.download
          : 0;
    const ratio = speedToGaugeRatio(displayMbps);
    const angleDeg = ratio * 180 - 90;
    const arcRadius = 96;
    const arcLength = Math.PI * arcRadius;
    const strokeOffset = arcLength * (1 - ratio);
    const strokeColor =
      progress.phase === 'upload'
        ? '#F97316'
        : progress.phase === 'download'
          ? '#FB923C'
          : 'var(--color-accent, #f97316)';

    return (
      <div className="relative w-64 sm:w-72 h-40 mx-auto mt-4 select-none">
        <svg
          viewBox="0 0 240 135"
          className="w-full h-full overflow-visible"
          role="img"
          aria-label={`Speed gauge: ${formatSpeedValue(displayMbps, unit)} ${unit}`}
        >
          <path
            d={`M ${120 - arcRadius} 116 A ${arcRadius} ${arcRadius} 0 0 1 ${120 + arcRadius} 116`}
            fill="none"
            stroke="currentColor"
            strokeWidth="16"
            strokeLinecap="round"
            className="text-border"
          />
          <motion.path
            d={`M ${120 - arcRadius} 116 A ${arcRadius} ${arcRadius} 0 0 1 ${120 + arcRadius} 116`}
            fill="none"
            stroke={strokeColor}
            strokeWidth="16"
            strokeLinecap="round"
            strokeDasharray={arcLength}
            initial={{ strokeDashoffset: arcLength }}
            animate={{ strokeDashoffset: strokeOffset }}
            transition={{ type: 'spring', stiffness: 75, damping: 16 }}
          />
          {GAUGE_TICKS.map((tick, idx) => {
            if (idx % 2 !== 0 && idx !== GAUGE_TICKS.length - 1) return null;
            const frac = idx / (GAUGE_TICKS.length - 1);
            const theta = Math.PI * (1 - frac);
            const tx = 120 + (arcRadius - 24) * Math.cos(theta);
            const ty = 116 - (arcRadius - 24) * Math.sin(theta);
            const label =
              unit === 'MB/s'
                ? tick === 0
                  ? '0'
                  : (tick / 8).toFixed(0)
                : unit === 'Gbps'
                  ? tick === 0
                    ? '0'
                    : tick === 1000
                      ? '1'
                      : (tick / 1000).toFixed(2)
                  : tick === 1000
                    ? '1G'
                    : String(tick);
            return (
              <text
                key={tick}
                x={tx}
                y={ty + 3}
                textAnchor="middle"
                fontSize="9"
                fontWeight="700"
                className="fill-text-muted"
              >
                {label}
              </text>
            );
          })}
          <motion.g
            style={{ originX: '120px', originY: '116px' }}
            initial={{ rotate: -90 }}
            animate={{ rotate: angleDeg }}
            transition={{ type: 'spring', stiffness: 80, damping: 15 }}
          >
            <line x1="120" y1="116" x2="120" y2="34" stroke={strokeColor} strokeWidth="4" strokeLinecap="round" />
          </motion.g>
          <circle cx="120" cy="116" r="10" className="fill-surface" stroke={strokeColor} strokeWidth="4" />
        </svg>
      </div>
    );
  };

  const displayMainValue =
    progress.phase === 'idle' || progress.phase === 'preparing' || progress.phase === 'ping'
      ? '0.0'
      : progress.phase === 'download' || progress.phase === 'upload'
        ? formatSpeedCompact(progress.currentSpeed, unit)
        : formatSpeedCompact(metrics.download, unit);

  const locationSubline = [clientInfo.region, clientInfo.country].filter(Boolean).join(', ');
  const totalDataBytes = metrics.downloadedBytes + metrics.uploadedBytes;

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Top KPI Cards including Full Accurate Location Card */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold text-text-muted mb-1 tracking-wider uppercase">Ping</p>
            <div className="flex items-baseline gap-1">
              <span className="text-2xl font-bold text-orange-400 tabular-nums">
                {metrics.ping > 0 ? metrics.ping.toFixed(0) : '—'}
              </span>
              {metrics.ping > 0 && <span className="text-sm text-text-muted">ms</span>}
            </div>
            <p className="text-[11px] text-text-muted mt-0.5 tabular-nums">
              {metrics.pingMin > 0
                ? `Min ${metrics.pingMin.toFixed(0)} / Max ${metrics.pingMax.toFixed(0)} ms`
                : 'Unloaded latency'}
            </p>
          </div>
          <div className="w-10 h-10 shrink-0 rounded-xl flex items-center justify-center bg-orange-400/10 text-orange-400">
            <Gauge className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold text-text-muted mb-1 tracking-wider uppercase">Jitter & Loss</p>
            <div className="flex items-baseline gap-1">
              <span className="text-2xl font-bold text-orange-500 tabular-nums">
                {metrics.jitter > 0 ? metrics.jitter.toFixed(1) : '—'}
              </span>
              {metrics.jitter > 0 && <span className="text-sm text-text-muted">ms</span>}
            </div>
            <p className="text-[11px] text-text-muted mt-0.5 tabular-nums">
              {metrics.ping > 0 ? `Packet loss: ${metrics.packetLoss.toFixed(0)}%` : 'Connection stability'}
            </p>
          </div>
          <div className="w-10 h-10 shrink-0 rounded-xl flex items-center justify-center bg-orange-500/10 text-orange-500">
            <Activity className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm flex flex-col justify-between gap-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2 mb-1 flex-wrap">
                <p className="text-xs font-bold text-text-muted tracking-wider uppercase">My Location</p>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${
                    clientInfo.source === 'gps' || clientInfo.source === 'manual'
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      : 'bg-orange-400/10 text-orange-500 dark:text-orange-300'
                  }`}
                >
                  {clientInfo.source === 'gps'
                    ? 'Exact GPS'
                    : clientInfo.source === 'manual'
                      ? 'Saved Pin'
                      : clientInfo.source === 'ip'
                        ? 'IP Based'
                        : 'Auto'}
                </span>
              </div>
              <p className="text-lg font-bold text-emerald-600 dark:text-emerald-400 truncate" title={clientInfo.location}>
                {clientInfo.city || clientInfo.location}
              </p>
              {locationSubline && clientInfo.city && (
                <p className="text-xs text-text-secondary truncate" title={locationSubline}>
                  {locationSubline}
                  {clientInfo.postal ? ` • ${clientInfo.postal}` : ''}
                </p>
              )}
              <p className="text-[11px] text-text-muted font-mono truncate mt-0.5">
                {clientInfo.ip}
                {clientInfo.source === 'gps' && clientInfo.accuracyMeters !== null
                  ? ` • ±${clientInfo.accuracyMeters} m`
                  : ''}
              </p>
            </div>
            <div className="w-10 h-10 shrink-0 rounded-xl flex items-center justify-center bg-emerald-500/10 text-emerald-500">
              <Globe className="w-4 h-4" />
            </div>
          </div>

          <div className="flex items-center gap-1.5 pt-1">
            <button
              type="button"
              data-testid="detect_exact_gps_button"
              onClick={handleDetectExactGps}
              disabled={isDetectingGps}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors disabled:opacity-60 min-h-[36px] whitespace-nowrap"
            >
              {isDetectingGps ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <LocateFixed className="w-3.5 h-3.5" />}
              Exact GPS
            </button>
            <button
              type="button"
              data-testid="toggle_location_search_button"
              onClick={() => {
                setShowLocationSearch((v) => !v);
                setLocationNote(null);
              }}
              className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-bg-secondary text-text-primary hover:bg-border/60 transition-colors min-h-[36px] whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5" />
              Set City
            </button>
            <button
              type="button"
              data-testid="refresh_location_button"
              onClick={() => void loadIpLocation(false)}
              disabled={isRefreshingLocation}
              aria-label="Refresh IP location"
              className="inline-flex items-center justify-center px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-bg-secondary text-text-secondary hover:text-text-primary hover:bg-border/60 transition-colors disabled:opacity-60 min-h-[36px] min-w-[36px]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingLocation ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {showLocationSearch && (
            <div className="pt-1 space-y-1.5">
              <form onSubmit={handleSearchLocation} className="flex items-center gap-1.5">
                <input
                  type="text"
                  data-testid="location_search_input"
                  value={locationQuery}
                  onChange={(e) => setLocationQuery(e.target.value)}
                  placeholder="City, area, or PIN code..."
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg text-xs bg-bg-secondary border border-border text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-emerald-500 min-h-[34px]"
                />
                <button
                  type="submit"
                  data-testid="location_search_submit_button"
                  disabled={isSearchingLocation}
                  className="inline-flex items-center justify-center px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 transition-colors disabled:opacity-60 min-h-[34px]"
                >
                  {isSearchingLocation ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : 'Find'}
                </button>
                <button
                  type="button"
                  aria-label="Close location search"
                  onClick={() => {
                    setShowLocationSearch(false);
                    setSearchResults([]);
                  }}
                  className="inline-flex items-center justify-center px-1.5 py-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-bg-secondary transition-colors min-h-[34px] min-w-[30px]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </form>
              {searchResults.length > 0 && (
                <ul className="max-h-36 overflow-y-auto divide-y divide-border/60 rounded-lg border border-border bg-bg-secondary/60">
                  {searchResults.map((item, idx) => (
                    <li key={`${item.lat}-${item.lon}-${idx}`}>
                      <button
                        type="button"
                        data-testid={`location_search_result_${idx}`}
                        onClick={() => handleSelectSearchResult(item)}
                        className="w-full text-left px-2.5 py-1.5 text-[11px] text-text-primary hover:bg-emerald-500/10 transition-colors flex items-start gap-1.5"
                      >
                        <MapPin className="w-3 h-3 text-emerald-500 shrink-0 mt-0.5" />
                        <span className="line-clamp-2">{item.displayName}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {locationNote && <p className="text-[11px] text-text-muted leading-snug">{locationNote}</p>}
          {!locationNote && !showLocationSearch && clientInfo.source === 'ip' && (
            <p className="text-[10px] text-text-muted leading-snug">
              IP location reflects your ISP hub. Use Exact GPS or Set City for pinpoint accuracy.
            </p>
          )}
          {(clientInfo.source === 'gps' || clientInfo.source === 'manual') && (
            <button
              type="button"
              data-testid="reset_ip_location_button"
              onClick={() => void loadIpLocation(true)}
              className="self-start text-[10px] font-semibold text-text-muted hover:text-text-primary underline underline-offset-2"
            >
              Reset to IP location
            </button>
          )}
        </div>
      </div>

      {/* Main Speed Test Panel */}
      <div className="bg-surface border border-border rounded-3xl p-6 sm:p-8 shadow-sm relative overflow-hidden">
        <div className="absolute top-0 left-0 w-full h-1.5 bg-border overflow-hidden">
          {isRunning && (
            <motion.div
              className={`h-full ${progress.phase === 'upload' ? 'bg-orange-500' : progress.phase === 'download' ? 'bg-orange-400' : 'bg-accent'}`}
              initial={{ width: 0 }}
              animate={{ width: `${Math.max(4, progress.progress)}%` }}
              transition={{ duration: 0.15 }}
            />
          )}
        </div>

        {/* Controls bar: Unit Switcher & Server Selector */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6 pb-4 border-b border-border/60">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-bg-secondary" role="group" aria-label="Speed unit">
            {(['Mbps', 'MB/s', 'Gbps'] as SpeedUnit[]).map((u) => (
              <button
                key={u}
                type="button"
                data-testid={`unit_${u.replace('/', '').toLowerCase()}_button`}
                onClick={() => setUnit(u)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  unit === u
                    ? 'bg-surface text-text-primary shadow-sm'
                    : 'text-text-muted hover:text-text-primary'
                }`}
              >
                {u}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-semibold text-text-muted flex items-center gap-1">
              <Server className="w-3.5 h-3.5 text-accent" /> Server:
            </span>
            <div className="flex items-center gap-1 p-1 rounded-xl bg-bg-secondary" role="group" aria-label="Test server">
              {(
                [
                  { id: 'auto', label: 'Auto' },
                  { id: 'cloudflare', label: 'Cloudflare' },
                  ...(directAvailable ? [{ id: 'direct', label: 'Direct' }] : []),
                ] as Array<{ id: ServerMode; label: string }>
              ).map((srv) => (
                <button
                  key={srv.id}
                  type="button"
                  disabled={isRunning}
                  data-testid={`server_${srv.id}_button`}
                  onClick={() => setServerMode(srv.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors disabled:opacity-50 ${
                    serverMode === srv.id
                      ? 'bg-surface text-accent shadow-sm'
                      : 'text-text-muted hover:text-text-primary'
                  }`}
                >
                  {srv.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-center">
          {/* Left: Gauge */}
          <div className="text-center space-y-4">
            <AnimatePresence mode="wait">
              <motion.div
                key={progress.phase}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className={`font-bold text-xs tracking-widest uppercase ${
                  progress.phase === 'upload'
                    ? 'text-orange-500'
                    : progress.phase === 'download'
                      ? 'text-orange-400'
                      : 'text-accent'
                }`}
              >
                {progress.phase === 'idle'
                  ? 'Ready to Test'
                  : progress.phase === 'preparing'
                    ? 'Connecting to Fastest Server...'
                    : progress.phase === 'ping'
                      ? 'Measuring Ping, Jitter & Loss...'
                      : progress.phase === 'download'
                        ? 'Multi-Stream Download Test...'
                        : progress.phase === 'upload'
                          ? 'Multi-Stream Upload Test...'
                          : 'Test Complete'}
              </motion.div>
            </AnimatePresence>

            {renderGauge()}

            <div>
              <span className="text-6xl sm:text-7xl font-black text-text-primary tracking-tighter tabular-nums block">
                {displayMainValue}
              </span>
              <span className="text-sm font-bold text-text-muted tracking-widest uppercase">
                {progress.phase === 'upload' ? `${unit} Upload` : progress.phase === 'download' ? `${unit} Download` : unit}
              </span>
            </div>

            <div className="flex flex-wrap gap-3 justify-center pt-1">
              {!isRunning ? (
                <button
                  type="button"
                  data-testid="start_speed_test_button"
                  onClick={startTest}
                  className="btn bp px-10 min-h-[52px] text-base gap-2.5 shadow-lg shadow-accent/20"
                >
                  <Zap className="w-5 h-5 fill-current" />
                  {progress.phase === 'complete' ? 'Test Again' : 'Start Speed Test'}
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="stop_speed_test_button"
                  onClick={cancelTest}
                  className="btn bg-red-500/10 text-red-600 hover:bg-red-500/20 px-10 min-h-[52px] text-base gap-2.5"
                >
                  <RefreshCw className="w-5 h-5 animate-spin" />
                  Stop Test
                </button>
              )}

              {progress.phase === 'complete' && metrics.download > 0 && (
                <button
                  type="button"
                  data-testid="copy_result_button"
                  onClick={handleCopyResult}
                  className="btn bg-bg-secondary text-text-primary hover:bg-border/70 px-5 min-h-[52px] text-sm gap-2"
                >
                  {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                  {copied ? 'Copied' : 'Copy Result'}
                </button>
              )}
            </div>
          </div>

          {/* Right: Detailed Speed Cards */}
          <div className="space-y-3.5">
            <div className="flex items-center gap-3 p-4 bg-orange-400/5 rounded-2xl border border-orange-400/15">
              <div className="w-12 h-12 shrink-0 rounded-xl bg-orange-400/10 flex items-center justify-center text-orange-400">
                <ArrowDown className="w-6 h-6" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-orange-500/80 dark:text-orange-300/80 uppercase tracking-wider">
                    Download Speed
                  </p>
                  {dlPeak > 0 && (
                    <span className="text-[11px] font-semibold text-text-muted tabular-nums">
                      Peak {formatSpeedCompact(dlPeak, unit)} {unit}
                    </span>
                  )}
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-bold text-text-primary tabular-nums">
                    {metrics.download > 0
                      ? formatSpeedValue(metrics.download, unit)
                      : progress.phase === 'download' && progress.currentSpeed > 0
                        ? formatSpeedValue(progress.currentSpeed, unit)
                        : '—'}
                  </span>
                  <span className="text-sm font-medium text-text-muted">{unit}</span>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-text-muted mt-0.5 tabular-nums">
                  {metrics.downloadedBytes > 0 && <span>Data: {formatBytesMB(metrics.downloadedBytes)}</span>}
                  {metrics.downloadLatency > 0 && <span>Loaded ping: {metrics.downloadLatency.toFixed(0)} ms</span>}
                </div>
              </div>
              {progress.phase === 'download' && <RefreshCw className="w-5 h-5 animate-spin text-orange-400 shrink-0" />}
            </div>

            <div className="flex items-center gap-3 p-4 bg-orange-500/5 rounded-2xl border border-orange-500/15">
              <div className="w-12 h-12 shrink-0 rounded-xl bg-orange-500/10 flex items-center justify-center text-orange-500">
                <ArrowUp className="w-6 h-6" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-orange-600/80 dark:text-orange-400/80 uppercase tracking-wider">
                    Upload Speed
                  </p>
                  {ulPeak > 0 && (
                    <span className="text-[11px] font-semibold text-text-muted tabular-nums">
                      Peak {formatSpeedCompact(ulPeak, unit)} {unit}
                    </span>
                  )}
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-bold text-text-primary tabular-nums">
                    {metrics.upload > 0
                      ? formatSpeedValue(metrics.upload, unit)
                      : progress.phase === 'upload' && progress.currentSpeed > 0
                        ? formatSpeedValue(progress.currentSpeed, unit)
                        : '—'}
                  </span>
                  <span className="text-sm font-medium text-text-muted">{unit}</span>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-text-muted mt-0.5 tabular-nums">
                  {metrics.uploadedBytes > 0 && <span>Data: {formatBytesMB(metrics.uploadedBytes)}</span>}
                  {metrics.uploadLatency > 0 && <span>Loaded ping: {metrics.uploadLatency.toFixed(0)} ms</span>}
                </div>
              </div>
              {progress.phase === 'upload' && <RefreshCw className="w-5 h-5 animate-spin text-orange-500 shrink-0" />}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-3.5 bg-bg-secondary rounded-2xl text-center">
                <p className="text-[10px] font-bold text-text-muted uppercase tracking-wider mb-1">Provider</p>
                <p className="text-sm font-bold text-text-primary truncate" title={clientInfo.isp}>
                  {clientInfo.isp}
                </p>
              </div>
              <div className="p-3.5 bg-bg-secondary rounded-2xl text-center">
                <p className="text-[10px] font-bold text-text-muted uppercase tracking-wider mb-1">Test Server</p>
                <p className="text-sm font-bold text-text-primary flex items-center justify-center gap-1 truncate" title={clientInfo.serverLabel}>
                  <Server className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span className="truncate">{clientInfo.serverLabel}</span>
                </p>
              </div>
            </div>

            {metrics.download > 0 && (
              <div className={`p-3.5 rounded-2xl flex items-center justify-between gap-3 ${rating.bg}`}>
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Connection Rating</p>
                  <p className={`text-sm font-bold ${rating.color}`}>{rating.label}</p>
                  <p className="text-xs text-text-secondary">{rating.summary}</p>
                </div>
                {totalDataBytes > 0 && (
                  <div className="text-right shrink-0">
                    <p className="text-[10px] font-bold uppercase text-text-muted">Data Used</p>
                    <p className="text-xs font-bold text-text-primary tabular-nums">{formatBytesMB(totalDataBytes)}</p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {error && (
          <div className="mt-5 p-4 bg-red-500/10 border border-red-500/20 rounded-xl flex items-center gap-3 text-red-600 dark:text-red-400 text-sm">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {!error && notice && (
          <div className="mt-5 p-4 bg-amber-500/10 border border-amber-500/20 rounded-xl flex items-center gap-3 text-amber-700 dark:text-amber-300 text-sm">
            <Info className="w-5 h-5 shrink-0" />
            <span>{notice}</span>
          </div>
        )}
      </div>

      {/* Live Trend Graphs */}
      {(dlHistory.length > 0 || ulHistory.length > 0) && (
        <div className="bg-surface border border-border rounded-2xl p-6 shadow-sm space-y-4">
          <h3 className="font-bold flex items-center gap-2">
            <Activity className="w-5 h-5 text-accent" /> Live Throughput Graphs
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <SpeedTrendChart data={dlHistory} unit={unit} title="Download" color="#FB923C" fillId="dlGrad" />
            <SpeedTrendChart data={ulHistory} unit={unit} title="Upload" color="#F97316" fillId="ulGrad" />
          </div>
        </div>
      )}

      {/* Suitability Matrix */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {suitability.map((item) => (
          <div key={item.label} className="bg-surface border border-border rounded-2xl p-4 shadow-sm flex items-center gap-3">
            <div
              className={`w-10 h-10 shrink-0 rounded-xl flex items-center justify-center ${
                item.status === '—'
                  ? 'bg-bg-secondary text-text-muted'
                  : item.ok
                    ? 'bg-emerald-500/10 text-emerald-500'
                    : 'bg-amber-500/10 text-amber-500'
              }`}
            >
              {item.icon}
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-text-muted uppercase truncate">{item.label}</p>
              <p className="text-sm font-bold text-text-primary">{item.status}</p>
            </div>
          </div>
        ))}
      </div>

      {/* History Log */}
      {savedHistory.length > 0 && (
        <div className="bg-surface border border-border rounded-2xl p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h3 className="font-bold flex items-center gap-2">
              <History className="w-5 h-5 text-accent" /> Recent Test History
            </h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="export_csv_button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-bg-secondary text-text-primary hover:bg-border/70 transition-colors min-h-[36px]"
              >
                <Download className="w-3.5 h-3.5" /> Export CSV
              </button>
              <button
                type="button"
                data-testid="clear_history_button"
                onClick={handleClearHistory}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20 transition-colors min-h-[36px]"
              >
                <Trash2 className="w-3.5 h-3.5" /> Clear
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-border text-[11px] uppercase tracking-wider text-text-muted">
                  <th className="py-2 pr-4 font-bold">Date</th>
                  <th className="py-2 pr-4 font-bold">Download</th>
                  <th className="py-2 pr-4 font-bold">Upload</th>
                  <th className="py-2 pr-4 font-bold">Ping</th>
                  <th className="py-2 pr-4 font-bold">Jitter</th>
                  <th className="py-2 font-bold">Server / Location</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {savedHistory.map((item) => (
                  <tr key={item.id} className="hover:bg-bg-secondary/40">
                    <td className="py-2.5 pr-4 text-xs text-text-muted whitespace-nowrap">
                      {new Date(item.timestamp).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="py-2.5 pr-4 font-bold text-orange-500 dark:text-orange-300 tabular-nums whitespace-nowrap">
                      {formatSpeedValue(item.download, unit)} {unit}
                    </td>
                    <td className="py-2.5 pr-4 font-bold text-orange-600 dark:text-orange-400 tabular-nums whitespace-nowrap">
                      {item.upload > 0 ? `${formatSpeedValue(item.upload, unit)} ${unit}` : '—'}
                    </td>
                    <td className="py-2.5 pr-4 tabular-nums whitespace-nowrap">{item.ping.toFixed(0)} ms</td>
                    <td className="py-2.5 pr-4 tabular-nums whitespace-nowrap">{item.jitter.toFixed(1)} ms</td>
                    <td className="py-2.5 text-xs text-text-secondary truncate max-w-[220px]" title={`${item.serverLabel} • ${item.location}`}>
                      {item.serverLabel}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Accuracy Notes & Network Specs */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-surface border border-border rounded-2xl p-6 shadow-sm">
          <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-500" /> Why these results are accurate
          </h3>
          <ul className="space-y-3">
            {[
              'Adaptive multi-stream parallel downloads and uploads saturate broadband, 5G, and fiber links.',
              'Warm-up handshakes strip DNS and TLS setup time before speed measurement begins.',
              'Steady-state trimmed mean removes TCP slow-start ramp-up and brief spike distortion.',
              'Uncompressible random upload payloads prevent ISP or proxy compression inflation.',
              'Cross-checked IP geolocation with optional one-click Exact GPS reverse geocoding.',
            ].map((text) => (
              <li key={text} className="flex gap-3 text-sm text-text-secondary">
                <div className="w-1.5 h-1.5 rounded-full bg-accent mt-2 shrink-0" />
                {text}
              </li>
            ))}
          </ul>
        </div>

        <div className="bg-accent/5 border border-accent/20 rounded-2xl p-6">
          <h3 className="font-bold text-lg mb-4 flex items-center gap-2 text-accent">
            <MapPin className="w-5 h-5" /> Detailed Network Specs
          </h3>
          <div className="space-y-3">
            {[
              { label: 'Public IP Address', value: clientInfo.ip, mono: true },
              { label: 'Full Location', value: clientInfo.location },
              { label: 'ISP / Provider', value: clientInfo.isp },
              ...(clientInfo.asn ? [{ label: 'ASN', value: clientInfo.asn, mono: true }] : []),
              ...(clientInfo.postal ? [{ label: 'Postal Code', value: clientInfo.postal, mono: true }] : []),
              ...(clientInfo.timezone ? [{ label: 'Timezone', value: clientInfo.timezone }] : []),
              ...(clientInfo.lat !== null && clientInfo.lon !== null
                ? [{ label: 'Coordinates', value: `${clientInfo.lat.toFixed(4)}, ${clientInfo.lon.toFixed(4)}`, mono: true }]
                : []),
              ...(clientInfo.accuracyMeters !== null
                ? [{ label: 'GPS Accuracy', value: `±${clientInfo.accuracyMeters} m`, mono: true }]
                : []),
              ...(clientInfo.connectionType ? [{ label: 'Network Hint', value: clientInfo.connectionType }] : []),
              {
                label: 'Browser',
                value:
                  typeof window !== 'undefined'
                    ? window.navigator.userAgent.match(/(Edg|Chrome|Safari|Firefox)/)?.[0]?.replace('Edg', 'Edge') || 'Browser'
                    : 'Unknown',
              },
              {
                label: 'Protocol',
                value: typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'HTTPS (SSL)' : 'HTTP',
              },
            ].map((row) => (
              <div key={row.label} className="flex justify-between items-center border-b border-accent/10 pb-2 last:border-0 last:pb-0 gap-3">
                <span className="text-sm text-text-muted shrink-0">{row.label}</span>
                <span className={`text-sm font-bold text-text-primary text-right truncate ${row.mono ? 'font-mono' : ''}`} title={row.value}>
                  {row.value}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
