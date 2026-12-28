// Detailed part models, built in code. Every part is a list of coloured triangles,
// so a whole ship can be merged into one mesh (one draw call).
import * as THREE from '../../vendor/three/three.min.js';

const WHITE = 0xe8ecf4, GREY = 0xaab3c5, DARK = 0x333a48, METAL = 0x6b7385, GOLD = 0xc99a3f, CHROME = 0xd3d9e4;
const FOIL = 0xd9ae55, FOIL_DIM = 0xb98a34, CELL = 0x1f4a8c, CELL_LIGHT = 0x2a5aa0, GLASS = 0x12284a, BLACK = 0x15171d;
const RED = 0xd9534f, ORANGE = 0xff9f43, CREAM = 0xf2eee6, SIGNAL = 0xff6b5e, GREEN = 0x6bff9e;

// How each colour takes the light: [metalness, roughness]. Everything else is paint.
const FINISH = new Map([
  [GREY, [0.7, 0.38]], [DARK, [0.5, 0.55]], [METAL, [0.85, 0.34]], [GOLD, [0.9, 0.32]], [CHROME, [1, 0.14]],
  [FOIL, [0.95, 0.3]], [FOIL_DIM, [0.95, 0.45]], [CELL, [0.4, 0.18]], [CELL_LIGHT, [0.4, 0.18]],
  [GLASS, [0.3, 0.05]], [BLACK, [0.2, 0.85]],
  [0x7b859c, [0.9, 0.3]], [0x8b94aa, [0.9, 0.28]], [0x808aa2, [0.9, 0.3]], [0xa08c70, [0.9, 0.36]],
  [0x5c3a22, [0, 0.95]], [0x74492a, [0, 0.9]], [0x6a4026, [0, 0.95]],
]);
const PAINT = [0.08, 0.48];

const colours = new Map();
const colour = (hex) => colours.get(hex) ?? colours.set(hex, new THREE.Color(hex)).get(hex);
const vector = (p) => new THREE.Vector3(...p);
const UP = new THREE.Vector3(0, 1, 0), OUT = new THREE.Vector3(0, 0, 1);
const toward = (from, to) => new THREE.Quaternion().setFromUnitVectors(from, vector(to).normalize());

// A piece: { position, normal, color, finish } as flat arrays.
function piece(geometry, hex, { at = [0, 0, 0], turn = [0, 0, 0], quat, flat } = {}) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  if (flat) g.computeVertexNormals();
  const rotation = quat ?? new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn));
  g.applyMatrix4(new THREE.Matrix4().compose(vector(at), rotation, new THREE.Vector3(1, 1, 1)));
  const position = g.attributes.position.array;
  const normal = g.attributes.normal.array;
  const c = colour(hex);
  const [metal, rough] = FINISH.get(hex) ?? PAINT;
  const color = new Float32Array(position.length);
  const finish = new Float32Array((position.length / 3) * 2);
  for (let i = 0; i < color.length; i += 3) { color[i] = c.r; color[i + 1] = c.g; color[i + 2] = c.b; }
  for (let i = 0; i < finish.length; i += 2) { finish[i] = metal; finish[i + 1] = rough; }
  return { position, normal, color, finish };
}

export const box = (w, h, d, hex, at, turn) => piece(new THREE.BoxGeometry(w, h, d), hex, { at, turn });
export const tube = (top, bottom, h, hex, at, turn, sides = 24) =>
  piece(new THREE.CylinderGeometry(top, bottom, h, sides), hex, { at, turn });
const ball = (r, hex, at, detail = 14) => piece(new THREE.SphereGeometry(r, detail, Math.ceil(detail * 0.7)), hex, { at });
// A flat ring lying around the upright axis.
const ring = (r, thick, hex, y, at = [0, 0, 0], sides = 32) =>
  piece(new THREE.TorusGeometry(r, thick, 5, sides), hex, { at: [at[0], at[1] + y, at[2]], turn: [Math.PI / 2, 0, 0] });

const lathe = (points, sides, from, length) =>
  new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), sides, from, length);
// A turned shape from [radius, height, colour] points; every step keeps a crisp edge.
function revolve(profile, sides = 40, options) {
  return profile.slice(1).map(([r, y, hex], i) => piece(lathe([profile[i], [r, y]], sides), hex, options));
}
// A turned shape in one colour with a smooth surface.
const smooth = (points, hex, sides = 40, options) => piece(lathe(points, sides), hex, options);

// A rod between two points.
export function rod(from, to, radius, hex) {
  const a = vector(from), b = vector(to);
  const g = new THREE.CylinderGeometry(radius, radius, a.distanceTo(b), 8);
  return piece(g, hex, { quat: toward(UP, b.clone().sub(a).toArray()), at: a.add(b).multiplyScalar(0.5).toArray() });
}
// A bent pipe through some points.
const pipe = (points, radius, hex) => piece(new THREE.TubeGeometry(
  new THREE.CatmullRomCurve3(points.map(vector), false, 'catmullrom', 0.2), points.length * 5, radius, 6), hex);

const around = (n, make, from = 0) => Array.from({ length: n }, (_, i) => make(from + (i / n) * Math.PI * 2, i)).flat();
// The point at azimuth `a` (from the front towards the right) on a circle of radius `r`.
const polar = (a, r, y) => [Math.sin(a) * r, y, Math.cos(a) * r];

