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
    <header className="sticky top-0 z-[120] bg-surface/80 backdrop-blur-md border-b border-border h-11 sm:h-16 flex items-center justify-between gap-2 px-2 sm:px-8 shadow-sm">
      <div className="flex items-center gap-1.5 sm:gap-6 min-w-0 flex-1">
        <button 
          onClick={onBack}
          className="p-1.5 sm:p-2 hover:bg-bg-secondary rounded-xl transition-colors text-text-secondary group shrink-0"
          aria-label="Back to Upload"
        >
          <ChevronLeft className="w-5 h-5 sm:w-6 sm:h-6 group-hover:-translate-x-1 transition-transform" />
        </button>
        
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <div className="w-8 h-8 sm:w-10 sm:h-10 bg-accent/10 text-accent rounded-lg sm:rounded-xl flex items-center justify-center shrink-0">
            <File className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs sm:text-sm font-black text-text-primary tracking-tight truncate max-w-[125px] sm:max-w-[200px] md:max-w-md">
              {fileName}
            </h2>
            <p className="text-[9px] sm:text-[10px] font-bold text-accent uppercase tracking-widest hidden sm:block">
              Editing Mode
            </p>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1 sm:gap-4 shrink-0">
        <button className="p-2 hover:bg-bg-secondary rounded-xl transition-colors text-text-secondary hidden sm:block">
          <MoreVertical className="w-5 h-5" />
        </button>
        
        <motion.button 
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
          onClick={onComplete}
          className="btn bp px-3 py-1.5 text-xs sm:px-6 sm:py-2.5 sm:text-base rounded-lg sm:rounded-xl flex items-center gap-1.5 sm:gap-2 shadow-lg shadow-accent/20 font-bold"
        >
          <CheckCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          <span className="hidden sm:inline">Finish & Download</span>
          <span className="sm:hidden">Finish</span>
        </motion.button>
        
        <button 
          onClick={onBack}
          className="p-1.5 hover:bg-bg-secondary rounded-xl transition-colors text-text-secondary sm:hidden"
          aria-label="Close"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
}
