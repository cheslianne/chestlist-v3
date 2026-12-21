import { Check } from 'lucide-react';
import { cn } from '../../lib/cn';

/**
 * The small "Saved…" message in the corner. The live region stays mounted so
 * screen readers read each new message aloud; only the pill inside comes and goes.
 */
export function SavedToast({ message, className }: { message: string | null; className?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className={cn('pointer-events-none fixed right-6 z-50', className)}
    >
      {message && (
        <div className="flex items-center gap-2 rounded-[14px] bg-[var(--c-tertiary)] p-3.5 px-4 text-xs text-[var(--c-on-tertiary)] shadow-xl animate-in fade-in slide-in-from-bottom-2 duration-200">
          <span
            aria-hidden="true"
            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--c-primary-btn)] text-white"
          >
            <Check className="h-3 w-3" strokeWidth={3} />
          </span>
          <span className="font-bold">{message}</span>
        </div>
      )}
    </div>
  );
}
