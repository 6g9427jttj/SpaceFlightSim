export function createKeyboard(target, onPress) {
  const down = new Set();
  target.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Space') e.preventDefault();
    down.add(e.code);
    if (!e.repeat) onPress(e.code);
  });
  target.addEventListener('keyup', (e) => down.delete(e.code));
  target.addEventListener('blur', () => down.clear());
  const axis = (plus, minus) => (down.has(plus) ? 1 : 0) - (down.has(minus) ? 1 : 0);
  return {
    // A turns left (counter-clockwise), D turns right.
    read: () => ({ turn: axis('KeyA', 'KeyD'), throttle: axis('KeyW', 'KeyS') }),
    held: (code) => down.has(code),
  };
}
