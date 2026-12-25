// Ship designs kept by name, shared by both builders.
import { element, button, sheet } from './dialogs.js';

export const MAX_SHIPS = 20;

// Only designs made of known parts are offered, whatever the storage holds.
export function readShips(parts, key) {
  try {
    const list = JSON.parse(localStorage.getItem(key));
    return list.filter((ship) => typeof ship.name === 'string' && Array.isArray(ship.cells) &&
      ship.cells.every((c) => Object.hasOwn(parts, c.id) && Number.isInteger(c.x) && Number.isInteger(c.y)));
  } catch {
    return [];
  }
}

// `current` returns the design on the workbench; `use` puts a stored one there.
export function createLibrary(catalog, key) {
  const dialog = sheet();
  let current, use, note = '';

  function store(list) {
    try {
      localStorage.setItem(key, JSON.stringify(list));
      return true;
    } catch {
      return false;
    }
  }

  function render() {
    const ships = readShips(catalog.parts, key);
    const name = element('input', { type: 'text', maxLength: 30, placeholder: 'Name des Schiffs' });
    name.setAttribute('aria-label', 'Name des Schiffs');
    const save = () => {
      const title = name.value.trim() || `Schiff ${ships.length + 1}`;
      const cells = current().map(({ id, x, y }) => ({ id, x, y }));
      const rest = ships.filter((s) => s.name !== title);
      if (!cells.length) note = 'Der Bauplatz ist leer';
      else if (rest.length >= MAX_SHIPS) note = `Höchstens ${MAX_SHIPS} Schiffe`;
      else note = store([...rest, { name: title, cells }]) ? `„${title}“ gespeichert` : 'Speichern nicht möglich';
      render();
    };
    // Enter saves; other keys must not reach the flight controls.
    name.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') save(); };
    dialog.replaceChildren(
      element('h2', { textContent: 'Meine Schiffe' }),
      element('div', { className: 'row naming' }, name, button('Speichern', save)),
      element('p', { textContent: note }),
      element('ol', { className: 'stack' }, ...ships.map((ship) => element('li', {},
        element('span', { textContent: `${ship.name} (${ship.cells.length} Teile)` }),
        button('Laden', () => { dialog.close(); use(ship.cells.map((c) => ({ ...c }))); }),
        button('Löschen', () => { store(ships.filter((s) => s !== ship)); note = ''; render(); })))),
      button('Schließen', () => dialog.close()),
    );
  }

  return {
    open(from, to) {
      current = from;
      use = to;
      note = '';
      render();
      dialog.showModal();
    },
  };
}
