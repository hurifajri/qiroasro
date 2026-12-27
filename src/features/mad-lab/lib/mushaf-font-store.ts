'use client';

import { useSyncExternalStore } from 'react';

import type { MushafFontId } from './mushaf-layout';

const STORAGE_KEY = 'qiroasro:mushaf-font';
const DEFAULT_FONT: MushafFontId = 'kfgqpc_hafs';
const listeners = new Set<() => void>();

function isValidMushafFont(raw: string | null): raw is MushafFontId {
  return raw === 'kfgqpc_hafs' || raw === 'amiri_quran';
}

function readStoredFont(): MushafFontId {
  if (typeof window === 'undefined') {
    return DEFAULT_FONT;
  }
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return isValidMushafFont(stored) ? stored : DEFAULT_FONT;
  } catch {
    return DEFAULT_FONT;
  }
}

function getServerFontSnapshot(): MushafFontId {
  return DEFAULT_FONT;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const handleStorage = (event: StorageEvent): void => {
    if (event.key === STORAGE_KEY) {
      listener();
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', handleStorage);
  }
  return () => {
    listeners.delete(listener);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', handleStorage);
    }
  };
}

export function setMushafFontPreference(font: MushafFontId): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, font);
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }
  for (const listener of listeners) {
    listener();
  }
}

export function useMushafFont(): readonly [
  MushafFontId,
  (next: MushafFontId) => void,
] {
  const font = useSyncExternalStore(
    subscribe,
    readStoredFont,
    getServerFontSnapshot,
  );
  return [font, setMushafFontPreference] as const;
}
