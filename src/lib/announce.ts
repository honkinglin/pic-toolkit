import { useEffect, useRef } from 'react';

/** Say something to screen readers, through the page's live region (Base.astro). */
export function announce(text: string) {
  const el = document.getElementById('live');
  if (!el) return;
  el.textContent = ''; // so the same words twice are still read twice
  setTimeout(() => { el.textContent = text; }, 50);
}

/**
 * Tell screen reader users what sighted users see from the spinner: that work goes on (if it takes a
 * moment) and that it is over. Pass an empty `end` when something else reports the outcome (an alert).
 */
export function useAnnounce(busy: boolean, start: string, end: string) {
  const was = useRef(false);
  useEffect(() => {
    if (!busy) {
      if (was.current && end) announce(end);
      was.current = false;
      return;
    }
    was.current = true;
    const t = setTimeout(() => announce(start), 500);
    return () => clearTimeout(t);
  }, [busy]); // eslint-disable-line
}
