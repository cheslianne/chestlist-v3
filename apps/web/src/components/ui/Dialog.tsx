import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '../../lib/cn';

export const StitchDialog = DialogPrimitive.Root;
export const StitchDialogTrigger = DialogPrimitive.Trigger;
export const StitchDialogClose = DialogPrimitive.Close;

export const StitchDialogContent = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    hideClose?: boolean;
  }
>(({ className, children, hideClose = false, ...props }, ref) => (
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] animate-in fade-in duration-150" />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        'fixed left-1/2 top-1/2 z-50 w-[min(92vw,480px)] -translate-x-1/2 -translate-y-1/2 rounded-[22px] border border-[var(--c-border-strong)] bg-[var(--c-card-pure)] p-6 text-[var(--c-tertiary)] shadow-2xl focus-visible:outline-none',
        className
      )}
      {...props}
    >
      {children}
      {!hideClose && (
        <DialogPrimitive.Close
          aria-label="Close dialog"
          className="absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--c-muted)] transition-colors hover:bg-[var(--c-soft)] hover:text-[var(--c-tertiary)] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--c-primary-btn)]"
        >
          <X className="h-4 w-4" strokeWidth={2.2} />
        </DialogPrimitive.Close>
      )}
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
));
StitchDialogContent.displayName = 'StitchDialogContent';

export const StitchDialogTitle = DialogPrimitive.Title;
export const StitchDialogDescription = DialogPrimitive.Description;