function tank(r, h, body, band) {
  const skin = r - 0.035;
  const sections = Math.max(1, Math.round((h - 0.4) / 0.9));
  const bandHeight = Math.min(0.26, h * 0.15);
  return [
    ...revolve([[0, 0], [r - 0.18, 0, BLACK], [r - 0.05, 0.03, DARK], [r, 0.07, METAL], [r, 0.18, GREY], [skin, 0.2, GREY],
      [skin, h - 0.2, body], [r, h - 0.18, GREY], [r, h - 0.07, GREY], [r - 0.05, h - 0.03, METAL], [r - 0.18, h, DARK], [0, h, DARK]], 48),
    ...Array.from({ length: sections - 1 }, (_, i) => ring(skin, 0.015, GREY, 0.2 + ((i + 1) * (h - 0.4)) / sections)),
    piece(new THREE.CylinderGeometry(skin + 0.008, skin + 0.008, bandHeight, 48, 1, true), band, { at: [0, h - 0.34 - bandHeight / 2, 0] }),
    ...around(24, (a) => [0.125, h - 0.125].map((y) => box(0.05, 0.05, 0.03, CHROME, polar(a, r + 0.008, y), [0, a, 0]))),
    // Feed lines down the back, bending into the tank at both ends.
    pipe([[-0.2, h - 0.12, -skin + 0.08], [-0.2, h - 0.3, -skin - 0.09], [-0.2, 0.32, -skin - 0.09], [-0.2, 0.14, -skin + 0.08]], 0.065, METAL),
    pipe([[0.1, h - 0.14, -skin + 0.05], [0.1, h - 0.34, -skin - 0.06], [0.1, 0.34, -skin - 0.06], [0.1, 0.16, -skin + 0.05]], 0.032, GOLD),
    ...Array.from({ length: sections + 1 }, (_, i) => box(0.52, 0.055, 0.12, DARK, [-0.05, 0.34 + (i * (h - 0.68)) / sections, -skin - 0.05])),
    // An access hatch and a vent.
    box(0.36, 0.46, 0.04, GREY, polar(2.25, skin, h * 0.36), [0, 2.25, 0]),
    box(0.28, 0.38, 0.06, body, polar(2.25, skin, h * 0.36), [0, 2.25, 0]),
    rod(polar(-2.2, skin - 0.02, h * 0.62), polar(-2.2, skin + 0.1, h * 0.62), 0.07, METAL),
  ];
}

// An engine bell from the throat at height `top` down to the exit at y = 0, centred at (x, z).
function bell(throat, exit, top, { x = 0, z = 0, hex = 0x8b94aa, ribs = [0.4, 0.68], sides = 28 } = {}) {
  const at = [x, 0, z];
  const radius = (t) => throat + (exit - throat) * t ** 0.62; // t: 0 at the throat, 1 at the exit
  const profile = (scale) => Array.from({ length: 8 }, (_, i) => [radius(1 - i / 7) * scale, (i / 7) * top]);
  return [
    smooth(profile(1), hex, sides, { at }),
    smooth(profile(0.94), BLACK, sides, { at }),
    ...ribs.map((t) => ring(radius(t) + 0.008, 0.022, METAL, (1 - t) * top, at, sides)),
    ring(exit - 0.012, 0.032, CHROME, 0.025, at, sides),
  ];
}

// The ring on top of an engine, which the tank sits on.
const collar = (r, y, h) => [
  ...revolve([[0, y + h], [r - 0.03, y + h, DARK], [r, y + h - 0.03, METAL], [r, y + 0.04, DARK], [r - 0.07, y, METAL], [0.45, y - 0.02, DARK]], 48),
  ...around(28, (a) => [box(0.055, 0.055, 0.035, CHROME, polar(a, r + 0.008, y + h / 2), [0, a, 0])]),
];

// Body-mounted solar cells: a curved plate that follows the hull.
function cellsOnHull(h, r, slope) {
  const R = r || 1.2;
  const tall = Math.max(0.45, Math.min(1.5, h - 0.14));
  const half = Math.min(0.85, 0.9 / R); // angle to each side
  const arc = (lift, y0, y1, from, to, hex) => {
    const at = (y) => R + slope * (y - h / 2) + lift;
    const g = new THREE.CylinderGeometry(at(y1), at(y0), y1 - y0, 6, 1, true, Math.PI / 2 + from, to - from);
    return piece(g, hex, { at: [-R, (y0 + y1) / 2, 0] });
  };
  const low = h / 2 - tall / 2, width = (2 * half) / 3, rows = tall > 0.9 ? 3 : 2;
  const pieces = [arc(0.025, low - 0.05, low + tall + 0.05, -half - 0.04, half + 0.04, GREY)];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < rows; j++) {
      pieces.push(arc(0.05, low + (j * tall) / rows + 0.015, low + ((j + 1) * tall) / rows - 0.015,
        -half + i * width + 0.014, -half + (i + 1) * width - 0.014, (i + j) % 2 ? CELL : CELL_LIGHT));
    }
  }
  return pieces;
}

// One folding panel, `long` by `tall`, standing at `at` and turned by `yaw`.
function panel(long, tall, at, yaw) {
  const quat = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
  const local = (x, y, z) => vector([x, y, z]).applyQuaternion(quat).add(vector(at)).toArray();
  const plate = (w, h, d, hex, where) => piece(new THREE.BoxGeometry(w, h, d), hex, { at: where, quat });
  const pieces = [plate(long - 0.03, tall, 0.035, CHROME, at), plate(long - 0.12, tall - 0.09, 0.01, FOIL_DIM, local(0, 0, -0.022))];
  const w = (long - 0.12) / 3, h = (tall - 0.09) / 4;
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 4; j++) {
      pieces.push(plate(w - 0.022, h - 0.022, 0.012, (i + j) % 2 ? CELL : CELL_LIGHT,
        local((i - 1) * w, (j - 1.5) * h, 0.022)));
    }
  }
  return pieces;
}

