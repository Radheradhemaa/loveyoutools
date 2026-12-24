import React from 'react';
import { SlidersHorizontal, Sparkles } from 'lucide-react';
import {
  OUTPUT_PRESETS,
  type EnhancementMode,
  type EnhancementSettings,
  type FitMode,
  type NoiseReductionLevel,
  type PadStyle,
  type UpscaleModelKey,
} from '../types';

interface EnhancementControlsProps {
  settings: EnhancementSettings;
  onChange: (next: Partial<EnhancementSettings>) => void;
  onEnhance: () => void;
  disabled: boolean;
  hasPhoto: boolean;
}

const MODES: Array<{
  id: EnhancementMode;
  title: string;
  desc: string;
}> = [
  {
    id: 'both',
    title: 'Both – Recommended',
    desc: 'Real-ESRGAN 4× + GFPGAN face restoration + smart framing.',
  },
  {
    id: 'full',
    title: 'Full photo enhancement',
    desc: 'Denoise, recover fine texture, balance colour, and upscale.',
  },
  {
    id: 'face',
    title: 'Face enhancement',
    desc: 'Restore eyes, brows, nose, mouth, and skin texture naturally.',
  },
  {
    id: 'upscale',
    title: 'AI 4× upscaling',
    desc: 'Tiled Real-ESRGAN super-resolution at 2× or 4× scale.',
  },
];

const FIT_OPTIONS: Array<{ id: FitMode; label: string; hint: string }> = [
  { id: 'smart-crop', label: 'Smart Crop', hint: 'Face-aware framing' },
  { id: 'fill', label: 'Fill', hint: 'Center cover crop' },
  { id: 'fit', label: 'Fit', hint: 'Keep full photo + pad' },
];

