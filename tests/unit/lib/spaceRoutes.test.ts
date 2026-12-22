import { describe, expect, it } from 'vitest';
import { buildSpacePath, parseSpaceRoute } from '../../../apps/web/src/lib/spaceRoutes';

describe('parseSpaceRoute', () => {
  it('reads a space and sub-tab from the path', () => {
    expect(parseSpaceRoute('/finances/debt-wallet')).toEqual({
      space: 'finances',
      subTab: 'debt-wallet',
    });
    expect(parseSpaceRoute('/planner/calendar/')).toEqual({ space: 'planner', subTab: 'calendar' });
  });

  it('uses the first sub-tab when it is missing or unknown', () => {
    expect(parseSpaceRoute('/keepsakes')).toEqual({ space: 'keepsakes', subTab: 'diary' });
    expect(parseSpaceRoute('/energy-cycle/nope')).toEqual({
      space: 'energy-cycle',
      subTab: 'dashboard',
    });
  });

  it('falls back to Overview for the root and unknown paths', () => {
    expect(parseSpaceRoute('/')).toEqual({ space: 'overview' });
    expect(parseSpaceRoute('/overview')).toEqual({ space: 'overview' });
    expect(parseSpaceRoute('/wp-admin')).toEqual({ space: 'overview' });
  });
});

describe('buildSpacePath', () => {
  it('builds paths that parse back to the same route', () => {
    for (const path of ['/', '/planner/goals', '/finances/cravings', '/keepsakes/bookshelf']) {
      expect(buildSpacePath(parseSpaceRoute(path))).toBe(path);
    }
  });

  it('fills in the default sub-tab', () => {
    expect(buildSpacePath({ space: 'finances' })).toBe('/finances/budget');
  });
});

describe('spaces without sub-tabs (ADR-064)', () => {
  it('opens Library, Learning and Bucket list from their own paths', () => {
    expect(parseSpaceRoute('/library')).toEqual({ space: 'library' });
    expect(parseSpaceRoute('/bucket-list/anything')).toEqual({ space: 'bucket-list' });
    for (const path of ['/library', '/learning', '/bucket-list']) {
      expect(buildSpacePath(parseSpaceRoute(path))).toBe(path);
    }
  });
});
