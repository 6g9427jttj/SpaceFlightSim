// Ship builder and options.
import { TEXT_SIZES, textSize, cycleTextSize, reducedMotion, toggleMotion, GRAPHICS, graphics, cycleGraphics } from './settings.js';
import { equipment } from '../core/power.js';
import { checkDesign, designStats, reach, toCells, rowsOf, GRID, STARTER, MOON_SHIP, SATELLITE } from '../core/design.js';

export const element = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
export const button = (label, onclick, props = {}) => element('button', { type: 'button', textContent: label, onclick, ...props });

export function sheet() {
  const dialog = element('dialog', { className: 'sheetbox' });
  document.body.append(dialog);
  return dialog;
}

// Short labels and colours of the parts in the grid.
const TILES = {
  pod: ['Kapsel', '#ff9f43'], tankSmall: ['Tank', '#e8ecf4'], tankLarge: ['Groß-tank', '#c4ccda'],
  booster: ['Boost', '#596070'], vacuum: ['Vak', '#7a8296'], decoupler: ['Trenn', '#333a48'],
  legs: ['Beine', '#9aa3b5'], chute: ['Schirm', '#d9534f'], shield: ['Schild', '#8a5a2b'], port: ['Port', '#8fd3ff'],
  heavy: ['Haupt', '#4a5163'], nose: ['Spitze', '#d9534f'], gasTank: ['Gas', '#c99a3f'], hub: ['Knoten', '#aab3c5'], habitat: ['Wohnen', '#f2eee6'],
  probe: ['Sonde', '#d9ae55'], solarWing: ['Flügel', '#1f4a8c'], solar: ['Solar', '#2b5c9e'], battery: ['Akku', '#6bbf7a'], antenna: ['Ant.', '#c4ccda'], dish: ['Schüssel', '#c4ccda'],
};
const DARK = new Set(['heavy', 'nose', 'booster', 'vacuum', 'decoupler', 'chute', 'shield', 'solar', 'solarWing']);

const gearText = (g) => `Batterie ${g.battery} · Solar ${g.solar.toFixed(2)}/s · Funk ${Math.round(g.range / 1000).toLocaleString('de-DE')} km`;

