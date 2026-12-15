/**
 * ADR-011: Restrict browser localStorage/demo auth strictly to local development testing.
 * Production builds ALWAYS require real Supabase authentication so private data never
 * gets stranded in browser localStorage.
 */
export function isDevDemoModeEnabled(): boolean {
  return Boolean(import.meta.env.DEV && import.meta.env.VITE_ENABLE_DEMO_MODE === 'true');
}
