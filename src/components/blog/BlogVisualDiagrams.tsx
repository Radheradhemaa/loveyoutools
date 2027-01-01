import { CheckCircle2, XCircle, FileImage, FileText, ArrowRight, ShieldCheck, Minimize2 } from 'lucide-react';

/**
 * Original illustrative SVG/CSS diagrams for non-portrait tutorials
 * (Image Compressor, JPG to PDF, PDF Compressor, Gov Form Photo Checker).
 * Each is explicitly captioned as an illustrative example in BeforeAfterSlider.
 */

export function JpgToPdfBeforeDiagram() {
  return (
    <div className="w-full h-full bg-gradient-to-br from-[#FFF8F2] via-[#FFFBF7] to-[#FFEDE0] flex flex-col items-center justify-center p-4 sm:p-8 text-[#11143A]">
      <div className="flex items-center justify-center gap-2 sm:gap-4 w-full max-w-[460px]">
        {[
          { name: 'scan_01.jpg', size: '1.2 MB', color: 'from-amber-200 to-orange-200', tilt: '-rotate-6' },
          { name: 'scan_02.jpg', size: '980 KB', color: 'from-orange-200 to-rose-200', tilt: 'rotate-0' },
          { name: 'scan_03.jpg', size: '1.1 MB', color: 'from-yellow-200 to-orange-200', tilt: 'rotate-6' },
        ].map((f) => (
          <div
            key={f.name}
            className={`w-24 sm:w-32 bg-white rounded-xl border border-[#F3E4D8] shadow-md p-2 sm:p-2.5 flex flex-col gap-1.5 transform ${f.tilt}`}
          >
            <div className={`w-full aspect-[3/4] rounded-lg bg-gradient-to-br ${f.color} flex items-center justify-center`}>
              <FileImage className="w-7 h-7 sm:w-9 sm:h-9 text-[#EA580C]/80" aria-hidden="true" />
            </div>
            <div className="text-[9px] sm:text-[10px] font-bold truncate">{f.name}</div>
            <div className="text-[8px] sm:text-[9px] text-slate-500">{f.size} • Separate</div>
          </div>
        ))}
      </div>
      <div className="mt-4 px-3 py-1 rounded-full bg-white/90 border border-[#F3E4D8] text-[10px] sm:text-xs font-bold text-[#64748B]">
        3 separate image files • Hard to email or upload
      </div>
    </div>
  );
}

