import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { PASSWORD_HINT, newPasswordProblem } from '@chestlist/domain/password';
import * as api from '../api';
import {
  StitchDialog,
  StitchDialogContent,
  StitchDialogDescription,
  StitchDialogTitle,
} from './ui/Dialog';
import { StitchButton } from './ui';

interface SetPasswordDialogProps {
  /** `recovery` = opened from the "Forgot password" email, so the old password is not asked. */
  mode: 'recovery' | 'change' | null;
  onClose: () => void;
  showToast: (message: string) => void;
}

/** Set a new password (ADR-067), from the emailed link or from Settings. */
export const SetPasswordDialog: React.FC<SetPasswordDialogProps> = ({ mode, onClose, showToast }) => (
  <StitchDialog open={mode !== null} onOpenChange={(open) => !open && onClose()}>
    {mode && <PasswordForm mode={mode} onClose={onClose} showToast={showToast} />}
  </StitchDialog>
);

const PasswordForm: React.FC<Omit<SetPasswordDialogProps, 'mode'> & { mode: 'recovery' | 'change' }> = ({
  mode,
  onClose,
  showToast,
}) => {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const problem =
      mode === 'change' && !current
        ? 'Enter your current password.'
        : (newPasswordProblem(next) ?? (next !== repeat ? 'The two new passwords are different.' : null));
    setError(problem);
    if (problem) return;
    setSaving(true);
    try {
      await api.setNewPassword(next, mode === 'change' ? current : undefined);
      showToast('Your new password is saved.');
      onClose();
    } catch (err) {
      setError(api.getUserSafeErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const field = (
    id: string,
    label: string,
    value: string,
    onChange: (v: string) => void,
    autoComplete: 'current-password' | 'new-password',
    describedBy?: string
  ) => (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-bold">
        {label}
      </label>
      <input
        id={id}
        type={show ? 'text' : 'password'}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setError(null);
        }}
        autoComplete={autoComplete}
        aria-describedby={describedBy}
        className="chest-input min-h-[44px] w-full px-3.5 py-2.5 text-sm"
      />
    </div>
  );

  return (
    <StitchDialogContent className="max-h-[92dvh] overflow-y-auto">
      <StitchDialogTitle className="pr-10 text-lg font-extrabold">Set a new password</StitchDialogTitle>
      <StitchDialogDescription className="mt-1 text-xs font-medium text-[var(--c-muted)]">
        Your other devices will be logged out. Your Diary PIN stays the same.
      </StitchDialogDescription>
      <form onSubmit={submit} noValidate className="mt-4 space-y-3.5">
        {mode === 'change' &&
          field('current-password', 'Current password', current, setCurrent, 'current-password')}
        {field('new-password', 'New password', next, setNext, 'new-password', 'new-password-hint')}
        <p id="new-password-hint" className="-mt-2 text-xs text-[var(--c-muted)]">
          {PASSWORD_HINT}
        </p>
        {field('repeat-password', 'New password again', repeat, setRepeat, 'new-password')}
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[8px] text-xs font-bold text-[var(--c-primary-ink)]"
        >
          {show ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
          {show ? 'Hide passwords' : 'Show passwords'}
        </button>
        <p role="alert" className="min-h-[18px] text-xs font-semibold text-[var(--c-alert)]">
          {error}
        </p>
        <div className="flex gap-3">
          <StitchButton variant="outlined" className="flex-1" onClick={onClose}>
            Not now
          </StitchButton>
          <StitchButton type="submit" className="flex-1" disabled={saving}>
            {saving ? 'Saving…' : 'Save password'}
          </StitchButton>
        </div>
      </form>
    </StitchDialogContent>
  );
};
