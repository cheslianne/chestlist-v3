import { useCallback, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

const SESSION_KEY = 'chestlist_discrete_mode';

function readSessionDiscreteMode(): boolean {
  try {
    return window.sessionStorage.getItem(SESSION_KEY) === 'true';
  } catch {
    return false;
  }
}

/**
 * Discrete Mode hook (ADR-023):
 * One-click public/school screen privacy toggle.
 * - Masks exact PHP amounts as `₱••••` on Overview & Finances summaries
 * - Replaces explicit cycle phase names on Overview with calm neutral copy ("Rest day · Gentle pace")
 */
export function useDiscreteMode(userId?: string | null, initialValue?: boolean) {
  const [override, setOverride] = useState<boolean | null>(null);
  const [sessionDefault] = useState<boolean>(() => readSessionDiscreteMode());

  const discreteMode =
    override !== null ? override : typeof initialValue === 'boolean' ? initialValue : sessionDefault;

  const setDiscreteMode = useCallback(
    (next: boolean) => {
      setOverride(next);
      try {
        window.sessionStorage.setItem(SESSION_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      if (isSupabaseConfigured && userId) {
        void supabase
          .from('profiles')
          .update({ discrete_mode: next })
          .eq('id', userId)
          .then(() => {
            // synced quietly
          });
      }
    },
    [userId]
  );

  const toggleDiscreteMode = useCallback(() => {
    setDiscreteMode(!discreteMode);
  }, [discreteMode, setDiscreteMode]);

  return { discreteMode, setDiscreteMode, toggleDiscreteMode };
}
