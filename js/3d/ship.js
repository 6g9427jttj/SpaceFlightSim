// The rocket as simple solids. Origin at the bottom of the stack, nose along +Y.
import * as THREE from '../../vendor/three/three.min.js';

const material = (color) => new THREE.MeshLambertMaterial({ color });

export function createShip() {
  const group = new THREE.Group();
  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.9, 1, 16, 1, true).rotateX(Math.PI).translate(0, -0.5, 0),
    new THREE.MeshBasicMaterial({ color: 0xffa630, transparent: true, opacity: 0.85 }),
  );
  let built = 0;

  function add(geometry, color, y) {
    const mesh = new THREE.Mesh(geometry, material(color));
    mesh.position.y = y;
    group.add(mesh);
    return mesh;
  }

  function build(stages) {
    group.clear();
    let base = 0;
    if (stages > 1) {
      add(new THREE.CylinderGeometry(0.7, 1.1, 1, 20), 0x50586a, 0.5);
      add(new THREE.CylinderGeometry(1.4, 1.4, 7, 24), 0xc4ccda, 4.5);
      add(new THREE.CylinderGeometry(1.42, 1.42, 0.3, 24), 0x333a48, 8.1);
      base = 8.25;
    }
    add(new THREE.CylinderGeometry(0.4, 0.8, 0.8, 16), 0x50586a, base + 0.4);
    add(new THREE.CylinderGeometry(1.2, 1.2, 3.2, 24), 0xe8ecf4, base + 2.4);
    add(new THREE.CylinderGeometry(1.25, 1.25, 0.3, 24), 0x8a5a2b, base + 4.15);
    add(new THREE.ConeGeometry(1.2, 1.8, 24), 0xff9f43, base + 5.2);
    // A window marks the pilot's side (+Z).
    add(new THREE.SphereGeometry(0.3, 12, 8), 0x2a4a7a, base + 4.8).position.z = 0.65;
    // Landing legs on the lowest stage keep the ship's foot at y = 0.
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      const leg = add(new THREE.BoxGeometry(0.18, 2.4, 0.18), 0x9aa3b5, 1);
      leg.position.set(Math.cos(a) * 1.75, 1.05, Math.sin(a) * 1.75);
      leg.rotation.set(-Math.sin(a) * 0.3, 0, Math.cos(a) * 0.3);
    }
    group.add(flame);
  }

  function update(state) {
    if (state.stages.length !== built) {
      built = state.stages.length;
      build(built);
    }
    group.quaternion.set(state.q.x, state.q.y, state.q.z, state.q.w);
    flame.visible = state.status === 'flying' && state.throttle > 0 && state.stages[0].fuel > 0;
    flame.scale.set(1, 2 + state.throttle * 6 + Math.random() * 0.6, 1);
  }

  return { group, update };
}
