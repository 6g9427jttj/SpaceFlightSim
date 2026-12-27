// Things that only decorate: the launch site, the sun, the glow of the air and engine smoke.
import * as THREE from '../../vendor/three/three.min.js';
import { reducedMotion } from '../app/settings.js';
import { merge, partMaterial, box, tube, rod } from './models.js';
import { puff } from './explosion.js';

const CONCRETE = 0x8d93a0, DARK = 0x333a48, RED = 0xc0453f, WHITE = 0xdfe4ee, ROOF = 0x4a5f86;

// Origin on the ground under the rocket, +Y up. Nothing stands closer than the legs reach,
// and the row where craft get parked (+X) stays clear.
export function createLaunchSite() {
  const pieces = [
    tube(9, 10, 0.5, CONCRETE, [0, -0.24, 0], [0, 0, 0], 40),
    tube(3.4, 3.4, 0.06, DARK, [0, 0.01, 0], [0, 0, 0], 32),
  ];
  // Lattice tower with an arm towards the rocket.
  const x = -12, half = 1.4;
  for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    pieces.push(rod([x + dx * half, 0, dz * half], [x + dx * half, 34, dz * half], 0.16, RED));
  }
  const corners = [[-half, -half], [half, -half], [half, half], [-half, half]];
  for (let y = 0; y < 34; y += 4.25) {
    corners.forEach(([ax, az], i) => {
      const [bx, bz] = corners[(i + 1) % 4];
      pieces.push(rod([x + ax, y, az], [x + bx, y + 4.25, bz], 0.07, RED));
      pieces.push(rod([x + ax, y + 4.25, az], [x + bx, y + 4.25, bz], 0.09, RED));
    });
  }
  pieces.push(box(7, 0.5, 1, DARK, [x + 4.6, 27, 0]), box(3.4, 0.4, 3.4, DARK, [x, 34.2, 0]), rod([x, 34, 0], [x, 41, 0], 0.08, WHITE));
  // Hangar, control building and fuel tanks, well behind the pad.
  pieces.push(
    box(34, 14, 22, WHITE, [-48, 7, -95]), box(35, 1.5, 23, ROOF, [-48, 14.7, -95]), box(12, 10, 0.3, DARK, [-48, 5, -83.9]),
    box(18, 6, 12, WHITE, [30, 3, -110]), box(19, 1, 13, ROOF, [30, 6.5, -110]),
    ...[-14, -7, 0, 7, 14].map((i) => box(3, 1.6, 0.2, 0x17345e, [30 + i, 3.6, -103.9])),
  );
  for (const [px, pz] of [[62, -70], [74, -70], [68, -82]]) {
    pieces.push(tube(5, 5, 9, WHITE, [px, 4.5, pz]), tube(1, 5, 1.6, CONCRETE, [px, 9.8, pz]));
  }
  // The road to the hangar.
  pieces.push(box(6, 0.1, 75, 0x55585f, [-4, -0.02, -46]), box(44, 0.1, 6, 0x55585f, [-23, -0.01, -80]));
  return new THREE.Mesh(merge([{ pieces }]), partMaterial());
}

export function createSun(direction) {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: puff(), color: 0xfff2c0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  sprite.scale.setScalar(5e7);
  sprite.userData.offset = direction.clone().multiplyScalar(7e8);
  return sprite;
}

