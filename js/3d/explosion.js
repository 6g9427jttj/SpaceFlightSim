// The ship breaking up: flash, fireball, smoke and tumbling parts. Runs on wall-clock time.
// Local frame: origin at the point of the event.
import * as THREE from '../../vendor/three/three.min.js';
import { reducedMotion } from '../app/settings.js';
import { merge, shipMaterial } from './models.js';

export function puff() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

export function createExplosion(environment) {
  const group = new THREE.Group();
  group.visible = false;
  const map = puff();
  const sprite = (blending) => new THREE.Sprite(new THREE.SpriteMaterial({ map, blending, transparent: true, depthWrite: false }));
  const fire = Array.from({ length: 26 }, () => sprite(THREE.AdditiveBlending));
  const smoke = Array.from({ length: 18 }, () => sprite(THREE.NormalBlending));
  group.add(...smoke, ...fire);
  const debrisMaterial = shipMaterial(environment, { emissive: 0x220a00 });
  let debris = [];
  let age = 0, size = 1, ground = false;
  const up = new THREE.Vector3(), step = new THREE.Vector3();

  const spread = () => new THREE.Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();

  // pieces: the ship's parts; quaternion: its attitude; normal: local up; speed: of the impact.
  function start({ pieces, quaternion, normal, speed, onGround }) {
    clear();
    group.visible = true;
    age = 0;
    ground = onGround;
    up.copy(normal).normalize();
    size = Math.min(3, 0.8 + speed / 60);
    const calm = reducedMotion();
    for (const part of pieces) {
      const geometry = merge([{ pieces: part.pieces }]);
      geometry.computeBoundingSphere();
      const centre = geometry.boundingSphere.center.clone();
      geometry.translate(-centre.x, -centre.y, -centre.z);
      const mesh = new THREE.Mesh(geometry, debrisMaterial);
      mesh.position.set(part.x, part.y, 0).add(centre).applyQuaternion(quaternion);
      mesh.quaternion.copy(quaternion);
      const fly = spread();
      if (ground && fly.dot(up) < 0) fly.addScaledVector(up, -2 * fly.dot(up));
      mesh.userData.v = fly.multiplyScalar((4 + Math.random() * 14) * size).addScaledVector(up, ground ? 4 * size : 0);
      mesh.userData.spin = spread().multiplyScalar(1 + Math.random() * 5);
      if (calm) {
        mesh.position.addScaledVector(mesh.userData.v, 0.5);
        if (ground) mesh.position.addScaledVector(up, Math.max(0, 0.4 - mesh.position.dot(up)) - Math.max(0, mesh.position.dot(up) - 0.4));
        mesh.userData.v.set(0, 0, 0);
        mesh.userData.spin.set(0, 0, 0);
      }
      debris.push(mesh);
      group.add(mesh);
    }
    for (const list of [fire, smoke]) {
      for (const s of list) {
        const way = spread();
        if (ground && way.dot(up) < 0) way.addScaledVector(up, -2 * way.dot(up));
        s.userData.way = way.multiplyScalar(2 + Math.random() * 9);
        s.userData.delay = Math.random() * (list === smoke ? 0.6 : 0.25);
        s.userData.scale = 3 + Math.random() * 5;
      }
    }
    if (calm) age = 1.2;
  }

  function update(seconds) {
    if (!group.visible) return;
    const dt = Math.min(0.05, seconds);
    age += reducedMotion() ? 0 : dt;
    for (const mesh of debris) {
      const { v, spin } = mesh.userData;
      if (!v.lengthSq() && !spin.lengthSq()) continue;
      if (ground) v.addScaledVector(up, -9.81 * dt);
      mesh.position.addScaledVector(v, dt);
      mesh.rotateX(spin.x * dt).rotateY(spin.y * dt).rotateZ(spin.z * dt);
      const height = mesh.position.dot(up);
      if (ground && height < 0.4) {
        mesh.position.addScaledVector(up, 0.4 - height);
        const into = v.dot(up);
        if (into < 0) v.addScaledVector(up, -1.35 * into).multiplyScalar(0.55);
        spin.multiplyScalar(0.55);
        if (v.lengthSq() < 1) { v.set(0, 0, 0); spin.set(0, 0, 0); }
      }
    }
    for (const s of fire) {
      const t = Math.max(0, age - s.userData.delay);
      s.visible = t > 0 && t < 1.6;
      if (!s.visible) continue;
      s.position.copy(step.copy(s.userData.way).multiplyScalar((1 - Math.exp(-2.5 * t)) * size));
      s.scale.setScalar(s.userData.scale * size * (0.5 + t));
      s.material.color.setRGB(1, Math.max(0.1, 0.55 - t * 0.4), Math.max(0.01, 0.18 - t * 0.3));
      s.material.opacity = 0.5 * (1 - t / 1.6);
    }
    for (const s of smoke) {
      const t = Math.max(0, age - s.userData.delay);
      s.visible = t > 0 && t < 9;
      if (!s.visible) continue;
      s.position.copy(step.copy(s.userData.way).multiplyScalar((1 - Math.exp(-t)) * size))
        .addScaledVector(up, ground ? t * 2.2 : 0);
      s.scale.setScalar(s.userData.scale * size * (0.8 + t * 0.35));
      s.material.color.setScalar(0.09);
      s.material.opacity = 0.55 * Math.min(1, t * 2) * (1 - t / 9);
    }
  }

  function clear() {
    for (const mesh of debris) {
      group.remove(mesh);
      mesh.geometry.dispose();
    }
    debris = [];
    group.visible = false;
  }

  return { group, start, update, clear, get active() { return group.visible; } };
}

// A stage that has just been let go: it drifts back from the ship, tumbling slowly.
// Positions are in the ship's frame, so it travels along with the ship.
export function createDiscard(environment) {
  const group = new THREE.Group();
  const material = shipMaterial(environment);
  let mesh = null, age = 0;

  function clear() {
    if (mesh) {
      group.remove(mesh);
      mesh.geometry.dispose();
      mesh = null;
    }
  }

  // pieces: the parts of the stage, at their places in the ship before separation.
  function start(pieces) {
    clear();
    const geometry = merge(pieces);
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox;
    geometry.translate(0, -(min.y + max.y) / 2, 0);
    mesh = new THREE.Mesh(geometry, material);
    // The stage was directly below what is left.
    mesh.userData.from = -(max.y - min.y) / 2;
    mesh.position.y = mesh.userData.from;
    group.add(mesh);
    age = 0;
  }

  function update(seconds) {
    if (!mesh) return;
    age += Math.min(0.05, seconds);
    if (age > 20 || reducedMotion() && age > 1) return clear();
    mesh.position.y = mesh.userData.from - 0.3 - age * 2.5 - age * age * 0.3;
    mesh.position.x = age * 0.25;
    mesh.rotation.z = reducedMotion() ? 0 : age * 0.12;
  }

  return { group, start, update, clear };
}
