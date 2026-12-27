// Editing a design: placing, snapping, inserting, moving and removing parts on the grid.
// Pure functions on cell lists [{ id, x, y }]; every change returns a new list, or null if impossible.
import { GRID, MAX_PARTS, rowsOf, isRadial } from './design.js';

export const CENTRE = Math.floor(GRID.width / 2);
export const mirrored = (x) => GRID.width - 1 - x;

export const occupant = (catalog, cells, x, y) =>
  cells.find((c) => c.x === x && y >= c.y && y < c.y + rowsOf(catalog, c.id));

const inside = (catalog, id, x, y) =>
  x >= 0 && x < GRID.width && y >= 0 && y + rowsOf(catalog, id) <= GRID.height;

export const isFree = (catalog, cells, id, x, y) => inside(catalog, id, x, y) &&
  Array.from({ length: rowsOf(catalog, id) }, (_, i) => !occupant(catalog, cells, x, y + i)).every(Boolean);

// Whether a part placed here would hold on to one that is already there.
// Sideways only hulls hold anything; a side part needs a hull next to it.
export function touches(catalog, cells, id, x, y) {
  const rows = rowsOf(catalog, id);
  const hull = (c) => Boolean(c) && !isRadial(catalog, c.id);
  for (let i = 0; i < rows; i++) {
    if (hull(occupant(catalog, cells, x - 1, y + i)) || hull(occupant(catalog, cells, x + 1, y + i))) return true;
  }
  const below = occupant(catalog, cells, x, y - 1), above = occupant(catalog, cells, x, y + rows);
  return isRadial(catalog, id) ? hull(below) || hull(above) : Boolean(below || above);
}

// Free places that connect to the ship, for the given part.
export function openSpots(catalog, cells, id) {
  const spots = [];
  if (!cells.length) return spots;
  for (let y = 0; y < GRID.height; y++) {
    for (let x = 0; x < GRID.width; x++) {
      if (isFree(catalog, cells, id, x, y) && touches(catalog, cells, id, x, y)) spots.push({ x, y });
    }
  }
  return spots;
}

// Makes room at row `y` by moving everything from there upwards, or what is below downwards.
function open(catalog, cells, y, rows) {
  const up = cells.map((c) => (c.y >= y ? { ...c, y: c.y + rows } : c));
  if (up.every((c) => c.y + rowsOf(catalog, c.id) <= GRID.height)) return { cells: up, y };
  const down = cells.map((c) => (c.y < y ? { ...c, y: c.y - rows } : c));
  if (down.every((c) => c.y >= 0) && y - rows >= 0) return { cells: down, y: y - rows };
  return null;
}

// A side part goes onto the hull under the pointer, on the side the pointer is closer to.
function snapSide(catalog, cells, id, x, y) {
  const column = Math.round(x);
  const row = Math.max(0, Math.min(GRID.height - 1, Math.floor(y)));
  const free = (cx, cy) => (isFree(catalog, cells, id, cx, cy) && touches(catalog, cells, id, cx, cy)
    ? { x: cx, y: cy, mode: 'place' } : null);
  const hit = occupant(catalog, cells, column, row);
  if (hit && !isRadial(catalog, hit.id)) {
    const side = x >= column ? 1 : -1;
    const top = hit.y + rowsOf(catalog, hit.id);
    // Near the upper edge of a column's last part it goes on top.
    const above = y > top - 0.3 ? free(column, top) : null;
    return above ?? free(column + side, row) ?? free(column - side, row) ?? free(column, top);
  }
  if (!hit) {
    const here = free(column, row);
    if (here) return here;
  }
  let best = null, reach = 1.6;
  for (const spot of openSpots(catalog, cells, id)) {
    const d = Math.hypot(spot.x - x, spot.y + 0.5 - y);
    if (d < reach) { reach = d; best = spot; }
  }
  return best && { ...best, mode: 'place' };
}

