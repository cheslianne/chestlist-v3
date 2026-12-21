// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useDialogA11y, linkFieldLabels } from '@/hooks/useDialogA11y';
import { ConfirmDeleteButton } from '@/components/ui/ConfirmDeleteButton';
import { SavedToast } from '@/components/ui/SavedToast';

function Demo({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useDialogA11y(open, onClose);
  if (!open) return null;
  return (
    <div ref={ref}>
      <h3>Edit expense</h3>
      <div>
        <label>Title</label>
        <input type="text" defaultValue="Milk tea" />
      </div>
      <button type="button">Save changes</button>
    </div>
  );
}

describe('pop-ups behave as dialogs', () => {
  it('is named by its heading, reads field labels, focuses the first field and closes on Esc', () => {
    const onClose = vi.fn();
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    const { rerender } = render(<Demo open onClose={onClose} />);

    const dialog = screen.getByRole('dialog', { name: 'Edit expense' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(screen.getByRole('textbox', { name: 'Title' })).toBe(document.activeElement);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(<Demo open={false} onClose={onClose} />);
    expect(document.activeElement).toBe(opener);
  });

  it('leaves fields that already have a name alone', () => {
    const root = document.createElement('div');
    root.innerHTML = '<div><label>Amount</label><input aria-label="Amount in pesos" /></div>';
    linkFieldLabels(root);
    expect(root.querySelector('input')?.getAttribute('aria-labelledby')).toBeNull();
  });
});

describe('ConfirmDeleteButton', () => {
  it('asks before deleting, and Keep cancels', () => {
    const onConfirm = vi.fn();
    render(<ConfirmDeleteButton itemLabel="task: Buy milk" onConfirm={onConfirm} />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete task: Buy milk' }));
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Delete task: Buy milk' }));
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Yes, remove' }));
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe('SavedToast', () => {
  it('keeps a polite live region mounted so each message is read aloud', () => {
    const { rerender } = render(<SavedToast message={null} />);
    const region = screen.getByRole('status');
    expect(region.getAttribute('aria-live')).toBe('polite');
    rerender(<SavedToast message="Expense added." />);
    expect(screen.getByRole('status').textContent).toContain('Expense added.');
  });
});
