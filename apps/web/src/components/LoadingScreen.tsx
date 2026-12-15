import { useEffect, useState } from 'react';

/** Shown after this many ms, when loading is slower than usual (free server waking up). */
const SLOW_AFTER_MS = 4000;

interface LoadingScreenProps {
  /** Full page (before sign-in finishes) or inside the app shell. */
  variant?: 'page' | 'shell';
}

/**
 * Skeleton of the Overview layout, so the app looks ready to read while data loads.
 * After a few seconds it explains the wait instead of leaving a bare spinner.
 */
export function LoadingScreen({ variant = 'shell' }: LoadingScreenProps) {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);

  const block = 'rounded-[14px] bg-[var(--c-soft)] motion-safe:animate-pulse';

  const content = (
    <div role="status" aria-live="polite" className="w-full max-w-[960px] mx-auto space-y-4">
      <span className="sr-only">Loading Chestlist</span>
      <div className="space-y-2" aria-hidden="true">
        <div className={`${block} h-3 w-40`} />
        <div className={`${block} h-8 w-64`} />
      </div>
      <div className="grid gap-4 md:grid-cols-3" aria-hidden="true">
        <div className={`${block} h-28`} />
        <div className={`${block} h-28`} />
        <div className={`${block} h-28`} />
      </div>
      <div className="grid gap-4 md:grid-cols-[1.4fr_1fr]" aria-hidden="true">
        <div className={`${block} h-56`} />
        <div className={`${block} h-56`} />
      </div>
      {slow && (
        <p className="text-sm font-semibold text-[var(--c-muted)] text-center pt-2">
          Still loading. After a quiet spell the server can take up to a minute to wake up.
        </p>
      )}
    </div>
  );

  if (variant === 'page') {
    return (
      <div className="min-h-screen bg-[var(--c-canvas)] text-[var(--c-tertiary)] p-6 md:p-10">
        {content}
      </div>
    );
  }
  return <div className="py-2">{content}</div>;
}
