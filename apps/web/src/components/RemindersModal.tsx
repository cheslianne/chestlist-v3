import React, { useEffect, useRef, useState } from 'react';
import { Bell, BellOff, Send, X } from 'lucide-react';

import { StitchButton } from './ui';
import { cn } from '../lib/cn';
import type { ReminderSettings } from '@chestlist/domain/reminders';
import {
  fetchReminders,
  isThisDeviceOn,
  pushSupport,
  saveReminderSettings,
  sendTestReminder,
  turnOffThisDevice,
  turnOnThisDevice,
  type RemindersInfo,
} from '../services/reminders';

interface RemindersModalProps {
  isOpen: boolean;
  onClose: () => void;
  showToast?: (message: string) => void;
}

const BILL_DAY_OPTIONS = [
  { days: 3, label: '3 days before' },
  { days: 1, label: '1 day before' },
  { days: 0, label: 'On the due date' },
];

/** Reminders (ADR-039): turn notifications on for this phone, and choose what and when. */
export const RemindersModal: React.FC<RemindersModalProps> = ({ isOpen, onClose, showToast }) => {
  if (!isOpen) return null;
  return <RemindersDialog onClose={onClose} showToast={showToast} />;
};

const RemindersDialog: React.FC<Omit<RemindersModalProps, 'isOpen'>> = ({ onClose, showToast }) => {
  const [info, setInfo] = useState<RemindersInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<ReminderSettings | null>(null);
  const [deviceOn, setDeviceOn] = useState(false);
  const [busy, setBusy] = useState<'device' | 'save' | 'test' | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const support = pushSupport();

  useEffect(() => {
    let ignore = false;
    closeRef.current?.focus();
    Promise.all([fetchReminders(), isThisDeviceOn().catch(() => false)])
      .then(([r, on]) => {
        if (ignore) return;
        setInfo(r);
        setDraft(r.settings);
        setDeviceOn(on);
      })
      .catch((err: unknown) => {
        if (!ignore) setLoadError(err instanceof Error ? err.message : 'Could not load reminders.');
      });
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => {
      ignore = true;
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const set = <K extends keyof ReminderSettings>(key: K, value: ReminderSettings[K]) =>
    setDraft((d) => (d ? { ...d, [key]: value } : d));

  const toggleDevice = async () => {
    if (!info) return;
    setBusy('device');
    setMessage(null);
    try {
      if (deviceOn) {
        await turnOffThisDevice();
        setDeviceOn(false);
        setMessage({ kind: 'ok', text: 'Reminders are off on this phone.' });
      } else {
        if (!info.publicKey) throw new Error('Reminders are not ready on the server yet.');
        await turnOnThisDevice(info.publicKey);
        setDeviceOn(true);
        setMessage({ kind: 'ok', text: 'Reminders are on for this phone. Try "Send a test".' });
      }
    } catch (err) {
      setMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not change reminders on this phone.',
      });
    } finally {
      setBusy(null);
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    setBusy('save');
    setMessage(null);
    try {
      const saved = await saveReminderSettings(draft);
      setDraft(saved);
      showToast?.('Reminder settings saved.');
      onClose();
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'Could not save.' });
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    setBusy('test');
    setMessage(null);
    try {
      const r = await sendTestReminder();
      setMessage(
        r.delivered > 0
          ? { kind: 'ok', text: 'Test sent. It should appear on your phone in a few seconds.' }
          : { kind: 'error', text: 'No phone received it. Turn reminders on for this phone first.' }
      );
    } catch (err) {
      setMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not send a test.',
      });
    } finally {
      setBusy(null);
    }
  };

  const toggleBillDay = (days: number) =>
    set(
      'billDaysBefore',
      draft?.billDaysBefore.includes(days)
        ? draft.billDaysBefore.filter((d) => d !== days)
        : [...(draft?.billDaysBefore ?? []), days]
    );

  const timeInput = (
    id: string,
    label: string,
    key: 'morningTime' | 'nightTime' | 'sundayTime',
    disabled: boolean
  ) => (
    <label
      htmlFor={id}
      className="flex items-center justify-between gap-3 text-sm font-semibold text-[var(--c-tertiary)]"
    >
      <span>{label}</span>
      <input
        id={id}
        type="time"
        value={draft?.[key] ?? ''}
        disabled={disabled}
        onChange={(e) => e.target.value && set(key, e.target.value)}
        className="chest-input px-2.5 py-2 text-base w-[9.5rem] shrink-0 disabled:opacity-50"
      />
    </label>
  );

  const toggle = (
    id: string,
    label: string,
    hint: string,
    key: 'checkins' | 'water' | 'bills' | 'sunday'
  ) => (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p id={`${id}-label`} className="text-sm font-extrabold text-[var(--c-tertiary)]">
          {label}
        </p>
        <p className="text-[12px] font-semibold text-[var(--c-muted)]">{hint}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={Boolean(draft?.[key])}
        aria-labelledby={`${id}-label`}
        onClick={() => set(key, !draft?.[key])}
        className={cn(
          'relative w-12 h-7 rounded-full shrink-0 cursor-pointer transition-colors motion-reduce:transition-none',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--c-primary)]',
          draft?.[key] ? 'bg-[var(--c-primary-btn)]' : 'bg-[var(--c-border-strong)]'
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'absolute left-0 top-1 w-5 h-5 rounded-full bg-white shadow-xs transition-transform motion-reduce:transition-none',
            draft?.[key] ? 'translate-x-6' : 'translate-x-1'
          )}
        />
      </button>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/45"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="reminders-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[92vh] bg-[var(--c-card-pure)] rounded-t-[24px] sm:rounded-[24px] border border-[var(--c-border-strong)] shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[var(--c-border)] flex items-start justify-between gap-3 bg-[var(--c-card)]">
          <div className="min-w-0">
            <h2
              id="reminders-title"
              className="text-lg font-extrabold text-[var(--c-tertiary)] flex items-center gap-2"
            >
              <Bell className="w-5 h-5 text-[var(--c-primary-ink)]" aria-hidden="true" />
              Reminders
            </h2>
            <p className="text-xs font-medium text-[var(--c-muted)] mt-0.5">
              Gentle nudges on your phone, even when Chestlist is closed. Times are Philippine time.
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close reminders"
            className="w-10 h-10 rounded-full grid place-items-center text-[var(--c-muted)] hover:bg-[var(--c-soft)] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {!draft ? (
          <div
            className="p-6 text-sm font-semibold text-[var(--c-muted)]"
            role={loadError ? 'alert' : 'status'}
          >
            {loadError ?? 'Loading reminders…'}
          </div>
        ) : (
          <form onSubmit={save} className="flex flex-col min-h-0">
            <div className="p-5 overflow-y-auto space-y-5">
              {/* This phone */}
              <section
                aria-labelledby="reminders-device"
                className="rounded-[16px] bg-[var(--c-soft)] p-4 space-y-3"
              >
                <h3
                  id="reminders-device"
                  className="text-sm font-extrabold text-[var(--c-tertiary)]"
                >
                  This phone
                </h3>
                {info?.demo ? (
                  <p className="text-xs font-semibold text-[var(--c-muted)]">
                    The demo account can&apos;t receive notifications. Sign in to your own account
                    to turn them on.
                  </p>
                ) : support === 'unsupported' ? (
                  <p className="text-xs font-semibold text-[var(--c-muted)]">
                    This browser can&apos;t receive notifications. Install Chestlist from Chrome on
                    your phone, then open Reminders there.
                  </p>
                ) : (
                  <>
                    <p className="text-xs font-semibold text-[var(--c-muted)]">
                      {deviceOn
                        ? 'Reminders are on for this phone.'
                        : support === 'denied'
                          ? 'Notifications are blocked for Chestlist. Allow them in your phone settings first.'
                          : 'Turn reminders on, then allow notifications when your phone asks.'}
                      {info &&
                        info.devices > 0 &&
                        ` ${info.devices === 1 ? '1 device has' : `${info.devices} devices have`} reminders on.`}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <StitchButton
                        type="button"
                        size="sm"
                        onClick={toggleDevice}
                        disabled={busy !== null}
                      >
                        {deviceOn ? (
                          <BellOff className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Bell className="w-4 h-4" aria-hidden="true" />
                        )}
                        <span>
                          {busy === 'device'
                            ? 'Please wait…'
                            : deviceOn
                              ? 'Turn off on this phone'
                              : 'Turn on for this phone'}
                        </span>
                      </StitchButton>
                      {deviceOn && (
                        <StitchButton
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={test}
                          disabled={busy !== null}
                        >
                          <Send className="w-4 h-4" aria-hidden="true" />
                          <span>{busy === 'test' ? 'Sending…' : 'Send a test'}</span>
                        </StitchButton>
                      )}
                    </div>
                  </>
                )}
              </section>

              {/* What and when */}
              <section aria-label="Check-in reminders" className="space-y-3">
                {toggle(
                  'rem-checkins',
                  'Check-ins',
                  'Only if that check-in is not done yet.',
                  'checkins'
                )}
                {timeInput('rem-morning', 'Morning check-in', 'morningTime', !draft.checkins)}
                {timeInput('rem-night', 'Night check-in', 'nightTime', !draft.checkins)}
              </section>

              <section
                aria-label="Water reminders"
                className="space-y-3 border-t border-[var(--c-border)] pt-4"
              >
                {toggle(
                  'rem-water',
                  'Water',
                  'Every 2 hours from 9 AM to 7 PM, skipped when you are on track.',
                  'water'
                )}
              </section>

              <section
                aria-label="Bill reminders"
                className="space-y-3 border-t border-[var(--c-border)] pt-4"
              >
                {toggle(
                  'rem-bills',
                  'Bills and debts',
                  'With the amount left to pay. Sent between 9 AM and 9 PM.',
                  'bills'
                )}
                <fieldset
                  disabled={!draft.bills}
                  className="flex flex-wrap gap-2 disabled:opacity-50"
                >
                  <legend className="sr-only">When to remind about bills</legend>
                  {BILL_DAY_OPTIONS.map((o) => {
                    const on = draft.billDaysBefore.includes(o.days);
                    return (
                      <button
                        key={o.days}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleBillDay(o.days)}
                        className={cn(
                          'min-h-10 px-3 rounded-full text-xs font-bold border cursor-pointer',
                          on
                            ? 'bg-[var(--c-primary-btn)] text-white border-transparent'
                            : 'bg-[var(--c-card-pure)] text-[var(--c-tertiary)] border-[var(--c-border-strong)]'
                        )}
                      >
                        {o.label}
                      </button>
                    );
                  })}
                </fieldset>
              </section>

              <section
                aria-label="Sunday summary"
                className="space-y-3 border-t border-[var(--c-border)] pt-4"
              >
                {toggle(
                  'rem-sunday',
                  'Sunday summary',
                  'Spent vs budget, check-in streak and steps, before Sunday Reset.',
                  'sunday'
                )}
                {timeInput('rem-sunday-time', 'Every Sunday at', 'sundayTime', !draft.sunday)}
              </section>

              <div aria-live="polite">
                {message && (
                  <p
                    role={message.kind === 'error' ? 'alert' : undefined}
                    className={cn(
                      'text-xs font-bold',
                      message.kind === 'error'
                        ? 'text-[var(--c-alert)]'
                        : 'text-[var(--c-secondary-ink)]'
                    )}
                  >
                    {message.text}
                  </p>
                )}
              </div>
            </div>

            <div className="px-5 py-3 border-t border-[var(--c-border)] flex justify-end gap-2 bg-[var(--c-card)]">
              <StitchButton type="button" variant="ghost" onClick={onClose}>
                Cancel
              </StitchButton>
              <StitchButton type="submit" disabled={busy !== null}>
                {busy === 'save' ? 'Saving…' : 'Save'}
              </StitchButton>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