export function JpgToPdfAfterDiagram() {
  return (
    <div className="w-full h-full bg-gradient-to-br from-[#FFF4EC] via-white to-[#FFE8D6] flex flex-col items-center justify-center p-4 sm:p-8 text-[#11143A]">
      <div className="relative w-full max-w-[340px] flex items-center justify-center">
        <div className="absolute -right-2 top-3 w-44 sm:w-52 h-48 sm:h-56 rounded-2xl bg-[#FED7AA]/60 border border-[#FDBA74]/60 rotate-3" aria-hidden="true" />
        <div className="relative w-48 sm:w-56 bg-white rounded-2xl border-2 border-[#FB923C]/50 shadow-xl p-3 sm:p-4 flex flex-col gap-2">
          <div className="flex items-center justify-between border-b border-[#F3E4D8] pb-2">
            <div className="flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-[#EA580C]" aria-hidden="true" />
              <span className="text-[10px] sm:text-xs font-extrabold truncate">combined_docs.pdf</span>
            </div>
            <span className="px-1.5 py-0.5 rounded bg-[#FFF4EC] text-[#EA580C] text-[9px] font-extrabold">3 Pages</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5 py-1">
            {[1, 2, 3].map((p) => (
              <div key={p} className="aspect-[3/4] rounded-md bg-gradient-to-b from-[#FFF4EC] to-[#FFEDE0] border border-[#F3E4D8] flex flex-col items-center justify-between p-1.5">
                <div className="w-full space-y-1">
                  <div className="h-1 w-4/5 rounded bg-[#FB923C]/60" />
                  <div className="h-1 w-full rounded bg-[#FDBA74]/40" />
                  <div className="h-1 w-3/4 rounded bg-[#FDBA74]/40" />
                </div>
                <span className="text-[8px] font-bold text-[#EA580C]">P{p}</span>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between text-[9px] sm:text-[10px] text-emerald-700 bg-emerald-50 border border-emerald-200/70 rounded-lg px-2 py-1 font-bold">
            <span>Single PDF • Ordered</span>
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
          </div>
        </div>
      </div>
      <div className="mt-4 px-3 py-1 rounded-full bg-white border border-[#FDBA74]/60 text-[10px] sm:text-xs font-bold text-[#EA580C]">
        Ready for portals, printouts & email attachments
      </div>
    </div>
  );
}

export function PdfCompressBeforeDiagram() {
  return (
    <div className="w-full h-full bg-gradient-to-br from-slate-50 via-white to-rose-50/70 flex flex-col items-center justify-center p-4 sm:p-8 text-[#11143A]">
      <div className="w-full max-w-[400px] bg-white rounded-2xl border border-rose-200 shadow-md p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-extrabold truncate">resume_portfolio_raw.pdf</div>
              <div className="text-[10px] text-slate-500">Uncompressed 300 DPI scans</div>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-rose-100 text-rose-700 text-xs font-black tabular-nums shrink-0">
            8.6 MB
          </span>
        </div>
        <div className="space-y-1.5">
          <div className="flex justify-between text-[10px] font-bold text-rose-700">
            <span>Portal limit: 2.0 MB</span>
            <span>Over limit by 6.6 MB</span>
          </div>
          <div className="w-full h-3 rounded-full bg-slate-100 overflow-hidden relative">
            <div className="h-full w-full bg-gradient-to-r from-rose-400 to-rose-600 rounded-full" />
            <div className="absolute inset-y-0 left-[23%] w-0.5 bg-[#11143A]" aria-hidden="true" />
          </div>
        </div>
        <div className="flex items-center gap-2 text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200/80 rounded-xl px-3 py-2">
          <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Upload rejected: File exceeds maximum size</span>
        </div>
      </div>
    </div>
  );
}

export function PdfCompressAfterDiagram() {
  return (
    <div className="w-full h-full bg-gradient-to-br from-[#FFF4EC] via-white to-emerald-50/60 flex flex-col items-center justify-center p-4 sm:p-8 text-[#11143A]">
      <div className="w-full max-w-[400px] bg-white rounded-2xl border-2 border-[#FB923C]/50 shadow-lg p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#FB923C] to-[#EA580C] text-white flex items-center justify-center shrink-0">
              <Minimize2 className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-extrabold truncate">resume_portfolio_optimized.pdf</div>
              <div className="text-[10px] text-slate-500">Crisp text • Balanced image DPI</div>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-700 text-xs font-black tabular-nums shrink-0">
            1.4 MB
          </span>
        </div>
        <div className="space-y-1.5">
          <div className="flex justify-between text-[10px] font-bold text-emerald-700">
            <span>Portal limit: 2.0 MB</span>
            <span>~84% smaller</span>
          </div>
          <div className="w-full h-3 rounded-full bg-slate-100 overflow-hidden relative">
            <div className="h-full w-[16%] bg-gradient-to-r from-[#FB923C] via-[#F97316] to-emerald-500 rounded-full" />
            <div className="absolute inset-y-0 left-[23%] w-0.5 bg-[#11143A]" aria-hidden="true" />
          </div>
        </div>
        <div className="flex items-center gap-2 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/80 rounded-xl px-3 py-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Fits easily under typical 2 MB job portal limits</span>
        </div>
      </div>
    </div>
  );
}

export function GovFormBeforeDiagram() {
  return (
    <div className="w-full h-full bg-gradient-to-br from-rose-50/80 via-white to-slate-50 flex items-center justify-center p-4 sm:p-6 text-[#11143A]">
      <div className="w-full max-w-[460px] grid grid-cols-12 gap-3 sm:gap-4 items-center bg-white rounded-2xl border border-rose-200 shadow-md p-3.5 sm:p-5">
        <div className="col-span-5 flex flex-col items-center">
          <div className="relative w-24 sm:w-32 aspect-[3/4] rounded-xl bg-amber-100 border-2 border-dashed border-rose-400 overflow-hidden flex flex-col items-center justify-end pt-3">
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-slate-500/70 -rotate-12 mb-1" />
            <div className="w-20 sm:w-24 h-12 sm:h-16 rounded-t-full bg-slate-600/75 -rotate-6" />
            <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-bold">
              PNG
            </span>
          </div>
          <span className="mt-1.5 text-[10px] font-bold text-rose-600">Original Upload</span>
        </div>
        <div className="col-span-7 space-y-2">
          <div className="text-xs font-extrabold text-rose-700 flex items-center gap-1.5">
            <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>3 Common Rule Issues</span>
          </div>
          {[
            ['File size', '1.8 MB (limit: 20–50 KB)'],
            ['Format', 'PNG (JPG expected)'],
            ['Dimensions', '1080×1920 px (wrong ratio)'],
            ['Background', 'Warm tinted wall shadow'],
          ].map(([k, v]) => (
            <div key={k} className="text-[10px] sm:text-[11px] bg-rose-50/80 border border-rose-100 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2">
              <span className="font-bold text-slate-700">{k}</span>
              <span className="text-rose-700 font-semibold text-right truncate">{v}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function GovFormAfterDiagram() {
  return (
    <div className="w-full h-full bg-gradient-to-br from-[#FFF4EC] via-white to-emerald-50/70 flex items-center justify-center p-4 sm:p-6 text-[#11143A]">
      <div className="w-full max-w-[460px] grid grid-cols-12 gap-3 sm:gap-4 items-center bg-white rounded-2xl border-2 border-[#FB923C]/50 shadow-lg p-3.5 sm:p-5">
        <div className="col-span-5 flex flex-col items-center">
          <div className="relative w-24 sm:w-32 aspect-[35/45] rounded-xl bg-white border-2 border-emerald-400 shadow-sm overflow-hidden flex flex-col items-center justify-end pt-3">
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-slate-700 mb-1" />
            <div className="w-20 sm:w-24 h-12 sm:h-16 rounded-t-full bg-[#1E3A8A]" />
            <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-bold">
              JPG
            </span>
          </div>
          <span className="mt-1.5 text-[10px] font-bold text-emerald-700">Adjusted Example</span>
        </div>
        <div className="col-span-7 space-y-2">
          <div className="text-xs font-extrabold text-emerald-700 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Checked Against Sample Rules</span>
          </div>
          {[
            ['File size', '38 KB (within 20–50 KB)'],
            ['Format', 'JPG / JPEG'],
            ['Dimensions', '413×531 px (3.5×4.5 cm)'],
            ['Background', 'Plain even white'],
          ].map(([k, v]) => (
            <div key={k} className="text-[10px] sm:text-[11px] bg-emerald-50/80 border border-emerald-100 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2">
              <span className="font-bold text-slate-700">{k}</span>
              <span className="text-emerald-700 font-semibold text-right truncate">{v}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ImageCompressBeforeDiagram({ imgSrc }: { imgSrc: string }) {
  return (
    <div className="relative w-full h-full">
      <img
        src={imgSrc}
        alt="Original high-resolution uncompressed portrait example"
        width={800}
        height={800}
        loading="lazy"
        className="w-full h-full object-cover object-top"
      />
      <div className="absolute bottom-9 left-3 bg-[#11143A]/85 backdrop-blur-sm text-white rounded-xl px-3 py-2 text-[11px] shadow-lg">
        <div className="font-extrabold">Original PNG / High-Res JPG</div>
        <div className="text-white/80 tabular-nums">~2.4 MB • 4000 × 3000 px</div>
      </div>
    </div>
  );
}

export function ImageCompressAfterDiagram({ imgSrc }: { imgSrc: string }) {
  return (
    <div className="relative w-full h-full">
      <img
        src={imgSrc}
        alt="Compressed web-optimized portrait example"
        width={800}
        height={800}
        loading="lazy"
        className="w-full h-full object-cover object-top"
        style={{ filter: 'contrast(1.01) saturate(0.98)' }}
      />
      <div className="absolute bottom-9 right-3 bg-gradient-to-r from-[#EA580C] to-[#F97316] text-white rounded-xl px-3 py-2 text-[11px] shadow-lg flex items-center gap-2">
        <div>
          <div className="font-extrabold">Compressed JPG (80%)</div>
          <div className="text-white/90 tabular-nums">~184 KB • 92% smaller</div>
        </div>
        <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
      </div>
    </div>
  );
}
