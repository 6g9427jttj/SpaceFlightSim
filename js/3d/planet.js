// A planet as one mesh that is finest below the camera. Vertices are computed in
// doubles relative to an anchor under the camera and only rebuilt once the camera
// has moved noticeably, so there is no jitter from 1 m to 12,000 km and little work.
import * as THREE from '../../vendor/three/three.min.js';

const RINGS = 180;
const SEGMENTS = 128;
// From farther than this many radii a planet is small enough for every fourth line of the mesh.
const FAR = 6;
const COARSE = 4;

const vertexShader = `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  attribute vec3 direction;
  varying vec3 vDirection;
  varying vec3 vView;
  void main() {
    vDirection = direction;
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    vView = view.xyz;
    gl_Position = projectionMatrix * view;
    #include <logdepthbuf_vertex>
  }
`;

const fragmentShader = `
  #include <logdepthbuf_pars_fragment>
  uniform vec3 sun;
  uniform float radius;
  uniform float moon;
  uniform float fine;
  varying vec3 vDirection;
  varying vec3 vView;
  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  // Detail finer than a few pixels fades out instead of shimmering.
  float octave(vec3 p) {
    float blur = clamp(length(fwidth(p)) * 2.0, 0.0, 1.0);
    return blur >= 1.0 ? 0.5 : mix(noise(p), 0.5, blur);
  }
  // Three random numbers from one cell at the price of little more than one.
  vec3 hash3(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yxx) * p.zyx);
  }
  // Craters on a grid of cells: brightness to add, from a dark floor, a rim and the sunlit wall.
  float craters(vec3 p, vec3 up) {
    float blur = length(fwidth(p)) * 1.5;
    if (blur >= 1.0) return 0.0;
    vec3 base = floor(p - 0.5);
    float value = 0.0;
    for (int i = 0; i < 8; i++) {
      vec3 cell = base + vec3(i & 1, (i >> 1) & 1, (i >> 2) & 1);
      vec3 random = hash3(cell);
      vec3 q = p - cell - random;
      // No crater reaches further than this.
      if (dot(q, q) >= 0.2257) continue;
      float r = length(q) / (0.12 + 0.26 * fract(random.x * 7.31 + random.y * 3.17));
      if (r >= 1.25) continue;
      vec3 out_ = q - up * dot(q, up);
      float facing = dot(out_ / max(length(out_), 0.001), sun - up * dot(sun, up));
      float wall = smoothstep(0.35, 0.85, r) * (1.0 - smoothstep(0.9, 1.05, r));
      float rim = smoothstep(0.85, 1.0, r) * (1.0 - smoothstep(1.0, 1.25, r));
      value += -0.07 * (1.0 - smoothstep(0.7, 0.95, r)) - 0.2 * facing * wall + rim * (0.09 + 0.08 * facing);
    }
    return value * (1.0 - blur);
  }
  void main() {
    #include <logdepthbuf_fragment>
    vec3 d = normalize(vDirection);
    float land = 0.55 * octave(d * 3.0) + 0.3 * octave(d * 9.0) + 0.15 * octave(d * 27.0);
    float detail = (octave(d * radius / 2000.0) - 0.5) * 0.2 + (octave(d * radius / 100.0) - 0.5) * 0.2;
    if (fine > 0.5) detail += (octave(d * radius / 6.0) - 0.5) * 0.25;
    vec3 color;
    if (moon > 0.5) {
      color = vec3(0.42, 0.43, 0.46) * (0.75 + 0.5 * land)
            + craters(d * radius / 20000.0, d) + 0.8 * craters(d * radius / 2500.0, d);
      if (fine > 0.5) color += 0.6 * craters(d * radius / 160.0, d);
    } else {
      // The launch site at +Y is always dry land.
      land = mix(land, 0.57, smoothstep(0.985, 1.0, d.y));
      color = land > 0.52 ? mix(vec3(0.2, 0.45, 0.2), vec3(0.45, 0.4, 0.25), smoothstep(0.6, 0.75, land))
                          : vec3(0.07, 0.25, 0.55);
      // Clouds are only seen from a distance.
      if (dot(vView, vView) > 4.0e6) color = mix(color, vec3(0.9), 0.6 * smoothstep(0.55, 0.75, octave(d * 7.0 + 11.0)));
    }
    float light = 0.25 + 0.75 * max(dot(d, sun), 0.0);
    gl_FragColor = vec4(color * (1.0 + detail) * light, 1.0);
  }
`;

