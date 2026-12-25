import { vec, polar, angleOf, len, sub } from './vec.js';

export function createSystem(data) {
  const home = { id: 'home', ...data.home };
  const moon = { id: 'moon', ...data.moon };
  home.mu = home.surfaceGravity * home.radius ** 2;
  moon.mu = moon.surfaceGravity * moon.radius ** 2;
  home.soi = Infinity;
  moon.soi = moon.orbitRadius * (moon.mu / home.mu) ** 0.4;
  moon.rate = Math.sqrt(home.mu / moon.orbitRadius ** 3);
  return { home, moon, station: data.station };
}

// Leans an orbit drawn in the flat plane about the x axis (3D only).
const tilted = (m, p) => {
  if (!m.tilt) return p;
  const c = Math.cos(m.tilt), s = Math.sin(m.tilt), z = p.z ?? 0;
  return vec(p.x, p.y * c - z * s, p.y * s + z * c);
};

// Position and velocity of a body relative to the home planet at time t.
export function bodyState(system, id, t) {
  if (id === 'home') return { r: vec(), v: vec() };
  const m = system.moon;
  const a = m.phase + m.rate * t;
  return { r: tilted(m, polar(a, m.orbitRadius)), v: tilted(m, polar(a + Math.PI / 2, m.orbitRadius * m.rate)) };
}

// The direction the Moon's orbit turns about.
export const moonNormal = (system) => tilted(system.moon, vec(0, 0, 1));

export const altitude = (body, r) => len(r) - body.radius;
export const moonBearing = (system, t, r) => angleOf(sub(bodyState(system, 'moon', t).r, r));
