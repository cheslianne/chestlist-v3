import { useEffect, useRef } from 'react';
import { buildSpacePath, parseSpaceRoute, type SpaceRoute } from '../lib/spaceRoutes';

const TITLES: Record<SpaceRoute['space'], string> = {
  overview: 'Overview',
  planner: 'Planner',
  'energy-cycle': 'Energy & Cycle',
  finances: 'Finances',
  keepsakes: 'Keepsakes',
  library: 'Library',
  learning: 'Learning',
  'bucket-list': 'Bucket list',
};

/**
 * Keeps the address bar in step with the open space and sub-tab (ADR-044), so refresh keeps
 * your place, pages can be bookmarked, and the browser Back button moves between spaces.
 * Read the starting route with `parseSpaceRoute(window.location.pathname)` when creating state.
 */
export function useSpaceRoute(current: SpaceRoute, onNavigate: (route: SpaceRoute) => void) {
  const onNavigateRef = useRef(onNavigate);
  useEffect(() => {
    onNavigateRef.current = onNavigate;
  }, [onNavigate]);

  const path = buildSpacePath(current);

  // State changed in the app: record it as a new history entry.
  useEffect(() => {
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', `${path}${window.location.search}${window.location.hash}`);
    }
    document.title = `${TITLES[current.space]} · Chestlist`;
  }, [path, current.space]);

  // Back/Forward: follow the address bar.
  useEffect(() => {
    const onPopState = () => onNavigateRef.current(parseSpaceRoute(window.location.pathname));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
}
