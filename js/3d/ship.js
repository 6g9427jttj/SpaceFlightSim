// The rocket as simple solids. Origin at the bottom of the stack, nose along +Y.
import * as THREE from '../../vendor/three/three.min.js';
import { layout, layoutHeight } from '../core/design.js';
import { reducedMotion } from '../app/settings.js';

const material = (color) => new THREE.MeshLambertMaterial({ color });

export function createShip(catalog) {
  const group = new THREE.Group();
  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.9, 1, 16, 1, true).rotateX(Math.PI).translate(0, -0.5, 0),
    new THREE.MeshBasicMaterial({ color: 0xffa630, transparent: true, opacity: 0.85 }),
  );
  const chute = new THREE.Mesh(
    new THREE.SphereGeometry(1, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: 0xd9534f, side: THREE.DoubleSide }),
  );
  const glow = new THREE.Mesh(
    new THREE.SphereGeometry(1, 20, 12),
    new THREE.MeshBasicMaterial({ color: 0xff7828, transparent: true, depthWrite: false }),
  );
  let built = '';
  let height = 0;

  function add(geometry, color, x, y) {
    const mesh = new THREE.Mesh(geometry, material(color));
    mesh.position.set(x, y, 0);
    group.add(mesh);
    return mesh;
  }
  const cylinder = (top, bottom, h) => new THREE.CylinderGeometry(top, bottom, h, 24);

  function build(stages) {
    group.clear();
    const parts = layout(catalog, stages);
    let legs = false;
    for (const { id, x, y, h } of parts) {
      const mid = y + h / 2;
      if (id === 'booster') add(cylinder(0.7, 1.2, h), 0x50586a, x, mid);
      else if (id === 'vacuum') add(cylinder(0.4, 0.9, h), 0x50586a, x, mid);
      else if (id === 'tankLarge') add(cylinder(1.4, 1.4, h - 0.05), 0xc4ccda, x, mid);
      else if (id === 'tankSmall') add(cylinder(1.2, 1.2, h - 0.05), 0xe8ecf4, x, mid);
      else if (id === 'shield') add(cylinder(1.3, 1.3, h), 0x8a5a2b, x, mid);
      else if (id === 'decoupler') add(cylinder(1.42, 1.42, h), 0x333a48, x, mid);
      else if (id === 'port') add(cylinder(0.6, 0.6, h), 0x8fd3ff, x, mid);
      else if (id === 'chute') add(cylinder(0.25, 0.7, h), 0xd9534f, x, mid);
      else if (id === 'pod') {
        add(cylinder(0.65, 1.2, h), 0xff9f43, x, mid);
        // A window marks the pilot's side (+Z).
        add(new THREE.SphereGeometry(0.25, 12, 8), 0x2a4a7a, x, mid).position.z = 0.9;
      } else if (id === 'legs') legs = true;
      else if (id === 'battery') add(cylinder(1.2, 1.2, h - 0.05), 0x6bbf7a, x, mid);
      else if (id === 'solar') {
        // A wing on the outer side, or one on each side when mounted on the axis.
        for (const side of x ? [Math.sign(x)] : [-1, 1]) {
          add(new THREE.BoxGeometry(2.6, 1.1, 0.12), 0x2b5c9e, x + side * (x ? 0.7 : 2.7), y + 0.6);
        }
      } else if (id === 'antenna') add(cylinder(0.05, 0.05, 2), 0xc4ccda, x, y + 1).position.z = 1.45;
      else if (id === 'dish') {
        const dish = add(new THREE.ConeGeometry(0.9, 0.5, 20, 1, true), 0xc4ccda, x, y + 0.8);
        dish.position.z = 1.8;
        dish.rotation.x = -Math.PI / 2;
        dish.material.side = THREE.DoubleSide;
      }
    }
    if (legs) {
      // Four struts around the lowest parts.
      const low = parts.filter((p) => p.y < 0.1 && p.id !== 'legs').map((p) => p.x);
      const centre = (Math.min(0, ...low) + Math.max(0, ...low)) / 2;
      const reach = (Math.max(0, ...low) - Math.min(0, ...low)) / 2 + 1.75;
      for (let i = 0; i < 4; i++) {
        const a = Math.PI / 4 + (i * Math.PI) / 2;
        const leg = add(new THREE.BoxGeometry(0.18, 2.4, 0.18), 0x9aa3b5, centre + Math.cos(a) * reach, 1.05);
        leg.position.z = Math.sin(a) * 1.75;
        leg.rotation.set(-Math.sin(a) * 0.3, 0, Math.cos(a) * 0.3);
      }
    }
    height = layoutHeight(parts);
    group.add(flame, chute, glow);
  }

  function update(state) {
    const key = state.stages.map((s) => (s.cells ? s.cells.map((c) => `${c.id}${c.x},${c.y}`) : s.parts).join()).join('|');
    if (key !== built) {
      built = key;
      build(state.stages);
    }
    group.quaternion.set(state.q.x, state.q.y, state.q.z, state.q.w);
    flame.visible = state.status === 'flying' && state.throttle > 0 && state.stages[0].fuel > 0;
    flame.scale.set(1, 2 + state.throttle * 6 + (reducedMotion() ? 0 : Math.random() * 0.6), 1);
    chute.visible = state.chute > 0;
    chute.position.y = height + 9;
    chute.scale.setScalar(2 + 6 * state.chute);
    glow.visible = state.heat > 0.3;
    glow.position.y = height / 2;
    glow.scale.setScalar(height * 0.65);
    glow.material.opacity = Math.min(0.55, state.heat / 7);
  }

  return { group, update, get height() { return height; } };
}

export function createStation() {
  const group = new THREE.Group();
  const part = (geometry, color, x, y, z) => {
    const mesh = new THREE.Mesh(geometry, material(color));
    mesh.position.set(x, y, z);
    group.add(mesh);
  };
  // Built along +Y with the port at the origin.
  part(new THREE.CylinderGeometry(0.7, 0.7, 1, 20), 0x8fd3ff, 0, 0.5, 0);
  part(new THREE.CylinderGeometry(3, 3, 10, 24), 0xc4ccda, 0, 6, 0);
  part(new THREE.BoxGeometry(14, 4, 0.2), 0x2b5c9e, 10, 6, 0);
  part(new THREE.BoxGeometry(14, 4, 0.2), 0x2b5c9e, -10, 6, 0);
  return group;
}
