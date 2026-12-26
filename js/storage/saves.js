import { serialize, restore } from '../core/sim.js';

// The 3D game passes slots such as '3d.auto', so the two never mix.
const key = (slot) => `spaceflightsim.${slot}`;

// Storage can be blocked or full; the game keeps running without it.
export function save(sim, slot) {
  try {
    localStorage.setItem(key(slot), serialize(sim));
    return true;
  } catch {
    return false;
  }
}

export function load(sim, slot) {
  try {
    const text = localStorage.getItem(key(slot));
    if (!text) return false;
    restore(sim, text);
    return true;
  } catch {
    return false;
  }
}

// A file holds everything one version keeps: saves, missions, ship design and keys.
const NAMES = ['auto', '1', '2', '3', 'missions', 'design', 'ships', 'records', 'bindings'];
const SLOTS = ['auto', '1', '2', '3'];

export function exportData(prefix) {
  const entries = {};
  for (const name of NAMES) {
    const text = localStorage.getItem(key(prefix + name));
    if (text) entries[name] = text;
  }
  return JSON.stringify({ app: 'spaceflightsim', version: 1, prefix, entries });
}

// Checks the whole file before anything is overwritten. `fresh` makes an empty game.
export function importData(prefix, text, fresh) {
  const data = JSON.parse(text);
  if (data?.app !== 'spaceflightsim' || data.version !== 1) throw new Error('Keine Speicherdatei dieses Spiels');
  if (data.prefix !== prefix) throw new Error(`Die Datei gehört zur ${data.prefix ? '3D' : '2D'}-Version`);
  const entries = Object.entries(data.entries ?? {}).filter(([name]) => NAMES.includes(name));
  for (const [name, value] of entries) {
    if (SLOTS.includes(name)) restore(fresh(), value);
    else JSON.parse(value);
  }
  for (const name of NAMES) localStorage.removeItem(key(prefix + name));
  for (const [name, value] of entries) localStorage.setItem(key(prefix + name), value);
}
