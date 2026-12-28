// The rocket in flight: all parts merged into one mesh. Origin at the bottom of the stack, nose along +Y.
import * as THREE from '../../vendor/three/three.min.js';
import { cellsOf, layoutHeight } from '../core/design.js';
import { mount, footprint } from '../core/mount.js';
import { reducedMotion } from '../app/settings.js';
import { grouped, placed, legsAround, merge, rod, shipMaterial, stationPieces } from './models.js';
import { puff } from './explosion.js';
import { turn } from '../core/modules.js';
import { samePart } from '../core/partinfo.js';

const additive = (color, opacity) => new THREE.MeshBasicMaterial({
  color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
});

// `environment` is what the hull mirrors.
export function createShip(catalog, environment) {
  const group = new THREE.Group();
  const material = shipMaterial(environment);
  const body = new THREE.Mesh(new THREE.BufferGeometry(), material);
  // The folding wings are a mesh of their own, so that only they are rebuilt while moving.
  const wingMesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
  const cone = new THREE.ConeGeometry(1, 1, 16, 1, true).rotateX(Math.PI).translate(0, -0.5, 0);
  const outer = additive(0xff8a2a, 0.55), inner = additive(0xbfd8ff, 0.8);
  const flames = new THREE.Group();

  // A striped canopy with its lines.
  const chute = new THREE.Group();
  for (let i = 0; i < 12; i++) {
    chute.add(new THREE.Mesh(new THREE.SphereGeometry(1, 3, 8, (i / 12) * Math.PI * 2, Math.PI / 6, 0, Math.PI / 2),
      new THREE.MeshLambertMaterial({ color: i % 2 ? 0xd9534f : 0xf2eee6, side: THREE.DoubleSide })));
  }
  const cords = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    cords.push(Math.cos(a), 0, Math.sin(a), 0, -1.3, 0);
  }
  const cordGeometry = new THREE.BufferGeometry();
  cordGeometry.setAttribute('position', new THREE.Float32BufferAttribute(cords, 3));
  chute.add(new THREE.LineSegments(cordGeometry, new THREE.LineBasicMaterial({ color: 0xc4ccda })));

  // Hot air streaming away from the hull, opposite to the motion.
  const plasma = new THREE.Group();
  const plasmaOuter = additive(0xff5a1e, 0.3);
  // A soft glow without a hard rim.
  const plasmaInner = new THREE.SpriteMaterial({ map: puff(), color: 0xff9a3c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  plasma.add(
    new THREE.Sprite(plasmaInner),
    new THREE.Mesh(new THREE.ConeGeometry(1.15, 4, 20, 1, true).translate(0, 2, 0), plasmaOuter),
  );
  group.add(body, wingMesh, flames, chute, plasma);

  let built = []; // the part lists the model was made from
  let height = 0;
  // One entry per part, in ship coordinates, for breaking apart.
  let solid = [], wings = [];
  // For tapping: up to which vertex of a mesh which part reaches.
  let spans = [], wingSpans = [];
  const ends = (entries) => {
    let end = 0;
    return entries.map((e) => [(end += e.pieces.reduce((n, p) => n + p.position.length / 3, 0)), e.cell]);
  };
  let foldable = [], wingsAt = -1; // the placed wings and how far out they are drawn

  function buildWings(open) {
    wingsAt = open;
    wings = foldable.map(({ part, stage }) => ({ pieces: placed(grouped(part, open)), stage, cell: part.cell }));
    wingSpans = ends(wings);
    wingMesh.geometry.dispose();
    wingMesh.geometry = merge(wings);
  }

  function build(stages) {
    const cells = cellsOf(catalog, stages);
    const { parts, struts } = mount(catalog, cells);
    height = layoutHeight(parts.filter((p) => p.face === 'stack'));
    const stageOf = new Map();
    stages.forEach((s, i) => s.cells?.forEach((c) => stageOf.set(c, i)));
    const stageFor = (cell) => stageOf.get(cell) ?? 0;
    const fixed = parts.filter((p) => p.id !== 'legs' && p.id !== 'solarWing');
    solid = [
      ...fixed.map((p) => ({ pieces: placed(grouped(p)), stage: stageFor(p.cell), cell: p.cell })),
      ...struts.map((s) => ({ pieces: [rod(s.from, s.to, 0.07, 0x6b7385)], stage: stageFor(s.cell), cell: s.cell })),
    ];
    const legs = parts.find((p) => p.id === 'legs');
    if (legs) solid.push({ pieces: legsAround(footprint(parts)), stage: 0, cell: legs.cell });
    spans = ends(solid);
    foldable = parts.filter((p) => p.id === 'solarWing').map((part) => ({ part, stage: stageFor(part.cell) }));
    wingsAt = -1;
    wingMesh.visible = foldable.length > 0;
    body.geometry.dispose();
    body.geometry = merge(solid);

    // One flame under each engine of the burning stage.
    flames.clear();
    const engines = parts.filter((p) => catalog.parts[p.id].thrust);
    const lowest = Math.min(...engines.map((p) => p.y));
    for (const e of engines.filter((p) => p.y < lowest + 0.1)) {
      const flame = new THREE.Group();
      flame.position.set(e.x, e.y + 0.1, 0);
      flame.userData.width = { heavy: 1.35, booster: 0.95 }[e.id] ?? 0.7;
      flame.add(new THREE.Mesh(cone, outer), new THREE.Mesh(cone, inner));
      flames.add(flame);
    }
  }

  const travel = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), wind = new THREE.Vector3();

  function update(state) {
    // Parts only ever change by getting a new list, so comparing the lists is enough.
    const lists = state.stages;
    if (lists.length !== built.length || lists.some((s, i) => (s.cells ?? s.parts) !== built[i])) {
      built = lists.map((s) => s.cells ?? s.parts);
      build(lists);
    }
    const open = Math.round((state.panels ?? 0) * 25) / 25;
    if (open !== wingsAt) buildWings(open);
    group.quaternion.set(state.q.x, state.q.y, state.q.z, state.q.w);
    const still = reducedMotion();

    flames.visible = state.status === 'flying' && state.throttle > 0 && state.stages[0].fuel > 0;
    if (flames.visible) {
      for (const flame of flames.children) {
        const w = flame.userData.width;
        const long = 2 + state.throttle * 7 + (still ? 0 : Math.random() * 0.7);
        flame.children[0].scale.set(w, long, w);
        flame.children[1].scale.set(w * 0.5, long * 0.55, w * 0.5);
      }
    }
    chute.visible = state.chute > 0;
    if (chute.visible) {
      chute.position.y = height + 9;
      chute.scale.setScalar(2 + 6 * state.chute);
    }

    const hot = Math.max(0, state.heat - 0.2);
    // The hull itself starts to glow.
    material.emissive.setRGB(Math.min(0.7, hot * 0.3), Math.min(0.15, hot * 0.05), 0);
    plasma.visible = hot > 0 && Boolean(state.v);
    if (plasma.visible) {
      // Trail against the direction of travel, expressed in the ship's frame.
      travel.copy(group.quaternion).invert();
      wind.set(-state.v.x, -state.v.y, -state.v.z).normalize().applyQuaternion(travel);
      plasma.quaternion.setFromUnitVectors(up, wind);
      plasma.position.y = height / 2;
      const flicker = still ? 1 : 0.92 + Math.random() * 0.16;
      plasma.scale.set(height * 0.3, height * 0.3 * flicker * Math.min(2, 0.6 + hot), height * 0.3);
      plasma.children[0].position.y = -1.2;
      plasma.children[0].scale.setScalar(2.6);
      plasmaOuter.opacity = Math.min(0.5, hot * 0.25);
      plasmaInner.opacity = Math.min(0.7, hot * 0.35);
    }
  }

  // The box around one part, in ship coordinates.
  function boxOf(cell, box = new THREE.Box3()) {
    box.makeEmpty();
    const point = new THREE.Vector3();
    for (const entry of [...solid, ...wings]) {
      if (!samePart(entry.cell, cell)) continue;
      for (const { position } of entry.pieces) {
        for (let i = 0; i < position.length; i += 3) box.expandByPoint(point.fromArray(position, i));
      }
    }
    return box;
  }

  // The part a ray hits first, or else the one that looks closest to the ray's spot
  // on screen, within `reach` pixels.
  function pick(raycaster, camera, x, y, width, height_, reach = 26) {
    const hit = raycaster.intersectObjects(wingMesh.visible ? [body, wingMesh] : [body], false)[0];
    if (hit) {
      const list = hit.object === body ? spans : wingSpans;
      return list.find(([end]) => hit.face.a < end)?.[1] ?? null;
    }
    let best = null, near = reach;
    const centre = new THREE.Vector3(), box = new THREE.Box3();
    for (const cell of new Set([...solid, ...wings].map((e) => e.cell))) {
      boxOf(cell, box).getCenter(centre).applyMatrix4(group.matrixWorld).project(camera);
      const d = Math.hypot((centre.x + 1) * width / 2 - x, (1 - centre.y) * height_ / 2 - y);
      if (d < near) { near = d; best = cell; }
    }
    return best;
  }

  return { group, update, pick, boxOf, get height() { return height; }, get pieces() { return [...solid, ...wings]; } };
}

