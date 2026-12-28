// Ship designs are parts on a grid: [{ id, x, y }] with y = 0 at the bottom.
// A row holding a decoupler ends a stage; the decoupler stays with the stage below.
import { createStages, totalMass, deltaV } from './vessel.js';

export const GRID = { width: 7, height: 16 };
export const MAX_PARTS = 40;
export const CELL_WIDTH = 3.2; // metres
const CENTRE = Math.floor(GRID.width / 2);

export const rowsOf = (catalog, id) => catalog.parts[id].rows ?? 1;
// Parts without a height of their own sit on the outside of a hull: solar cells, aerials, legs.
export const isRadial = (catalog, id) => !catalog.parts[id].h;

// Older designs are lists of ids from top to bottom; they become one column.
export function toCells(catalog, design) {
  if (typeof design[0] !== 'string') return design.map((c) => ({ id: c.id, x: c.x, y: c.y }));
  const cells = [];
  let y = 0;
  for (const id of [...design].reverse()) {
    // Side parts go beside the part listed below them.
    const beside = catalog.parts[id] && isRadial(catalog, id) && y > 0 &&
      [CENTRE + 1, CENTRE - 1].find((x) => !cells.some((c) => c.x === x && c.y === y - 1));
    if (beside) cells.push({ id, x: beside, y: y - 1 });
    else {
      cells.push({ id, x: CENTRE, y });
      y += catalog.parts[id]?.rows ?? 1;
    }
  }
  return cells;
}

const column = (...ids) => ids.reduce((list, [id, rows = 1]) => {
  const y = list.length ? list.at(-1).y + list.at(-1).rows : 0;
  return [...list, { id, x: CENTRE, y, rows }];
}, []).map(({ id, x, y }) => ({ id, x, y }));

export const STARTER = [
  ...column(['booster'], ['tankLarge', 2], ['tankLarge', 2], ['tankLarge', 2], ['decoupler'], ['vacuum'],
    ['tankSmall'], ['tankSmall'], ['shield'], ['pod'], ['chute']),
  { id: 'legs', x: CENTRE + 1, y: 9 },
];

// One more small tank than the standard rocket, and a dish that reaches home from the moon.
export const MOON_SHIP = [
  ...column(['booster'], ['tankLarge', 2], ['tankLarge', 2], ['tankLarge', 2], ['decoupler'], ['vacuum'],
    ['tankSmall'], ['tankSmall'], ['tankSmall'], ['shield'], ['pod'], ['chute']),
  { id: 'legs', x: CENTRE + 1, y: 9 },
  { id: 'dish', x: CENTRE - 1, y: 9 },
];

// Launch with three stages: the last one is the satellite itself, with folding solar wings.
export const SATELLITE = [
  ...column(['booster'], ['tankLarge', 2], ['tankLarge', 2], ['decoupler'], ['vacuum'], ['tankSmall'],
    ['decoupler'], ['probe'], ['battery']),
  { id: 'dish', x: CENTRE, y: 11 },
  { id: 'antenna', x: CENTRE - 1, y: 9 },
  { id: 'solar', x: CENTRE + 1, y: 9 },
  { id: 'solarWing', x: CENTRE - 1, y: 10 },
  { id: 'solarWing', x: CENTRE + 1, y: 10 },
];

const known = (catalog, design) => Array.isArray(design) && design.every((c) => {
  const id = typeof c === 'string' ? c : c?.id;
  return Object.hasOwn(catalog.parts, id) && (typeof c === 'string' || (Number.isInteger(c.x) && Number.isInteger(c.y)));
});

const covered = (catalog, c) => Array.from({ length: rowsOf(catalog, c.id) }, (_, i) => `${c.x},${c.y + i}`);

const splits = (cells) => [...new Set(cells.filter((c) => c.id === 'decoupler').map((c) => c.y))];

// Stages from the bottom up, each a list of placed parts.
export const toStages = (catalog, design) => split(toCells(catalog, design));

function split(cells) {
  const cuts = splits(cells);
  const stages = Array.from({ length: cuts.length + 1 }, () => []);
  for (const c of cells) stages[cuts.filter((y) => y < c.y).length].push(c);
  return stages.filter((s) => s.length);
}