export default function EnhancementControls({
  settings,
  onChange,
  onEnhance,
  disabled,
  hasPhoto,
}: EnhancementControlsProps) {
  const showFullControls = settings.mode !== 'face';
  const showFaceControls = settings.mode === 'face' || settings.mode === 'both';

  return (
    <div className="space-y-6">
      {/* Primary Enhancement Mode */}
      <div className="space-y-2.5">
        <label className="text-sm font-semibold text-slate-900 block">
          Enhancement mode
        </label>
        <div className="grid grid-cols-1 gap-2">
          {MODES.map((m) => {
            const active = settings.mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                disabled={disabled}
                onClick={() => onChange({ mode: m.id })}
                className={`text-left rounded-xl px-3.5 py-3 border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e8501a] ${
                  active
                    ? 'border-[#e8501a] bg-orange-50/70'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-sm font-semibold ${active ? 'text-[#c94015]' : 'text-slate-900'}`}>
                    {m.title}
                  </span>
                  <span
                    className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                      active ? 'border-[#e8501a]' : 'border-slate-300'
                    }`}
                    aria-hidden="true"
                  >
                    {active && <span className="w-2 h-2 rounded-full bg-[#e8501a]" />}
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-0.5 leading-snug">{m.desc}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Mode C scale factor */}
      {settings.mode === 'upscale' && (
        <div className="space-y-2 pt-2 border-t border-slate-200">
          <label className="text-sm font-semibold text-slate-900 block">Upscale factor</label>
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-lg">
            {([2, 4] as const).map((factor) => (
              <button
                key={factor}
                type="button"
                disabled={disabled}
                onClick={() => onChange({ upscaleFactor: factor })}
                className={`py-2 text-xs font-semibold rounded-md transition-colors tabular-nums ${
                  settings.upscaleFactor === factor
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {factor}× Super-Resolution
              </button>
            ))}
          </div>
        </div>
      )}

      {/* AI Model Engine choice */}
      {showFullControls && (
        <div className="space-y-2 pt-2 border-t border-slate-200">
          <label htmlFor="esrgan-model" className="text-sm font-semibold text-slate-900 block">
            Super-resolution engine
          </label>
          <select
            id="esrgan-model"
            disabled={disabled}
            value={settings.upscaleModel}
            onChange={(e) => onChange({ upscaleModel: e.target.value as UpscaleModelKey })}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e8501a]"
          >
            <option value="realesr-general-x4v3">Real-ESRGAN General x4v3 (Fast · ~4.8 MB)</option>
            <option value="realesrgan-x4plus">Real-ESRGAN x4plus (Max detail · ~34 MB)</option>
          </select>
        </div>
      )}

      {/* Mandatory Output Resolution & Framing */}
      <div className="space-y-3 pt-2 border-t border-slate-200">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="output-preset" className="text-sm font-semibold text-slate-900">
            Output resolution
          </label>
          <span className="text-xs font-mono tabular-nums text-slate-600">
            {settings.outputWidth} × {settings.outputHeight} px
          </span>
        </div>
        <select
          id="output-preset"
          disabled={disabled}
          value={`${settings.outputWidth}x${settings.outputHeight}`}
          onChange={(e) => {
            const preset = OUTPUT_PRESETS.find(
              (p) => `${p.width}x${p.height}` === e.target.value
            );
            if (preset) {
              onChange({ outputWidth: preset.width, outputHeight: preset.height });
            }
          }}
          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 font-mono tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e8501a]"
        >
          {OUTPUT_PRESETS.map((p) => (
            <option key={p.id} value={`${p.width}x${p.height}`}>
              {p.label} — {p.note}
            </option>
          ))}
        </select>

        <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-lg">
          {FIT_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              disabled={disabled}
              title={opt.hint}
              onClick={() => onChange({ fitMode: opt.id })}
              className={`py-2 px-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                settings.fitMode === opt.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {settings.fitMode === 'fit' && (
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-600">Fit padding style</span>
            <select
              aria-label="Fit padding style"
              disabled={disabled}
              value={settings.padStyle}
              onChange={(e) => onChange({ padStyle: e.target.value as PadStyle })}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900"
            >
              <option value="blur">Soft blurred photo</option>
              <option value="white">Clean white</option>
              <option value="neutral">Soft slate</option>
              <option value="black">Studio dark</option>
            </select>
          </div>
        )}
      </div>

      {/* Adjustable Enhancement Controls */}
      <div className="space-y-4 pt-2 border-t border-slate-200">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <SlidersHorizontal className="w-4 h-4 text-slate-500" />
          Enhancement controls
        </div>

        {/* Toggles */}
        <div className="space-y-2.5 text-sm">
          {settings.mode === 'both' && (
            <>
              <ToggleRow
                label="Face enhancement"
                checked={settings.faceEnhancement}
                disabled={disabled}
                onChange={(v) => onChange({ faceEnhancement: v })}
              />
              <ToggleRow
                label="Full photo enhancement"
                checked={settings.fullEnhancement}
                disabled={disabled}
                onChange={(v) => onChange({ fullEnhancement: v })}
              />
            </>
          )}
          <ToggleRow
            label="Colour correction"
            checked={settings.colorCorrection}
            disabled={disabled}
            onChange={(v) => onChange({ colorCorrection: v })}
          />
          {showFaceControls && (
            <ToggleRow
              label="Skin texture preservation"
              checked={settings.skinTexturePreservation}
              disabled={disabled}
              onChange={(v) => onChange({ skinTexturePreservation: v })}
            />
          )}
        </div>

        {/* Noise reduction selector */}
        <div className="space-y-1.5">
          <span className="text-xs font-medium text-slate-700 block">Noise reduction</span>
          <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-lg">
            {(['low', 'medium', 'high'] as NoiseReductionLevel[]).map((level) => (
              <button
                key={level}
                type="button"
                disabled={disabled}
                onClick={() => onChange({ noiseReduction: level })}
                className={`py-1.5 text-xs font-semibold rounded-md capitalize transition-colors ${
                  settings.noiseReduction === level
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {level}
              </button>
            ))}
          </div>
        </div>

        {/* Sliders */}
        {showFaceControls && (
          <RangeRow
            label="Face restoration strength"
            value={settings.faceRestorationStrength}
            min={0}
            max={100}
            disabled={disabled}
            onChange={(v) => onChange({ faceRestorationStrength: v })}
          />
        )}
        <RangeRow
          label="Sharpening"
          value={settings.sharpening}
          min={0}
          max={100}
          disabled={disabled}
          onChange={(v) => onChange({ sharpening: v })}
        />
        <RangeRow
          label="Detail enhancement"
          value={settings.detailEnhancement}
          min={0}
          max={100}
          disabled={disabled}
          onChange={(v) => onChange({ detailEnhancement: v })}
        />
      </div>

      {/* Primary Action Button */}
      <button
        type="button"
        onClick={onEnhance}
        disabled={disabled || !hasPhoto}
        className="w-full inline-flex items-center justify-center gap-2 py-3.5 px-5 rounded-xl bg-[#e8501a] hover:bg-[#c94015] text-white text-sm font-semibold shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e8501a] focus-visible:ring-offset-2"
      >
        <Sparkles className="w-4 h-4" />
        Enhance Photo to {settings.outputWidth} × {settings.outputHeight}
      </button>
    </div>
  );
}

function ToggleRow({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-3 cursor-pointer select-none">
      <span className="text-xs font-medium text-slate-700">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e8501a] ${
          checked ? 'bg-[#e8501a]' : 'bg-slate-300'
        }`}
      >
        <span
          className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform mt-0.5 ${
            checked ? 'translate-x-[22px]' : 'translate-x-0.5'
          }`}
        />
      </button>
    </label>
  );
}

function RangeRow({
  label,
  value,
  min,
  max,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  disabled: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium text-slate-700">{label}</span>
        <span className="font-mono tabular-nums text-slate-900 font-semibold">{value}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full h-2 rounded-lg appearance-none bg-slate-200 accent-[#e8501a] cursor-pointer"
      />
    </div>
  );
}
