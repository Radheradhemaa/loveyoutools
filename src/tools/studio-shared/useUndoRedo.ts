import { useCallback, useEffect, useState } from 'react';

interface HistoryState<T> {
  past: T[];
  present: T;
  future: T[];
}

export function useUndoRedo<T>(
  initialValue: T,
  options: { storageKey?: string; maxHistory?: number } = {}
) {
  const { storageKey, maxHistory = 35 } = options;

  const [history, setHistory] = useState<HistoryState<T>>(() => {
    if (storageKey && typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem(storageKey);
        if (raw) {
          const parsed = JSON.parse(raw) as T;
          return { past: [], present: parsed, future: [] };
        }
      } catch {
        // Ignore corrupted or unavailable storage
      }
    }
    return { past: [], present: initialValue, future: [] };
  });

  const [savedNotice, setSavedNotice] = useState(false);

  const set = useCallback(
    (updater: T | ((prev: T) => T), recordHistory = true) => {
      setHistory((curr) => {
        const next =
          typeof updater === 'function'
            ? (updater as (prev: T) => T)(curr.present)
            : updater;
        if (Object.is(next, curr.present)) return curr;
        if (!recordHistory) {
          return { ...curr, present: next };
        }
        const nextPast = [...curr.past, curr.present].slice(-maxHistory);
        return { past: nextPast, present: next, future: [] };
      });
    },
    [maxHistory]
  );

  const undo = useCallback(() => {
    setHistory((curr) => {
      if (curr.past.length === 0) return curr;
      const previous = curr.past[curr.past.length - 1];
      return {
        past: curr.past.slice(0, -1),
        present: previous,
        future: [curr.present, ...curr.future].slice(0, maxHistory),
      };
    });
  }, [maxHistory]);

  const redo = useCallback(() => {
    setHistory((curr) => {
      if (curr.future.length === 0) return curr;
      const next = curr.future[0];
      return {
        past: [...curr.past, curr.present].slice(-maxHistory),
        present: next,
        future: curr.future.slice(1),
      };
    });
  }, [maxHistory]);

  const reset = useCallback(
    (nextValue: T = initialValue) => {
      setHistory({ past: [], present: nextValue, future: [] });
      if (storageKey && typeof window !== 'undefined') {
        try {
          window.localStorage.removeItem(storageKey);
        } catch {
          // Ignore storage error
        }
      }
    },
    [initialValue, storageKey]
  );

  const saveLocal = useCallback(() => {
    if (!storageKey || typeof window === 'undefined') return false;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(history.present));
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2200);
      return true;
    } catch {
      return false;
    }
  }, [history.present, storageKey]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (isInput) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  return {
    state: history.present,
    set,
    undo,
    redo,
    reset,
    saveLocal,
    savedNotice,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
  };
}