export function checkDesign(catalog, design) {
  if (!known(catalog, design)) return ['Unbekanntes Teil'];
  const cells = toCells(catalog, design);
  const problems = [];
  if (cells.length > MAX_PARTS) problems.push(`Höchstens ${MAX_PARTS} Teile`);

  const taken = new Map();
  for (const c of cells) {
    for (const key of covered(catalog, c)) {
      const [x, y] = key.split(',').map(Number);
      if (x < 0 || x >= GRID.width || y < 0 || y >= GRID.height) return [...problems, 'Ein Teil ragt aus dem Raster'];
      if (taken.has(key)) return [...problems, 'Teile überlappen sich'];
      taken.set(key, c);
    }
  }
  if (cells.filter((c) => c.id === 'pod').length > 1) return [...problems, 'Höchstens eine Kommandokapsel'];
  const core = commandPart(catalog, cells);
  if (!core) return [...problems, 'Kommandokapsel oder Sondenkern nötig'];
  const manned = core.id === 'pod';

  const cuts = splits(cells);
  if (cells.some((c) => cuts.some((y) => c.y <= y && y < c.y + rowsOf(catalog, c.id) - 1))) {
    problems.push('Ein Teil ragt über eine Trennebene');
  }

  // Everything has to hang together, edge to edge. Nothing hangs sideways on a side part.
  const seen = new Set([core]);
  for (const c of seen) {
    const ways = isRadial(catalog, c.id) ? [[0, 1], [0, -1]] : [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const key of covered(catalog, c)) {
      const [x, y] = key.split(',').map(Number);
      for (const [dx, dy] of ways) {
        const next = taken.get(`${x + dx},${y + dy}`);
        if (next) seen.add(next);
      }
    }
  }
  if (seen.size < cells.length) problems.push('Alle Teile müssen verbunden sein');
  const hull = (x, y) => taken.has(`${x},${y}`) && !isRadial(catalog, taken.get(`${x},${y}`).id);
  if (cells.some((c) => isRadial(catalog, c.id) &&
    ![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => hull(c.x + dx, c.y + dy)))) {
    problems.push('Anbauteile müssen am Rumpf sitzen');
  }

  const stages = split(cells);
  if (!stages.at(-1).includes(core)) {
    problems.push(manned ? 'Die Kapsel gehört in die oberste Stufe' : 'Der Sondenkern gehört in die oberste Stufe');
  }
  stages.forEach((parts, i) => {
    // An uncrewed top stage may be a plain payload: a satellite without a drive.
    const payload = !manned && i > 0 && i === stages.length - 1;
    const engines = parts.filter((c) => catalog.parts[c.id].thrust);
    if (!engines.length && !payload) problems.push(`Stufe ${i + 1} braucht ein Triebwerk`);
    if ((engines.length || !payload) && !parts.some((c) => catalog.parts[c.id].fuel)) {
      problems.push(`Stufe ${i + 1} braucht einen Tank`);
    }
    if (engines.some((e) => parts.includes(taken.get(`${e.x},${e.y - 1}`)))) {
      problems.push(`Stufe ${i + 1}: unter einem Triebwerk muss frei sein`);
    }
  });
  return problems;
}

// The capsule, or without one the highest probe core.
export function commandPart(catalog, cells) {
  return cells.find((c) => c.id === 'pod') ?? cells.filter((c) => catalog.parts[c.id].command)
    .reduce((top, c) => (!top || c.y > top.y ? c : top), null);
}

export const designCatalog = (catalog, design) => ({ ...catalog, starterRocket: toStages(catalog, design) });

// Rough total delta-v in m/s needed from the launch pad, biggest goal first.
export const REACH = [
  [6500, 'zum Mond und zurück'], [5400, 'für eine Mondlandung'], [4300, 'für einen Mondvorbeiflug'],
  [3400, 'für eine Umlaufbahn'],
];

// One line about how far a ship with these stage figures gets. An estimate only.
export function reach(stats) {
  if (!(stats[0]?.twr > 1)) return 'Hebt nicht ab: Schub kleiner als Gewicht';
  const total = stats.reduce((sum, s) => sum + s.deltaV, 0);
  const goal = REACH.find(([need]) => total >= need);
  return `${Math.round(total).toLocaleString('de-DE')} m/s: reicht etwa ${goal?.[1] ?? 'nur für kurze Hüpfer'}`;
}

// Delta-v and thrust-to-weight for each stage, first stage first.
export function designStats(catalog, design) {
  const stages = createStages(designCatalog(catalog, design));
  const dv = deltaV(stages);
  return stages.map((s, i) => ({ deltaV: dv[i] || 0, twr: s.thrust / (totalMass(stages.slice(i)) * 9.81) }));
}

const RANK = { booster: 0, heavy: 0, vacuum: 0, nose: 8, gasTank: 2, tankSmall: 1, tankLarge: 1, legs: 2, shield: 3, pod: 4, probe: 4, chute: 5, port: 6, decoupler: 7, solar: 2, solarWing: 2, battery: 2, antenna: 2, dish: 2, hub: 3, habitat: 3 };

// The placed parts of a ship in flight.
export function cellsOf(catalog, stages) {
  if (stages.every((s) => s.cells)) return stages.flatMap((s) => s.cells);
  // Saves from before the grid only know the order of the parts.
  return toCells(catalog, stages.flatMap((s) => [...s.parts].sort((a, b) => RANK[a] - RANK[b])).reverse());
}

// The height in metres at which every grid row starts.
export function rowFloors(catalog, cells) {
  const heights = [];
  for (const c of cells) {
    const rows = rowsOf(catalog, c.id);
    for (let i = 0; i < rows; i++) {
      heights[c.y + i] = Math.max(heights[c.y + i] ?? 0, catalog.parts[c.id].h / rows);
    }
  }
  const floor = [0];
  for (let y = 0; y < GRID.height; y++) floor[y + 1] = floor[y] + (heights[y] ?? 0);
  return floor;
}

// Where to draw each part in the flat view, in metres: x from the capsule's column, y from the bottom.
export function layout(catalog, stages) {
  const cells = cellsOf(catalog, stages);
  const floor = rowFloors(catalog, cells);
  const axis = commandPart(catalog, cells)?.x ?? CENTRE;
  return cells.map((c) => ({
    id: c.id,
    // Side parts sit close against the hull.
    x: (c.x - axis) * CELL_WIDTH * (isRadial(catalog, c.id) ? 0.65 : 1),
    y: floor[c.y],
    h: floor[c.y + rowsOf(catalog, c.id)] - floor[c.y],
  }));
}

export const layoutHeight = (parts) => parts.reduce((top, p) => Math.max(top, p.y + p.h), 0);