// A concertina wing from the hull at (x0, y), going to `dir`, opened by `open` (0 to 1).
// `mirror`: the wing will be turned round, so its cells go on the other face.
function wing(x0, y, dir, open, mirror = false) {
  const long = 1.1, tall = 1.35;
  const fold = (1 - open) * (Math.PI / 2 - 0.05);
  const boom = 0.1 + 0.45 * open;
  const pieces = [
    box(0.07, 0.56, 0.4, METAL, [x0 + dir * 0.035, y, 0]),
    rod([x0, y, 0], [x0 + dir * boom, y, 0], 0.06, GREY),
    rod([x0, y + 0.24, 0], [x0 + dir * boom, y + 0.02, 0], 0.022, CHROME),
    rod([x0, y - 0.24, 0], [x0 + dir * boom, y - 0.02, 0], 0.022, CHROME),
  ];
  let x = x0 + dir * boom, z = (-Math.sin(fold) * long) / 2;
  for (let i = 0; i < 4; i++) {
    const turn = i % 2 ? -fold : fold;
    const dx = Math.cos(turn) * long * dir, dz = Math.sin(turn) * long;
    // The panels are symmetrical, so their cells can face the same way on both wings.
    pieces.push(...panel(long, tall, [x + dx / 2, y, z + dz / 2], Math.atan2(-dz * dir, dx * dir) + (mirror ? Math.PI : 0)),
      rod([x, y - tall / 2, z], [x, y + tall / 2, z], 0.028, METAL));
    x += dx;
    z += dz;
  }
  pieces.push(rod([x, y - tall / 2, z], [x, y + tall / 2, z], 0.028, METAL), ball(0.05, SIGNAL, [x, y + tall / 2 + 0.03, z], 8));
  return pieces;
}

