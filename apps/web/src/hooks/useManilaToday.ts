import { useEffect, useState } from 'react';
import { getManilaDateString } from '@chestlist/domain/dates';

/** Today's date in Manila. Updates when the day changes, also after the phone wakes the app up. */
export function useManilaToday(): string {
  const [today, setToday] = useState(() => getManilaDateString());
  useEffect(() => {
    const check = () => setToday(getManilaDateString());
    const timer = window.setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, []);
  return today;
}
