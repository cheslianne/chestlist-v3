import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Lock, Unlock, AlertCircle, ArrowLeft, ShieldAlert, RefreshCw, Keyboard } from 'lucide-react';
import { NotesPinState } from '@chestlist/domain/types';
import * as api from '../api';
import { ForgotPinModal } from './ForgotPinModal';

interface NotesPinGateProps {
  onUnlock: () => void;
  onBackToDashboard: () => void;
}

function extractDigitFromKeyboardEvent(e: KeyboardEvent): string | null {
  if (/^[0-9]$/.test(e.key)) {
    return e.key;
  }
  const codeMatch = /^(?:Digit|Numpad)([0-9])$/.exec(e.code);
  if (codeMatch) {
    return codeMatch[1];
  }
  return null;
}

export const NotesPinGate: React.FC<NotesPinGateProps> = ({
  onUnlock,
  onBackToDashboard,
}) => {
  const [pinState, setPinState] = useState<NotesPinState | null>(null);
  const [digits, setDigits] = useState<string[]>([]);
  const [isShaking, setIsShaking] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retryAction, setRetryAction] = useState<(() => void) | null>(null);
  const [isUnlockedSuccess, setIsUnlockedSuccess] = useState(false);

  // Setup / First-time state
  const [setupStep, setSetupStep] = useState<'create' | 'confirm'>('create');
  const [firstPin, setFirstPin] = useState('');

  // Lockout countdown
  const [remainingLockoutSec, setRemainingLockoutSec] = useState<number>(0);

  // Forgot PIN modal
  const [isForgotModalOpen, setIsForgotModalOpen] = useState(false);

  // Refs to keep keyboard listener stable and prevent dropped rapid keystrokes
  const pinInputRef = useRef<HTMLInputElement | null>(null);
  const digitsRef = useRef<string[]>(digits);
  const isLockedRef = useRef<boolean>(false);
  const isUnlockedSuccessRef = useRef<boolean>(false);
  const isForgotModalOpenRef = useRef<boolean>(false);
  const isVerifyingRef = useRef<boolean>(false);
  const handlePinCompleteRef = useRef<(enteredDigits: string[]) => Promise<void>>(async () => {});

  const isLocked = remainingLockoutSec > 0;
  const isFirstTime = Boolean(pinState && !pinState.isConfigured);
  const refreshPinStateRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    digitsRef.current = digits;
    isLockedRef.current = isLocked;
    isUnlockedSuccessRef.current = isUnlockedSuccess;
    isForgotModalOpenRef.current = isForgotModalOpen;
  }, [digits, isLocked, isUnlockedSuccess, isForgotModalOpen]);

  const focusPinInput = useCallback(() => {
    if (isForgotModalOpenRef.current || isLockedRef.current || isUnlockedSuccessRef.current) return;
    pinInputRef.current?.focus({ preventScroll: true });
  }, []);

  // Load initial pin state
  const refreshPinState = useCallback(async () => {
    try {
      const state = await api.getNotesPinState();
      setPinState(state);
      setRetryAction(null);
      setErrorMessage((prev) => (prev === api.GENERIC_USER_ERROR ? null : prev));

      const now = Date.now();
      if (state.lockedUntil && now < state.lockedUntil) {
        setRemainingLockoutSec(Math.ceil((state.lockedUntil - now) / 1000));
      } else {
        setRemainingLockoutSec(0);
      }
    } catch (err) {
      console.error('NotesPinGate.refreshPinState failed:', err);
      setErrorMessage(api.getUserSafeErrorMessage(err));
      setRetryAction(() => () => {
        void refreshPinStateRef.current();
      });
    }
  }, []);

  useEffect(() => {
    refreshPinStateRef.current = refreshPinState;
  }, [refreshPinState]);

  useEffect(() => {
    let active = true;
    void api
      .getNotesPinState()
      .then((state) => {
        if (!active) return;
        setPinState(state);
        setRetryAction(null);
        setErrorMessage((prev) => (prev === api.GENERIC_USER_ERROR ? null : prev));
        const now = Date.now();
        if (state.lockedUntil && now < state.lockedUntil) {
          setRemainingLockoutSec(Math.ceil((state.lockedUntil - now) / 1000));
        } else {
          setRemainingLockoutSec(0);
        }
      })
      .catch((err) => {
        if (!active) return;
        console.error('NotesPinGate.initialLoad failed:', err);
        setErrorMessage(api.getUserSafeErrorMessage(err));
        setRetryAction(() => () => {
          void refreshPinStateRef.current();
        });
      });
    return () => {
      active = false;
    };
  }, []);

  // Auto-focus hidden numeric input on mount & when returning from modal so physical keyboard works immediately
  useEffect(() => {
    if (!isForgotModalOpen && !isLocked && !isUnlockedSuccess) {
      focusPinInput();
    }
  }, [isForgotModalOpen, isLocked, isUnlockedSuccess, focusPinInput]);

  // Lockout live countdown timer
  useEffect(() => {
    if (remainingLockoutSec <= 0) return;

    const timer = setInterval(() => {
      setRemainingLockoutSec((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          void refreshPinState();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [remainingLockoutSec, refreshPinState]);

  // Process completed 4 digits
  const handlePinComplete = useCallback(
    async (enteredDigits: string[]) => {
      if (isVerifyingRef.current) return;
      isVerifyingRef.current = true;
      const pinStr = enteredDigits.join('');

      try {
        if (isFirstTime) {
          if (setupStep === 'create') {
            setFirstPin(pinStr);
            digitsRef.current = [];
            setDigits([]);
            setSetupStep('confirm');
            setErrorMessage(null);
          } else if (pinStr === firstPin) {
            try {
              await api.setNotesPin(pinStr);
              setRetryAction(null);
              setIsUnlockedSuccess(true);
              setTimeout(() => {
                onUnlock();
              }, 350);
            } catch (err) {
              console.error('NotesPinGate.setNotesPin failed:', err);
              setErrorMessage(api.getUserSafeErrorMessage(err));
              digitsRef.current = [];
              setDigits([]);
              setRetryAction(() => () => {
                void handlePinCompleteRef.current(enteredDigits);
              });
            }
          } else {
            setIsShaking(true);
            setRetryAction(null);
            setErrorMessage("The PINs don't match. Try again.");
            setTimeout(() => {
              setIsShaking(false);
              digitsRef.current = [];
              setDigits([]);
              setSetupStep('create');
              setFirstPin('');
              focusPinInput();
            }, 600);
          }
          return;
        }

        // Normal verification
        try {
          const result = await api.verifyNotesPin(pinStr);
          setRetryAction(null);
          if (result.success) {
            setIsUnlockedSuccess(true);
            setTimeout(() => {
              onUnlock();
            }, 350);
          } else {
            setIsShaking(true);
            if (result.isLocked) {
              setRemainingLockoutSec(result.remainingLockoutSeconds);
              setErrorMessage(
                `Too many failed attempts. Locked for ${result.remainingLockoutSeconds}s.`
              );
            } else {
              setErrorMessage('Incorrect PIN. Try again.');
            }

            setTimeout(() => {
              setIsShaking(false);
              digitsRef.current = [];
              setDigits([]);
              focusPinInput();
            }, 500);
          }
        } catch (err) {
          console.error('NotesPinGate.verifyNotesPin failed:', err);
          setErrorMessage(api.getUserSafeErrorMessage(err));
          digitsRef.current = [];
          setDigits([]);
          setRetryAction(() => () => {
            void handlePinCompleteRef.current(enteredDigits);
          });
        }
      } finally {
        isVerifyingRef.current = false;
      }
    },
    [isFirstTime, setupStep, firstPin, onUnlock, focusPinInput]
  );

  useEffect(() => {
    handlePinCompleteRef.current = handlePinComplete;
  }, [handlePinComplete]);

  // Ref-safe digit push (handles rapid physical typing without dropping digits)
  const pushDigit = useCallback((digit: string) => {
    if (isLockedRef.current || isUnlockedSuccessRef.current || isVerifyingRef.current) return;
    if (digitsRef.current.length >= 4) return;

    const nextDigits = [...digitsRef.current, digit];
    digitsRef.current = nextDigits;
    setDigits(nextDigits);
    setErrorMessage((prev) => (prev && !isLockedRef.current ? null : prev));
    setRetryAction(null);

    if (nextDigits.length === 4) {
      void handlePinCompleteRef.current(nextDigits);
    }
  }, []);

  const popDigit = useCallback(() => {
    if (isLockedRef.current || isUnlockedSuccessRef.current || isVerifyingRef.current) return;
    if (digitsRef.current.length === 0) return;

    const nextDigits = digitsRef.current.slice(0, -1);
    digitsRef.current = nextDigits;
    setDigits(nextDigits);
    setErrorMessage((prev) => (prev && !isLockedRef.current ? null : prev));
    setRetryAction(null);
  }, []);

  const clearDigits = useCallback(() => {
    if (isLockedRef.current || isUnlockedSuccessRef.current || isVerifyingRef.current) return;
    digitsRef.current = [];
    setDigits([]);
    setErrorMessage((prev) => (prev && !isLockedRef.current ? null : prev));
    setRetryAction(null);
  }, []);

  // Single stable global keyboard listener (never re-bound between keystrokes)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isForgotModalOpenRef.current) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      // Do not hijack typing inside any unrelated form control
      const target = e.target as HTMLElement | null;
      if (
        target &&
        target !== pinInputRef.current &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const digit = extractDigitFromKeyboardEvent(e);
      if (digit !== null) {
        e.preventDefault();
        pushDigit(digit);
        return;
      }

      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        popDigit();
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        clearDigits();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pushDigit, popDigit, clearDigits]);

  // Fallback handler for mobile virtual keyboards, IME input, and paste on the hidden numeric input
  const handleHiddenInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawDigits = e.target.value.replace(/\D/g, '');
    if (!rawDigits) return;
    for (const ch of rawDigits.slice(0, 4)) {
      pushDigit(ch);
    }
  };

  const handleHiddenInputPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '');
    if (!pasted) return;
    e.preventDefault();
    for (const ch of pasted.slice(0, 4)) {
      pushDigit(ch);
    }
  };

  // Title & subtitle copy
  const headerTitle = 'Private space';
  let headerSubtitle = 'Enter your PIN to open your diary.';

  if (isFirstTime) {
    if (setupStep === 'create') {
      headerSubtitle = 'Create your Notes PIN';
    } else {
      headerSubtitle = 'Confirm your PIN';
    }
  }

  return (
    <div className="flex flex-col items-center justify-center min-h-[620px] py-10 px-4 animate-in fade-in duration-300">
      <div className="max-w-sm w-full mx-auto flex flex-col items-center text-center">
        {/* Soft Circle with Lock / Unlock Icon */}
        <div
          className={`w-16 h-16 rounded-full flex items-center justify-center transition-all duration-300 shadow-xs mb-4 ${
            isUnlockedSuccess
              ? 'bg-emerald-100 text-emerald-600 scale-110'
              : isLocked
                ? 'bg-amber-100 text-amber-700'
                : isShaking
                  ? 'bg-rose-100 text-[var(--c-alert)]'
                  : 'bg-[var(--color-container)] text-[var(--c-primary-ink)]'
          }`}
        >
          {isUnlockedSuccess ? (
            <Unlock className="w-7 h-7 animate-in zoom-in-75 duration-200" />
          ) : isLocked ? (
            <ShieldAlert className="w-7 h-7" />
          ) : (
            <Lock className="w-7 h-7" />
          )}
        </div>

        {/* Headings */}
        <span className="text-xs font-bold tracking-wider uppercase text-[var(--c-primary-ink)] mb-1">
          {headerTitle}
        </span>
        <h2 className="text-xl sm:text-2xl font-extrabold text-[var(--color-text)] tracking-tight">
          {headerSubtitle}
        </h2>
        <p id="diary-pin-hint" className="text-xs text-[var(--color-muted)] mt-1 max-w-[280px]">
          {isLocked
            ? 'Keypad disabled until countdown finishes.'
            : isFirstTime
              ? 'Type a 4-digit PIN on your keyboard or tap the keypad below.'
              : 'Type your 4-digit PIN on your keyboard or tap the keypad below.'}
        </p>

        {/* Visually-hidden single numeric input for seamless keyboard focus, paste, & mobile numeric keypad */}
        <input
          ref={pinInputRef}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={4}
          autoComplete="off"
          value=""
          disabled={isLocked || isUnlockedSuccess}
          onChange={handleHiddenInputChange}
          onPaste={handleHiddenInputPaste}
          aria-label="Enter 4-digit Diary PIN"
          aria-describedby="diary-pin-hint"
          className="sr-only"
        />

        {/* 4 PIN Fill Circles (clickable to focus numeric keyboard) */}
        <div
          onClick={focusPinInput}
          className={`flex items-center justify-center gap-4 my-6 cursor-text ${
            isShaking ? 'animate-pin-shake' : ''
          }`}
        >
          {[0, 1, 2, 3].map((index) => {
            const isFilled = index < digits.length;
            const isNextSlot = !isLocked && !isUnlockedSuccess && index === digits.length;
            return (
              <div
                key={index}
                className={`w-4 h-4 rounded-full border-2 transition-all duration-200 ${
                  isShaking
                    ? 'border-[#A84255] bg-[#A84255]'
                    : isUnlockedSuccess
                      ? 'border-emerald-500 bg-emerald-500 scale-110'
                      : isFilled
                        ? 'border-[var(--color-primary)] bg-[var(--color-primary)] scale-110 shadow-xs'
                        : isNextSlot
                          ? 'border-[var(--color-primary)]/70 bg-white ring-4 ring-[var(--color-primary)]/15'
                          : 'border-[var(--color-border)] bg-white'
                }`}
              />
            );
          })}
        </div>

        {/* Subtle keyboard-ready pill */}
        {!isLocked && !isUnlockedSuccess && (
          <div className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--color-muted)] mb-5">
            <Keyboard className="w-3.5 h-3.5 text-[var(--c-primary-ink)]" />
            <span>Keyboard ready · 0–9, Backspace, or click below</span>
          </div>
        )}

        {/* Error / Lockout Message banner (never rely on color alone) */}
        {errorMessage && (
          <div
            className={`w-full mb-4 p-3 rounded-[12px] text-xs flex items-center justify-between gap-2 font-medium ${
              isLocked
                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                : 'bg-rose-50 text-[var(--c-alert)] border border-rose-200'
            }`}
            role="alert"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>
                {isLocked
                  ? `Locked out: wait ${remainingLockoutSec}s before retrying.`
                  : errorMessage}
              </span>
            </div>
            {!isLocked && retryAction && (
              <button
                type="button"
                onClick={retryAction}
                className="px-2.5 py-1 rounded-[8px] bg-white border border-rose-200 text-[var(--c-alert)] font-semibold hover:bg-rose-100/60 transition-colors cursor-pointer shrink-0 inline-flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Retry</span>
              </button>
            )}
          </div>
        )}

        {/* Numeric Keypad (3x4) with large touch targets >= 44px */}
        <div className="grid grid-cols-3 gap-3 sm:gap-4 w-full max-w-[280px]">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((num) => (
            <button
              key={num}
              type="button"
              disabled={isLocked || isUnlockedSuccess}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pushDigit(num.toString())}
              className="h-14 sm:h-16 rounded-[16px] bg-white border border-[var(--color-border)] text-[var(--color-text)] font-semibold text-xl sm:text-2xl hover:bg-[var(--color-container)]/40 active:scale-95 transition-all shadow-xs disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center"
            >
              {num}
            </button>
          ))}

          {/* Row 4: Empty space, 0, Delete */}
          <div className="flex items-center justify-center" />

          <button
            type="button"
            disabled={isLocked || isUnlockedSuccess}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pushDigit('0')}
            className="h-14 sm:h-16 rounded-[16px] bg-white border border-[var(--color-border)] text-[var(--color-text)] font-semibold text-xl sm:text-2xl hover:bg-[var(--color-container)]/40 active:scale-95 transition-all shadow-xs disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center"
          >
            0
          </button>

          <button
            type="button"
            disabled={isLocked || digits.length === 0}
            onMouseDown={(e) => e.preventDefault()}
            onClick={popDigit}
            aria-label="Delete digit"
            className="h-14 sm:h-16 rounded-[16px] bg-white border border-[var(--color-border)] text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-container)]/30 active:scale-95 transition-all shadow-xs disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center text-xs font-semibold"
          >
            Delete
          </button>
        </div>

        {/* Bottom Actions: Back to dashboard & Forgot PIN */}
        <div className="mt-8 flex flex-col items-center gap-3 w-full">
          {!isFirstTime && (
            <button
              type="button"
              onClick={() => setIsForgotModalOpen(true)}
              className="text-xs text-[var(--color-muted)] hover:text-[var(--c-primary-ink)] font-medium transition-colors cursor-pointer underline underline-offset-4"
            >
              Forgot PIN?
            </button>
          )}

          <button
            type="button"
            onClick={onBackToDashboard}
            className="flex items-center gap-1.5 text-xs text-[var(--color-muted)] hover:text-[var(--color-text)] font-medium py-2 px-3 rounded-full hover:bg-[var(--color-container)]/40 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to dashboard</span>
          </button>
        </div>
      </div>

      {/* Forgot PIN Modal */}
      <ForgotPinModal
        isOpen={isForgotModalOpen}
        onClose={() => setIsForgotModalOpen(false)}
        onSuccess={() => {
          void refreshPinState();
          setErrorMessage(null);
          digitsRef.current = [];
          setDigits([]);
        }}
      />
    </div>
  );
};