const MODELS = {
  tankSmall: ({ h }) => tank(1.2, h, WHITE, 0x2f4f86),
  tankLarge: ({ h }) => tank(1.4, h, 0xd7dce6, 0xd9772f),
  booster: ({ h }) => [
    ...collar(1.3, h - 0.28, 0.28),
    smooth([[0.25, h - 0.68], [0.37, h - 0.57], [0.37, h - 0.43], [0.2, h - 0.3]], METAL),
    ring(0.37, 0.035, GOLD, h - 0.5),
    ...bell(0.25, 1.12, h - 0.66),
    ...[-1, 1].flatMap((d) => [
      ball(0.17, METAL, [d * 0.66, h - 0.48, 0]),
      pipe([[d * 0.66, h - 0.32, 0], [d * 0.66, h - 0.48, 0], [d * 0.52, h - 0.62, 0], [d * 0.34, h - 0.58, 0]], 0.065, GOLD),
      pipe([[d * 0.66, h - 0.48, 0.1], [d * 0.45, h - 0.4, 0.4], [0.1 * d, h - 0.36, 0.34], [0, h - 0.44, 0.34]], 0.04, CHROME),
      // Actuators that swivel the bell.
      rod([d * 0.14, h - 0.32, -0.9], [d * 0.08, h - 0.9, -0.66], 0.055, GREY),
    ]),
    ...around(4, (a) => [rod(polar(a, 1.08, h - 0.3), polar(a, 0.36, h - 0.56), 0.055, METAL)], Math.PI / 4),
  ],
  heavy: ({ h }) => [
    ...collar(1.45, h - 0.34, 0.34),
    box(2.5, 0.12, 0.2, METAL, [0, h - 0.44, 0]), box(0.2, 0.12, 2.5, METAL, [0, h - 0.44, 0]),
    tube(0.3, 0.3, 0.5, GREY, [0, h - 0.72, 0]), ball(0.3, METAL, [0, h - 0.98, 0]),
    ...around(4, (a) => {
      const [x, , z] = polar(a, 0.7, 0);
      return [
        smooth([[0.18, h - 0.94], [0.26, h - 0.82], [0.26, h - 0.66], [0.12, h - 0.5]], METAL, 24, { at: [x, 0, z] }),
        ...bell(0.18, 0.6, h - 0.92, { x, z, sides: 28 }),
        pipe([[0, h - 0.98, 0], [x * 0.45, h - 0.68, z * 0.45], [x * 0.85, h - 0.66, z * 0.85], [x, h - 0.74, z]], 0.06, GOLD),
      ];
    }, Math.PI / 4),
    ...around(8, (a) => [rod(polar(a, 1.32, h - 0.34), polar(a, 0.34, h - 0.8), 0.05, CHROME)], Math.PI / 8),
  ],
  vacuum: ({ h }) => [
    ...collar(1.2, h - 0.13, 0.13),
    smooth([[0.19, h - 0.38], [0.29, h - 0.3], [0.29, h - 0.2], [0.16, h - 0.14]], METAL),
    // A long bell whose lower part is a thinner extension.
    smooth([[0.9, 0], [0.82, h * 0.1], [0.7, h * 0.22], [0.58, h * 0.34]], 0xa08c70),
    smooth([[0.58, h * 0.34], [0.43, h * 0.47], [0.27, h * 0.57], [0.19, h - 0.37]], 0x808aa2),
    smooth([[0.855, 0.01], [0.77, h * 0.1], [0.66, h * 0.22], [0.54, h * 0.34], [0.39, h * 0.47], [0.23, h * 0.57], [0.15, h - 0.37]], BLACK),
    ring(0.88, 0.028, CHROME, 0.02), ring(0.59, 0.026, METAL, h * 0.34), ring(0.77, 0.014, METAL, h * 0.15),
    ...around(3, (a) => [
      ball(0.23, FOIL, polar(a, 0.76, h - 0.34)),
      ring(0.235, 0.018, METAL, h - 0.34, polar(a, 0.76, 0), 24),
      pipe([polar(a, 0.76, h - 0.14), polar(a + 0.3, 0.55, h - 0.12), polar(a + 0.6, 0.24, h - 0.22)], 0.04, CHROME),
    ], Math.PI / 6),
  ],
  pod: ({ h }) => {
    const top = h * 0.86;
    const radius = (y) => {
      const t = (y - 0.14) / (top - 0.14);
      return 1.22 - 0.56 * t + 0.045 * Math.sin(Math.PI * t);
    };
    // Something round or square set into the sloping skin, facing outwards.
    const fitted = (a, y, lift, geometry, hex) => {
      const phi = Math.atan(0.56 / (top - 0.14));
      const normal = [Math.sin(a) * Math.cos(phi), Math.sin(phi), Math.cos(a) * Math.cos(phi)];
      const at = polar(a, radius(y), y).map((v, i) => v + normal[i] * lift);
      return piece(geometry, hex, { at, quat: toward(OUT, normal) });
    };
    const window = (a, size) => [
      fitted(a, h * 0.53, 0.02, new THREE.TorusGeometry(size, 0.04, 5, 20), CHROME),
      fitted(a, h * 0.53, 0.022, new THREE.CircleGeometry(size, 24), GLASS),
    ];
    return [
      ...revolve([[0, 0], [1.16, 0, BLACK], [1.23, 0.06, DARK], [radius(0.14), 0.14, DARK]], 48),
      smooth(Array.from({ length: 9 }, (_, i) => { const y = 0.14 + (i / 8) * (top - 0.14); return [radius(y), y]; }), CREAM, 48),
      ...revolve([[radius(top), top], [0.55, h * 0.93, CREAM], [0.34, h * 0.95, DARK], [0.3, h, METAL], [0, h, DARK]]),
      ring(1.225, 0.045, ORANGE, 0.15),
      ring(radius(top), 0.032, ORANGE, top),
      ring(radius(h * 0.3) + 0.002, 0.014, GREY, h * 0.3),
      ...window(0, 0.2), ...window(0.56, 0.14), ...window(-0.56, 0.14),
      // The hatch at the back.
      fitted(Math.PI, h * 0.45, 0.012, new THREE.TorusGeometry(0.38, 0.032, 6, 4).rotateZ(Math.PI / 4), METAL),
      fitted(Math.PI, h * 0.45, 0.02, new THREE.BoxGeometry(0.4, 0.05, 0.05), CHROME),
      // Thruster blocks on both sides.
      ...[-Math.PI / 2, Math.PI / 2].flatMap((a) => [
        fitted(a, h * 0.34, 0.04, new THREE.BoxGeometry(0.34, 0.26, 0.12), DARK),
        ...[-0.09, 0.09].map((d) => fitted(a + d, h * 0.34, 0.12, new THREE.CylinderGeometry(0.03, 0.055, 0.09, 10).rotateX(-Math.PI / 2), CHROME)),
      ]),
      // Grab rails.
      ...[-0.42, 0.42].map((d) => rod(polar(Math.PI + d, radius(h * 0.28) + 0.07, h * 0.28), polar(Math.PI + d, radius(h * 0.66) + 0.07, h * 0.66), 0.022, CHROME)),
    ];
  },
  // An eight-sided satellite bus wrapped in gold foil.
  probe: ({ h }) => {
    const face = 0.96 * Math.cos(Math.PI / 8); // from the axis to the middle of a side
    const on = (a, y, lift, geometry, hex, turn = 0) => piece(geometry, hex, {
      at: polar(a, face + lift, y),
      quat: new THREE.Quaternion().setFromAxisAngle(UP, a).multiply(new THREE.Quaternion().setFromAxisAngle(OUT, turn)),
    });
    const mid = h / 2;
    return [
      piece(new THREE.CylinderGeometry(0.96, 0.96, h - 0.14, 8), FOIL, { at: [0, mid, 0], turn: [0, Math.PI / 8, 0], flat: true }),
      tube(1.02, 1.02, 0.07, METAL, [0, 0.035, 0], [0, Math.PI / 8, 0], 8),
      tube(1.02, 1.02, 0.07, METAL, [0, h - 0.035, 0], [0, Math.PI / 8, 0], 8),
      ...around(8, (a) => [rod(polar(a + Math.PI / 8, 0.985, 0.07), polar(a + Math.PI / 8, 0.985, h - 0.07), 0.028, CHROME)]),
      // Creases in the foil.
      ...around(8, (a, i) => [
        on(a, mid + (i % 3 - 1) * 0.07, 0.004, new THREE.BoxGeometry(0.5, 0.05, 0.008), FOIL_DIM, (i % 2 ? 0.28 : -0.22)),
      ]),
      // Camera, star sensor, radiator and status lights.
      on(0, mid, 0.05, new THREE.CylinderGeometry(0.15, 0.17, 0.12, 24).rotateX(Math.PI / 2), DARK),
      on(0, mid, 0.115, new THREE.TorusGeometry(0.11, 0.022, 5, 20), CHROME),
      on(0, mid, 0.113, new THREE.CircleGeometry(0.1, 24), GLASS),
      on(Math.PI / 2, mid, 0.09, new THREE.CylinderGeometry(0.07, 0.11, 0.2, 16).rotateX(Math.PI / 2), BLACK),
      on(Math.PI, mid, 0.015, new THREE.BoxGeometry(0.56, h - 0.24, 0.03), WHITE),
      ...[-0.18, -0.06, 0.06, 0.18].map((x) => on(Math.PI, mid + x * (h / 0.6) * 0.8, 0.035, new THREE.BoxGeometry(0.52, 0.024, 0.014), GREY)),
      on(-Math.PI / 2, mid, 0.02, new THREE.BoxGeometry(0.34, 0.2, 0.04), DARK),
      ball(0.035, GREEN, polar(-Math.PI / 2 + 0.09, face + 0.05, mid), 8),
      ball(0.035, SIGNAL, polar(-Math.PI / 2 - 0.09, face + 0.05, mid), 8),
      // Small thrusters at the corners.
      ...around(4, (a) => [
        rod(polar(a, 0.94, mid), polar(a, 1.06, mid), 0.06, DARK),
        piece(new THREE.CylinderGeometry(0.02, 0.055, 0.1, 10), CHROME, { at: polar(a, 1.1, mid), quat: toward(UP, polar(a, -1, 0)) }),
      ], Math.PI / 8),
      ...revolve([[0.6, h - 0.01], [0.55, h + 0.012, METAL], [0.42, h, DARK]], 32),
    ];
  },
  nose: ({ h }) => {
    const radius = (t) => 1.19 * (1 - t ** 1.7) ** 0.8; // t: 0 at the base, 1 at the tip
    const shape = (from, to, hex) => smooth(Array.from({ length: 8 }, (_, i) => {
      const t = from + (i / 7) * (to - from);
      return [Math.max(0.001, radius(t)), 0.1 + t * (h - 0.1)];
    }), hex, 48);
    return [
      ...revolve([[0, 0], [1.2, 0, BLACK], [1.2, 0.1, METAL]], 48),
      shape(0, 0.56, WHITE), shape(0.56, 1, RED),
      ring(radius(0.56) + 0.004, 0.022, CHROME, 0.1 + 0.56 * (h - 0.1)),
      rod([0, h - 0.05, 0], [0, h + 0.22, 0], 0.03, CHROME),
    ];
  },
  gasTank: ({ h }) => {
    const size = Math.min(0.32, h * 0.48);
    return [
      ...revolve([[0, 0], [1.14, 0, DARK], [1.14, 0.08, METAL], [0.6, 0.08, DARK], [0.6, h - 0.06, DARK], [1.14, h - 0.06, DARK], [1.14, h, METAL], [0, h, DARK]]),
      ...around(6, (a) => [
        ball(size, FOIL, polar(a, 0.84, h / 2), 20),
        ring(size + 0.006, 0.022, METAL, h / 2, polar(a, 0.84, 0), 24),
        rod(polar(a + Math.PI / 6, 1.1, 0.04), polar(a + Math.PI / 6, 1.1, h - 0.04), 0.045, CHROME),
      ]),
      ring(0.66, 0.035, GOLD, h / 2),
    ];
  },
  shield: ({ h }) => [
    ...Array.from({ length: 24 }, (_, i) => piece(lathe([[0, -0.12], [0.8, -0.06], [1.32, h * 0.3], [1.36, h * 0.7]], 2,
      (i / 24) * Math.PI * 2, Math.PI / 12), i % 2 ? 0x74492a : 0x6a4026)),
    ...revolve([[1.36, h * 0.7], [1.2, h, DARK], [0, h, DARK]], 48),
    ring(1.35, 0.035, METAL, h * 0.62),
    ring(0.8, 0.012, 0x5c3a22, -0.06),
  ],
  decoupler: ({ h }) => [
    ...revolve([[0, 0], [1.4, 0, DARK], [1.43, 0.035, METAL], [1.38, 0.06, DARK], [1.38, h - 0.06, DARK], [1.43, h - 0.035, DARK], [1.4, h, METAL], [0, h, DARK]], 48),
    ...around(24, (a) => [box(0.11, h * 0.56, 0.02, 0xf2c14e, polar(a, 1.382, h / 2), [0, a, 0.6])]),
    ...around(6, (a) => [rod(polar(a, 1.43, 0.02), polar(a, 1.43, h - 0.02), 0.055, CHROME)], Math.PI / 24),
  ],
  port: ({ h }) => [
    ...revolve([[0, 0], [0.9, 0, DARK], [0.76, h * 0.4, GREY], [0.56, h * 0.4, METAL], [0.55, h * 0.8, WHITE], [0.42, h * 0.8, CHROME], [0.2, h * 0.5, BLACK], [0, h * 0.5, BLACK]]),
    ring(0.55, 0.055, 0x8fd3ff, h * 0.8),
    ...around(3, (a) => [box(0.14, 0.3, 0.06, CHROME, polar(a, 0.46, h * 0.93), [-0.32, a, 0])]),
    ...around(6, (a) => [box(0.1, 0.1, 0.16, DARK, polar(a, 0.64, h * 0.46), [0, a, 0])], Math.PI / 6),
    ...[-1, 1].map((d) => ball(0.045, d > 0 ? GREEN : SIGNAL, [d * 0.68, h * 0.46, 0.2], 8)),
  ],
  // A drum with a hatch on each of four sides, for more modules to hold on to.
  hub: ({ h }) => [
    ...revolve([[0, 0], [0.95, 0, DARK], [1.3, 0.22, GREY], [1.3, h - 0.22, WHITE], [0.95, h, GREY], [0, h, DARK]], 48),
    ring(1.31, 0.04, GOLD, 0.26), ring(1.31, 0.04, GOLD, h - 0.26),
    ...around(4, (a) => {
      const out = [Math.sin(a), 0, Math.cos(a)];
      const disc = (r, lift, deep, hex) => piece(new THREE.CylinderGeometry(r, r, deep, 24), hex,
        { at: polar(a, 1.3 + lift, h / 2), quat: toward(UP, out) });
      return [disc(0.55, 0.02, 0.1, METAL), disc(0.44, 0.08, 0.04, DARK), disc(0.16, 0.11, 0.03, 0x8fd3ff),
        piece(new THREE.TorusGeometry(0.5, 0.045, 5, 20), CHROME, { at: polar(a, 1.38, h / 2), turn: [0, a, 0] })];
    }),
  ],
  // A white pressure hull with a ring of windows.
  habitat: ({ h }) => [
    ...revolve([[0, 0], [1.1, 0, DARK], [1.45, 0.24, GREY], [1.45, h - 0.24, WHITE], [1.1, h, GREY], [0, h, DARK]], 48),
    ring(1.46, 0.035, GOLD, 0.45), ring(1.46, 0.03, METAL, h - 0.45),
    ...around(8, (a) => [
      piece(new THREE.TorusGeometry(0.2, 0.04, 5, 16), CHROME, { at: polar(a, 1.455, h * 0.6), turn: [0, a, 0] }),
      piece(new THREE.CircleGeometry(0.19, 20), GLASS, { at: polar(a, 1.462, h * 0.6), turn: [0, a, 0] }),
      box(0.42, 0.3, 0.04, FOIL_DIM, polar(a + Math.PI / 8, 1.44, h * 0.33), [0, a + Math.PI / 8, 0]),
    ]),
    ...around(4, (a) => [rod(polar(a, 1.54, 0.5), polar(a, 1.54, h - 0.5), 0.028, CHROME),
      rod(polar(a, 1.43, 0.55), polar(a, 1.55, 0.55), 0.02, CHROME), rod(polar(a, 1.43, h - 0.55), polar(a, 1.55, h - 0.55), 0.02, CHROME)], Math.PI / 4),
  ],
  chute: ({ h }) => [
    ...revolve([[0, 0], [0.62, 0, DARK], [0.62, 0.1, METAL], [0.55, 0.13, DARK], [0.52, h * 0.5, GREY], [0.5, h * 0.56, METAL], [0.3, h * 0.88, RED], [0, h, RED]]),
    ...around(4, (a) => [rod(polar(a, 0.6, 0.04), polar(a, 0.29, h * 0.9), 0.03, WHITE), box(0.1, 0.14, 0.06, CHROME, polar(a, 0.54, h * 0.3), [0, a, 0])]),
    ring(0.5, 0.022, CHROME, h * 0.56),
  ],
  battery: ({ h }) => [
    ...revolve([[0, 0], [1.14, 0, DARK], [1.18, 0.04, METAL], [1.08, 0.07, DARK], [1.08, h - 0.07, DARK], [1.18, h - 0.04, DARK], [1.14, h, METAL], [0, h, DARK]], 48),
    ...around(12, (a, i) => [
      box(0.46, h - 0.2, 0.12, 0x3f7f55, polar(a, 1.11, h / 2), [0, a, 0]),
      box(0.38, h - 0.3, 0.03, 0x6bbf7a, polar(a, 1.17, h / 2), [0, a, 0]),
      ball(0.025, i % 4 ? GREEN : ORANGE, polar(a, 1.19, h * 0.68), 6),
    ]),
    ring(1.1, 0.028, GOLD, h - 0.09), ring(1.1, 0.028, GOLD, 0.09),
  ],
  solar: ({ face, h, r, slope }) => {
    if (face !== 'top') return cellsOnHull(h, r, slope);
    return [
      box(1.5, 0.05, 1.2, GREY, [0, 0.07, 0]),
      ...[-1, 0, 1].flatMap((i) => [-1, 1].map((j) => box(0.45, 0.03, 0.55, (i + j) % 2 ? CELL : CELL_LIGHT, [i * 0.48, 0.105, j * 0.29]))),
      ...[-1, 1].map((i) => rod([i * 0.4, 0, 0], [i * 0.5, 0.06, 0], 0.04, METAL)),
    ];
  },
  solarWing: ({ face, h, open, mirror }) => (face === 'top'
    ? [rod([0, 0, 0], [0, 0.8, 0], 0.08, GREY), ...wing(0, 0.8, 1, open), ...wing(0, 0.8, -1, open)]
    : wing(0, h / 2, 1, open, mirror)),
  antenna: ({ face, h }) => {
    const top = face === 'top';
    const x = top ? 0 : 0.34, y = top ? 0 : Math.min(h, 1.6) * 0.2;
    return [
      ...(top ? [tube(0.18, 0.24, 0.08, METAL, [0, 0.04, 0])] : [
        box(0.06, 0.46, 0.34, METAL, [0.03, y + 0.24, 0]),
        rod([0.04, y + 0.08, 0], [x, y + 0.16, 0], 0.045, GREY), rod([0.04, y + 0.42, 0], [x, y + 0.5, 0], 0.045, GREY),
      ]),
      rod([x, y, 0], [x, y + 2.1, 0], 0.035, CHROME),
      rod([x, y, 0], [x, y + 0.66, 0], 0.08, DARK),
      ...[0.74, 0.8, 0.86].map((d) => ring(0.06, 0.016, GOLD, y + d, [x, 0, 0], 16)),
      ...[1.25, 1.6, 1.92].map((d, i) => rod([x, y + d, -0.36 + i * 0.08], [x, y + d, 0.36 - i * 0.08], 0.022, GREY)),
      ball(0.075, SIGNAL, [x, y + 2.14, 0], 10),
    ];
  },
  dish: ({ face, h }) => {
    const R = 0.95, f = 0.5, depth = (R * R) / (4 * f);
    const top = face === 'top';
    const centre = top ? [0, 0.8, 0] : [0.74, h / 2, 0];
    const axis = vector(top ? [0.35, 1, 0] : [1, 0.35, 0]).normalize().toArray();
    const quat = toward(UP, axis);
    const local = (x, y, z) => vector([x, y, z]).applyQuaternion(quat).add(vector(centre)).toArray();
    const bowl = (lift, hex) => smooth(Array.from({ length: 8 }, (_, i) => {
      const r = (R * i) / 7;
      return [r, (r * r) / (4 * f) + lift];
    }), hex, 40, { at: centre, quat });
    const hinge = local(0, -0.12, 0);
    return [
      bowl(0.016, WHITE), bowl(-0.028, GREY),
      piece(new THREE.TorusGeometry(R, 0.035, 5, 40), CHROME, { at: local(0, depth, 0), quat: toward(OUT, axis) }),
      piece(new THREE.CylinderGeometry(0.2, 0.14, 0.14, 20), METAL, { at: local(0, -0.08, 0), quat }),
      ...around(3, (a) => [rod(local(Math.cos(a) * R * 0.92, depth * 0.85, Math.sin(a) * R * 0.92), local(0, f + 0.14, 0), 0.018, CHROME)], 0.5),
      piece(new THREE.CylinderGeometry(0.11, 0.06, 0.07, 16), GOLD, { at: local(0, f + 0.14, 0), quat }),
      rod(local(0, 0, 0), local(0, 0.2, 0), 0.04, DARK),
      ...(top ? [tube(0.22, 0.27, 0.08, METAL, [0, 0.04, 0]), rod([0, 0.04, 0], hinge, 0.085, GREY)] : [
        box(0.07, 0.66, 0.46, METAL, [0.035, h / 2 - 0.14, 0]),
        rod([0.05, h / 2 - 0.38, 0], hinge, 0.07, GREY),
        rod([0.05, h / 2 + 0.1, 0.12], hinge, 0.035, GREY), rod([0.05, h / 2 + 0.1, -0.12], hinge, 0.035, GREY),
      ]),
      ball(0.12, DARK, hinge),
    ];
  },
  // In the builder's shelf a leg part shows as a pair of struts.
  legs: () => [...leg(0, 0, 0.45), ...leg(Math.PI, 0, 0.45)],
};

