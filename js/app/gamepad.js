// A gamepad presses the same keys as the keyboard. `map` lists button and stick bindings.
export function createGamepad(keys, map) {
  const held = new Set();
  return function poll() {
    const pad = [...(navigator.getGamepads?.() ?? [])].find(Boolean);
    const now = new Set();
    if (pad) {
      for (const [button, code] of Object.entries(map.buttons)) if (pad.buttons[button]?.pressed) now.add(code);
      for (const [axis, [negative, positive]] of Object.entries(map.axes)) {
        if (pad.axes[axis] < -0.4) now.add(negative);
        if (pad.axes[axis] > 0.4) now.add(positive);
      }
    }
    for (const code of now) if (!held.has(code)) { held.add(code); keys.press(code); }
    for (const code of held) if (!now.has(code)) { held.delete(code); keys.release(code); }
  };
}
