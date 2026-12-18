import React, { useState, useEffect, useCallback, useRef } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Lock, Unlock, AlertCircle, ArrowLeft, ShieldAlert, RefreshCw, Delete } from 'lucide-react';
import { springPop, springSoft, stagger } from '../lib/motion';
import { cn } from '../lib/cn';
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
    [isFirstTime, setupStep, firstPin, onUnlock]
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

  // Paste a PIN anywhere on the page (no hidden input, so phones never open their own keyboard)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (isForgotModalOpenRef.current) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const pasted = (e.clipboardData?.getData('text') ?? '').replace(/\D/g, '');
      if (!pasted) return;
      e.preventDefault();
      for (const ch of pasted.slice(0, 4)) pushDigit(ch);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [pushDigit]);

  const reduce = useReducedMotion();
  const [hasFinePointer] = useState(
    () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches === true
  );

  // Title & subtitle copy
  let headerSubtitle = 'Enter your PIN to open your diary.';

  if (isFirstTime) {
    if (setupStep === 'create') {
      headerSubtitle = 'Create your Notes PIN';
    } else {
      headerSubtitle = 'Confirm your PIN';
    }
  }

  const tone = isUnlockedSuccess ? 'success' : isLocked ? 'locked' : isShaking ? 'wrong' : 'idle';
  const keyDisabled = isLocked || isUnlockedSuccess;
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'] as const;

  return (
    <div className="flex flex-col items-center justify-center sm:min-h-[620px] py-4 sm:py-10 px-4">
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={springSoft}
        className="max-w-sm w-full mx-auto flex flex-col items-center text-center"
      >
        {/* Lock: wiggles on a wrong PIN, pops open on success */}
        <motion.div
          animate={
            tone === 'wrong'
              ? { rotate: [0, -14, 12, -8, 6, 0] }
              : tone === 'success'
                ? { scale: [1, 1.18, 1.08], rotate: 0 }
                : { scale: 1, rotate: 0 }
          }
          transition={tone === 'wrong' ? { duration: 0.5 } : springPop}
          className={cn(
            'w-16 h-16 rounded-full flex items-center justify-center mb-4 sk-raised',
            tone === 'success' && 'text-[var(--c-secondary-ink)]',
            tone === 'locked' && 'text-[var(--c-muted)]',
            tone === 'wrong' && 'text-[var(--c-alert)]',
            tone === 'idle' && 'text-[var(--c-primary-ink)]'
          )}
          style={{
            backgroundColor:
              tone === 'success'
                ? 'var(--c-secondary-soft)'
                : tone === 'wrong'
                  ? 'var(--c-alert-soft)'
                  : 'var(--c-card-pure)',
          }}
          aria-hidden="true"
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={tone === 'success' ? 'open' : tone === 'locked' ? 'shield' : 'lock'}
              initial={{ scale: 0.4, opacity: 0, y: 4 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.4, opacity: 0, y: -4 }}
              transition={springPop}
            >
              {tone === 'success' ? (
                <Unlock className="w-7 h-7" />
              ) : tone === 'locked' ? (
                <ShieldAlert className="w-7 h-7" />
              ) : (
                <Lock className="w-7 h-7" />
              )}
            </motion.span>
          </AnimatePresence>
        </motion.div>

        <h2 className="text-xl sm:text-2xl font-extrabold text-[var(--c-tertiary)] tracking-tight">
          {headerSubtitle}
        </h2>
        <p id="diary-pin-hint" className="text-[13px] font-semibold text-[var(--c-muted)] mt-1 max-w-[280px]">
          {isLocked
            ? 'The keypad opens again when the countdown ends.'
            : hasFinePointer
              ? 'Tap the keypad or type it on your keyboard.'
              : 'Tap your 4 digits below.'}
        </p>

        {/* 4 PIN dots: each one pops in, the row shakes on a wrong PIN */}
        <motion.div
          role="status"
          aria-live="polite"
          aria-label={`${digits.length} of 4 digits entered`}
          animate={tone === 'wrong' && !reduce ? { x: [0, -10, 10, -7, 7, -3, 0] } : { x: 0 }}
          transition={{ duration: 0.45 }}
          className="flex items-center justify-center gap-4 my-5 sm:my-6"
        >
          {[0, 1, 2, 3].map((index) => {
            const isFilled = index < digits.length;
            const isNext = !keyDisabled && index === digits.length;
            return (
              <span
                key={index}
                className={cn(
                  'relative w-4 h-4 rounded-full sk-well transition-shadow',
                  isNext && 'ring-2 ring-offset-2 ring-offset-[var(--c-canvas)] ring-[var(--c-primary-btn)]/60'
                )}
              >
                <AnimatePresence>
                  {(isFilled || tone === 'success') && (
                    <motion.span
                      initial={{ scale: 0 }}
                      animate={{ scale: tone === 'success' ? [1, 1.35, 1] : 1 }}
                      exit={{ scale: 0 }}
                      transition={tone === 'success' ? { duration: 0.35, delay: index * 0.05 } : springPop}
                      className="absolute inset-0 rounded-full"
                      style={{
                        backgroundColor:
                          tone === 'wrong'
                            ? 'var(--c-alert)'
                            : tone === 'success'
                              ? 'var(--c-secondary)'
                              : 'var(--c-primary-btn)',
                      }}
                    />
                  )}
                </AnimatePresence>
              </span>
            );
          })}
        </motion.div>

        <AnimatePresence>
          {errorMessage && (
            <motion.div
              initial={{ opacity: 0, y: -6, height: 0 }}
              animate={{ opacity: 1, y: 0, height: 'auto' }}
              exit={{ opacity: 0, y: -6, height: 0 }}
              transition={springSoft}
              className="w-full mb-4 overflow-hidden"
              role="alert"
            >
              <div
                className="p-3 rounded-[12px] text-[13px] flex items-center justify-between gap-2 font-semibold sk-well"
                style={{ color: isLocked ? 'var(--c-tertiary)' : 'var(--c-alert)' }}
              >
                <div className="flex items-center gap-2 min-w-0 text-left">
                  <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    {isLocked ? `Locked for now. Try again in ${remainingLockoutSec}s.` : errorMessage}
                  </span>
                </div>
                {!isLocked && retryAction && (
                  <button
                    type="button"
                    onClick={retryAction}
                    className="px-2.5 py-1 rounded-[8px] sk-raised font-bold cursor-pointer shrink-0 inline-flex items-center gap-1"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    <span>Retry</span>
                  </button>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Keypad: raised keys that press down, staggered in */}
        <div className="grid grid-cols-3 gap-3 sm:gap-4 w-full max-w-[280px]" role="group" aria-label="PIN keypad">
          {keys.map((k, i) =>
            k === '' ? (
              <span key="blank" aria-hidden="true" />
            ) : (
              <motion.button
                key={k}
                type="button"
                initial={reduce ? false : { opacity: 0, y: 10, scale: 0.9 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ ...springPop, delay: stagger(i, 0.03, 0.05) }}
                whileTap={keyDisabled || (k === 'del' && digits.length === 0) ? undefined : { scale: 0.9, y: 2 }}
                disabled={k === 'del' ? isLocked || digits.length === 0 : keyDisabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => (k === 'del' ? popDigit() : pushDigit(k))}
                aria-label={k === 'del' ? 'Delete last digit' : undefined}
                className={cn(
                  'h-14 sm:h-16 rounded-[18px] sk-raised flex items-center justify-center cursor-pointer',
                  'text-[var(--c-tertiary)] font-extrabold text-2xl tabular',
                  'outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]',
                  'disabled:opacity-40 disabled:cursor-not-allowed',
                  k === 'del' && 'text-[var(--c-muted)]'
                )}
              >
                {k === 'del' ? <Delete className="w-6 h-6" aria-hidden="true" /> : k}
              </motion.button>
            )
          )}
        </div>

        <div className="mt-6 sm:mt-8 flex flex-col items-center gap-3 w-full">
          {!isFirstTime && (
            <button
              type="button"
              onClick={() => setIsForgotModalOpen(true)}
              className="text-[13px] font-semibold text-[var(--c-muted)] hover:text-[var(--c-primary-ink)] transition-colors cursor-pointer underline underline-offset-4"
            >
              Forgot PIN?
            </button>
          )}
          <button
            type="button"
            onClick={onBackToDashboard}
            className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--c-muted)] hover:text-[var(--c-tertiary)] py-2 px-3 rounded-full transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Back to dashboard</span>
          </button>
        </div>
      </motion.div>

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

