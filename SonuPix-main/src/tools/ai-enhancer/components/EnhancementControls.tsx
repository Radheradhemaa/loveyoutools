import { useState } from 'react';
import {
  Sparkles,
  UserCheck,
  Maximize2,
  SlidersHorizontal,
  Settings2,
  Trash2,
  Cpu,
  ShieldCheck,
  ChevronUp,
} from 'lucide-react';
import {
  DEFAULT_OUTPUT_HEIGHT,
  DEFAULT_OUTPUT_WIDTH,
  OUTPUT_PRESETS,
  type EnhancementMode,
  type EnhancementSettings,
  type FaceModelId,
  type FitMode,
  type NoiseReductionLevel,
} from '../types';

interface EnhancementControlsProps {
  settings: EnhancementSettings;
  onChange: (patch: Partial<EnhancementSettings>) => void;
  onEnhance: () => void;
  onClearModelCache: () => void;
  isProcessing: boolean;
  cacheClearedMsg?: string | null;
  hasEnhancedResult: boolean;
}

type ControlTab = 'mode' | 'engine' | 'tune';

const MODE_OPTIONS: Array<{ id: EnhancementMode; label: string; desc: string; badge?: string }> = [
  { id: 'both', label: 'Both', desc: 'Full + Face Restore', badge: 'Best' },
  { id: 'full', label: 'Full Photo', desc: 'Denoise + ESRGAN' },
  { id: 'face', label: 'Face Only', desc: 'Restore Portraits' },
  { id: 'upscale', label: 'AI Upscale', desc: '2× / 4× Super-Res' },
];

const MODE_SHORT_LABEL: Record<EnhancementMode, string> = {
  both: 'Both',
  full: 'Full Photo',
  face: 'Face Only',
  upscale: 'Upscale',
};

const FACE_MODEL_SHORT: Record<FaceModelId, string> = {
  'restoreformer-int8': 'RestoreFormer++',
  'gfpgan-fp16': 'GFPGAN v1.4',
};