// One landing leg, at angle `a` on a hull of radius `r` standing at x = `centre`.
function leg(a, centre, r) {
  const at = (out, y, side = 0) => [centre + Math.cos(a) * out - Math.sin(a) * side, y, Math.sin(a) * out + Math.cos(a) * side];
  const hip = at(r - 0.12, 2.1), foot = at(r + 0.95, 0.17);
  const knee = hip.map((v, i) => v + (foot[i] - v) * 0.55);
  return [
    rod(hip, knee, 0.13, GREY), rod(knee, foot, 0.075, CHROME),
    rod(at(r - 0.12, 0.7, -0.45), knee, 0.05, METAL), rod(at(r - 0.12, 0.7, 0.45), knee, 0.05, METAL),
    ball(0.15, FOIL, knee), ball(0.12, DARK, hip),
    tube(0.28, 0.42, 0.1, METAL, at(r + 0.95, 0.05)), tube(0.12, 0.16, 0.13, DARK, at(r + 0.95, 0.15)),
  ];
}

// Legs around the lowest parts, given as { x, r }: four around one hull, two at each end of a wide ship.
export function legsAround(feet) {
  const list = feet.length ? feet : [{ x: 0, r: 1.25 }];
  const left = list.reduce((a, b) => (b.x - b.r < a.x - a.r ? b : a));
  const right = list.reduce((a, b) => (b.x + b.r > a.x + a.r ? b : a));
  if (right.x - left.x < 0.5) {
    return Array.from({ length: 4 }, (_, i) => leg(Math.PI / 4 + (i * Math.PI) / 2, left.x, Math.max(left.r, right.r))).flat();
  }
  return [-0.75, 0.75].flatMap((d) => [...leg(Math.PI + d, left.x, left.r), ...leg(d, right.x, right.r)]);
}

