import { useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { cn } from '../../lib/cn';

interface ConfirmDeleteButtonProps {
  /** What is being removed, used in the button names, e.g. "task: Buy milk". */
  itemLabel: string;
  onConfirm: () => void;
  className?: string;
  iconClassName?: string;
}

/**
 * A trash button that asks "Remove?" with "Yes, remove" and "Keep" before
 * anything is deleted, matching the Achievements shelf.
 */
export function ConfirmDeleteButton({
  itemLabel,
  onConfirm,
  className,
  iconClassName = 'w-3.5 h-3.5',
}: ConfirmDeleteButtonProps) {
  const [asking, setAsking] = useState(false);
  const keepRef = useRef<HTMLButtonElement>(null);
  const trashRef = useRef<HTMLButtonElement>(null);
  const wasAsking = useRef(false);

  useEffect(() => {
    if (asking) keepRef.current?.focus();
    else if (wasAsking.current) trashRef.current?.focus();
    wasAsking.current = asking;
  }, [asking]);

  if (asking) {
    return (
      <span
        role="group"
        aria-label={`Remove ${itemLabel}?`}
        className="inline-flex items-center gap-1.5"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            setAsking(false);
          }
        }}
      >
        <span className="text-[12px] font-bold text-[var(--c-tertiary)]">Remove?</span>
        <button
          type="button"
          onClick={() => {
            setAsking(false);
            onConfirm();
          }}
          className="sk-raised h-8 rounded-full px-3 text-[12px] font-bold text-[var(--c-alert)] hover:bg-[var(--c-alert-soft)] cursor-pointer"
        >
          Yes, remove
        </button>
        <button
          ref={keepRef}
          type="button"
          onClick={() => setAsking(false)}
          className="h-8 rounded-full px-3 text-[12px] font-bold text-[var(--c-tertiary)] hover:bg-[var(--c-soft)] cursor-pointer"
        >
          Keep
        </button>
      </span>
    );
  }

  return (
    <button
      ref={trashRef}
      type="button"
      onClick={() => setAsking(true)}
      aria-label={`Delete ${itemLabel}`}
      title="Delete"
      className={cn(
        'p-1.5 rounded-[8px] text-[var(--c-muted)] hover:text-[var(--c-alert)] hover:bg-[var(--c-alert-soft)] cursor-pointer',
        className
      )}
    >
      <Trash2 className={iconClassName} aria-hidden="true" />
    </button>
  );
}
