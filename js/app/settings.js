// Display settings that apply to both versions.
const KEY = 'spaceflightsim.display';
export const TEXT_SIZES = { normal: 'normal', large: 'groß', larger: 'sehr groß' };
export const GRAPHICS = { auto: 'automatisch', high: 'schön', low: 'schnell' };

let settings = { text: 'normal', motion: null, graphics: 'auto' };
try { settings = { ...settings, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { /* defaults */ }

// Without a choice of its own the game follows the system setting.
export const reducedMotion = () => settings.motion ?? window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const textSize = () => (settings.text in TEXT_SIZES ? settings.text : 'normal');
export const graphics = () => (settings.graphics in GRAPHICS ? settings.graphics : 'auto');

export function apply() {
  document.documentElement.dataset.text = textSize();
  document.documentElement.dataset.motion = reducedMotion() ? 'reduced' : 'full';
}

function change(values) {
  Object.assign(settings, values);
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* session only */ }
  apply();
}

export function cycleTextSize() {
  const sizes = Object.keys(TEXT_SIZES);
  change({ text: sizes[(sizes.indexOf(textSize()) + 1) % sizes.length] });
}
export const toggleMotion = () => change({ motion: !reducedMotion() });
export function cycleGraphics() {
  const modes = Object.keys(GRAPHICS);
  change({ graphics: modes[(modes.indexOf(graphics()) + 1) % modes.length] });
}
