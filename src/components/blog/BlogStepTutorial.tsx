import { Link } from 'react-router-dom';
import {
  Upload,
  Crop,
  SlidersHorizontal,
  Download,
  Sparkles,
  Grid2x2,
  Layers,
  ShieldCheck,
  ArrowRight,
  Lightbulb,
} from 'lucide-react';
import { prefetchToolChunk } from '../../utils/toolPrefetch';

export type StepVisualKind =
  | 'upload'
  | 'remove-bg'
  | 'crop'
  | 'sheet'
  | 'compress'
  | 'merge'
  | 'check'
  | 'download';

export interface TutorialStep {
  title: string;
  description: string;
  tip?: string;
  visual: StepVisualKind;
  toolId?: string;
  toolLabel?: string;
}

interface BlogStepTutorialProps {
  heading?: string;
  subheading?: string;
  steps: TutorialStep[];
}

function StepMiniVisual({ kind }: { kind: StepVisualKind }) {
  const iconWrap =
    'w-10 h-10 rounded-xl bg-gradient-to-br from-[#FB923C] via-[#F97316] to-[#EA580C] text-white flex items-center justify-center shadow-sm shrink-0';

  switch (kind) {
    case 'upload':
      return (
        <div className="h-24 rounded-xl bg-[#FFF8F2] dark:bg-[#2E1D12]/50 border border-dashed border-[#FDBA74] flex flex-col items-center justify-center gap-1.5 px-3">
          <div className={iconWrap}>
            <Upload className="w-5 h-5" aria-hidden="true" />
          </div>
          <span className="text-[10px] font-bold text-text-secondary">Drop JPG / PNG / PDF</span>
        </div>
      );
    case 'remove-bg':
      return (
        <div
          className="h-24 rounded-xl border border-[#F3E4D8] dark:border-border flex items-center justify-center gap-3 px-3"
          style={{
            backgroundImage:
              'linear-gradient(45deg, #FFF4EC 25%, transparent 25%), linear-gradient(-45deg, #FFF4EC 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #FFF4EC 75%), linear-gradient(-45deg, transparent 75%, #FFF4EC 75%)',
            backgroundSize: '14px 14px',
            backgroundPosition: '0 0, 0 7px, 7px -7px, -7px 0',
          }}
        >
          <div className={iconWrap}>
            <Sparkles className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="text-[10px] font-bold text-text-primary bg-white/90 dark:bg-surface/90 px-2 py-1 rounded-md border border-border">
            Clean White / PNG
          </div>
        </div>
      );
    case 'crop':
      return (
        <div className="h-24 rounded-xl bg-[#FFF8F2] dark:bg-[#2E1D12]/50 border border-[#F3E4D8] dark:border-border flex items-center justify-center gap-3 px-3">
          <div className="relative w-14 h-16 rounded-lg bg-white dark:bg-surface border-2 border-[#F97316] flex items-center justify-center shadow-xs">
            <Crop className="w-5 h-5 text-[#EA580C]" aria-hidden="true" />
            <span className="absolute -top-1.5 -left-1.5 w-2.5 h-2.5 rounded-xs bg-[#F97316]" aria-hidden="true" />
            <span className="absolute -bottom-1.5 -right-1.5 w-2.5 h-2.5 rounded-xs bg-[#F97316]" aria-hidden="true" />
          </div>
          <div className="text-[10px] font-bold text-text-secondary leading-tight">
            <div>35 × 45 mm</div>
            <div className="text-accent-hover dark:text-accent">Locked ratio</div>
          </div>
        </div>
      );
    case 'sheet':
      return (
        <div className="h-24 rounded-xl bg-[#FFF8F2] dark:bg-[#2E1D12]/50 border border-[#F3E4D8] dark:border-border flex items-center justify-center gap-3 px-3">
          <div className="grid grid-cols-3 gap-1 p-1.5 rounded-lg bg-white dark:bg-surface border border-border shadow-xs">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <span key={n} className="w-3.5 h-4 rounded-xs bg-gradient-to-b from-[#FED7AA] to-[#FB923C]/70" />
            ))}
          </div>
          <div className="flex items-center gap-1 text-[10px] font-bold text-text-secondary">
            <Grid2x2 className="w-3.5 h-3.5 text-[#EA580C]" aria-hidden="true" />
            <span>A4 / 4×6 Sheet</span>
          </div>
        </div>
      );
    case 'compress':
      return (
        <div className="h-24 rounded-xl bg-[#FFF8F2] dark:bg-[#2E1D12]/50 border border-[#F3E4D8] dark:border-border flex flex-col items-center justify-center gap-2 px-4">
          <div className="w-full flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-[#EA580C] shrink-0" aria-hidden="true" />
            <div className="flex-1 h-2 rounded-full bg-white dark:bg-surface border border-border overflow-hidden">
              <div className="h-full w-3/5 rounded-full bg-gradient-to-r from-[#FB923C] to-[#EA580C]" />
            </div>
          </div>
          <div className="text-[10px] font-bold text-text-secondary">Balance quality &amp; target KB</div>
        </div>
      );
    case 'merge':
      return (
        <div className="h-24 rounded-xl bg-[#FFF8F2] dark:bg-[#2E1D12]/50 border border-[#F3E4D8] dark:border-border flex items-center justify-center gap-3 px-3">
          <div className={iconWrap}>
            <Layers className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="text-[10px] font-bold text-text-secondary leading-tight">
            <div>Drag to reorder</div>
            <div className="text-accent-hover dark:text-accent">Single output file</div>
          </div>
        </div>
      );
    case 'check':
      return (
        <div className="h-24 rounded-xl bg-[#FFF8F2] dark:bg-[#2E1D12]/50 border border-[#F3E4D8] dark:border-border flex items-center justify-center gap-3 px-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500 text-white flex items-center justify-center shadow-sm shrink-0">
            <ShieldCheck className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="text-[10px] font-bold text-text-secondary leading-tight">
            <div>Pixels • KB • Ratio</div>
            <div className="text-emerald-600 dark:text-emerald-400">Pass / Fix checklist</div>
          </div>
        </div>
      );
    case 'download':
    default:
      return (
        <div className="h-24 rounded-xl bg-gradient-to-br from-[#FFF4EC] to-[#FFEDE0] dark:from-[#2E1D12] dark:to-[#1F150E] border border-[#FDBA74]/70 flex items-center justify-center gap-3 px-3">
          <div className={iconWrap}>
            <Download className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="text-[10px] font-bold text-text-primary leading-tight">
            <div>Ready to Save</div>
            <div className="text-accent-hover dark:text-accent">JPG / PNG / PDF</div>
          </div>
        </div>
      );
  }
}