export default function EnhancementControls({
  settings,
  onChange,
  onEnhance,
  onClearModelCache,
  isProcessing,
  cacheClearedMsg,
  hasEnhancedResult,
}: EnhancementControlsProps) {
  // All tabs start collapsed for a compact layout; users expand only the tab they need
  const [activeTab, setActiveTab] = useState<ControlTab | null>(null);

  const toggleTab = (tab: ControlTab) => {
    setActiveTab((prev) => (prev === tab ? null : tab));
  };

  const showFaceControls = settings.mode === 'both' || settings.mode === 'face';
  const showUpscaleControls = settings.mode !== 'face';

  const handlePresetChange = (presetId: string) => {
    const preset = OUTPUT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    onChange({ outputWidth: preset.width, outputHeight: preset.height });
  };

  const tabs: Array<{ id: ControlTab; label: string; icon: typeof SlidersHorizontal; meta: string }> = [
    {
      id: 'mode',
      label: 'Mode',
      icon: SlidersHorizontal,
      meta: MODE_SHORT_LABEL[settings.mode],
    },
    {
      id: 'engine',
      label: 'Engine & Size',
      icon: Maximize2,
      meta: `${settings.upscaleFactor}× · ${settings.outputWidth}×${settings.outputHeight}`,
    },
    {
      id: 'tune',
      label: 'Tune',
      icon: Settings2,
      meta: settings.noiseReduction,
    },
  ];

  return (
    <div className="space-y-2.5 text-xs">
      {/* Primary Action */}
      <button
        type="button"
        disabled={isProcessing}
        onClick={onEnhance}
        className="w-full py-2 px-3.5 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
      >
        <Sparkles className="w-4 h-4" />
        {isProcessing
          ? 'Enhancing on Device...'
          : hasEnhancedResult
          ? 'Re-Enhance Photo'
          : 'Enhance Photo Now'}
      </button>

      {/* Compact Active Summary Bar (one glance, click to open related tab) */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-bg-secondary/40 px-2 py-1.5 text-[10px] text-text-secondary">
        <button
          type="button"
          onClick={() => setActiveTab('mode')}
          className="font-semibold text-text-primary hover:text-accent cursor-pointer"
        >
          {MODE_SHORT_LABEL[settings.mode]}
        </button>
        <span className="text-border">•</span>
        <button
          type="button"
          onClick={() => setActiveTab('engine')}
          className="font-medium hover:text-accent cursor-pointer"
        >
          {showUpscaleControls ? `${settings.upscaleFactor}× ESRGAN` : 'Face Only'}
          {showFaceControls ? ` + ${FACE_MODEL_SHORT[settings.faceModel]}` : ''}
        </button>
        <span className="text-border">•</span>
        <button
          type="button"
          onClick={() => setActiveTab('engine')}
          className="font-mono font-semibold text-accent hover:underline cursor-pointer tabular-nums"
        >
          {settings.outputWidth}×{settings.outputHeight}
        </button>
      </div>

      {/* Compact Selectable Tab Switcher (Nothing shown directly open by default) */}
      <div
        role="tablist"
        aria-label="Enhancement settings tabs"
        className="grid grid-cols-3 gap-1 p-1 rounded-xl border border-border bg-bg-secondary/50"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isOpen = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isOpen}
              onClick={() => toggleTab(tab.id)}
              className={`px-1.5 py-1.5 rounded-lg text-center transition-colors cursor-pointer ${
                isOpen
                  ? 'bg-surface text-accent shadow-xs border border-accent/40'
                  : 'text-text-secondary hover:text-text-primary hover:bg-surface/60 border border-transparent'
              }`}
            >
              <div className="flex items-center justify-center gap-1 font-bold text-[10.5px] leading-tight">
                <Icon className="w-3 h-3 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </div>
              <p className="text-[9.5px] text-text-muted truncate mt-0.5 capitalize leading-none">
                {tab.meta}
              </p>
            </button>
          );
        })}
      </div>

      {/* Expandable Selected Tab Panel */}
      {activeTab === 'mode' && (
        <section
          role="tabpanel"
          className="rounded-xl border border-border bg-bg-secondary/25 p-2.5 space-y-2"
        >
          <div className="flex items-center justify-between">
            <span className="font-bold text-text-primary text-[11px]">Enhancement Mode</span>
            <button
              type="button"
              onClick={() => setActiveTab(null)}
              className="text-[10px] text-text-muted hover:text-text-primary inline-flex items-center gap-0.5 cursor-pointer"
            >
              Hide <ChevronUp className="w-3 h-3" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {MODE_OPTIONS.map((m) => {
              const active = settings.mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  disabled={isProcessing}
                  onClick={() => onChange({ mode: m.id })}
                  className={`relative p-2 rounded-lg border text-left transition-colors cursor-pointer disabled:opacity-50 ${
                    active
                      ? 'border-accent bg-accent/10 text-text-primary'
                      : 'border-border bg-surface hover:bg-bg-secondary text-text-secondary'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-bold text-[11px]">{m.label}</span>
                    {m.badge && (
                      <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-accent text-white leading-none">
                        {m.badge}
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-text-muted mt-0.5">{m.desc}</p>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {activeTab === 'engine' && (
        <section
          role="tabpanel"
          className="rounded-xl border border-border bg-bg-secondary/25 p-2.5 space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <span className="font-bold text-text-primary text-[11px]">
              Resolution Engine &amp; Output Size
            </span>
            <button
              type="button"
              onClick={() => setActiveTab(null)}
              className="text-[10px] text-text-muted hover:text-text-primary inline-flex items-center gap-0.5 cursor-pointer"
            >
              Hide <ChevronUp className="w-3 h-3" />
            </button>
          </div>

          {showUpscaleControls && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-text-primary flex items-center gap-1">
                  <Maximize2 className="w-3 h-3 text-accent" /> Upscale Engine
                </span>
                <span className="text-[10px] text-text-muted">Real-ESRGAN x4v3</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {([2, 4] as const).map((factor) => (
                  <button
                    key={factor}
                    type="button"
                    disabled={isProcessing}
                    onClick={() => onChange({ upscaleFactor: factor })}
                    className={`py-1.5 rounded-lg border font-bold text-[11px] transition-colors cursor-pointer ${
                      settings.upscaleFactor === factor
                        ? 'border-accent bg-accent text-white'
                        : 'border-border bg-surface text-text-secondary hover:bg-bg-secondary'
                    }`}
                  >
                    {factor}× {factor === 2 ? '(Faster)' : '(Max Detail)'}
                  </button>
                ))}
              </div>
            </div>
          )}

          {showFaceControls && (
            <div className="space-y-1 pt-2 border-t border-border/70">
              <span className="font-semibold text-text-primary text-[11px] flex items-center gap-1">
                <UserCheck className="w-3 h-3 text-accent" /> Face Restoration Model
              </span>
              <div className="grid grid-cols-1 gap-1.5">
                {(
                  [
                    {
                      id: 'restoreformer-int8' as FaceModelId,
                      title: 'RestoreFormer++ INT8 (Fast)',
                      sub: 'Pre-installed (~71 MB) · Balanced speed & realism',
                    },
                    {
                      id: 'gfpgan-fp16' as FaceModelId,
                      title: 'GFPGAN v1.4 FP16 (High Quality)',
                      sub: 'Pre-installed (~162 MB) · Best for blurry portraits',
                    },
                  ]
                ).map((fm) => (
                  <button
                    key={fm.id}
                    type="button"
                    disabled={isProcessing}
                    onClick={() => onChange({ faceModel: fm.id })}
                    className={`p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                      settings.faceModel === fm.id
                        ? 'border-accent bg-accent/10 text-text-primary'
                        : 'border-border bg-surface text-text-secondary hover:bg-bg-secondary'
                    }`}
                  >
                    <p className="font-bold text-[11px]">{fm.title}</p>
                    <p className="text-[10px] text-text-muted">{fm.sub}</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Output Resolution directly inside same Engine & Size tab */}
          <div className="space-y-2 pt-2 border-t border-border/70">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-text-primary">Output Resolution</span>
              <span className="font-mono text-[10px] font-bold text-accent tabular-nums">
                {settings.outputWidth} × {settings.outputHeight}
              </span>
            </div>

            <select
              aria-label="Output resolution preset"
              disabled={isProcessing}
              value={
                OUTPUT_PRESETS.find(
                  (p) => p.width === settings.outputWidth && p.height === settings.outputHeight
                )?.id || 'custom'
              }
              onChange={(e) => handlePresetChange(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-surface text-text-primary font-medium text-xs"
            >
              {OUTPUT_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
              <option value="custom">Custom (≥ 2440 × 2578)</option>
            </select>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="space-y-0.5">
                <span className="text-[10px] text-text-muted">Width (px)</span>
                <input
                  type="number"
                  min={DEFAULT_OUTPUT_WIDTH}
                  max={6000}
                  disabled={isProcessing}
                  value={settings.outputWidth}
                  onChange={(e) =>
                    onChange({
                      outputWidth: Math.max(
                        DEFAULT_OUTPUT_WIDTH,
                        Math.min(6000, Number(e.target.value) || DEFAULT_OUTPUT_WIDTH)
                      ),
                    })
                  }
                  className="w-full px-2 py-1 rounded-md border border-border bg-surface text-xs font-mono"
                />
              </label>
              <label className="space-y-0.5">
                <span className="text-[10px] text-text-muted">Height (px)</span>
                <input
                  type="number"
                  min={DEFAULT_OUTPUT_HEIGHT}
                  max={6400}
                  disabled={isProcessing}
                  value={settings.outputHeight}
                  onChange={(e) =>
                    onChange({
                      outputHeight: Math.max(
                        DEFAULT_OUTPUT_HEIGHT,
                        Math.min(6400, Number(e.target.value) || DEFAULT_OUTPUT_HEIGHT)
                      ),
                    })
                  }
                  className="w-full px-2 py-1 rounded-md border border-border bg-surface text-xs font-mono"
                />
              </label>
            </div>

            <div className="space-y-1">
              <span className="text-[10.5px] font-semibold text-text-secondary">Image Fitting</span>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'smart-crop' as FitMode, label: 'Smart Crop' },
                    { id: 'fill' as FitMode, label: 'Fill' },
                    { id: 'fit' as FitMode, label: 'Fit' },
                  ]
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    disabled={isProcessing}
                    onClick={() => onChange({ fitMode: f.id })}
                    className={`py-1 rounded-md border text-[10px] font-semibold cursor-pointer ${
                      settings.fitMode === f.id
                        ? 'border-accent bg-accent text-white'
                        : 'border-border bg-surface text-text-secondary hover:bg-bg-secondary'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {activeTab === 'tune' && (
        <section
          role="tabpanel"
          className="rounded-xl border border-border bg-bg-secondary/25 p-2.5 space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <span className="font-bold text-text-primary text-[11px]">Fine-Tune Adjustments</span>
            <button
              type="button"
              onClick={() => setActiveTab(null)}
              className="text-[10px] text-text-muted hover:text-text-primary inline-flex items-center gap-0.5 cursor-pointer"
            >
              Hide <ChevronUp className="w-3 h-3" />
            </button>
          </div>

          <div className="space-y-1">
            {(
              [
                { key: 'faceEnhancement', label: 'Face enhancement' },
                { key: 'fullEnhancement', label: 'Full photo enhancement' },
                { key: 'colorCorrection', label: 'Natural colour correction' },
                { key: 'preserveSkinTexture', label: 'Skin texture preservation' },
              ] as const
            ).map((item) => (
              <label
                key={item.key}
                className="flex items-center justify-between py-0.5 cursor-pointer select-none"
              >
                <span className="text-text-secondary font-medium text-[11px]">{item.label}</span>
                <input
                  type="checkbox"
                  disabled={isProcessing}
                  checked={settings[item.key]}
                  onChange={(e) => onChange({ [item.key]: e.target.checked })}
                  className="w-3.5 h-3.5 accent-accent cursor-pointer"
                />
              </label>
            ))}
          </div>

          <div className="space-y-2 pt-2 border-t border-border/70">
            <div className="space-y-1">
              <span className="font-semibold text-text-primary text-[11px]">Noise Reduction</span>
              <div className="grid grid-cols-3 gap-1">
                {(['low', 'medium', 'high'] as NoiseReductionLevel[]).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    disabled={isProcessing}
                    onClick={() => onChange({ noiseReduction: lvl })}
                    className={`py-1 rounded-md border font-semibold capitalize text-[10.5px] cursor-pointer ${
                      settings.noiseReduction === lvl
                        ? 'border-accent bg-accent text-white'
                        : 'border-border bg-surface text-text-secondary hover:bg-bg-secondary'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>

            {(
              [
                { key: 'faceStrength', label: 'Face restoration strength', value: settings.faceStrength },
                { key: 'sharpening', label: 'Sharpening', value: settings.sharpening },
                { key: 'detailEnhancement', label: 'Detail enhancement', value: settings.detailEnhancement },
              ] as const
            ).map((slider) => (
              <div key={slider.key} className="space-y-0.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-text-secondary">{slider.label}</span>
                  <span className="font-mono font-bold text-text-primary tabular-nums">{slider.value}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  disabled={isProcessing}
                  value={slider.value}
                  onChange={(e) => onChange({ [slider.key]: Number(e.target.value) })}
                  className="w-full h-1.5 accent-accent cursor-pointer"
                />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Compact Privacy & Local Runtime Footer */}
      <section className="space-y-1.5 pt-2 border-t border-border text-[10px] text-text-muted">
        <div className="flex items-start gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
          <span>100% local processing. All 4 AI models are bundled on this site.</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1">
            <Cpu className="w-3 h-3" /> WebGPU / WASM
          </span>
          <button
            type="button"
            disabled={isProcessing}
            onClick={onClearModelCache}
            className="inline-flex items-center gap-1 text-text-secondary hover:text-red-500 underline cursor-pointer disabled:opacity-40"
          >
            <Trash2 className="w-3 h-3" /> Clear cache
          </button>
        </div>
        {cacheClearedMsg && (
          <p className="text-[10px] font-semibold text-emerald-600">{cacheClearedMsg}</p>
        )}
      </section>
    </div>
  );
}
