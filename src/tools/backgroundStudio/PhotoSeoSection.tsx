import { useState } from 'react';
import { ChevronDown, ShieldCheck, Layers, Film, Sparkles } from 'lucide-react';

export const BG_STUDIO_FAQS = [
  {
    q: 'Are my photos and videos uploaded to any server?',
    a: 'No. LoveYou Background Studio processes your photos and videos locally inside your browser using HTML5 Canvas, Web Workers, MediaPipe, and ONNX models. Your private media never leaves your device.',
  },
  {
    q: 'How does automatic photo background removal work?',
    a: 'When you click Remove Background, the studio runs real browser-compatible segmentation models (RMBG-1.4, MODNet, and MediaPipe Selfie Multiclass) to detect the foreground subject and generate an editable alpha mask preserving hair, skin, and clothing edges.',
  },
  {
    q: 'Can I remove backgrounds from videos without a green screen?',
    a: 'Yes. Video Mode includes both broadcast-grade YCbCr Green Screen / Chroma Key removal (with tolerance, edge softness, and spill suppression) and real AI person segmentation via MediaPipe Image Segmenter with temporal smoothing to reduce flickering.',
  },
  {
    q: 'Which export formats are supported for photos and videos?',
    a: 'Photos export as Transparent PNG, PNG, JPG, or WebP at original or custom resolution with quality control. Videos export as MP4 when your browser natively supports MP4 encoding, or WebM as a universal fallback, with audio preservation and resolution options up to 4K where supported.',
  },
  {
    q: 'How do I create passport photo backgrounds?',
    a: 'Enable Passport Mode in Settings or choose the Passport category in the Background Library. Select Pure White, Light Blue, or a custom color, position your subject cleanly, refine any edge halo, and export at full resolution.',
  },
  {
    q: 'Does the editor work on Android phones and tablets?',
    a: 'Yes. LoveYou Background Studio features touch-friendly controls, mobile file upload, live camera capture, responsive zoom, expandable bottom tool panels, and browser-safe memory handling.',
  },
];

