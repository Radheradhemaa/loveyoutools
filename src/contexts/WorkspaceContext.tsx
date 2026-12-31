import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  clearFavorites,
  getFavoriteIds,
  subscribeFavorites,
  toggleFavoriteId,
} from '../utils/favorites';
import {
  clearRecentTools,
  getRecentToolsWithMeta,
  subscribeRecentTools,
  type RecentToolWithMeta,
} from '../utils/recentTools';
import {
  addRecentSearch,
  clearRecentSearches,
  getRecentSearches,
  subscribeRecentSearches,
} from '../utils/recentSearches';
import { TOOL_MAP } from '../data/toolGroups';

export interface WorkspaceSettings {
  sidebarCollapsed: boolean;
  density: 'comfortable' | 'compact';
}

export interface ToastMessage {
  id: number;
  text: string;
  tone: 'default' | 'success' | 'info';
}

const SETTINGS_KEY = 'lyt-workspace-settings';
const DEFAULT_SETTINGS: WorkspaceSettings = {
  sidebarCollapsed: false,
  density: 'comfortable',
};

function loadSettings(): WorkspaceSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<WorkspaceSettings>;
    return {
      sidebarCollapsed: Boolean(parsed.sidebarCollapsed),
      density: parsed.density === 'compact' ? 'compact' : 'comfortable',
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

interface WorkspaceContextValue {
  favorites: string[];
  isFavorite: (toolId: string) => boolean;
  toggleFavorite: (toolId: string) => void;
  clearAllFavorites: () => void;

  recentTools: RecentToolWithMeta[];
  clearHistory: () => void;

  recentSearches: string[];
  saveSearch: (query: string) => void;
  clearSearchHistory: () => void;

  isDark: boolean;
  toggleTheme: () => void;
  setDarkMode: (next: boolean) => void;

  settings: WorkspaceSettings;
  updateSettings: (patch: Partial<WorkspaceSettings>) => void;

  isSearchOpen: boolean;
  searchInitialQuery: string;
  openSearch: (initialQuery?: string) => void;
  closeSearch: () => void;

  isSettingsOpen: boolean;
  openSettings: () => void;
  closeSettings: () => void;

  mobileSidebarOpen: boolean;
  setMobileSidebarOpen: (open: boolean) => void;

  toasts: ToastMessage[];
  showToast: (text: string, tone?: ToastMessage['tone']) => void;
  dismissToast: (id: number) => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [favorites, setFavorites] = useState<string[]>(() => getFavoriteIds());
  const [recentTools, setRecentTools] = useState<RecentToolWithMeta[]>(() =>
    getRecentToolsWithMeta()
  );
  const [recentSearches, setRecentSearches] = useState<string[]>(() => getRecentSearches());
  const [settings, setSettings] = useState<WorkspaceSettings>(() => loadSettings());
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof document !== 'undefined') {
      return document.documentElement.classList.contains('dark');
    }
    return false;
  });

  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchInitialQuery, setSearchInitialQuery] = useState('');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastIdRef = useRef(0);
  const toastTimersRef = useRef<Map<number, number>>(new Map());

  const dismissToast = useCallback((id: number) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (text: string, tone: ToastMessage['tone'] = 'default') => {
      toastIdRef.current += 1;
      const id = toastIdRef.current;
      setToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
      const timer = window.setTimeout(() => dismissToast(id), 2600);
      toastTimersRef.current.set(id, timer);
    },
    [dismissToast]
  );

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
    };
  }, []);

  useEffect(() => {
    try {
      const savedTheme = localStorage.getItem('lyt-dk');
      const shouldDark =
        savedTheme === 'true' ||
        (!savedTheme && window.matchMedia('(prefers-color-scheme: dark)').matches);
      setIsDark(shouldDark);
      document.documentElement.classList.toggle('dark', shouldDark);
    } catch {
      // Ignore storage access errors
    }
  }, []);

  useEffect(() => subscribeFavorites(() => setFavorites(getFavoriteIds())), []);
  useEffect(() => subscribeRecentTools(() => setRecentTools(getRecentToolsWithMeta())), []);
  useEffect(() => subscribeRecentSearches(() => setRecentSearches(getRecentSearches())), []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchInitialQuery('');
        setIsSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const setDarkMode = useCallback((next: boolean) => {
    setIsDark(next);
    document.documentElement.classList.toggle('dark', next);
    try {
      localStorage.setItem('lyt-dk', String(next));
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setDarkMode(!isDark);
  }, [isDark, setDarkMode]);

  const updateSettings = useCallback((patch: Partial<WorkspaceSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage access errors
      }
      return next;
    });
  }, []);

  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);

  const isFavorite = useCallback((toolId: string) => favoriteSet.has(toolId), [favoriteSet]);

  const toggleFavorite = useCallback(
    (toolId: string) => {
      const { next, added } = toggleFavoriteId(toolId);
      setFavorites(next);
      const name = TOOL_MAP.get(toolId)?.n || 'Tool';
      showToast(added ? `Saved ${name} to Favorites` : `Removed ${name} from Favorites`, 'success');
    },
    [showToast]
  );

  const clearAllFavorites = useCallback(() => {
    clearFavorites();
    setFavorites([]);
    showToast('Cleared saved favorites', 'info');
  }, [showToast]);

  const clearHistory = useCallback(() => {
    clearRecentTools();
    setRecentTools([]);
    showToast('Cleared recently used history', 'info');
  }, [showToast]);

  const saveSearch = useCallback((query: string) => {
    setRecentSearches(addRecentSearch(query));
  }, []);

  const clearSearchHistory = useCallback(() => {
    clearRecentSearches();
    setRecentSearches([]);
    showToast('Cleared recent searches', 'info');
  }, [showToast]);

  const openSearch = useCallback((initialQuery = '') => {
    setSearchInitialQuery(initialQuery);
    setIsSearchOpen(true);
  }, []);

  const closeSearch = useCallback(() => {
    setIsSearchOpen(false);
    setSearchInitialQuery('');
  }, []);

  const openSettings = useCallback(() => setIsSettingsOpen(true), []);
  const closeSettings = useCallback(() => setIsSettingsOpen(false), []);

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      favorites,
      isFavorite,
      toggleFavorite,
      clearAllFavorites,
      recentTools,
      clearHistory,
      recentSearches,
      saveSearch,
      clearSearchHistory,
      isDark,
      toggleTheme,
      setDarkMode,
      settings,
      updateSettings,
      isSearchOpen,
      searchInitialQuery,
      openSearch,
      closeSearch,
      isSettingsOpen,
      openSettings,
      closeSettings,
      mobileSidebarOpen,
      setMobileSidebarOpen,
      toasts,
      showToast,
      dismissToast,
    }),
    [
      favorites,
      isFavorite,
      toggleFavorite,
      clearAllFavorites,
      recentTools,
      clearHistory,
      recentSearches,
      saveSearch,
      clearSearchHistory,
      isDark,
      toggleTheme,
      setDarkMode,
      settings,
      updateSettings,
      isSearchOpen,
      searchInitialQuery,
      openSearch,
      closeSearch,
      isSettingsOpen,
      openSettings,
      closeSettings,
      mobileSidebarOpen,
      toasts,
      showToast,
      dismissToast,
    ]
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used within a WorkspaceProvider');
  }
  return ctx;
}
