// The whole flight state. One call to tick() is one fixed physics step.
import { vec, add, sub, scale, len, dot, unit, polar, angleOf, wrapAngle } from './vec.js';
import { createSystem } from './bodies.js';
import { propagate } from './orbit.js';
import { findEvent, switchBody } from './coast.js';
import { createStages, totalMass, G0 } from './vessel.js';
import { STEP } from './loop.js';

export const WARPS = [1, 5, 10, 50, 100, 1000, 10000, 100000];
export const POWERED_WARP = 4;
export const TURN_RATE = Math.PI / 2;
export const THROTTLE_RATE = 0.5;
export const LIMITS = { vertical: 5, sideways: 2, tilt: (10 * Math.PI) / 180 };
export const ASSIST = ['off', 'hold', 'prograde', 'retrograde'];
export const SAVE_VERSION = 1;

export function createSim(bodies, catalog, attitude = planar) {
  const system = createSystem(bodies);
  const state = {
    version: SAVE_VERSION,
    time: 0,
    status: 'landed', // landed | flying | crashed
    body: 'home',
    r: vec(0, system.home.radius),
    v: vec(),
    angle: Math.PI / 2,
    throttle: 0,
    assist: 'hold',
    hold: Math.PI / 2,
    warpIndex: 0,
    stages: createStages(catalog),
    message: '',
    orbit: null, // { body, t, r, v } while coasting
  };
  attitude.init?.(state);
  return { system, state, attitude };
}

export const thrusting = (s) => (s.throttle > 0 && s.stages[0].fuel > 0) ||
  Boolean(s.rcs && (s.rcs.x || s.rcs.y || s.rcs.z));

export function effectiveWarp(s) {
  const warp = WARPS[s.warpIndex];
  if (s.status === 'crashed') return 1;
  return thrusting(s) ? Math.min(warp, POWERED_WARP) : warp;
}

export function stage(sim) {
  const s = sim.state;
  if (s.status !== 'flying' || s.stages.length < 2) return false;
  s.stages.shift();
  return true;
}

export function cycleAssist(s, modes = ASSIST) {
  s.assist = modes[(modes.indexOf(s.assist) + 1) % modes.length];
  s.hold = s.q ? { ...s.q } : s.angle;
}

// Attitude of the 2D game: one angle in the plane.
export const planar = {
  modes: ASSIST,
  forward: (s) => polar(s.angle),
  settle(s) { s.angle = s.hold = angleOf(s.r); },
  extra: () => null,
  steer(s, input) {
    const turn = input.turn ?? 0;
    if (turn) {
      s.angle = wrapAngle(s.angle + turn * TURN_RATE * STEP);
      s.hold = s.angle;
      if (s.assist !== 'off') s.assist = 'hold';
      return;
    }
    if (s.assist === 'off') return;
    let target = s.hold;
    if (s.assist === 'prograde') target = angleOf(s.v);
    if (s.assist === 'retrograde') target = angleOf(s.v) + Math.PI;
    const error = wrapAngle(target - s.angle);
    const most = TURN_RATE * STEP;
    s.angle = wrapAngle(s.angle + Math.max(-most, Math.min(most, error)));
  },
};

// Controls run in real time, so warp does not make the ship twitchy.
function steer(sim, input) {
  const s = sim.state;
  if (s.status === 'crashed') return;
  s.throttle = Math.min(1, Math.max(0, s.throttle + (input.throttle ?? 0) * THROTTLE_RATE * STEP));
  if (s.status === 'landed') sim.attitude.settle(s);
  else sim.attitude.steer(s, input);
}

export function touchdown(r, v, forward) {
  const up = unit(r);
  const vertical = dot(v, up);
  const sideways = len(sub(v, scale(up, vertical)));
  const tilt = Math.acos(Math.max(-1, Math.min(1, dot(forward, up))));
  const safe = -vertical <= LIMITS.vertical && sideways <= LIMITS.sideways && tilt <= LIMITS.tilt;
  return { safe, vertical, sideways, tilt };
}

function contact(sim) {
  const s = sim.state;
  const body = sim.system[s.body];
  const result = touchdown(s.r, s.v, sim.attitude.forward(s));
  s.r = scale(unit(s.r), body.radius);
  s.v = vec();
  s.orbit = null;
  s.throttle = 0;
  s.warpIndex = 0;
  if (s.rcs) s.rcs = vec();
  if (result.safe) {
    s.status = 'landed';
    sim.attitude.settle(s);
    s.message = `Gelandet: ${body.name}`;
  } else {
    s.status = 'crashed';
    const deg = Math.round((result.tilt * 180) / Math.PI);
    s.message = `Absturz: ${Math.abs(result.vertical).toFixed(1)} m/s vertikal, ` +
      `${result.sideways.toFixed(1)} m/s seitlich, ${deg}° Neigung`;
  }
}

