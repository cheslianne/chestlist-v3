import { useCallback, useEffect, useState } from 'react';
import type { ActivityCategory } from '@chestlist/domain/categories';
import { fetchActivityCategories } from '../services/planner';

/** Shared category list (ADR-048), loaded once per mount; `reload` after adding or renaming. */
export function useActivityCategories() {
  const [categories, setCategories] = useState<ActivityCategory[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let ignore = false;
    fetchActivityCategories()
      .then((list) => {
        if (!ignore) setCategories(list);
      })
      .catch(() => {
        // Pickers still work with free text; the list loads again on the next visit.
      })
      .finally(() => {
        if (!ignore) setLoaded(true);
      });
    return () => {
      ignore = true;
    };
  }, [version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return {
    categories: categories.filter((c) => !c.isArchived),
    allCategories: categories,
    loaded,
    reload,
  };
}