export default function BlogStepTutorial({
  heading = 'Step-by-Step Visual Guide',
  subheading = 'Follow these practical steps in your browser—no desktop software required.',
  steps,
}: BlogStepTutorialProps) {
  if (!steps.length) return null;

  return (
    <section id="step-by-step-guide" className="my-10 scroll-mt-24">
      <div className="mb-5">
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#FFF4EC] dark:bg-[#2E1D12] text-accent-hover dark:text-accent text-[11px] font-bold uppercase tracking-wider mb-2">
          Visual Walkthrough
        </span>
        <h2 className="text-2xl sm:text-3xl font-extrabold text-text-primary tracking-tight">
          {heading}
        </h2>
        <p className="text-sm sm:text-base text-text-secondary mt-1.5 leading-relaxed">
          {subheading}
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
        {steps.map((step, idx) => (
          <div
            key={step.title}
            className="group rounded-2xl border border-border bg-surface p-4 sm:p-5 flex flex-col gap-3.5 shadow-[0_4px_18px_rgba(17,20,58,0.03)] hover:border-accent/45 hover:shadow-[0_10px_28px_rgba(249,115,22,0.09)] transition-all"
          >
            <div className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-full bg-gradient-to-br from-[#FB923C] via-[#F97316] to-[#EA580C] text-white text-xs font-black flex items-center justify-center shrink-0 shadow-xs">
                {idx + 1}
              </span>
              <span className="text-[11px] font-bold uppercase tracking-wider text-text-muted">
                Step {idx + 1}
              </span>
            </div>

            <StepMiniVisual kind={step.visual} />

            <div className="flex-1 flex flex-col">
              <h3 className="text-base font-extrabold text-text-primary leading-snug mb-1.5">
                {step.title}
              </h3>
              <p className="text-xs sm:text-sm text-text-secondary leading-relaxed">
                {step.description}
              </p>

              {step.tip && (
                <div className="mt-3 rounded-xl bg-[#FFF8F2] dark:bg-[#2E1D12]/60 border border-[#F3E4D8] dark:border-accent/20 px-3 py-2 flex items-start gap-2 text-[11px] sm:text-xs text-text-secondary">
                  <Lightbulb className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    <strong className="text-text-primary">Tip:</strong> {step.tip}
                  </span>
                </div>
              )}

              {step.toolId && (
                <Link
                  to={`/${step.toolId}`}
                  onPointerEnter={() => prefetchToolChunk(step.toolId!)}
                  onTouchStart={() => prefetchToolChunk(step.toolId!)}
                  className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-accent-hover dark:text-accent hover:underline w-fit"
                >
                  <span>{step.toolLabel || 'Open tool'}</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