export default function PhotoSeoSection() {
  const [openIdx, setOpenIdx] = useState<number | null>(0);

  return (
    <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-12 border-t border-stone-200 dark:border-stone-800">
      {/* Intro H1/Editorial overview */}
      <div className="max-w-3xl space-y-3">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-stone-900 dark:text-stone-50 [text-wrap:balance]">
          Free Photo &amp; Video Background Changer Online
        </h1>
        <p className="text-sm sm:text-base leading-relaxed text-stone-600 dark:text-stone-400">
          Remove, replace, and craft studio-grade photo and video backgrounds directly in your
          browser with LoveYou Background Studio. Combine real browser-side AI segmentation,
          manual mask brush refinement, natural shadows, green screen chroma keying, and a curated
          14-category backdrop library — with zero paid APIs and complete privacy.
        </p>
      </div>

      {/* Three concise capability blocks */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="space-y-2 border-t border-stone-200 dark:border-stone-800 pt-4">
          <div className="inline-flex items-center gap-2 text-sm font-semibold text-stone-900 dark:text-stone-100">
            <Sparkles className="w-4 h-4 text-[#F97316]" />
            Real Browser AI Masking
          </div>
          <p className="text-xs sm:text-sm leading-relaxed text-stone-600 dark:text-stone-400">
            Segments portraits, hair, clothing, and products locally using RMBG-1.4, MODNet, and
            MediaPipe models, paired with Eraser, Restore, Feather, Smooth, Expand, and Contract
            controls for pixel-clean edges.
          </p>
        </div>

        <div className="space-y-2 border-t border-stone-200 dark:border-stone-800 pt-4">
          <div className="inline-flex items-center gap-2 text-sm font-semibold text-stone-900 dark:text-stone-100">
            <Film className="w-4 h-4 text-[#F97316]" />
            Video Chroma Key &amp; AI Mode
          </div>
          <p className="text-xs sm:text-sm leading-relaxed text-stone-600 dark:text-stone-400">
            Swap green screen, blue screen, or natural video backgrounds with custom images,
            looping video clips, gradients, or blur. Temporal mask smoothing reduces flicker and
            preserves your original audio track on export.
          </p>
        </div>

        <div className="space-y-2 border-t border-stone-200 dark:border-stone-800 pt-4">
          <div className="inline-flex items-center gap-2 text-sm font-semibold text-stone-900 dark:text-stone-100">
            <Layers className="w-4 h-4 text-[#F97316]" />
            Realistic Compositing &amp; Export
          </div>
          <p className="text-xs sm:text-sm leading-relaxed text-stone-600 dark:text-stone-400">
            Blend subjects naturally using directional drop shadows, brightness and color matching,
            and halo decontamination. Save custom backgrounds in IndexedDB and export crisp PNG,
            JPG, WebP, MP4, or WebM files.
          </p>
        </div>
      </div>

      {/* Privacy guarantee strip */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 py-4 px-5 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900">
        <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
        <p className="text-xs sm:text-sm text-stone-700 dark:text-stone-300">
          Your photos and videos are processed locally in your browser. Your private media is not
          uploaded to our servers.
        </p>
      </div>

      {/* How-to steps */}
      <div className="space-y-4">
        <h2 className="text-lg sm:text-xl font-semibold text-stone-900 dark:text-stone-100">
          How to Change a Photo or Video Background
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 text-xs sm:text-sm text-stone-600 dark:text-stone-400">
          <div className="space-y-1">
            <span className="font-mono text-xs font-semibold text-[#F97316]">01</span>
            <h3 className="font-semibold text-stone-900 dark:text-stone-100">Upload or Capture</h3>
            <p>Drop a JPG, PNG, WebP, MP4, or WebM file, or take a photo directly with your camera.</p>
          </div>
          <div className="space-y-1">
            <span className="font-mono text-xs font-semibold text-[#F97316]">02</span>
            <h3 className="font-semibold text-stone-900 dark:text-stone-100">Isolate Subject</h3>
            <p>Run automatic AI removal, switch on Green Screen chroma key, or refine edges with brush tools.</p>
          </div>
          <div className="space-y-1">
            <span className="font-mono text-xs font-semibold text-[#F97316]">03</span>
            <h3 className="font-semibold text-stone-900 dark:text-stone-100">Replace &amp; Blend</h3>
            <p>Pick a library scene, color, gradient, blur, or custom background image/video and adjust shadow &amp; tone.</p>
          </div>
          <div className="space-y-1">
            <span className="font-mono text-xs font-semibold text-[#F97316]">04</span>
            <h3 className="font-semibold text-stone-900 dark:text-stone-100">Preview &amp; Export</h3>
            <p>Compare before and after, then download Transparent PNG, JPG, WebP, MP4, or WebM locally.</p>
          </div>
        </div>
      </div>

      {/* FAQ accordion */}
      <div className="space-y-4">
        <h2 className="text-lg sm:text-xl font-semibold text-stone-900 dark:text-stone-100">
          Frequently Asked Questions
        </h2>
        <div className="divide-y divide-stone-200 dark:divide-stone-800 border-y border-stone-200 dark:border-stone-800">
          {BG_STUDIO_FAQS.map((item, idx) => {
            const isOpen = openIdx === idx;
            return (
              <div key={item.q}>
                <button
                  type="button"
                  onClick={() => setOpenIdx(isOpen ? null : idx)}
                  className="w-full flex items-center justify-between gap-4 py-4 text-left text-sm font-medium text-stone-900 dark:text-stone-100 hover:text-[#F97316] transition-colors"
                  aria-expanded={isOpen}
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 shrink-0 text-stone-400 transition-transform duration-200 ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <p className="pb-4 text-xs sm:text-sm leading-relaxed text-stone-600 dark:text-stone-400 max-w-3xl">
                    {item.a}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
