// Where every part sits in three dimensions. Hull parts stand in columns that touch each other;
// side parts (solar cells, wings, aerials) lie flat against a hull and face away from it.
import { GRID, rowsOf, isRadial, rowFloors, commandPart } from './design.js';

export const GAP = 0.08; // m between neighbouring hulls
const SLOT = 1; // radius assumed for a column with no hull in it
const CENTRE = Math.floor(GRID.width / 2);
const COLLAR = 0.7; // engines taper: side parts hold on to the ring at their top

// Outer radius of a hull part at a height, 0 at its bottom and 1 at its top.
export const radiusAt = (part, t) => part.r + ((part.top ?? part.r) - part.r) * Math.max(0, Math.min(1, t));

// The x position of every grid column, so that neighbouring hulls touch.
export function columns(catalog, cells, axis) {
  const radius = Array.from({ length: GRID.width }, (_, x) => cells.reduce((most, c) => {
    const part = catalog.parts[c.id];
    return c.x === x && !isRadial(catalog, c.id) ? Math.max(most, part.r, part.top ?? 0) : most;
  }, 0) || SLOT);
  const at = [];
  at[axis] = 0;
  for (let x = axis + 1; x < GRID.width; x++) at[x] = at[x - 1] + radius[x - 1] + GAP + radius[x];
  for (let x = axis - 1; x >= 0; x--) at[x] = at[x + 1] - radius[x + 1] - GAP - radius[x];
  return at;
}

// Turns the hull faces into directions: a side part is modelled facing +x and turned by `yaw`.
const RIGHT = 0, LEFT = Math.PI, FRONT = -Math.PI / 2;

// Places every cell. Returns { parts, struts, columns, axis }.
// A part: { cell, id, x, y, z, h, yaw, face, r, slope }, with (x, y, z) the bottom centre of a
// hull part, or for a side part the foot of its mount on the hull surface.
// `floor` gives the row heights; with `cap` a hull part never grows beyond its own height.
export function mount(catalog, cells, { floor = rowFloors(catalog, cells), cap = false } = {}) {
  const axis = commandPart(catalog, cells)?.x ?? CENTRE;
  const xs = columns(catalog, cells, axis);
  const hull = new Map();
  for (const c of cells) {
    if (isRadial(catalog, c.id)) continue;
    for (let i = 0; i < rowsOf(catalog, c.id); i++) hull.set(`${c.x},${c.y + i}`, c);
  }
  const span = (c) => {
    const y = floor[c.y];
    let h = floor[c.y + rowsOf(catalog, c.id)] - y;
    if (cap) h = Math.min(h, catalog.parts[c.id].h);
    return { y, h };
  };
  const radiusOn = (c, y) => {
    const s = span(c);
    return radiusAt(catalog.parts[c.id], s.h ? (y - s.y) / s.h : 1);
  };

  // A side part on the flank (or front) of `host`, in the row of `cell`.
  function against(cell, host, face, yaw) {
    const part = catalog.parts[host.id];
    const base = span(host);
    let y = floor[cell.y];
    const h = floor[cell.y + 1] - y || 1;
    if (part.collar) y = base.y + Math.max(0, base.h - COLLAR) - Math.max(0, h - COLLAR) / 2;
    const low = part.collar ? part.r : radiusOn(host, y), high = part.collar ? part.r : radiusOn(host, y + h);
    const r = (low + high) / 2;
    const front = yaw === FRONT;
    return {
      x: xs[host.x] + (front ? 0 : Math.cos(yaw) * r), y, z: front ? r : 0,
      // Turned round to the left, a model shows its back to the front: `mirror` says so.
      h, yaw, face, r, slope: (high - low) / h, mirror: yaw === LEFT,
    };
  }

  function side(cell) {
    const rows = rowsOf(catalog, cell.id);
    const below = hull.get(`${cell.x},${cell.y - 1}`), above = hull.get(`${cell.x},${cell.y + rows}`);
    const flanks = [hull.get(`${cell.x - 1},${cell.y}`), hull.get(`${cell.x + 1},${cell.y}`)].filter(Boolean);
    if (below && !above) {
      const base = span(below);
      return {
        x: xs[cell.x], y: base.y + base.h, z: 0, h: 1, yaw: RIGHT, face: 'top',
        r: radiusAt(catalog.parts[below.id], 1), slope: 0,
      };
    }
    if (flanks.length === 1) return against(cell, flanks[0], 'side', cell.x > flanks[0].x ? RIGHT : LEFT);
    // Between two hulls, or inside a stack: on the front.
    if (flanks.length === 2) {
      return against(cell, flanks.sort((a, b) => Math.abs(a.x - axis) - Math.abs(b.x - axis))[0], 'side', FRONT);
    }
    const near = below ?? above;
    if (near) {
      const r = radiusAt(catalog.parts[near.id], below ? 1 : 0);
      return { x: xs[cell.x], y: floor[cell.y], z: r, h: 1, yaw: FRONT, face: 'side', r, slope: 0 };
    }
    // Not attached to anything yet.
    return { x: xs[cell.x], y: floor[cell.y], z: 0, h: floor[cell.y + 1] - floor[cell.y] || 1, yaw: RIGHT, face: 'side', r: 0, slope: 0 };
  }

  const parts = cells.map((cell) => {
    const part = catalog.parts[cell.id];
    const named = { cell, id: cell.id };
    // Landing legs always stand around the base, wherever they were put.
    if (cell.id === 'legs') return { ...named, x: xs[cell.x], y: floor[cell.y], z: 0, h: 0, yaw: 0, face: 'legs', r: 0, slope: 0 };
    if (isRadial(catalog, cell.id)) return { ...named, ...side(cell) };
    const { y, h } = span(cell);
    return { ...named, x: xs[cell.x], y, z: 0, h, yaw: 0, face: 'stack', r: part.r, slope: 0 };
  });

  // Short braces where two hulls stand side by side.
  const struts = [];
  const braced = new Set();
  for (const [key, a] of hull) {
    const [x, y] = key.split(',').map(Number);
    const b = hull.get(`${x + 1},${y}`);
    if (!b) continue;
    const pair = `${cells.indexOf(a)}-${cells.indexOf(b)}`;
    if (braced.has(pair)) continue;
    braced.add(pair);
    const low = Math.max(span(a).y, span(b).y), high = Math.min(span(a).y + span(a).h, span(b).y + span(b).h);
    for (const t of [0.25, 0.75]) {
      const at = low + (high - low) * t;
      const from = xs[a.x] + radiusOn(a, at), to = xs[b.x] - radiusOn(b, at);
      if (to - from > 0.02) struts.push({ cell: a, from: [from - 0.04, at, 0], to: [to + 0.04, at, 0] });
    }
  }
  return { parts, struts, columns: xs, axis };
}

// Where the lowest hulls stand and how wide they are, for the landing legs.
export function footprint(parts) {
  const hulls = parts.filter((p) => p.face === 'stack');
  const low = Math.min(...hulls.map((p) => p.y));
  return hulls.filter((p) => p.y < low + 0.1).map(({ x, r }) => ({ x, r }));
}
