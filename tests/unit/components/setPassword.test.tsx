// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const setNewPassword = vi.hoisted(() => vi.fn());
vi.mock('@/api', () => ({ setNewPassword, getUserSafeErrorMessage: (e: Error) => e.message, isLocalAuthMode: false }));
import { SetPasswordDialog } from '@/components/SetPasswordDialog';
import { LandingView } from '@/views/LandingView';

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save password' }));
const open = (mode: 'recovery' | 'change') => {
  const onClose = vi.fn();
  render(<SetPasswordDialog mode={mode} onClose={onClose} showToast={vi.fn()} />);
  return onClose;
};

describe('Set a new password (ADR-067)', () => {
  afterEach(() => { cleanup(); setNewPassword.mockReset(); });

  it('saves from the emailed link without asking for the old password', async () => {
    const onClose = open('recovery');
    expect(screen.queryByLabelText('Current password')).toBeNull();
    type('New password', 'kape at pandesal 7');
    type('New password again', 'kape at pandesal 7');
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(setNewPassword).toHaveBeenCalledWith('kape at pandesal 7', undefined);
  });

  it('stops short, mismatched or missing passwords before sending anything', () => {
    open('change');
    save();
    expect(screen.getByRole('alert').textContent).toMatch(/current password/);
    type('Current password', 'old');
    type('New password', 'short1');
    save();
    expect(screen.getByRole('alert').textContent).toMatch(/12 characters/);
    type('New password', 'kape at pandesal 7');
    type('New password again', 'kape at pandesal 8');
    save();
    expect(screen.getByRole('alert').textContent).toMatch(/different/);
    expect(setNewPassword).not.toHaveBeenCalled();
  });

  it('stays open and says what went wrong', async () => {
    setNewPassword.mockRejectedValue(new Error('Your current password is not correct.'));
    const onClose = open('change');
    type('Current password', 'wrong');
    type('New password', 'kape at pandesal 7');
    type('New password again', 'kape at pandesal 7');
    save();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/not correct/));
    expect(onClose).not.toHaveBeenCalled();
  });
});

it('the landing page offers only Log in while new accounts are closed', () => {
  render(<LandingView currentTheme="blush-espresso" onThemeChange={vi.fn()} onGoToLogin={vi.fn()} />);
  expect(screen.queryByText('Sign up')).toBeNull();
  expect(screen.queryByText('Get started')).toBeNull();
  expect(screen.getAllByRole('button', { name: /Log in/ })).toHaveLength(2);
});
