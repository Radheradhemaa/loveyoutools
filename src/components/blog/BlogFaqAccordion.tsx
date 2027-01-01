import { useState } from 'react';
import { ChevronDown, HelpCircle } from 'lucide-react';

export interface BlogFaqItem {
  question: string;
  answer: string;
}

interface BlogFaqAccordionProps {
  faqs: BlogFaqItem[];
  heading?: string;
}

export default function BlogFaqAccordion({
  faqs,
  heading = 'Frequently Asked Questions',
}: BlogFaqAccordionProps) {
  const [openIdx, setOpenIdx] = useState<number | null>(0);

  if (!faqs.length) return null;

  return (
    <section id="faq" className="my-10 scroll-mt-24">
      <div className="mb-5 flex items-center gap-2.5">
        <span className="w-9 h-9 rounded-xl bg-[#FFF4EC] dark:bg-[#2E1D12] text-accent-hover dark:text-accent flex items-center justify-center shrink-0">
          <HelpCircle className="w-5 h-5" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-text-primary tracking-tight">
            {heading}
          </h2>
        </div>
      </div>

      <div className="space-y-2.5">
        {faqs.map((faq, idx) => {
          const isOpen = openIdx === idx;
          return (
            <div
              key={faq.question}
              className={`rounded-2xl border bg-surface transition-all ${
                isOpen
                  ? 'border-accent/45 shadow-[0_6px_22px_rgba(249,115,22,0.08)]'
                  : 'border-border hover:border-accent/30'
              }`}
            >
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpenIdx(isOpen ? null : idx)}
                className="w-full px-4 sm:px-5 py-4 text-left flex items-center justify-between gap-4 cursor-pointer"
              >
                <span className="text-sm sm:text-base font-bold text-text-primary leading-snug">
                  {faq.question}
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-accent shrink-0 transition-transform duration-200 ${
                    isOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>
              {isOpen && (
                <div className="px-4 sm:px-5 pb-4 text-xs sm:text-sm text-text-secondary leading-relaxed border-t border-border/50 pt-3">
                  {faq.answer}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
