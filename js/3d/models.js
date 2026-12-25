// Detailed part models, built in code. Every part is a list of coloured triangles,
// so a whole ship can be merged into one mesh (one draw call).
import * as THREE from '../../vendor/three/three.min.js';

const V = (r, y) => new THREE.Vector2(r, y);
const colours = new Map();
const colour = (hex) => colours.get(hex) ?? colours.set(hex, new THREE.Color(hex)).get(hex);

// A piece: { position, normal, color } as flat arrays.
function piece(geometry, hex, { at = [0, 0, 0], turn = [0, 0, 0] } = {}) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const matrix = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn)).setPosition(...at);
  g.applyMatrix4(matrix);
  const position = g.attributes.position.array;
  const normal = g.attributes.normal.array;
  const c = colour(hex);
  const color = new Float32Array(position.length);
  for (let i = 0; i < color.length; i += 3) { color[i] = c.r; color[i + 1] = c.g; color[i + 2] = c.b; }
  return { position, normal, color };
}

export const box = (w, h, d, hex, at, turn) => piece(new THREE.BoxGeometry(w, h, d), hex, { at, turn });
export const tube = (top, bottom, h, hex, at, turn, sides = 24) =>
  piece(new THREE.CylinderGeometry(top, bottom, h, sides), hex, { at, turn });
const ball = (r, hex, at) => piece(new THREE.SphereGeometry(r, 12, 8), hex, { at });
const ring = (r, thick, hex, y) => piece(new THREE.TorusGeometry(r, thick, 8, 32), hex, { at: [0, y, 0], turn: [Math.PI / 2, 0, 0] });

// A turned shape from [radius, height, colour] points; every step keeps a crisp edge.
function revolve(profile, sides = 32, options) {
  return profile.slice(1).map(([r, y, hex], i) =>
    piece(new THREE.LatheGeometry([V(profile[i][0], profile[i][1]), V(r, y)], sides), hex, options));
}

// A rod between two points.
export function rod(from, to, radius, hex) {
  const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
  const g = new THREE.CylinderGeometry(radius, radius, a.distanceTo(b), 8);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
  return piece(g, hex, { at: a.add(b).multiplyScalar(0.5).toArray() });
}

const around = (n, make, from = 0) => Array.from({ length: n }, (_, i) => make(from + (i / n) * Math.PI * 2)).flat();
const WHITE = 0xe8ecf4, GREY = 0xaab3c5, DARK = 0x333a48, METAL = 0x6b7385, GOLD = 0xc99a3f;

function tank(r, h, body, band) {
  return [
    ...revolve([[0, 0.02], [r - 0.12, 0.02, DARK], [r, 0.16, GREY], [r, h - 0.16, body], [r - 0.12, h - 0.02, GREY], [0, h - 0.02, GREY]]),
    ring(r, 0.045, METAL, 0.2),
    ring(r, 0.045, METAL, h - 0.2),
    tube(r + 0.012, r + 0.012, Math.min(0.28, h * 0.16), band, [0, h * 0.72, 0]),
    // Fuel line down the back.
    rod([0, 0.15, -r - 0.07], [0, h - 0.15, -r - 0.07], 0.07, METAL),
  ];
}

