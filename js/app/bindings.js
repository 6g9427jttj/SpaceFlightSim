// Player-chosen keys, stored as { action key: physical key }.
export function createBindings(storageKey) {
  let map = {};
  try { map = JSON.parse(localStorage.getItem(storageKey)) ?? {}; } catch { /* defaults */ }
  const store = () => { try { localStorage.setItem(storageKey, JSON.stringify(map)); } catch { /* session only */ } };
  return {
    translate(code) {
      const bound = Object.keys(map).find((action) => map[action] === code);
      if (bound) return bound;
      // A key whose action moved elsewhere does nothing.
      return map[code] ? null : code;
    },
    keyFor: (action) => map[action] ?? action,
    set(action, code, actions) {
      // Whoever had this key gets the old one, so nothing ends up without a key.
      const old = map[action] ?? action;
      const other = actions.find((a) => a !== action && (map[a] ?? a) === code);
      map[action] = code;
      if (other) map[other] = old;
      for (const a of Object.keys(map)) if (map[a] === a) delete map[a];
      store();
    },
    reset() { map = {}; store(); },
  };
}
