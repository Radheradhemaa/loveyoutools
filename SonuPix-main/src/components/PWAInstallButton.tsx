import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Download, Share, PlusSquare, MoreVertical, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export default function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { canPrompt, isInstalled, isIOS, isAndroid, promptInstall } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    if (!showGuide) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowGuide(false);
    };
    document.addEventListener('keydown', onEsc);
    return () => document.removeEventListener('keydown', onEsc);
  }, [showGuide]);

  // Only hide when already launched as an installed standalone app
  if (isInstalled) return null;

  const handleClick = async () => {
    if (canPrompt) {
      const installed = await promptInstall();
      if (!installed) {
        return;
      }
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`inline-flex items-center justify-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs ${
          compact ? 'w-8.5 h-8.5 sm:w-auto sm:px-2.5 sm:h-8.5 text-xs' : 'px-3 h-9 text-xs sm:text-sm'
        }`}
        aria-label="Install SonuPix App"
        title="Install SonuPix App"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className={compact ? 'hidden sm:inline' : ''}>Install App</span>
      </button>

      {showGuide &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[140] bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
            onClick={() => setShowGuide(false)}
            role="dialog"
            aria-modal="true"
            aria-label="Install SonuPix App"
          >
            <div
              className="w-full max-w-sm bg-surface border border-border rounded-2xl p-5 shadow-2xl space-y-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-xl bg-white border border-border p-1.5 shrink-0 shadow-xs">
                    <img
                      src="/pwa-icons/icon-512.png"
                      alt="SonuPix"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-text-primary leading-tight">
                      Install SonuPix App
                    </h2>
                    <p className="text-xs text-text-secondary mt-0.5">
                      Add to your phone Home Screen for quick app-like access.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-bg-secondary shrink-0 cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {isIOS ? (
                <ol className="space-y-2.5 text-sm text-text-primary">
                  <li className="flex items-center gap-2.5">
                    <span className="w-7 h-7 rounded-lg bg-bg-secondary flex items-center justify-center shrink-0">
                      <Share className="w-4 h-4 text-accent" />
                    </span>
                    <span>
                      Tap the <strong>Share</strong> button in your browser bar.
                    </span>
                  </li>
                  <li className="flex items-center gap-2.5">
                    <span className="w-7 h-7 rounded-lg bg-bg-secondary flex items-center justify-center shrink-0">
                      <PlusSquare className="w-4 h-4 text-accent" />
                    </span>
                    <span>
                      Select <strong>Add to Home Screen</strong>.
                    </span>
                  </li>
                  <li className="flex items-center gap-2.5">
                    <span className="w-7 h-7 rounded-lg bg-bg-secondary flex items-center justify-center shrink-0">
                      <Smartphone className="w-4 h-4 text-accent" />
                    </span>
                    <span>
                      Tap <strong>Add</strong> to install SonuPix.
                    </span>
                  </li>
                </ol>
              ) : isAndroid ? (
                <ol className="space-y-2.5 text-sm text-text-primary">
                  <li className="flex items-center gap-2.5">
                    <span className="w-7 h-7 rounded-lg bg-bg-secondary flex items-center justify-center shrink-0">
                      <MoreVertical className="w-4 h-4 text-accent" />
                    </span>
                    <span>
                      Tap the <strong>browser menu (⋮)</strong> in the top corner.
                    </span>
                  </li>
                  <li className="flex items-center gap-2.5">
                    <span className="w-7 h-7 rounded-lg bg-bg-secondary flex items-center justify-center shrink-0">
                      <Download className="w-4 h-4 text-accent" />
                    </span>
                    <span>
                      Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                    </span>
                  </li>
                  <li className="flex items-center gap-2.5">
                    <span className="w-7 h-7 rounded-lg bg-bg-secondary flex items-center justify-center shrink-0">
                      <Smartphone className="w-4 h-4 text-accent" />
                    </span>
                    <span>
                      Confirm <strong>Install</strong> to open like a native app.
                    </span>
                  </li>
                </ol>
              ) : (
                <ol className="space-y-2.5 text-sm text-text-primary">
                  <li className="flex items-center gap-2.5">
                    <span className="w-7 h-7 rounded-lg bg-bg-secondary flex items-center justify-center shrink-0">
                      <MoreVertical className="w-4 h-4 text-accent" />
                    </span>
                    <span>
                      Open your browser&apos;s <strong>menu</strong> or address bar icon.
                    </span>
                  </li>
                  <li className="flex items-center gap-2.5">
                    <span className="w-7 h-7 rounded-lg bg-bg-secondary flex items-center justify-center shrink-0">
                      <Download className="w-4 h-4 text-accent" />
                    </span>
                    <span>
                      Choose <strong>Install SonuPix</strong> or <strong>Add to Home Screen</strong>.
                    </span>
                  </li>
                </ol>
              )}

              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-full h-10 rounded-lg bg-accent hover:bg-accent-hover text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