const MODELS = {
  tankSmall: (h) => tank(1.2, h, WHITE, 0x2f4f86),
  tankLarge: (h) => tank(1.4, h, 0xd7dce6, 0xd9772f),
  booster: (h) => [
    ...revolve([[0, h], [1.3, h, DARK], [1.3, h - 0.3, DARK], [0.75, h - 0.45, METAL], [0.5, h - 0.75, METAL]]),
    ...revolve([[0.45, h - 0.7], [0.55, h - 0.95, 0x7b859c], [0.85, h * 0.25, 0x8b94aa], [1.15, 0, 0x6b7385]]),
    ...revolve([[1.08, 0.04], [0.4, h - 0.8, 0x1b1e27]]),
    ring(1.15, 0.05, METAL, 0.02),
    ring(0.86, 0.04, METAL, h * 0.25),
    ...around(4, (a) => [rod([Math.cos(a) * 0.95, h - 0.3, Math.sin(a) * 0.95], [Math.cos(a) * 0.55, h - 0.9, Math.sin(a) * 0.55], 0.08, GOLD)], Math.PI / 4),
  ],
  heavy: (h) => [
    ...revolve([[0, h], [1.45, h, DARK], [1.45, h - 0.4, DARK], [0.9, h - 0.55, METAL]]),
    ...around(4, (a) => {
      const at = [Math.cos(a) * 0.68, 0, Math.sin(a) * 0.68];
      return [
        ...revolve([[0.22, h - 0.45], [0.3, h - 0.75, 0x7b859c], [0.62, 0, 0x6b7385]], 20, { at }),
        ...revolve([[0.56, 0.03], [0.18, h - 0.7, 0x1b1e27]], 20, { at }),
      ];
    }, Math.PI / 4),
    ...around(8, (a) => [rod([Math.cos(a) * 1.3, h - 0.4, Math.sin(a) * 1.3], [Math.cos(a) * 0.5, h - 0.9, Math.sin(a) * 0.5], 0.07, GOLD)]),
    ring(1.45, 0.06, METAL, h - 0.2),
  ],
  nose: (h) => [
    ...revolve([[0, 0], [1.2, 0, DARK], [1.18, 0.1, WHITE], [1.0, h * 0.35, WHITE], [0.7, h * 0.65, 0xd9534f], [0.35, h * 0.88, 0xd9534f], [0, h, 0xd9534f]]),
    ring(1.19, 0.04, METAL, 0.1),
  ],
  gasTank: (h) => [
    ...revolve([[0, 0], [1.18, 0, DARK], [1.18, 0.08, DARK], [0.6, 0.08, DARK], [0.6, h, DARK], [0, h, DARK]]),
    ring(1.14, 0.05, METAL, h - 0.04),
    ...around(6, (a) => [
      ball(Math.min(0.32, h * 0.48), GOLD, [Math.cos(a) * 0.86, h / 2, Math.sin(a) * 0.86]),
      rod([Math.cos(a) * 1.14, 0.05, Math.sin(a) * 1.14], [Math.cos(a) * 1.14, h - 0.05, Math.sin(a) * 1.14], 0.04, METAL),
    ]),
  ],
  vacuum: (h) => [
    ...revolve([[0, h], [1.2, h, DARK], [1.2, h - 0.1, DARK], [0.35, h - 0.15, DARK], [0.3, h - 0.4, GOLD]]),
    ...revolve([[0.25, h - 0.35], [0.5, h * 0.4, 0xa08c70], [0.9, 0, 0x808aa2]]),
    ...revolve([[0.84, 0.03], [0.22, h - 0.4, 0x241f1c]]),
    ring(0.9, 0.035, METAL, 0.02),
    ...around(3, (a) => [
      ball(0.24, GOLD, [Math.cos(a) * 0.75, h - 0.3, Math.sin(a) * 0.75]),
      rod([Math.cos(a) * 0.75, h - 0.3, Math.sin(a) * 0.75], [0, h - 0.2, 0], 0.05, METAL),
    ], Math.PI / 6),
  ],
  pod: (h) => {
    const slope = Math.atan2(0.55, h * 0.8);
    const window = (a) => {
      const r = 1.0;
      return [
        box(0.42, 0.42, 0.08, METAL, [Math.sin(a) * r, h * 0.45, Math.cos(a) * r], [-slope, a, 0]),
        box(0.32, 0.32, 0.12, 0x17345e, [Math.sin(a) * r, h * 0.45, Math.cos(a) * r], [-slope, a, 0]),
      ];
    };
    return [
      ...revolve([[0, 0], [1.2, 0, DARK], [1.22, 0.12, DARK], [0.66, h * 0.86, 0xf2eee6], [0.55, h * 0.93, 0xf2eee6], [0.3, h, DARK], [0, h, DARK]]),
      ring(1.2, 0.05, 0xff9f43, 0.14),
      ring(0.67, 0.035, 0xff9f43, h * 0.86),
      ...window(0), ...window(0.62), ...window(-0.62),
      ...around(4, (a) => [box(0.2, 0.16, 0.2, DARK, [Math.cos(a) * 0.92, h * 0.55, Math.sin(a) * 0.92], [0, -a, 0])], Math.PI / 4),
    ];
  },
  shield: (h) => [
    ...revolve([[0, -0.12], [0.8, -0.06, 0x5c3a22], [1.32, h * 0.3, 0x74492a], [1.36, h * 0.7, 0x8a5a2b], [1.2, h, DARK], [0, h, DARK]]),
    ring(1.34, 0.045, METAL, h * 0.55),
  ],
  decoupler: (h) => [
    ...revolve([[0, 0], [1.42, 0, DARK], [1.42, h, DARK], [0, h, DARK]]),
    ...around(18, (a) => [box(0.22, h * 0.6, 0.06, 0xf2c14e, [Math.sin(a) * 1.43, h / 2, Math.cos(a) * 1.43], [0, a, 0])]),
  ],
  port: (h) => [
    ...revolve([[0, 0], [0.9, 0, DARK], [0.75, h * 0.4, GREY], [0.55, h * 0.4, METAL], [0.55, h * 0.8, WHITE], [0.35, h * 0.8, DARK], [0, h * 0.8, DARK]]),
    ring(0.55, 0.07, 0x8fd3ff, h * 0.8),
    ...around(3, (a) => [box(0.12, 0.3, 0.22, METAL, [Math.sin(a) * 0.45, h * 0.88, Math.cos(a) * 0.45], [-0.3, a, 0])]),
  ],
  chute: (h) => [
    ...revolve([[0, 0], [0.62, 0, DARK], [0.55, h * 0.5, GREY], [0.5, h * 0.55, 0xd9534f], [0.3, h * 0.88, 0xd9534f], [0, h, 0xd9534f]]),
    ...around(4, (a) => [rod([Math.cos(a) * 0.6, 0.02, Math.sin(a) * 0.6], [Math.cos(a) * 0.28, h * 0.9, Math.sin(a) * 0.28], 0.035, WHITE)]),
  ],
  battery: (h) => [
    ...revolve([[0, 0], [1.18, 0, DARK], [1.18, h, 0x3f7f55], [0, h, DARK]]),
    ...around(12, (a) => [box(0.34, h * 0.7, 0.1, 0x6bbf7a, [Math.sin(a) * 1.18, h / 2, Math.cos(a) * 1.18], [0, a, 0])]),
    ring(1.18, 0.04, GOLD, h - 0.05),
  ],
  // A folded-out panel wing to one side; on the axis there is one on each side.
  solar: (h, side) => (side ? [side] : [-1, 1]).flatMap((dir) => {
    const root = side ? -0.6 * dir : 1.25 * dir;
    const mid = root + 1.9 * dir;
    return [
      rod([root, 0.6, 0], [root + 0.5 * dir, 0.6, 0], 0.07, METAL),
      box(2.8, 1.3, 0.05, GREY, [mid, 0.6, 0]),
      ...[-1, 0, 1, 2].flatMap((i) => [-1, 1].map((j) => box(0.62, 0.58, 0.09, 0x1f4a8c, [mid + (i - 0.5) * 0.68, 0.6 + j * 0.31, 0]))),
    ];
  }),
  antenna: (h, side) => {
    const x = 0.25 * (side || 0), z = side ? 0.2 : 1.45;
    return [
      rod([x, 0.2, side ? 0 : 1.2], [x, 0.5, z], 0.06, METAL),
      rod([x, 0.5, z], [x, 2.4, z], 0.045, GREY),
      ball(0.11, 0xff6b5e, [x, 2.45, z]),
      rod([x - 0.35, 1.7, z], [x + 0.35, 1.7, z], 0.03, GREY),
      rod([x - 0.25, 2.05, z], [x + 0.25, 2.05, z], 0.03, GREY),
    ];
  },
  dish: (h, side) => {
    const x = 0.5 * (side || 0), z = side ? 0.3 : 1.7;
    const bowl = revolve([[0, 0], [0.45, 0.07, WHITE], [0.8, 0.22, WHITE], [1.05, 0.42, GREY]], 28,
      { at: [x, 0.9, z], turn: [Math.PI / 2, 0, 0] });
    return [
      rod([x, 0.4, side ? 0 : 1.2], [x, 0.9, z], 0.09, METAL),
      ...bowl,
      ball(0.1, GOLD, [x, 0.9, z + 0.75]),
      ...around(3, (a) => [rod([x + Math.cos(a) * 0.95, 0.9 + Math.sin(a) * 0.95, z + 0.38], [x, 0.9, z + 0.75], 0.025, METAL)], Math.PI / 2),
    ];
  },
  // In the builder a leg part shows as a pair of struts.
  legs: (h) => [...leg(0, 0, 0.45), ...leg(Math.PI, 0, 0.45)],
};

