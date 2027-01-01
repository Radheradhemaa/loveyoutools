import { useEffect } from 'react';
import { X, Sun, Moon, Trash2, Check } from 'lucide-react';
import { useWorkspace } from '../contexts/WorkspaceContext';

export default function SettingsModal() {
  const {
    isSettingsOpen,
    closeSettings,
    isDark,
    setDarkMode,
    settings,
    updateSettings,
    favorites,
    recentTools,
    recentSearches,
    clearAllFavorites,
    clearHistory,
    clearSearchHistory,
    showToast,
  } = useWorkspace();

  useEffect(() => {
    if (!isSettingsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeSettings();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isSettingsOpen, closeSettings]);

  if (!isSettingsOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-[#11143A]/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Workspace settings"
      onClick={closeSettings}
    >
      <div
        className="w-full max-w-md bg-surface border border-border rounded-2xl shadow-[0_24px_64px_rgba(15,23,42,0.22)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <div>
            <h2 className="text-base font-bold text-text-primary">Workspace Settings</h2>
            <p className="text-xs text-text-secondary">Saved locally in this browser only.</p>
          </div>
          <button
            type="button"
            onClick={closeSettings}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-bg-secondary transition-colors"
            aria-label="Close settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Appearance */}
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-text-secondary mb-2.5">
              Appearance
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setDarkMode(false);
                  showToast('Switched to Light mode', 'info');
                }}
                className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-sm font-medium transition-colors ${
                  !isDark
                    ? 'border-accent bg-accent-soft text-accent'
                    : 'border-border bg-bg-secondary/50 text-text-primary hover:border-accent/40'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Sun className="w-4 h-4" /> Light
                </span>
                {!isDark && <Check className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setDarkMode(true);
                  showToast('Switched to Dark mode', 'info');
                }}
                className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-sm font-medium transition-colors ${
                  isDark
                    ? 'border-accent bg-accent-soft text-accent'
                    : 'border-border bg-bg-secondary/50 text-text-primary hover:border-accent/40'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Moon className="w-4 h-4" /> Dark
                </span>
                {isDark && <Check className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Density */}
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-text-secondary mb-2.5">
              Card Density
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {(['comfortable', 'compact'] as const).map((mode) => {
                const active = settings.density === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      updateSettings({ density: mode });
                      showToast(
                        mode === 'compact' ? 'Compact cards enabled' : 'Comfortable cards enabled',
                        'info'
                      );
                    }}
                    className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-sm font-medium capitalize transition-colors ${
                      active
                        ? 'border-accent bg-accent-soft text-accent'
                        : 'border-border bg-bg-secondary/50 text-text-primary hover:border-accent/40'
                    }`}
                  >
                    <span>{mode}</span>
                    {active && <Check className="w-4 h-4" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sidebar default */}
          <label className="flex items-center justify-between gap-3 py-2 cursor-pointer">
            <div>
              <div className="text-sm font-medium text-text-primary">Collapse sidebar</div>
              <div className="text-xs text-text-secondary">Keep icon rail mode on desktop.</div>
            </div>
            <input
              type="checkbox"
              checked={settings.sidebarCollapsed}
              onChange={(e) => updateSettings({ sidebarCollapsed: e.target.checked })}
              className="w-4 h-4 accent-[#F97316] rounded"
            />
          </label>

          {/* Local data management */}
          <div className="pt-3 border-t border-border space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-text-secondary mb-2">
              Local Workspace Data
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-text-secondary tabular-nums">
                Recently used ({recentTools.length})
              </span>
              <button
                type="button"
                disabled={recentTools.length === 0}
                onClick={clearHistory}
                className="inline-flex items-center gap-1 text-xs font-medium text-error disabled:opacity-40 hover:underline"
              >
                <Trash2 className="w-3.5 h-3.5" /> Clear
              </button>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-text-secondary tabular-nums">
                Saved favorites ({favorites.length})
              </span>
              <button
                type="button"
                disabled={favorites.length === 0}
                onClick={clearAllFavorites}
                className="inline-flex items-center gap-1 text-xs font-medium text-error disabled:opacity-40 hover:underline"
              >
                <Trash2 className="w-3.5 h-3.5" /> Clear
              </button>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-text-secondary tabular-nums">
                Recent searches ({recentSearches.length})
              </span>
              <button
                type="button"
                disabled={recentSearches.length === 0}
                onClick={clearSearchHistory}
                className="inline-flex items-center gap-1 text-xs font-medium text-error disabled:opacity-40 hover:underline"
              >
                <Trash2 className="w-3.5 h-3.5" /> Clear
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
