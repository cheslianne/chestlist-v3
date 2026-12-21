import { useEffect, useRef } from 'react';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const CONTROL = 'input:not([type="hidden"]), select, textarea';

let labelSeq = 0;

/**
 * Connects each visible field label in a pop-up to its field, for labels
 * written without `htmlFor`. A label names the first field that follows it
 * inside the same parent block. Fields that already have a name are left alone.
 */
export function linkFieldLabels(root: HTMLElement): void {
  const labels = Array.from(root.querySelectorAll('label'));
  for (const label of labels) {
    if (label.htmlFor || label.querySelector(CONTROL)) continue;
    const scope = label.parentElement;
    if (!scope) continue;
    const field = Array.from(scope.querySelectorAll<HTMLElement>(CONTROL)).find(
      (el) => label.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING
    );
    if (!field) continue;
    if (field.hasAttribute('aria-label') || field.hasAttribute('aria-labelledby')) continue;
    if (field.id && root.querySelector(`label[for="${CSS.escape(field.id)}"]`)) continue;
    if (!label.id) {
      labelSeq += 1;
      label.id = `dialog-field-label-${labelSeq}`;
    }
    field.setAttribute('aria-labelledby', label.id);
  }
}

function focusableIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => !el.closest('[hidden]') && el.getAttribute('aria-hidden') !== 'true'
  );
}

/**
 * Makes a hand-built pop-up behave as a real dialog: it is announced as a
 * dialog named by its heading, focus moves into it and stays there, Esc closes
 * it, field labels are read out, and focus returns to the button that opened it.
 *
 * Call it before any early `return null`, and put the returned ref on the
 * pop-up panel (not the dimmed backdrop).
 */
export function useDialogA11y<T extends HTMLElement = HTMLDivElement>(
  open: boolean,
  onClose: () => void
) {
  const ref = useRef<T | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const panel = ref.current;
    if (!panel) return;

    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (!panel.hasAttribute('role')) panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    if (!panel.hasAttribute('aria-labelledby') && !panel.hasAttribute('aria-label')) {
      const heading = panel.querySelector<HTMLElement>('h1, h2, h3');
      if (heading) {
        if (!heading.id) {
          labelSeq += 1;
          heading.id = `dialog-title-${labelSeq}`;
        }
        panel.setAttribute('aria-labelledby', heading.id);
      }
    }
    if (!panel.hasAttribute('tabindex')) panel.setAttribute('tabindex', '-1');

    linkFieldLabels(panel);
    const observer = new MutationObserver(() => linkFieldLabels(panel));
    observer.observe(panel, { childList: true, subtree: true });

    if (!panel.contains(document.activeElement)) {
      const first = focusableIn(panel).find(
        (el) => el.getAttribute('aria-label') !== 'Close modal'
      );
      (first ?? panel).focus({ preventScroll: true });
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        // A confirm step opened inside this pop-up handles its own Esc.
        if (panel.querySelector('[role="dialog"], [role="alertdialog"]')) return;
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusableIn(panel);
      if (items.length === 0) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !panel.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !panel.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      observer.disconnect();
      document.removeEventListener('keydown', onKeyDown);
      if (opener && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  return ref;
}