// Keeps the warp low enough that an impact or encounter does not flash past.
export function limitWarp(s, path) {
  const event = path[0]?.event;
  if (s.status !== 'flying' || !event || event.type === 'limit' || thrusting(s)) return;
  // Right after a zone change the old prediction no longer applies.
  if (path[0].orbit.body !== s.body || event.t <= s.time) return;
  const left = event.t - s.time;
  while (s.warpIndex > 0 && WARPS[s.warpIndex] > Math.max(1, left / 2)) s.warpIndex--;
}

function gravity(mu, r) {
  const R = len(r);
  return scale(r, -mu / (R * R * R));
}

// RK4 for powered flight.
function integrate(sim, dt) {
  const s = sim.state;
  const body = sim.system[s.body];
  const active = s.stages[0];
  const flow = active.thrust ? (s.throttle * active.thrust) / (active.isp * G0) : 0;
  const burnTime = flow > 0 ? Math.min(dt, active.fuel / flow) : 0;
  const thrust = scale(sim.attitude.forward(s), s.throttle * active.thrust * (burnTime / dt));
  const extra = sim.attitude.extra(s);
  const mass = totalMass(s.stages);
  const burned = flow * burnTime;
  const accel = (r, m) => {
    const a = add(gravity(body.mu, r), scale(thrust, 1 / m));
    return extra ? add(a, extra) : a;
  };

  const k1v = accel(s.r, mass), k1r = s.v;
  const k2r = add(s.v, scale(k1v, dt / 2));
  const k2v = accel(add(s.r, scale(k1r, dt / 2)), mass - burned / 2);
  const k3r = add(s.v, scale(k2v, dt / 2));
  const k3v = accel(add(s.r, scale(k2r, dt / 2)), mass - burned / 2);
  const k4r = add(s.v, scale(k3v, dt));
  const k4v = accel(add(s.r, scale(k3r, dt)), mass - burned);
  const sum = (a, b, c, d) => scale(add(add(a, d), scale(add(b, c), 2)), dt / 6);

  s.r = add(s.r, sum(k1r, k2r, k3r, k4r));
  s.v = add(s.v, sum(k1v, k2v, k3v, k4v));
  active.fuel = active.fuel - burned < 1e-6 ? 0 : active.fuel - burned;
  s.time += dt;
}

function changeZone(sim) {
  const s = sim.state;
  const next = switchBody(sim.system, s.body, { r: s.r, v: s.v }, s.time);
  s.body = next.body;
  s.r = next.r;
  s.v = next.v;
  s.orbit = null;
  s.message = `Einflussbereich: ${sim.system[s.body].name}`;
}

function powered(sim, dt) {
  const s = sim.state;
  s.orbit = null;
  integrate(sim, dt);
  const moon = sim.system.moon;
  const outside = s.body === 'moon'
    ? len(s.r) > moon.soi
    : len(sub(s.r, switchBody(sim.system, 'moon', { r: vec(), v: vec() }, s.time).r)) < moon.soi;
  if (outside) changeZone(sim);
  if (len(s.r) <= sim.system[s.body].radius && dot(s.r, s.v) <= 0) contact(sim);
}

function coast(sim, dt) {
  const s = sim.state;
  s.orbit ??= { body: s.body, t: s.time, r: s.r, v: s.v };
  const end = s.time + dt;
  const event = findEvent(sim.system, s.orbit, s.time, end);
  if (!event) {
    const next = propagate(sim.system[s.body].mu, s.orbit.r, s.orbit.v, end - s.orbit.t);
    s.time = end;
    s.r = next.r;
    s.v = next.v;
    return;
  }
  s.time = event.t;
  s.r = event.state.r;
  s.v = event.state.v;
  if (event.type === 'ground') contact(sim);
  else if (event.type === 'zone') {
    changeZone(sim);
    s.warpIndex = Math.min(s.warpIndex, 2);
  }
}

export function tick(sim, input = {}) {
  const s = sim.state;
  steer(sim, input);
  if (s.status === 'crashed') return;
  const warp = effectiveWarp(s);

  if (s.status === 'landed') {
    const active = s.stages[0];
    const weight = totalMass(s.stages) * sim.system[s.body].mu / len(s.r) ** 2;
    if (!(thrusting(s) && s.throttle * active.thrust > weight)) {
      s.time += STEP * warp;
      return;
    }
    s.status = 'flying';
    s.message = '';
  }

  if (thrusting(s)) {
    for (let i = 0; i < warp && s.status === 'flying'; i++) powered(sim, STEP);
  } else {
    coast(sim, STEP * warp);
  }
}

export function serialize(sim) {
  // Status messages are passing notices, not part of the flight.
  const message = sim.state.status === 'flying' ? '' : sim.state.message;
  return JSON.stringify({ ...sim.state, message });
}

export function restore(sim, text) {
  const data = JSON.parse(text);
  const ok = data?.version === SAVE_VERSION && Number.isFinite(data.time) &&
    Number.isFinite(data.r?.x) && Number.isFinite(data.v?.x) && Number.isFinite(data.angle) &&
    sim.system[data.body] && (!sim.state.q || Number.isFinite(data.q?.w)) && Array.isArray(data.stages) && data.stages.length > 0;
  if (!ok) throw new Error('Spielstand ist ungültig');
  Object.assign(sim.state, data);
}
