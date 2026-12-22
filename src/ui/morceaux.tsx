// Longues listes : affichées par morceaux, la suite arrive avant qu'on atteigne le bas.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { petit } from './commun.tsx';

/** Rend le début de la liste, et le repère à placer juste après. `cle` : ce qui remet la liste à son début. */
export function useMorceaux<T>(l: T[], lot: number, cle = ''): [T[], ComponentChildren] {
  const [e, poser] = useState({ cle, n: lot });
  const n = e.cle === cle ? e.n : lot;
  const r = useRef<HTMLSpanElement>(null);
  const reste = n < l.length;
  useEffect(() => {
    if (!reste || !r.current) return;
    const o = new IntersectionObserver((x) => void (x.some((y) => y.isIntersecting) && poser({ cle, n: n + lot * 2 })), { root: petit.value ? null : r.current.closest('.scene, .defile, .note, .marge'), rootMargin: '1200px' });
    o.observe(r.current);
    return () => o.disconnect();
  }, [n, reste, cle]);
  return [reste ? l.slice(0, n) : l, reste ? <span class="guet" ref={r} aria-hidden="true" /> : null];
}
