import { useEffect, useState } from 'react';

/**
 * True while the page is scrolling down (past the first screenful), false as soon as it
 * scrolls up or reaches the top or bottom. Used to slide floating buttons out of the way.
 */
export function useHideOnScroll(threshold = 12): boolean {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    let last = window.scrollY;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const y = window.scrollY;
        const atBottom = window.innerHeight + y >= document.documentElement.scrollHeight - 8;
        if (y < 120 || atBottom) setHidden(false);
        else if (y - last > threshold) setHidden(true);
        else if (last - y > threshold) setHidden(false);
        if (Math.abs(y - last) > threshold) last = y;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
    };
  }, [threshold]);

  return hidden;
}