const cache = new Map();

// The pieces of one part in its own frame. A hull part stands on the origin; a side part is
// modelled on a surface at x = 0 facing +x (`face: 'side'`) or on top of one (`face: 'top'`).
// `r` and `slope` describe the hull under a side part, `open` how far a wing is out.
export function partPieces(id, { h = 0, face = 'stack', r = 0, slope = 0, open = 1, mirror = false } = {}) {
  const key = `${id}|${face}|${h.toFixed(2)}|${r.toFixed(2)}|${slope.toFixed(2)}|${open.toFixed(2)}|${mirror}`;
  if (!cache.has(key)) {
    cache.set(key, MODELS[id] ? MODELS[id]({ h, face, r, slope, open, mirror }) : [box(2, h || 1, 2, GREY, [0, (h || 1) / 2, 0])]);
  }
  return cache.get(key);
}

// A part placed by mount(), as a group for merge(). `open` is how far the wings are out.
export const grouped = ({ id, x, y, z, yaw, h, face, r, slope, mirror }, open = 1) => ({
  pieces: partPieces(id, { h, face, r, slope, open: id === 'solarWing' ? open : 1, mirror: id === 'solarWing' && mirror }),
  x, y, z, yaw,
});

const WIDTHS = { position: 3, normal: 3, color: 3, finish: 2 };

