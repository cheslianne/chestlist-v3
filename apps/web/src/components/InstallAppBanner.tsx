import React, { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';

import { StitchButton } from './ui';
import {
  canInstallApp,
  isInstalledApp,
  onInstallAvailabilityChange,
  promptInstallApp,
} from '../lib/pwa';

const DISMISS_KEY = 'chestlist_install_banner_dismissed';

function wasDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

/** "Install Chestlist" banner, shown only when the browser offers installing (ADR-037). */
export const InstallAppBanner: React.FC<{ showToast?: (msg: string) => void }> = ({
  showToast,
}) => {
  const [available, setAvailable] = useState(canInstallApp);
  const [dismissed, setDismissed] = useState(wasDismissed);

  useEffect(() => onInstallAvailabilityChange(() => setAvailable(canInstallApp())), []);

  if (!available || dismissed || isInstalledApp()) return null;

  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // ignore
    }
  };

  return (
    <aside
      aria-label="Install Chestlist"
      className="chest-card bg-white p-3 sm:p-4 flex items-center gap-3"
    >
      <img
        src="/icons/icon-192.png"
        alt=""
        width={40}
        height={40}
        className="w-10 h-10 rounded-[12px] shrink-0"
      />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-extrabold text-[var(--c-tertiary)]">Install Chestlist</p>
        <p className="text-[12px] font-semibold text-[var(--c-muted)]">
          Open it from your home screen, full screen, with reminders and offline check-ins.
        </p>
      </div>
      <StitchButton
        size="sm"
        onClick={async () => {
          const installed = await promptInstallApp();
          if (installed) showToast?.('Chestlist is on your home screen now.');
        }}
      >
        <Download className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Install</span>
      </StitchButton>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Hide the install banner"
        className="w-10 h-10 shrink-0 rounded-full grid place-items-center text-[var(--c-muted)] hover:bg-[var(--c-soft)] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--c-primary)]"
      >
        <X className="w-4 h-4" aria-hidden="true" />
      </button>
    </aside>
  );
};