// The pieces of a whole ship standing on the origin, as it looks as part of a station.
function shipPieces(catalog, stages, open) {
  const { parts, struts } = mount(catalog, cellsOf(catalog, stages));
  return [
    ...parts.flatMap((p) => (p.id === 'legs' ? legsAround(footprint(parts)) : placed(grouped(p, open)))),
    ...struts.map((s) => rod(s.from, s.to, 0.07, 0x6b7385)),
  ];
}

// Pieces turned to point along `dir` and moved to `at`.
function moved(pieces, at, dir) {
  return pieces.map((piece) => {
    const position = new Float32Array(piece.position.length), normal = new Float32Array(piece.normal.length);
    for (let i = 0; i < position.length; i += 3) {
      const p = turn(dir, [piece.position[i], piece.position[i + 1], piece.position[i + 2]]);
      const n = turn(dir, [piece.normal[i], piece.normal[i + 1], piece.normal[i + 2]]);
      for (let k = 0; k < 3; k++) {
        position[i + k] = p[k] + at[k];
        normal[i + k] = n[k];
      }
    }
    return { ...piece, position, normal };
  });
}

// A station as one mesh: its core and every module joined to it. Its port faces +Y.
export function createStation(catalog, environment) {
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), shipMaterial(environment));
  let height = 0; // of the port above the mesh's origin

  // `builtin` adds the hull of the station that was there from the start.
  function build(modules, { builtin = false, open = 0 } = {}) {
    const groups = builtin ? [moved(stationPieces(), [0, 0, 0], [0, -1, 0])] : [];
    for (const m of modules) groups.push(moved(shipPieces(catalog, m.stages, open), m.at, m.dir));
    height = builtin ? 0 : layoutHeight(mount(catalog, cellsOf(catalog, modules[0].stages)).parts.filter((p) => p.face === 'stack'));
    mesh.geometry.dispose();
    mesh.geometry = merge(groups.map((pieces) => ({ pieces })));
  }

  return { group: mesh, build, get height() { return height; } };
}