// Joins groups of pieces into one piece, each group turned by `yaw` and moved to (x, y, z).
function combine(groups) {
  let vertices = 0;
  for (const { pieces } of groups) for (const p of pieces) vertices += p.position.length / 3;
  const out = Object.fromEntries(Object.entries(WIDTHS).map(([name, n]) => [name, new Float32Array(vertices * n)]));
  let k = 0;
  for (const { pieces, x = 0, y = 0, z = 0, yaw = 0 } of groups) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (const p of pieces) {
      out.color.set(p.color, k * 3);
      out.finish.set(p.finish, k * 2);
      for (let i = 0; i < p.position.length; i += 3, k++) {
        const j = k * 3;
        const px = p.position[i], pz = p.position[i + 2], nx = p.normal[i], nz = p.normal[i + 2];
        out.position[j] = c * px + s * pz + x;
        out.position[j + 1] = p.position[i + 1] + y;
        out.position[j + 2] = c * pz - s * px + z;
        out.normal[j] = c * nx + s * nz;
        out.normal[j + 1] = p.normal[i + 1];
        out.normal[j + 2] = c * nz - s * nx;
      }
    }
  }
  return out;
}

// The pieces of a group where they stand in the ship.
export const placed = (group) => [combine([group])];

export function merge(groups) {
  const data = combine(groups);
  const geometry = new THREE.BufferGeometry();
  for (const [name, n] of Object.entries(WIDTHS)) geometry.setAttribute(name, new THREE.BufferAttribute(data[name], n));
  return geometry;
}

