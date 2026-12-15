import { describe, expect, it } from 'vitest';
import { parseEnabledOAuthProviders } from '../../../apps/web/src/lib/authProviders';

describe('parseEnabledOAuthProviders', () => {
  it('shows no social buttons unless configured', () => {
    expect(parseEnabledOAuthProviders(undefined)).toEqual([]);
    expect(parseEnabledOAuthProviders('')).toEqual([]);
  });

  it('accepts known providers in any case and ignores unknown ones', () => {
    expect(parseEnabledOAuthProviders(' Google , apple, facebook ')).toEqual(['google', 'apple']);
  });
});
