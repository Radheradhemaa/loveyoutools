import { Link } from 'react-router-dom';
import { HelpCircle, CheckCircle2, FileType2, ArrowRight, Sparkles } from 'lucide-react';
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
    <div className="mt-8 sm:mt-12 space-y-6 sm:space-y-8">
      <AdSlot adSlot="seo-top-slot" />

      {/* Overview, Key Features & Supported Formats */}
      <section className="bg-surface border border-border rounded-2xl p-5 sm:p-8 space-y-6">
        <div className="space-y-3 max-w-3xl">
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-text-primary">
            About {tool.n}
          </h2>
          {profile.aboutParagraphs.map((para, idx) => (
            <p key={idx} className="text-sm sm:text-[15px] text-text-secondary leading-relaxed">
              {para}
            </p>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-border">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-text-primary mb-3 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
              Key Features
            </h3>
            <ul className="space-y-2 text-sm text-text-secondary">
              {profile.keyFeatures.map((feat, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-success shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{feat}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-4">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-text-primary mb-2 flex items-center gap-2">
                <FileType2 className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                Supported Formats &amp; Inputs
              </h3>
              <p className="text-sm text-text-secondary leading-relaxed">
                {profile.supportedFormats}
              </p>
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-text-primary mb-2">
                Benefits &amp; Use Cases
              </h3>
              <ul className="list-disc pl-5 space-y-1.5 text-sm text-text-secondary">
                {profile.useCases.map((u, idx) => (
                  <li key={idx}>{u}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Instructions / How to Use */}
      <section className="space-y-4">
        <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-text-primary">
          How to Use {tool.n}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {profile.steps.map((step, idx) => (
            <div key={idx} className="bg-surface border border-border rounded-xl p-5">
              <div className="font-mono text-xs font-semibold text-accent mb-3 tabular-nums">
                STEP 0{idx + 1}
              </div>
              <h3 className="font-bold text-sm sm:text-base text-text-primary mb-1.5">
                {step.title}
              </h3>
              <p className="text-text-secondary text-sm leading-relaxed">{step.text}</p>
            </div>
          ))}
        </div>
      </section>

      <AdSlot adSlot="seo-middle-slot" />

      {/* FAQ Section */}
      <section className="space-y-4">
        <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-text-primary flex items-center gap-2">
          <HelpCircle className="w-5 h-5 text-accent shrink-0" aria-hidden="true" />
          Frequently Asked Questions
        </h2>
        <div className="border border-border rounded-2xl divide-y divide-border bg-surface overflow-hidden">
          {profile.faqs.map((faq, idx) => (
            <div key={idx} className="p-5">
              <h3 className="font-bold text-sm sm:text-[15px] text-text-primary mb-1.5">{faq.q}</h3>
              <p className="text-text-secondary text-sm leading-relaxed">{faq.a}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Related Tools & Internal Links */}
      {relatedTools.length > 0 && (
        <section className="bg-bg-secondary border border-border rounded-2xl p-5 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h2 className="text-lg sm:text-xl font-bold text-text-primary">
              Related {categoryName} Tools
            </h2>
            <div className="flex items-center gap-4 text-xs sm:text-sm font-semibold">
              <Link to={`/${tool.c}`} className="text-accent hover:underline">
                All {categoryName} tools
              </Link>
              <Link to="/all" className="text-text-secondary hover:text-text-primary">
                Browse directory
              </Link>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {relatedTools.map((rt) => (
              <Link
                key={rt.id}
                to={`/${rt.id}`}
                className="group flex items-center justify-between gap-2 px-4 py-3 bg-surface border border-border hover:border-accent/60 rounded-xl text-sm font-semibold text-text-primary hover:text-accent transition-colors"
              >
                <span className="truncate">{rt.n}</span>
                <ArrowRight className="w-4 h-4 text-text-secondary group-hover:text-accent shrink-0" />
              </Link>
            ))}
          </div>
        </section>
      )}

      <AdSlot adSlot="seo-bottom-slot" />
    </div>
  );
}
