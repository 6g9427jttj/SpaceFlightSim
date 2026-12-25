// `translate` maps a physical key to the key it stands for (rebinding).
export function createKeyboard(target, onPress, translate = (code) => code) {
  const down = new Set();
  const press = (code, repeat = false) => {
    down.add(code);
    if (!repeat) onPress(code);
  };
  const release = (code) => down.delete(code);
  target.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
    const code = translate(e.code);
    if (code === 'Space' || code === 'Escape' || code?.startsWith('Arrow')) e.preventDefault();
    if (code) press(code, e.repeat);
  });
  target.addEventListener('keyup', (e) => release(translate(e.code)));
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
