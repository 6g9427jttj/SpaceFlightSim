export function createKeyboard(target, onPress) {
  const down = new Set();
  const press = (code, repeat = false) => {
    down.add(code);
    if (!repeat) onPress(code);
  };
  const release = (code) => down.delete(code);
  target.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Space') e.preventDefault();
    press(e.code, e.repeat);
  });
  target.addEventListener('keyup', (e) => release(e.code));
  target.addEventListener('blur', () => down.clear());
  const axis = (plus, minus) => (down.has(plus) ? 1 : 0) - (down.has(minus) ? 1 : 0);
  return {
    press,
    release,
    // A turns left (counter-clockwise), D turns right.
    read: () => ({ turn: axis('KeyA', 'KeyD'), throttle: axis('KeyW', 'KeyS') }),
    held: (code) => down.has(code),
  };
}