export function createBuilder(catalog, { design, launch, library }) {
  const dialog = element('dialog', { className: 'sheetbox' });
  document.body.append(dialog);
  let cells = [], selected = 'tankSmall', note = '';

  const at = (x, y) => cells.find((c) => c.x === x && y >= c.y && y < c.y + rowsOf(catalog, c.id));
  const label = (id) => TILES[id]?.[0] ?? catalog.parts[id].name;

  function tap(x, y) {
    note = '';
    const hit = at(x, y);
    if (hit) cells = cells.filter((c) => c !== hit);
    else {
      const rows = rowsOf(catalog, selected);
      const fits = y + rows <= GRID.height && Array.from({ length: rows }, (_, i) => at(x, y + i)).every((c) => !c);
      if (fits) cells = [...cells, { id: selected, x, y }];
      else note = 'Dafür ist hier kein Platz';
    }
    render();
  }

  function shift(dx, dy) {
    const inside = cells.every((c) => c.x + dx >= 0 && c.x + dx < GRID.width &&
      c.y + dy >= 0 && c.y + dy + rowsOf(catalog, c.id) <= GRID.height);
    if (inside) cells = cells.map((c) => ({ ...c, x: c.x + dx, y: c.y + dy }));
    render();
  }

  function grid() {
    const box = element('div', { className: 'grid' });
    box.style.setProperty('--columns', GRID.width);
    for (let y = GRID.height - 1; y >= 0; y--) {
      for (let x = 0; x < GRID.width; x++) {
        const part = at(x, y);
        // A tall part is one button spanning its rows, created at its top.
        if (part && y !== part.y + rowsOf(catalog, part.id) - 1) continue;
        const cell = button(part ? label(part.id) : '', () => tap(x, y), {
          ariaLabel: `${part ? catalog.parts[part.id].name : 'frei'}, Spalte ${x + 1}, Reihe ${y + 1}`,
        });
        cell.dataset.at = `${x},${y}`;
        cell.style.gridColumn = x + 1;
        cell.style.gridRow = `${GRID.height - y} / span ${part ? rowsOf(catalog, part.id) : 1}`;
        if (part) {
          cell.style.background = TILES[part.id]?.[1] ?? '#667';
          cell.style.color = DARK.has(part.id) ? '#fff' : '#0c1224';
        }
        box.append(cell);
      }
    }
    return box;
  }

  function render() {
    const scroll = dialog.scrollTop;
    const problems = checkDesign(catalog, cells);
    const info = problems.length
      ? problems.map((p) => element('p', { className: 'problem', textContent: p }))
      : [...designStats(catalog, cells).map((s, i) => element('p', {
        textContent: s.twr ? `Stufe ${i + 1}: ${Math.round(s.deltaV)} m/s · Schub/Gewicht ${s.twr.toFixed(2)}`
          : `Stufe ${i + 1}: Nutzlast ohne Antrieb` })),
      element('p', { textContent: reach(designStats(catalog, cells)) })];
    dialog.replaceChildren(
      element('h2', { textContent: 'Raketenbau' }),
      element('p', { textContent: 'Teil wählen, dann ins Raster tippen. Ein belegtes Feld antippen entfernt das Teil. Ein Trennerring beendet eine Stufe.' }),
      element('div', { className: 'palette' }, ...Object.entries(catalog.parts).map(([id, p]) => {
        const pick = button(p.name, () => { selected = id; render(); });
        pick.setAttribute('aria-pressed', id === selected);
        return pick;
      })),
      grid(),
      element('p', { className: 'problem', textContent: note }),
      element('p', { textContent: gearText(equipment(catalog.parts, [{ parts: cells.map((c) => c.id) }])) }),
      ...info,
      element('div', { className: 'row' },
        button('◀', () => shift(-1, 0), { ariaLabel: 'Nach links schieben' }),
        button('▲', () => shift(0, 1), { ariaLabel: 'Nach oben schieben' }),
        button('▼', () => shift(0, -1), { ariaLabel: 'Nach unten schieben' }),
        button('▶', () => shift(1, 0), { ariaLabel: 'Nach rechts schieben' }),
        button('Standardrakete', () => { cells = [...STARTER]; render(); }),
        button('Mondrakete', () => { cells = [...MOON_SHIP]; render(); }),
        button('Satellit', () => { cells = [...SATELLITE]; render(); }),
        button('Leeren', () => { cells = []; render(); }),
        button('Meine Schiffe', () => library.open(() => cells, (list) => { cells = list; render(); }))),
      element('div', { className: 'row' },
        button('Neuer Flug mit diesem Schiff', () => { dialog.close(); launch([...cells]); }, { disabled: problems.length > 0 }),
        button('Schließen', () => dialog.close())),
    );
    dialog.scrollTop = scroll;
  }

  return {
    open() {
      cells = toCells(catalog, design());
      note = '';
      render();
      dialog.showModal();
    },
  };
}

export function createOptions({ actions, bindings, sound, threeD }) {
  const dialog = element('dialog', { className: 'sheetbox' });
  document.body.append(dialog);
  const codes = actions.map(([code]) => code);
  const show = (code) => code.replace(/^Key|^Digit/, '').replace('Arrow', 'Pfeil ').replace('Space', 'Leertaste');

  function render(waiting) {
    dialog.replaceChildren(
      element('h2', { textContent: 'Optionen' }),
      button(sound.muted ? 'Ton: aus' : 'Ton: an', () => { sound.toggle(); render(); }),
      button(`Textgröße: ${TEXT_SIZES[textSize()]}`, () => { cycleTextSize(); render(); }),
      button(reducedMotion() ? 'Weniger Bewegung: an' : 'Weniger Bewegung: aus', () => { toggleMotion(); render(); }),
      // Smoothed edges are set up with the picture, so they only follow after a restart.
      ...(threeD ? [button(`Grafik: ${GRAPHICS[graphics()]}`, () => { cycleGraphics(); render(); }),
        element('p', { textContent: 'Kantenglättung ändert sich erst beim nächsten Start.' })] : []),
      element('h3', { textContent: 'Tastenbelegung' }),
      element('ol', { className: 'stack' }, ...actions.map(([code, label]) => element('li', {},
        element('span', { textContent: label }),
        button(waiting === code ? 'Taste drücken …' : show(bindings.keyFor(code)), () => listen(code))))),
      element('div', { className: 'row' },
        button('Standardtasten', () => { bindings.reset(); render(); }),
        button('Schließen', () => dialog.close())),
    );
  }
  let waitingFor = null;
  // On the window: re-rendering moves the focus out of the dialog.
  window.addEventListener('keydown', (e) => {
    if (!waitingFor || !dialog.open) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.code !== 'Escape') bindings.set(waitingFor, e.code, codes);
    waitingFor = null;
    render();
  }, true);
  dialog.addEventListener('close', () => { waitingFor = null; });
  function listen(action) {
    waitingFor = action;
    render(action);
  }

  return { open() { render(); dialog.showModal(); } };
}
