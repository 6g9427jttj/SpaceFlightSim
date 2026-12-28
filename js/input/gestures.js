const TAP = 8; // how far a finger may wander and still count as a tap, in pixels

// One finger drags, two fingers pinch, and a short touch that stays put is a tap.
export function attachGestures(element, { drag = () => {}, zoom, tap }) {
  const points = new Map();
  let start = null; // where a possible tap began
  const spread = () => {
    const [a, b] = [...points.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  element.addEventListener('pointerdown', (e) => {
    start = points.size === 0 && e.button === 0 ? { x: e.clientX, y: e.clientY, id: e.pointerId } : null;
    points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    element.setPointerCapture(e.pointerId);
  });
  element.addEventListener('pointermove', (e) => {
    const point = points.get(e.pointerId);
    if (!point) return;
    const before = points.size === 2 ? spread() : 0;
    const dx = e.clientX - point.x, dy = e.clientY - point.y;
    point.x = e.clientX;
    point.y = e.clientY;
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > TAP) start = null;
    if (points.size === 1) drag(dx, dy);
    else if (points.size === 2) {
      const after = spread();
      if (before > 0 && after > 0) zoom(before / after);
    }
  });
  const end = (e) => points.delete(e.pointerId);
  element.addEventListener('pointerup', (e) => {
    if (start?.id === e.pointerId) tap?.(e);
    start = null;
  });
  element.addEventListener('pointerup', end);
  element.addEventListener('pointercancel', end);
}
