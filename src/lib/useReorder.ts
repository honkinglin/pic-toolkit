import { useRef, useState } from 'react';

/**
 * Pointer-based reordering for a list of tiles: works for mouse, touch and pen
 * (HTML5 drag-and-drop does not work on touchscreens). Each tile needs `data-idx`.
 */
export function useReorder(move: (from: number, to: number) => void) {
  const [from, setFrom] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const drag = useRef<{ from: number; x: number; y: number; active: boolean; over: number | null } | null>(null);

  const end = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.active && d.over !== null) move(d.from, d.over);
    setFrom(null);
    setOver(null);
  };

  const tileProps = (i: number) => ({
    'data-idx': i,
    onPointerDown: (e: React.PointerEvent) => {
      if ((e.target as HTMLElement).closest('button') || e.button !== 0) return;
      drag.current = { from: i, x: e.clientX, y: e.clientY, active: false, over: null };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      if (!d.active) {
        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
        d.active = true;
        setFrom(d.from);
      }
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-idx]');
      d.over = el ? Number(el.dataset.idx) : null;
      setOver(d.over);
    },
    onPointerUp: end,
    onPointerCancel: end,
  });

  const tileClass = (i: number) => `${over === i && from !== i ? ' over' : ''}${from === i ? ' dragging' : ''}`;
  return { tileProps, tileClass };
}