// Plain material for scenery and flags.
export const partMaterial = (options) =>
  new THREE.MeshPhongMaterial({ vertexColors: true, side: THREE.DoubleSide, shininess: 35, specular: 0x333844, ...options });

// Material for ships: paint, metal, glass and foil, each vertex with its own finish.
export function shipMaterial(environment, options) {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, side: THREE.DoubleSide, envMap: environment, ...options,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = `attribute vec2 finish;\nvarying vec2 vFinish;\n${shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFinish = finish;')}`;
    shader.fragmentShader = `varying vec2 vFinish;\n${shader.fragmentShader
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFinish.y;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFinish.x;')}`;
  };
  material.customProgramCacheKey = () => 'ship-parts';
  return material;
}

// What the hull mirrors: a soft sky, bright towards the sun. `sun` is its direction.
export function environmentFor(renderer, sun) {
  const sky = new THREE.Scene();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { sun: { value: sun.clone().normalize() } },
    vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 sun; varying vec3 d;
      void main() {
        vec3 way = normalize(d);
        float s = max(dot(way, sun), 0.0);
        vec3 c = mix(vec3(0.09, 0.08, 0.08), vec3(0.3, 0.38, 0.55), smoothstep(-0.6, 0.7, way.y));
        c += vec3(0.5, 0.55, 0.65) * pow(max(0.0, 1.0 - abs(way.y - 0.1)), 6.0);
        c += vec3(1.0, 0.94, 0.84) * (pow(s, 60.0) * 4.0 + pow(s, 5.0) * 0.5);
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  sky.add(dome);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const { texture } = pmrem.fromScene(sky, 0.02);
  pmrem.dispose();
  dome.geometry.dispose();
  dome.material.dispose();
  return texture;
}

export const stationPieces = () => [
  ...revolve([[0, 0], [0.7, 0, 0x8fd3ff], [0.7, 0.7, CHROME], [1.4, 1, METAL], [1.4, 1.6, GREY], [2.4, 2.4, GREY], [2.4, 6, WHITE], [1.5, 6.6, GREY], [1.5, 8, METAL], [2.8, 8.5, GREY], [2.8, 11.5, WHITE], [1, 12.4, GREY], [0, 12.4, DARK]], 48),
  ring(0.7, 0.09, 0x8fd3ff, 0.05),
  ring(2.45, 0.1, GOLD, 3),
  ring(2.45, 0.1, GOLD, 5.4),
  ring(2.85, 0.1, METAL, 9),
  ring(2.82, 0.04, CHROME, 11.3),
  ...around(10, (a) => [
    piece(new THREE.TorusGeometry(0.24, 0.05, 5, 14), CHROME, { at: polar(a, 2.41, 4.2), turn: [0, a, 0] }),
    piece(new THREE.CircleGeometry(0.22, 20), GLASS, { at: polar(a, 2.42, 4.2), turn: [0, a, 0] }),
  ]),
  ...around(6, (a) => [
    box(0.62, 0.82, 0.08, CHROME, polar(a, 2.79, 10.2), [0, a, 0]),
    box(0.5, 0.7, 0.12, GLASS, polar(a, 2.82, 10.2), [0, a, 0]),
    rod(polar(a + 0.5, 2.55, 2.6), polar(a + 0.5, 2.55, 5.8), 0.04, CHROME),
  ]),
  rod([-17, 7.3, 0], [17, 7.3, 0], 0.22, METAL),
  ...Array.from({ length: 16 }, (_, i) =>
    piece(new THREE.TorusGeometry(0.28, 0.04, 5, 12), CHROME, { at: [(i - 7.5) * 2.1, 7.3, 0], turn: [0, Math.PI / 2, 0] })),
  // Two solar wings on each side, each of framed cells.
  ...[-1, 1].flatMap((dir) => [0, 1, 2, 3].flatMap((i) => [-1, 1].flatMap((j) => {
    const x = dir * (5.5 + i * 2.9), y = 7.3 + j * 1.45;
    return [
      box(2.78, 2.48, 0.06, CHROME, [x, y, 0]),
      ...[-1, 0, 1].flatMap((u) => [-1.5, -0.5, 0.5, 1.5].flatMap((v) => [-1, 1].map((side) =>
        piece(new THREE.PlaneGeometry(0.84, 0.54), (u + v + 0.5) % 2 ? CELL : CELL_LIGHT,
          { at: [x + u * 0.89, y + v * 0.58, side * 0.042], turn: [0, side < 0 ? Math.PI : 0, 0] })))),
    ];
  }))),
  // A dish and a mast on top.
  rod([0, 12.4, 0], [0, 15, 0], 0.08, GREY),
  ball(0.25, SIGNAL, [0, 15.1, 0]),
  smooth([[0, 0], [0.5, 0.1], [0.9, 0.34], [1.15, 0.62]], WHITE, 32, { at: [1.6, 12.6, 0], turn: [0, 0, -0.6] }),
  rod([0.3, 12.4, 0], [1.6, 12.62, 0], 0.09, METAL),
];
