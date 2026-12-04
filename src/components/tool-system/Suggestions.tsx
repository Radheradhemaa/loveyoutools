import React from 'react';
import { Link } from 'react-router-dom';
import { tools, categories } from '../../data/tools';
import { ChevronRight, Star, ArrowRight, HelpCircle } from 'lucide-react';
import { motion } from 'framer-motion';

interface SuggestionsProps {
  toolId: string;
  showFullGrid?: boolean;
  faq?: { q: string; a: string }[];
}

export default function Suggestions({ toolId, showFullGrid = false, faq }: SuggestionsProps) {
  const currentTool = tools.find(t => t.id === toolId);
  const relatedTools = tools
    .filter(t => t.id !== toolId && t.c === currentTool?.c)
    .slice(0, 4);

  const recommendedTools = tools
    .filter(t => t.id !== toolId)
    .sort(() => Math.random() - 0.5)
    .slice(0, 8);

  return (
    <div className="mt-6 sm:mt-16 space-y-6 sm:space-y-16">
      {/* Related Tools */}
      <section>
        <div className="flex items-center justify-between mb-3 sm:mb-8">
          <h3 className="text-base sm:text-2xl font-black text-text-primary tracking-tight">Related Tools</h3>
          <Link to="/" className="text-xs sm:text-sm font-bold text-accent hover:underline flex items-center gap-1">
            Browse all <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </Link>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 sm:gap-6">
          {relatedTools.map((tool, index) => (
            <motion.div
              key={tool.id}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.1 }}
            >
              <Link
                to={`/${tool.id}`}
                className="group p-3 sm:p-6 bg-surface border border-border rounded-xl sm:rounded-3xl hover:border-accent/30 hover:shadow-xl sm:hover:shadow-2xl hover:shadow-accent/5 transition-all block h-full"
              >
                <div className="w-9 h-9 sm:w-12 sm:h-12 bg-bg-secondary text-lg sm:text-2xl flex items-center justify-center rounded-xl sm:rounded-2xl mb-2 sm:mb-4 group-hover:scale-110 group-hover:rotate-3 transition-transform">
                  {tool.i}
                </div>
                <h4 className="font-black text-xs sm:text-base text-text-primary mb-1 sm:mb-2 tracking-tight group-hover:text-accent transition-colors line-clamp-1">
                  {tool.n}
                </h4>
                <p className="text-[11px] sm:text-xs text-text-muted leading-snug sm:leading-relaxed line-clamp-2">
                  {tool.d}
                </p>
              </Link>
            </motion.div>
          ))}
        </div>
      </section>

      {/* FAQ Section */}
      {faq && faq.length > 0 && (
        <section className="bg-bg-secondary/50 rounded-2xl sm:rounded-[40px] p-4 sm:p-12 md:p-16 border border-border">
          <div className="flex items-center gap-2.5 sm:gap-4 mb-4 sm:mb-10">
            <div className="w-9 h-9 sm:w-12 sm:h-12 bg-accent text-white rounded-xl sm:rounded-2xl flex items-center justify-center shadow-lg shadow-accent/20 shrink-0">
              <HelpCircle className="w-4 h-4 sm:w-6 sm:h-6" />
            </div>
            <h3 className="text-base sm:text-3xl font-black text-text-primary tracking-tight">Frequently Asked Questions</h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-10">
            {faq.map((item, index) => (
              <div key={index} className="space-y-1.5 sm:space-y-3">
                <h4 className="text-sm sm:text-lg font-black text-text-primary tracking-tight flex gap-2 sm:gap-3">
                  <span className="text-accent">Q.</span> {item.q}
                </h4>
                <p className="text-xs sm:text-base text-text-muted leading-relaxed pl-5 sm:pl-8 border-l-2 border-border">
                  {item.a}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Recommended Grid (Shown after download or if explicitly requested) */}
      {(showFullGrid || !faq) && (
        <section>
          <div className="text-center mb-4 sm:mb-10">
            <h3 className="text-lg sm:text-3xl font-black text-text-primary tracking-tight mb-1 sm:mb-3">Recommended for You</h3>
            <p className="text-xs sm:text-base text-text-muted">Discover more tools to simplify your digital workflow.</p>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-6">
            {recommendedTools.map((tool, index) => (
              <Link
                key={tool.id}
                to={`/${tool.id}`}
                className="group p-2.5 sm:p-5 bg-surface border border-border rounded-xl sm:rounded-3xl hover:border-accent/30 hover:shadow-xl sm:hover:shadow-2xl hover:shadow-accent/5 transition-all flex items-center gap-2 sm:gap-4 min-w-0"
              >
                <div className="w-9 h-9 sm:w-12 sm:h-12 bg-bg-secondary text-lg sm:text-2xl flex items-center justify-center rounded-xl sm:rounded-2xl shrink-0 group-hover:scale-110 group-hover:rotate-3 transition-transform">
                  {tool.i}
                </div>
                <div className="min-w-0 flex-1">
                  <h4 className="font-black text-text-primary text-xs sm:text-sm tracking-tight truncate group-hover:text-accent transition-colors">
                    {tool.n}
                  </h4>
                  <div className="flex items-center gap-1 mt-0.5 sm:mt-1">
                    <Star className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-yellow-400 fill-yellow-400" />
                    <span className="text-[9px] sm:text-[10px] font-bold text-text-muted uppercase tracking-wider">Popular</span>
                  </div>
                </div>
                <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-text-muted ml-auto opacity-0 group-hover:opacity-100 group-hover:translate-x-1 transition-all hidden sm:block" />
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