// Where a part held at grid position (x, y) would go. `y` may be fractional: its fraction
// tells whether the pointer is in the lower or upper half of a part.
// Returns { x, y, mode: 'place' | 'insert' | 'float' } or null.
export function snap(catalog, cells, id, x, y) {
  const column = Math.round(x);
  if (column < 0 || column >= GRID.width || y < -1 || y > GRID.height + 1) return null;
  if (isRadial(catalog, id)) return snapSide(catalog, cells, id, x, y);
  const rows = rowsOf(catalog, id);
  const row = Math.max(0, Math.min(GRID.height - rows, Math.floor(y - (rows - 1) / 2)));
  if (!cells.length) return { x: column, y: row, mode: 'place' };

  const hit = occupant(catalog, cells, column, Math.max(0, Math.min(GRID.height - 1, Math.floor(y))));
  if (hit) {
    const upper = y > hit.y + rowsOf(catalog, hit.id) / 2;
    const at = upper ? hit.y + rowsOf(catalog, hit.id) : hit.y;
    return isFree(catalog, cells, id, column, at) || open(catalog, cells, at, rows)
      ? { x: column, y: at, mode: isFree(catalog, cells, id, column, at) ? 'place' : 'insert' } : null;
  }
  if (isFree(catalog, cells, id, column, row) && touches(catalog, cells, id, column, row)) {
    return { x: column, y: row, mode: 'place' };
  }
  // Pull towards the nearest connection point close by.
  let best = null, reach = 1.6;
  for (const spot of openSpots(catalog, cells, id)) {
    const d = Math.hypot(spot.x - x, spot.y + rows / 2 - y);
    if (d < reach) { reach = d; best = spot; }
  }
  if (best) return { ...best, mode: 'place' };
  return isFree(catalog, cells, id, column, row) ? { x: column, y: row, mode: 'float' } : null;
}

// Puts a part there; if the place is taken, the parts above make room.
export function insert(catalog, cells, id, x, y) {
  if (cells.length >= MAX_PARTS || !inside(catalog, id, x, Math.min(y, GRID.height - rowsOf(catalog, id)))) return null;
  if (isFree(catalog, cells, id, x, y)) return [...cells, { id, x, y }];
  const made = open(catalog, cells, y, rowsOf(catalog, id));
  return made && isFree(catalog, made.cells, id, x, made.y) ? [...made.cells, { id, x, y: made.y }] : null;
}

// Like insert, and also places the mirror image beside the centre column.
export function insertPair(catalog, cells, id, x, y, symmetry) {
  const one = insert(catalog, cells, id, x, y);
  if (!one || !symmetry || x === CENTRE) return one;
  const placed = one.at(-1);
  const other = mirrored(x);
  return one.length < MAX_PARTS && isFree(catalog, one, id, other, placed.y)
    ? [...one, { id, x: other, y: placed.y }] : one;
}

// Takes parts away. If that empties whole rows, the parts above slide down.
export function remove(catalog, cells, gone) {
  let rest = cells.filter((c) => !gone.includes(c));
  const rows = [...new Set(gone.flatMap((c) =>
    Array.from({ length: rowsOf(catalog, c.id) }, (_, i) => c.y + i)))].sort((a, b) => b - a);
  for (const y of rows) {
    if (rest.some((c) => y >= c.y && y < c.y + rowsOf(catalog, c.id))) continue;
    rest = rest.map((c) => (c.y > y ? { ...c, y: c.y - 1 } : c));
  }
  return rest;
}

// The part and everything that hangs on it from its row upwards: a module that moves as one.
export function moduleAbove(catalog, cells, start) {
  const above = cells.filter((c) => c === start || c.y >= start.y);
  const found = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const part = queue.pop();
    for (const other of above) {
      if (!found.has(other) && touches(catalog, [part], other.id, other.x, other.y)) {
        found.add(other);
        queue.push(other);
      }
    }
  }
  return cells.filter((c) => found.has(c));
}

// Moves a group by whole cells, if it stays on the grid and overlaps nothing.
export function move(catalog, cells, group, dx, dy) {
  let rest = cells.filter((c) => !group.includes(c));
  for (const c of group) {
    if (!isFree(catalog, rest, c.id, c.x + dx, c.y + dy)) return null;
    rest = [...rest, { id: c.id, x: c.x + dx, y: c.y + dy }];
  }
  return rest;
}
