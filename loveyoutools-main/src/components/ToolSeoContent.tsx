import { Link } from 'react-router-dom';
import { HelpCircle, CheckCircle2, Zap, Shield, Smartphone, ArrowRight } from 'lucide-react';
import AdSlot from './AdSlot';
import { getToolSeoProfile } from '../utils/seoCopy.js';

interface ToolSeoContentProps {
  tool: { id: string; n: string; d: string; c: string };
  categoryName?: string;
  relatedTools: Array<{ id: string; n: string }>;
}

export default function ToolSeoContent({ tool, categoryName, relatedTools }: ToolSeoContentProps) {
  const profile = getToolSeoProfile(tool, categoryName);

  return (
    <div className="mt-6 sm:mt-14 space-y-5 sm:space-y-10">
      <AdSlot adSlot="seo-top-slot" />

      {/* About the Tool Section */}
      <section className="bg-surface border border-border rounded-xl sm:rounded-2xl p-3.5 sm:p-7 shadow-sm space-y-3">
        <h2 className="text-lg sm:text-2xl font-bold text-text-primary">About {tool.n}</h2>
        {profile.aboutParagraphs.map((para, idx) => (
          <p key={idx} className="text-xs sm:text-base text-text-secondary leading-relaxed">
            {para}
          </p>
        ))}
        <div className="pt-2">
          <h3 className="text-sm sm:text-base font-bold text-text-primary mb-2">Common Use Cases</h3>
          <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm text-text-secondary">
            {profile.useCases.map((u, idx) => (
              <li key={idx}>{u}</li>
            ))}
          </ul>
        </div>
      </section>

      {/* How to Use Section */}
      <section className="space-y-2.5 sm:space-y-4">
        <h2 className="text-lg sm:text-2xl font-bold text-text-primary">How to Use {tool.n}</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 sm:gap-5">
          {profile.steps.map((step, idx) => (
            <div key={idx} className="bg-surface border border-border rounded-xl sm:rounded-2xl p-3.5 sm:p-6 shadow-sm">
              <div className="w-7 h-7 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl bg-accent/10 text-accent font-bold flex items-center justify-center mb-2 sm:mb-4 text-xs sm:text-sm">
                0{idx + 1}
              </div>
              <h3 className="font-bold text-sm sm:text-base text-text-primary mb-1">{step.title}</h3>
              <p className="text-text-secondary text-xs sm:text-sm leading-relaxed">{step.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Key Advantages */}
      <section className="bg-surface border border-border rounded-xl sm:rounded-2xl p-3.5 sm:p-7 shadow-sm">
        <h2 className="text-lg sm:text-2xl font-bold text-text-primary mb-3.5 sm:mb-6">Why Choose LoveYouTools?</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-6">
          <div className="flex gap-3 sm:gap-4 items-start">
            <div className="p-1.5 sm:p-2 rounded-lg sm:rounded-xl bg-accent/10 text-accent shrink-0 mt-0.5">
              <Zap className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm sm:text-base text-text-primary mb-0.5 sm:mb-1">Instant Client-Side Speed</h3>
              <p className="text-text-secondary text-xs sm:text-sm leading-relaxed">
                Computations happen directly on your device using modern JavaScript and WebAssembly.
              </p>
            </div>
          </div>

          <div className="flex gap-3 sm:gap-4 items-start">
            <div className="p-1.5 sm:p-2 rounded-lg sm:rounded-xl bg-accent/10 text-accent shrink-0 mt-0.5">
              <Shield className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm sm:text-base text-text-primary mb-0.5 sm:mb-1">Strict Privacy by Design</h3>
              <p className="text-text-secondary text-xs sm:text-sm leading-relaxed">
                Files and sensitive inputs stay inside local browser memory and are never stored on remote servers.
              </p>
            </div>
          </div>

          <div className="flex gap-3 sm:gap-4 items-start">
            <div className="p-1.5 sm:p-2 rounded-lg sm:rounded-xl bg-accent/10 text-accent shrink-0 mt-0.5">
              <CheckCircle2 className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm sm:text-base text-text-primary mb-0.5 sm:mb-1">Zero Sign-Up Required</h3>
              <p className="text-text-secondary text-xs sm:text-sm leading-relaxed">
                Access every tool immediately without creating an account, confirming emails, or paying fees.
              </p>
            </div>
          </div>

          <div className="flex gap-3 sm:gap-4 items-start">
            <div className="p-1.5 sm:p-2 rounded-lg sm:rounded-xl bg-accent/10 text-accent shrink-0 mt-0.5">
              <Smartphone className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm sm:text-base text-text-primary mb-0.5 sm:mb-1">Mobile &amp; Desktop Ready</h3>
              <p className="text-text-secondary text-xs sm:text-sm leading-relaxed">
                Responsive layouts designed specifically for mobile touchscreens, tablets, laptops, and desktop displays.
              </p>
            </div>
          </div>
        </div>
      </section>

      <AdSlot adSlot="seo-middle-slot" />

      {/* Internal Linking / Related Tools */}
      {relatedTools.length > 0 && (
        <section className="bg-bg-secondary border border-border rounded-xl sm:rounded-2xl p-3.5 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <h2 className="text-base sm:text-xl font-bold text-text-primary">Related {categoryName} Utilities</h2>
            <Link to={`/${tool.c}`} className="text-xs font-semibold text-accent hover:underline">
              Explore all {categoryName} tools →
            </Link>
          </div>
          <p className="text-xs sm:text-sm text-text-secondary mb-3 sm:mb-4">
            Discover more free, privacy-focused online tools in the {categoryName} category:
          </p>
          <div className="flex flex-wrap gap-1.5 sm:gap-2.5">
            {relatedTools.map((rt) => (
              <Link
                key={rt.id}
                to={`/${rt.id}`}
                className="inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3.5 py-1 sm:py-1.5 bg-surface border border-border hover:border-accent hover:text-accent rounded-full text-[11px] sm:text-xs font-semibold text-text-primary transition-all shadow-xs"
              >
                <span>{rt.n}</span>
                <ArrowRight className="w-3 h-3 opacity-60" />
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* FAQ Section */}
      <section className="space-y-2.5 sm:space-y-4">
        <h2 className="text-lg sm:text-2xl font-bold text-text-primary flex items-center gap-2">
          <HelpCircle className="w-5 h-5 sm:w-6 sm:h-6 text-accent" /> Frequently Asked Questions
        </h2>
        <div className="space-y-2.5 sm:space-y-3">
          {profile.faqs.map((faq, idx) => (
            <div key={idx} className="bg-surface border border-border rounded-xl sm:rounded-2xl p-3.5 sm:p-5 shadow-sm">
              <h3 className="font-bold text-sm sm:text-base text-text-primary mb-1">{faq.q}</h3>
              <p className="text-text-secondary text-xs sm:text-sm leading-relaxed">{faq.a}</p>
            </div>
          ))}
        </div>
      </section>

      <AdSlot adSlot="seo-bottom-slot" />
    </div>
  );
}