// One landing leg, at angle `a` around a hull of radius `reach`.
export function leg(a, centre, reach) {
  const at = (r, y) => [centre + Math.cos(a) * r, y, Math.sin(a) * r];
  return [
    rod(at(reach - 0.35, 2.3), at(reach + 0.75, 0.15), 0.12, GREY),
    rod(at(reach - 0.45, 0.9), at(reach + 0.45, 0.75), 0.07, METAL),
    tube(0.32, 0.38, 0.14, DARK, at(reach + 0.8, 0.07), [0, 0, 0], 12),
  ];
}

// Four legs around the lowest parts; `low` are their distances from the axis.
export function legsAround(low) {
  const min = Math.min(0, ...low), max = Math.max(0, ...low);
  return Array.from({ length: 4 }, (_, i) => leg(Math.PI / 4 + (i * Math.PI) / 2, (min + max) / 2, (max - min) / 2 + 1.25)).flat();
}

const cache = new Map();

// The pieces of one part, bottom centre at the origin. `side` is -1, 0 or 1.
export function partPieces(id, h, side = 0) {
  const key = `${id}|${h.toFixed(2)}|${side}`;
  if (!cache.has(key)) cache.set(key, MODELS[id] ? MODELS[id](h, side) : [box(2, h || 1, 2, GREY, [0, (h || 1) / 2, 0])]);
  return cache.get(key);
}

