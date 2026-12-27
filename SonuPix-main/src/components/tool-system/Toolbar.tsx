import React from 'react';
import { ChevronLeft, Download, CheckCircle, File, MoreVertical, X } from 'lucide-react';
import { motion } from 'framer-motion';

interface ToolbarProps {
  fileName: string;
  onBack: () => void;
  onComplete: () => void;
}

export default function Toolbar({ fileName, onBack, onComplete }: ToolbarProps) {
  return (
    <header className="sticky top-0 z-[120] bg-surface/90 backdrop-blur-md border-b border-border h-9 flex items-center justify-between gap-2 px-2 sm:px-3 shadow-2xs shrink-0">
      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
        <button 
          onClick={onBack}
          className="p-1 hover:bg-bg-secondary rounded-lg transition-colors text-text-secondary group shrink-0 cursor-pointer"
          aria-label="Back to Upload"
        >
          <ChevronLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
        </button>
        
        <div className="flex items-center gap-1.5 min-w-0">
          <div className="w-6 h-6 bg-accent/10 text-accent rounded-md flex items-center justify-center shrink-0">
            <File className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs font-bold text-text-primary tracking-tight truncate max-w-[140px] sm:max-w-[260px] md:max-w-md">
              {fileName}
            </h2>
            <p className="text-[9px] font-bold text-accent uppercase tracking-wider hidden sm:block leading-none">
              Editing
            </p>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1 sm:gap-2 shrink-0">
        <button className="p-1.5 hover:bg-bg-secondary rounded-lg transition-colors text-text-secondary hidden sm:block cursor-pointer">
          <MoreVertical className="w-4 h-4" />
        </button>
        
        <motion.button 
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
          onClick={onComplete}
          className="btn bp px-2.5 py-1 text-xs sm:px-3.5 sm:py-1.5 rounded-lg flex items-center gap-1.5 font-bold cursor-pointer"
        >
          <CheckCircle className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Finish & Download</span>
          <span className="sm:hidden">Finish</span>
        </motion.button>
        
        <button 
          onClick={onBack}
          className="p-1 hover:bg-bg-secondary rounded-lg transition-colors text-text-secondary sm:hidden cursor-pointer"
          aria-label="Close"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
}