export function createPlanet(radius, isMoon, sun) {
  const count = (RINGS + 1) * (SEGMENTS + 1);
  const positions = new Float32Array(count * 3);
  const directions = new Float32Array(count * 3);
  const position = new THREE.BufferAttribute(positions, 3), direction = new THREE.BufferAttribute(directions, 3);
  // The same vertices, joined finely or coarsely.
  function mesh3d(skip) {
    const index = [];
    for (let i = 0; i < RINGS; i += skip) {
      for (let j = 0; j < SEGMENTS; j += skip) {
        const a = i * (SEGMENTS + 1) + j;
        const b = a + skip * (SEGMENTS + 1);
        index.push(a, b, a + skip, b, b + skip, a + skip);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', position);
    geometry.setAttribute('direction', direction);
    geometry.setIndex(index);
    return geometry;
  }
  const near = mesh3d(1), distant = mesh3d(COARSE);
  const uniforms = {
    sun: { value: sun }, radius: { value: radius }, moon: { value: isMoon ? 1 : 0 }, fine: { value: 1 },
  };
  // Only the outside is ever seen: leaving out the far side saves half of the ground's work.
  const mesh = new THREE.Mesh(near, new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms }));
  mesh.frustumCulled = false;

  const n = new THREE.Vector3(), anchor = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();

  // Camera position (from the planet centre) used for the current mesh.
  let builtX = 0, builtY = 0, builtZ = 0, built = -1;

  // `centre` is the planet centre relative to the camera.
  function update(centre) {
    const distance = Math.hypot(centre.x, centre.y, centre.z);
    const height = Math.max(distance - radius, 1);
    mesh.geometry = distance > FAR * radius ? distant : near;
    const moved = Math.hypot(-centre.x - builtX, -centre.y - builtY, -centre.z - builtZ);
    if (built >= 0 && moved < Math.max(1, height * 0.03)) {
      mesh.position.set(centre.x + anchor.x, centre.y + anchor.y, centre.z + anchor.z);
      return false;
    }
    builtX = -centre.x; builtY = -centre.y; builtZ = -centre.z; built = 0;
    n.set(-centre.x, -centre.y, -centre.z).divideScalar(distance);
    e1.set(Math.abs(n.z) < 0.9 ? 0 : 1, 0, Math.abs(n.z) < 0.9 ? 1 : 0).cross(n).normalize();
    e2.crossVectors(n, e1);
    const first = Math.min(0.02, (Math.max(distance - radius, 1) / radius) * 0.05);
    anchor.copy(n).multiplyScalar(radius);
    mesh.position.set(centre.x + anchor.x, centre.y + anchor.y, centre.z + anchor.z);
    let k = 0;
    for (let i = 0; i <= RINGS; i++) {
      const theta = i === 0 ? 0 : first * (Math.PI / first) ** ((i - 1) / (RINGS - 1));
      const c = Math.cos(theta), s = Math.sin(theta);
      for (let j = 0; j <= SEGMENTS; j++) {
        const phi = (j / SEGMENTS) * Math.PI * 2;
        const u = Math.cos(phi) * s, v = Math.sin(phi) * s;
        const x = n.x * c + e1.x * u + e2.x * v;
        const y = n.y * c + e1.y * u + e2.y * v;
        const z = n.z * c + e1.z * u + e2.z * v;
        directions[k] = x; positions[k++] = radius * x - anchor.x;
        directions[k] = y; positions[k++] = radius * y - anchor.y;
        directions[k] = z; positions[k++] = radius * z - anchor.z;
      }
    }
    position.needsUpdate = true;
    direction.needsUpdate = true;
    return true;
  }

  return { mesh, update, detail: (fine) => { uniforms.fine.value = fine ? 1 : 0; } };
}
