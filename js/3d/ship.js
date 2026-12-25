// The rocket in flight: all parts merged into one mesh. Origin at the bottom of the stack, nose along +Y.
import * as THREE from '../../vendor/three/three.min.js';
import { layout, layoutHeight } from '../core/design.js';
import { reducedMotion } from '../app/settings.js';
import { partPieces, leg, merge, partMaterial, stationPieces } from './models.js';
import { puff } from './explosion.js';

const additive = (color, opacity) => new THREE.MeshBasicMaterial({
  color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
});

export function createShip(catalog) {
  const group = new THREE.Group();
  const material = partMaterial();
  const body = new THREE.Mesh(new THREE.BufferGeometry(), material);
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
  group.add(body, flames, chute, plasma);

  let built = '';
  let height = 0;
  let pieces = []; // one entry per part, for breaking apart

  function build(stages) {
    const parts = layout(catalog, stages);
    height = layoutHeight(parts);
    pieces = parts.filter((p) => p.id !== 'legs')
      .map(({ id, x, y, h }) => ({ pieces: partPieces(id, h, Math.sign(x)), x, y }));
    if (parts.some((p) => p.id === 'legs')) {
      // Four legs around the lowest parts.
      const low = parts.filter((p) => p.y < 0.1 && p.id !== 'legs').map((p) => p.x);
      const centre = (Math.min(0, ...low) + Math.max(0, ...low)) / 2;
      const reach = (Math.max(0, ...low) - Math.min(0, ...low)) / 2 + 1.25;
      for (let i = 0; i < 4; i++) pieces.push({ pieces: leg(Math.PI / 4 + (i * Math.PI) / 2, centre, reach), x: 0, y: 0 });
    }
    body.geometry.dispose();
    body.geometry = merge(pieces);

    // One flame under each engine of the burning stage.
    flames.clear();
    const engines = parts.filter((p) => catalog.parts[p.id].thrust);
    const lowest = Math.min(...engines.map((p) => p.y));
    for (const e of engines.filter((p) => p.y < lowest + 0.1)) {
      const flame = new THREE.Group();
      flame.position.set(e.x, e.y + 0.1, 0);
      flame.userData.width = e.id === 'booster' ? 0.95 : 0.7;
      flame.add(new THREE.Mesh(cone, outer), new THREE.Mesh(cone, inner));
      flames.add(flame);
    }
  }

  const travel = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), wind = new THREE.Vector3();

  function update(state) {
    let key = '';
    for (const s of state.stages) {
      if (s.cells) for (const c of s.cells) key += `${c.id}${c.x},${c.y};`;
      else key += s.parts.join();
      key += '|';
    }
    if (key !== built) {
      built = key;
      build(state.stages);
    }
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

  return { group, update, get height() { return height; }, get pieces() { return pieces; } };
}

export function createStation() {
  // Built along +Y with the port at the origin.
  return new THREE.Mesh(merge([{ pieces: stationPieces() }]), partMaterial());
}
