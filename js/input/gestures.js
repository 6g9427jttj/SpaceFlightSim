// One finger drags, two fingers pinch.
export function attachGestures(element, { drag = () => {}, zoom }) {
  const points = new Map();
  const spread = () => {
    const [a, b] = [...points.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  element.addEventListener('pointerdown', (e) => {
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
    if (points.size === 1) drag(dx, dy);
    else if (points.size === 2) {
      const after = spread();
      if (before > 0 && after > 0) zoom(before / after);
    }
  });
  const end = (e) => points.delete(e.pointerId);
  element.addEventListener('pointerup', end);
  element.addEventListener('pointercancel', end);
}
