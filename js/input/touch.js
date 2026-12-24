// On-screen buttons drive the same key codes as the keyboard, so there is one set of rules.
export function createTouchControls(root, keys) {
  for (const button of root.querySelectorAll('[data-key]')) {
    const { key, with: modifier } = button.dataset;
    let pointers = 0;
    const press = () => {
      if (modifier) keys.press(modifier);
      keys.press(key);
      button.classList.add('down');
    };
    const release = () => {
      keys.release(key);
      if (modifier) keys.release(modifier);
      button.classList.remove('down');
    };
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      if (++pointers === 1) press();
    });
    const end = () => {
      if (pointers && --pointers === 0) {
        release();
        button.closest('details')?.removeAttribute('open');
      }
    };
    button.addEventListener('pointerup', end);
    button.addEventListener('pointercancel', end);
    // Keyboard and screen readers "click" without any pointer.
    button.addEventListener('click', (e) => {
      if (e.detail !== 0) return;
      press();
      setTimeout(release, 100);
    });
    button.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  for (const toggle of root.querySelectorAll('[data-toggle]')) {
    toggle.addEventListener('click', () => {
      const open = root.querySelector(toggle.dataset.toggle).classList.toggle('open');
      toggle.setAttribute('aria-pressed', String(open));
    });
  }
}

export const isTouch = () => window.matchMedia('(pointer: coarse)').matches;
