import { useCallback, useEffect, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { ColorMode, TreeIconPack } from '@chestlist/domain/types';

const COLOR_MODE_KEY = 'chestlist_color_mode';
const TREE_PACK_KEY = 'chestlist_tree_icon_pack';

function readStoredColorMode(): ColorMode {
  try {
    const raw = window.localStorage.getItem(COLOR_MODE_KEY);
    if (raw === 'dark' || raw === 'light') return raw;
  } catch {
    // ignore storage restrictions
  }
  return 'light';
}

function readStoredTreePack(): TreeIconPack {
  try {
    const raw = window.localStorage.getItem(TREE_PACK_KEY);
    if (raw === 'botanical' || raw === 'sakura' || raw === 'pine') return raw;
  } catch {
    // ignore storage restrictions
  }
  return 'botanical';
}

function applyDocumentColorMode(mode: ColorMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-mode', mode);
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute('content', mode);
  }
}

/**
 * Warm Dark Mode & Swappable Tree Style hook (Phase D — ADR-025).
 * - Defaults to Warm Light Mode (Sand & Terracotta light-first)
 * - Syncs `data-mode`, `<meta name="color-scheme">`, cross-tab `storage` events, and Supabase `profiles`
 */
export function useColorMode(
  userId?: string | null,
  initialColorMode?: ColorMode,
  initialTreePack?: TreeIconPack
) {
  const [modeOverride, setModeOverride] = useState<ColorMode | null>(null);
  const [storedMode, setStoredMode] = useState<ColorMode>(() => readStoredColorMode());

  const [packOverride, setPackOverride] = useState<TreeIconPack | null>(null);
  const [storedPack, setStoredPack] = useState<TreeIconPack>(() => readStoredTreePack());

  const colorMode: ColorMode =
    modeOverride ?? initialColorMode ?? storedMode;
  const treeIconPack: TreeIconPack =
    packOverride ?? initialTreePack ?? storedPack;

  // Keep DOM attribute & meta tag aligned whenever colorMode updates
  useEffect(() => {
    applyDocumentColorMode(colorMode);
  }, [colorMode]);

  // Cross-tab sync via storage event (Modern Web Guidance dark-mode-toggle)
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === COLOR_MODE_KEY && (e.newValue === 'light' || e.newValue === 'dark')) {
        setStoredMode(e.newValue);
        setModeOverride(e.newValue);
      }
      if (
        e.key === TREE_PACK_KEY &&
        (e.newValue === 'botanical' || e.newValue === 'sakura' || e.newValue === 'pine')
      ) {
        setStoredPack(e.newValue);
        setPackOverride(e.newValue);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const setColorMode = useCallback(
    (next: ColorMode) => {
      setModeOverride(next);
      setStoredMode(next);
      applyDocumentColorMode(next);
      try {
        window.localStorage.setItem(COLOR_MODE_KEY, next);
      } catch {
        // ignore storage errors
      }
      if (isSupabaseConfigured && userId) {
        void supabase
          .from('profiles')
          .update({ color_mode: next })
          .eq('id', userId)
          .then(() => {
            // synced quietly
          });
      }
    },
    [userId]
  );

  const toggleColorMode = useCallback(() => {
    setColorMode(colorMode === 'dark' ? 'light' : 'dark');
  }, [colorMode, setColorMode]);

  const setTreeIconPack = useCallback(
    (next: TreeIconPack) => {
      setPackOverride(next);
      setStoredPack(next);
      try {
        window.localStorage.setItem(TREE_PACK_KEY, next);
      } catch {
        // ignore storage errors
      }
      if (isSupabaseConfigured && userId) {
        void supabase
          .from('profiles')
          .update({ icon_pack_tree: next })
          .eq('id', userId)
          .then(() => {
            // synced quietly
          });
      }
    },
    [userId]
  );

  return {
    colorMode,
    setColorMode,
    toggleColorMode,
    treeIconPack,
    setTreeIconPack,
  };
}
