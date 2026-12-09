"use client";

import { useCallback, useRef, useState } from "react";

// Undo and redo for the editor (ADR 0037, E4), in memory: what is saved is a version of the plan.
// Changes with the same `merge` key in a row (typing in a field, dragging a handle) are one step.

type History<T> = { past: T[]; present: T; future: T[] };

const LIMIT = 200;
const MERGE_MS = 1500;

export type EditHistory<T> = {
  present: T;
  canUndo: boolean;
  canRedo: boolean;
  apply: (next: (present: T) => T, merge?: string) => void;
  undo: () => void;
  redo: () => void;
  reset: (value: T) => void;
};

export function useHistory<T>(initial: T): EditHistory<T> {
  const [history, setHistory] = useState<History<T>>({ past: [], present: initial, future: [] });
  const last = useRef<{ key: string; at: number } | null>(null);

  const apply = useCallback((next: (present: T) => T, merge?: string) => {
    const now = Date.now();
    const merging =
      merge !== undefined && last.current?.key === merge && now - last.current.at < MERGE_MS;
    last.current = merge === undefined ? null : { key: merge, at: now };
    setHistory((h) => {
      const value = next(h.present);
      if (Object.is(value, h.present)) return h;
      if (merging) return { ...h, present: value, future: [] };
      return { past: [...h.past, h.present].slice(-LIMIT), present: value, future: [] };
    });
  }, []);

  const undo = useCallback(() => {
    last.current = null;
    setHistory((h) => {
      const previous = h.past.at(-1);
      if (previous === undefined) return h;
      return { past: h.past.slice(0, -1), present: previous, future: [h.present, ...h.future] };
    });
  }, []);

  const redo = useCallback(() => {
    last.current = null;
    setHistory((h) => {
      const [next, ...rest] = h.future;
      if (next === undefined) return h;
      return { past: [...h.past, h.present], present: next, future: rest };
    });
  }, []);

  const reset = useCallback((value: T) => {
    last.current = null;
    setHistory({ past: [], present: value, future: [] });
  }, []);

  return {
    present: history.present,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    apply,
    undo,
    redo,
    reset,
  };
}