// The thin bright rim of the atmosphere, seen from above.
export function createHalo(radius, thickness, sun) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      centre: { value: new THREE.Vector3() }, sun: { value: sun }, radius: { value: radius },
      thickness: { value: thickness }, strength: { value: 1 },
    },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vWorld;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz; // the camera sits at the origin
        gl_Position = projectionMatrix * viewMatrix * world;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `
      #include <logdepthbuf_pars_fragment>
      uniform vec3 centre;
      uniform vec3 sun;
      uniform float radius;
      uniform float thickness;
      uniform float strength;
      varying vec3 vWorld;
      void main() {
        #include <logdepthbuf_fragment>
        vec3 ray = normalize(vWorld);
        vec3 near = ray * max(dot(centre, ray), 0.0) - centre; // closest point of the ray to the planet
        float height = (length(near) - radius) / thickness;
        float glow = pow(clamp(1.0 - height, 0.0, 1.0), 2.5) * step(-0.02, height);
        float day = 0.2 + 0.8 * clamp(dot(normalize(near), sun) * 1.5 + 0.5, 0.0, 1.0);
        gl_FragColor = vec4(vec3(0.35, 0.62, 1.0) * glow * day * strength, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius + thickness, 128, 96), material);
  mesh.frustumCulled = false;
  return {
    mesh,
    update(centre, strength) {
      mesh.position.set(centre.x, centre.y, centre.z);
      material.uniforms.centre.value.copy(mesh.position);
      material.uniforms.strength.value = strength;
      mesh.visible = strength > 0;
    },
  };
}

// Smoke left in the air by the engines. Positions are kept relative to the planet.
// All puffs are one mesh of squares facing the camera, so they cost a single draw call.
export function createSmoke(count = 90) {
  const quad = new THREE.PlaneGeometry(1, 1);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = quad.index;
  geometry.setAttribute('position', quad.attributes.position);
  geometry.setAttribute('uv', quad.attributes.uv);
  // x, y, z relative to the camera and the size; then how opaque each puff is.
  const spot = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  const fade = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
  geometry.setAttribute('spot', spot);
  geometry.setAttribute('fade', fade);
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { map: { value: puff() } },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec4 spot;
      attribute float fade;
      varying vec2 vUv;
      varying float vFade;
      void main() {
        vUv = uv;
        vFade = fade;
        vec4 view = modelViewMatrix * vec4(spot.xyz, 1.0);
        view.xy += position.xy * spot.w;
        gl_Position = projectionMatrix * view;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `
      #include <logdepthbuf_pars_fragment>
      uniform sampler2D map;
      varying vec2 vUv;
      varying float vFade;
      void main() {
        #include <logdepthbuf_fragment>
        gl_FragColor = vec4(0.85, 0.86, 0.89, texture2D(map, vUv).a * vFade);
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.visible = false;
  const puffs = Array.from({ length: count }, () => ({ at: new THREE.Vector3(), v: new THREE.Vector3(), age: 0, life: 0 }));
  let next = 0, due = 0;
  const up = new THREE.Vector3(), side = new THREE.Vector3();

  return {
    group: mesh,
    // `burn` is the throttle, `nozzle` the engine position and `back` the exhaust direction.
    update(dt, { burn, nozzle, back, ground, height, eye }) {
      dt = Math.min(dt, 0.05);
      if (burn > 0 && height < 25000 && !reducedMotion()) {
        due += dt * (12 + burn * 25);
        while (due >= 1) {
          due -= 1;
          const u = puffs[next];
          next = (next + 1) % puffs.length;
          u.at.copy(nozzle).addScaledVector(back, 4 + Math.random() * 3);
          up.copy(nozzle).normalize();
          side.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5);
          if (ground) {
            // On the pad the jet spreads out along the ground.
            side.addScaledVector(up, -side.dot(up)).normalize();
            u.at.copy(nozzle).addScaledVector(up, 1);
            u.v.copy(side).multiplyScalar(10 + Math.random() * 18);
          } else u.v.copy(back).multiplyScalar(30).addScaledVector(side, 6);
          u.age = 0;
          u.life = ground ? 3.5 : 2.5 + Math.random();
        }
      }
      let shown = 0;
      // Oldest first, so that newer smoke is drawn over it.
      for (let i = 0; i < puffs.length; i++) {
        const u = puffs[(next + i) % puffs.length];
        u.age += dt;
        if (!(u.age < u.life)) continue;
        u.v.multiplyScalar(Math.exp(-1.6 * dt));
        u.at.addScaledVector(u.v, dt);
        spot.setXYZW(shown, u.at.x - eye.x, u.at.y - eye.y, u.at.z - eye.z, 2 + u.age * 7);
        fade.setX(shown, 0.35 * Math.min(1, u.age * 6) * (1 - u.age / u.life));
        shown++;
      }
      geometry.instanceCount = shown;
      mesh.visible = shown > 0;
      spot.needsUpdate = fade.needsUpdate = true;
    },
    clear() {
      for (const u of puffs) u.life = 0;
      mesh.visible = false;
    },
  };
}