// Joins pieces into one geometry, each group moved by its offset.
export function merge(groups) {
  let size = 0;
  for (const { pieces } of groups) for (const p of pieces) size += p.position.length;
  const position = new Float32Array(size), normal = new Float32Array(size), color = new Float32Array(size);
  let k = 0;
  for (const { pieces, x = 0, y = 0, z = 0 } of groups) {
    for (const p of pieces) {
      for (let i = 0; i < p.position.length; i += 3) {
        position[k + i] = p.position[i] + x;
        position[k + i + 1] = p.position[i + 1] + y;
        position[k + i + 2] = p.position[i + 2] + z;
      }
      normal.set(p.normal, k);
      color.set(p.color, k);
      k += p.position.length;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  return geometry;
}

export const partMaterial = (options) =>
  new THREE.MeshPhongMaterial({ vertexColors: true, side: THREE.DoubleSide, shininess: 35, specular: 0x333844, ...options });

export const stationPieces = () => [
  ...revolve([[0, 0], [0.7, 0, 0x8fd3ff], [0.7, 0.7, 0x8fd3ff], [1.4, 1, METAL], [1.4, 1.6, GREY], [2.4, 2.4, GREY], [2.4, 6, WHITE], [1.5, 6.6, GREY], [1.5, 8, METAL], [2.8, 8.5, GREY], [2.8, 11.5, WHITE], [1, 12.4, GREY], [0, 12.4, DARK]]),
  ring(0.7, 0.09, 0x8fd3ff, 0.05),
  ring(2.45, 0.1, GOLD, 3),
  ring(2.45, 0.1, GOLD, 5.4),
  ring(2.85, 0.1, METAL, 9),
  ...around(6, (a) => [box(0.5, 0.7, 0.12, 0x17345e, [Math.sin(a) * 2.82, 10.2, Math.cos(a) * 2.82], [0, a, 0])]),
  rod([-17, 7.3, 0], [17, 7.3, 0], 0.22, METAL),
  ...[-1, 1].flatMap((dir) => [0, 1, 2, 3].flatMap((i) => [-1, 1].map((j) =>
    box(2.7, 2.4, 0.1, 0x1f4a8c, [dir * (5 + i * 2.9 + 0.5), 7.3 + j * 1.45, 0])))),
  rod([0, 12.4, 0], [0, 15, 0], 0.08, GREY),
  ball(0.25, 0xff6b5e, [0, 15.1, 0]),
];
