// The whole flight state. One call to tick() is one fixed physics step.
import { vec, add, sub, scale, len, dot, unit, polar, angleOf, wrapAngle } from './vec.js';
import { createSystem } from './bodies.js';
import { propagate } from './orbit.js';
import { findEvent, switchBody } from './coast.js';
import { createStages, totalMass, gasCapacity, GAS, G0 } from './vessel.js';
import { STEP } from './loop.js';
import { nodeVector, trackBurn } from './node.js';
import { target, targetState, canDock, hasPart, STATION } from './station.js';
import { undockShip, transferFuel } from './fleet.js';
import { equipment, updatePower, powered as hasPower, USE } from './power.js';

export const WARPS = [1, 5, 10, 50, 100, 1000, 10000, 100000];
export const POWERED_WARP = 4;
export const TURN_RATE = Math.PI / 2;
export const THROTTLE_RATE = 0.5;
export const LIMITS = { vertical: 5, sideways: 2, tilt: (10 * Math.PI) / 180 };
export const ASSIST = ['off', 'hold', 'prograde', 'retrograde'];
export const RCS = 2; // m/s²; thrusters run on their own gas, not on engine fuel
export const FINE_RCS = 0.2; // close to the station
export { GAS };
export const CHUTE = { altitude: 5000, speed: 250, area: 5000, seconds: 5 };
const BODY_DRAG = 3; // drag area of the bare ship, m²
// Heat is a single number: 1 destroys a bare ship, the shield raises that to 5.
// Above `ablate` the shield burns away; above `fragile` exposed outer parts are lost.
export const HEAT = { gain: 1 / 6e7, seconds: 4, bare: 1, shielded: 5, ablate: 1, wear: 0.008, fragile: 0.7 };
const FRAGILE = ['solar', 'antenna', 'dish'];
// Folding solar wings: time to open, and the air pressure in Pa that warns of and causes their loss.
export const WING = { seconds: 2.5, warn: 1500, tear: 3000 };
// Meeting something faster than this destroys the ship.
export const CRASH = { distance: 4, speed: 4 };
export const SAVE_VERSION = 1;

export function createSim(bodies, catalog, attitude = planar) {
  const system = createSystem(bodies);
  if (attitude.tiltedMoon) system.moon.tilt = ((system.moon.inclination ?? 0) * Math.PI) / 180;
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
    node: null,
    rcs: vec(),
    gas: GAS,
    fine: false,
    inAir: false,
    chute: 0, // 0 packed, up to 1 fully open
    heat: 0,
    ablator: 1, // share of the heat shield left
    impact: null, // { speed, cause } once the ship is destroyed
    peak: 0, // highest point of this flight
    visitedMoon: false,
    stationFuel: 6000,
    charge: 0,
    deploy: false, // solar wings wanted open
    panels: 0, // how far they are out, 0 to 1
    fleet: [], // craft left behind: { id, name, body, t, r, v, status, stages }
    attached: null, // ships joined to the built-in station: { modules }
    craftCount: 0,
    name: null,
    craftId: null,
    flown: false,
    selected: null, // chosen target id
    dockedTo: null,
  };
  attitude.init?.(state);
  state.charge = equipment(catalog.parts, state.stages).battery;
  state.gas = gasCapacity(catalog.parts, state.stages);
  return { system, state, attitude, parts: catalog.parts };
}

export const thrusting = (s) => (s.throttle > 0 && s.stages[0].fuel > 0) ||
  Boolean(s.rcs && (s.rcs.x || s.rcs.y || s.rcs.z));

export function effectiveWarp(s) {
  const warp = WARPS[s.warpIndex];
  if (s.status === 'crashed') return 1;
  if (thrusting(s)) return Math.min(warp, POWERED_WARP);
  // A slow ride under the open parachute may be sped up more.
  if (s.inAir) return Math.min(warp, s.chute >= 1 && len(s.v) < 20 ? 50 : POWERED_WARP);
  return warp;
}

export function stage(sim) {
  const s = sim.state;
  if (s.status !== 'flying' || s.stages.length < 2) return false;
  s.stages.shift();
  s.gas = Math.min(s.gas, gasCapacity(sim.parts, s.stages));
  return true;
}

export const airDensity = (body, height) => (body.atmosphere && height < body.atmosphere.top
  ? body.atmosphere.density * Math.exp(-Math.max(0, height) / body.atmosphere.scale) : 0);

// The push of the air on anything sticking out, in Pa.
export function airPressure(sim) {
  const s = sim.state;
  if (s.status !== 'flying') return 0;
  const body = sim.system[s.body];
  return 0.5 * airDensity(body, len(s.r) - body.radius) * dot(s.v, s.v);
}

export const hasWings = (sim) => sim.state.stages.some((st) => st.parts.some((id) => sim.parts[id].wing));

// Opens or folds the solar wings.
export function toggleWings(sim) {
  const s = sim.state;
  if (s.status === 'crashed') return false;
  if (!hasWings(sim)) s.message = 'Kein Solarflügel an Bord';
  else if (!s.deploy && airPressure(sim) > WING.tear) s.message = 'Zu viel Luftdruck für die Solarflügel';
  else {
    s.deploy = !s.deploy;
    s.message = s.deploy ? 'Solarflügel fahren aus' : 'Solarflügel fahren ein';
    return true;
  }
  return false;
}

// Extra modes appear when there is something to point at.
export function assistModes(sim, base) {
  const s = sim.state;
  const near = target(sim.system, s);
  return [...base, ...(s.node ? ['node'] : []), ...(near && near.distance < 50000 ? ['target'] : [])];
}

export function openChute(sim) {
  const s = sim.state;
  const air = sim.system[s.body].atmosphere;
  if (s.status !== 'flying' || s.chute > 0) return false;
  if (!hasPart(s, 'chute')) s.message = 'Kein Fallschirm an Bord';
  else if (!air || len(s.r) - sim.system[s.body].radius > CHUTE.altitude || len(s.v) > CHUTE.speed) {
    s.message = `Fallschirm erst in Luft unter ${CHUTE.altitude / 1000} km und ${CHUTE.speed} m/s`;
  } else {
    s.chute = 0.001;
    s.message = 'Fallschirm öffnet';
    return true;
  }
  return false;
}

export { undockShip as undock, transferFuel };

export function cycleAssist(s, modes = ASSIST) {
  s.assist = modes[(modes.indexOf(s.assist) + 1) % modes.length];
  s.hold = s.q ? { ...s.q } : s.angle;
}

// Attitude of the 2D game: one angle in the plane.
export const planar = {
  modes: ASSIST,
  forward: (s) => polar(s.angle),
  face(s, direction) { s.angle = s.hold = angleOf(direction); },
  settle(s) { s.angle = s.hold = angleOf(s.r); },
  upright(s, most) {
    const error = wrapAngle(angleOf(s.r) - s.angle);
    s.angle = s.hold = wrapAngle(s.angle + Math.max(-most, Math.min(most, error)));
  },
  extra(s) {
    if (!s.rcs.x && !s.rcs.y) return null;
    return scale(add(polar(s.angle, s.rcs.y), polar(s.angle - Math.PI / 2, s.rcs.x)), s.fine ? FINE_RCS : RCS);
  },
  steer(s, input) {
    s.rcs = vec(input.right ?? 0, input.forward ?? 0);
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
    if ((s.assist === 'node' || s.assist === 'target') && s.aim) target = angleOf(s.aim);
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
  else if (s.status === 'docked') return 0;
  else if (!hasPower(s)) {
    // A flat battery: no steering, no thrusters. The main engine still answers.
    s.rcs = vec();
    s.fine = false;
    if (s.chute > 0.2) sim.attitude.upright(s, 0.8 * STEP);
  } else {
    const near = target(sim.system, s);
    s.fine = Boolean(near && near.distance < 200);
    if (s.assist === 'node') s.aim = nodeVector(sim.system, s);
    else if (s.assist === 'target') s.aim = near?.offset ?? null;
    else s.aim = null;
    if (!s.aim && (s.assist === 'node' || s.assist === 'target')) {
      s.assist = 'hold';
      s.hold = s.q ? { ...s.q } : s.angle;
    }
    const before = { q: s.q, angle: s.angle };
    sim.attitude.steer(s, input);
    if (!(s.gas > 0)) s.rcs = vec();
    const turned = before.q
      ? 2 * Math.acos(Math.min(1, Math.abs(before.q.x * s.q.x + before.q.y * s.q.y + before.q.z * s.q.z + before.q.w * s.q.w)))
      : Math.abs(wrapAngle(s.angle - before.angle));
    // Tiny rounding differences cost nothing.
    const used = (turned > 1e-6 ? turned * USE.turn : 0) + (s.rcs.x || s.rcs.y || s.rcs.z ? USE.rcs * STEP : 0);
    // The parachute pulls the ship upright.
    if (s.chute > 0.2) sim.attitude.upright(s, 0.8 * STEP);
    return used;
  }
  return 0;
}

export function touchdown(r, v, forward, maxTilt = LIMITS.tilt) {
  const up = unit(r);
  const vertical = dot(v, up);
  const sideways = len(sub(v, scale(up, vertical)));
  const tilt = Math.acos(Math.max(-1, Math.min(1, dot(forward, up))));
  const safe = -vertical <= LIMITS.vertical && sideways <= LIMITS.sideways && tilt <= maxTilt;
  return { safe, vertical, sideways, tilt };
}

function contact(sim) {
  const s = sim.state;
  const body = sim.system[s.body];
  // Without landing legs the ship topples more easily.
  const tilt = hasPart(s, 'legs') ? LIMITS.tilt : LIMITS.tilt / 2;
  const result = touchdown(s.r, s.v, sim.attitude.forward(s), tilt);
  s.r = scale(unit(s.r), body.radius);
  s.v = vec();
  s.orbit = null;
  s.throttle = 0;
  s.warpIndex = 0;
  s.rcs = vec();
  s.node = null;
  s.chute = 0;
  s.heat = 0;
  s.inAir = false;
  if (!result.safe) s.impact = { speed: Math.hypot(result.vertical, result.sideways), cause: 'impact' };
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
  if (s.status === 'flying' && s.node && s.node.t > s.time && !thrusting(s)) {
    const room = Math.max(1, (s.node.t - s.time) / 2 - 5);
    while (s.warpIndex > 0 && WARPS[s.warpIndex] > room) s.warpIndex--;
  }
  const event = path[0]?.event;
  // Under a parachute the vacuum prediction of the impact means nothing.
  if (s.chute > 0) return;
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
  const density = airDensity(body, len(s.r) - body.radius);
  // A pointed tip lets the air slip past.
  const shape = s.stages.some((st) => st.parts.some((id) => sim.parts[id].streamlined)) ? 0.6 : 1;
  const area = BODY_DRAG * shape + CHUTE.area * s.chute * s.chute;
  const accel = (r, m, v) => {
    let a = add(gravity(body.mu, r), scale(thrust, 1 / m));
    if (density) a = add(a, scale(v, -(0.5 * density * len(v) * area) / m));
    return extra ? add(a, extra) : a;
  };

  const k1v = accel(s.r, mass, s.v), k1r = s.v;
  const k2r = add(s.v, scale(k1v, dt / 2));
  const k2v = accel(add(s.r, scale(k1r, dt / 2)), mass - burned / 2, k2r);
  const k3r = add(s.v, scale(k2v, dt / 2));
  const k3v = accel(add(s.r, scale(k2r, dt / 2)), mass - burned / 2, k3r);
  const k4r = add(s.v, scale(k3v, dt));
  const k4v = accel(add(s.r, scale(k3r, dt)), mass - burned, k4r);
  const sum = (a, b, c, d) => scale(add(add(a, d), scale(add(b, c), 2)), dt / 6);

  s.r = add(s.r, sum(k1r, k2r, k3r, k4r));
  s.v = add(s.v, sum(k1v, k2v, k3v, k4v));
  active.fuel = active.fuel - burned < 1e-6 ? 0 : active.fuel - burned;
  if (extra) {
    s.gas = Math.max(0, s.gas - len(extra) * dt);
    if (!s.gas) s.message = 'Düsengas leer';
  }
  s.time += dt;
  if (s.node) {
    let added = scale(thrust, dt / mass);
    if (extra) added = add(added, scale(extra, dt));
    if ((burned > 0 || extra) && trackBurn(sim.system, s, added)) {
      s.throttle = 0;
      s.message = 'Manöver ausgeführt';
    }
  }
  if (s.chute > 0) s.chute = Math.min(1, s.chute + dt / CHUTE.seconds);
  heat(sim, density, dt);
  if (s.panels > 0 && 0.5 * density * dot(s.v, s.v) > WING.tear) {
    strip(sim, (id) => sim.parts[id].wing, 'Abgerissen');
  }
}

function destroy(sim, message, speed, cause) {
  const s = sim.state;
  s.status = 'crashed';
  s.throttle = 0;
  s.warpIndex = 0;
  s.rcs = vec();
  s.node = null;
  s.orbit = null;
  s.impact = { speed, cause };
  s.message = message;
}

function heat(sim, density, dt) {
  const s = sim.state;
  const load = density * len(s.v) ** 3 * HEAT.gain;
  s.heat += (load - s.heat) * Math.min(1, dt / HEAT.seconds);
  const cover = shieldCover(sim);
  if (cover > 0 && s.heat > HEAT.ablate) {
    s.ablator = Math.max(0, s.ablator - (s.heat - HEAT.ablate) * HEAT.wear * cover * dt);
  }
  if (s.heat > HEAT.fragile && cover < 0.5) burnOff(sim);
  if (s.heat > heatLimit(sim)) destroy(sim, 'Beim Wiedereintritt verglüht', len(s.v), 'heat');
}

// Solar cells and aerials in the airstream do not last; folded wings are safe.
function burnOff(sim) {
  const open = sim.state.panels > 0;
  strip(sim, (id) => FRAGILE.includes(id) || (open && Boolean(sim.parts[id].wing)), 'Verglüht');
}

// Takes lost parts off the ship.
function strip(sim, gone, word) {
  const s = sim.state;
  const lost = [];
  for (const stage of s.stages) {
    if (!stage.parts.some(gone)) continue;
    for (const id of stage.parts) {
      if (!gone(id)) continue;
      lost.push(sim.parts[id].name);
      stage.dry -= sim.parts[id].dry;
    }
    stage.parts = stage.parts.filter((id) => !gone(id));
    if (stage.cells) stage.cells = stage.cells.filter((c) => !gone(c.id));
  }
  if (!lost.length) return;
  if (!hasWings(sim)) { s.deploy = false; s.panels = 0; }
  s.charge = Math.min(s.charge, equipment(sim.parts, s.stages).battery);
  s.message = `${word}: ${[...new Set(lost)].join(', ')}`;
}

// How well the shield protects, 0 to 1. It sits under the capsule: it works once the
// lower stages are gone and it leads the way.
export function shieldCover(sim) {
  const s = sim.state;
  if (!(s.ablator > 0) || !s.stages[0].parts.includes('shield') || len(s.v) <= 1) return 0;
  const lead = -dot(sim.attitude.forward(s), unit(s.v)); // 1: exactly tail first
  return Math.min(1, Math.max(0, (lead - 0.5) / 0.35));
}

export const heatLimit = (sim) => HEAT.bare + (HEAT.shielded - HEAT.bare) * shieldCover(sim);

function changeZone(sim) {
  const s = sim.state;
  const next = switchBody(sim.system, s.body, { r: s.r, v: s.v }, s.time);
  s.body = next.body;
  s.r = next.r;
  s.v = next.v;
  s.orbit = null;
  s.node = null;
  s.message = `Einflussbereich: ${sim.system[s.body].name}`;
}

function powered(sim, dt) {
  const s = sim.state;
  s.orbit = null;
  integrate(sim, dt);
  if (s.status === 'crashed') return;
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
  // Out of the air the hull cools down again.
  s.heat *= Math.exp(-dt / HEAT.seconds);
  const body = sim.system[s.body];
  const floor = body.atmosphere ? body.radius + body.atmosphere.top : undefined;
  const event = findEvent(sim.system, s.orbit, s.time, end, 20000, floor);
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
  if (event.type === 'ground') {
    if (floor) {
      s.inAir = true;
      s.orbit = null;
      s.warpIndex = Math.min(s.warpIndex, 1);
    } else contact(sim);
  } else if (event.type === 'zone') {
    changeZone(sim);
    s.warpIndex = Math.min(s.warpIndex, 2);
  }
}

export function tick(sim, input = {}) {
  const s = sim.state;
  const spent = steer(sim, input) ?? 0;
  if (s.status === 'crashed') return;
  // The wings move in real time, like the other controls. Their springs need no power.
  s.panels = Math.max(0, Math.min(1, s.panels + (s.deploy ? STEP : -STEP) / WING.seconds));
  const start = s.time;
  advance(sim);
  if (s.status !== 'crashed') updatePower(sim, s.time - start, spent);
}

// Thruster gas while docked: the built-in station has plenty, your own what its ships brought.
function refill(sim) {
  const s = sim.state;
  const room = () => gasCapacity(sim.parts, s.stages) - s.gas;
  if ((s.dockedTo ?? STATION) === STATION) s.gas += room();
  else {
    const craft = s.fleet.find((c) => c.id === s.dockedTo);
    if (!craft?.modules) return;
    const moved = Math.max(0, Math.min(room(), craft.gas ?? 0));
    s.gas += moved;
    craft.gas -= moved;
  }
}

function advance(sim) {
  const s = sim.state;

  if (s.status === 'docked') {
    s.time += STEP * effectiveWarp(s);
    Object.assign(s, targetState(sim.system, s, s.dockedTo ?? STATION));
    refill(sim);
    return;
  }

  const body = sim.system[s.body];
  s.inAir = Boolean(s.status === 'flying' && body.atmosphere && len(s.r) - body.radius <= body.atmosphere.top);
  const warp = effectiveWarp(s);

  if (s.status === 'landed') {
    const active = s.stages[0];
    const weight = totalMass(s.stages) * body.mu / len(s.r) ** 2;
    if (!(thrusting(s) && s.throttle * active.thrust > weight)) {
      s.time += STEP * warp;
      return;
    }
    s.status = 'flying';
    s.flown = true;
    s.message = '';
    s.peak = 0;
  }

  if (thrusting(s) || s.inAir) {
    for (let i = 0; i < warp && s.status === 'flying'; i++) powered(sim, STEP);
  } else {
    coast(sim, STEP * warp);
  }

  if (s.status !== 'flying') return;
  if (s.body === 'home') s.peak = Math.max(s.peak, len(s.r) - sim.system.home.radius);
  else s.visitedMoon = true;
  const near = target(sim.system, s);
  if (near && near.craft?.status !== 'landed' && near.distance < CRASH.distance && near.speed > CRASH.speed) {
    destroy(sim, `Kollision mit ${near.name}: ${near.speed.toFixed(1)} m/s`, near.speed, 'impact');
    return;
  }
  if (canDock(sim.system, s, sim.attitude.forward(s))) {
    const met = target(sim.system, s);
    s.dockedTo = met.id;
    Object.assign(s, { r: met.at.r, v: met.at.v });
    s.status = 'docked';
    s.orbit = null;
    s.node = null;
    s.throttle = 0;
    s.rcs = vec();
    s.warpIndex = 0;
    s.message = 'Angedockt';
  }
}

export function serialize(sim) {
  // Status messages are passing notices, not part of the flight.
  const message = sim.state.status === 'flying' ? '' : sim.state.message;
  return JSON.stringify({ ...sim.state, message });
}

const goodStages = (sim, stages) => Array.isArray(stages) && stages.length > 0 &&
  stages.every((s) => Array.isArray(s.parts) && s.parts.every((id) => Object.hasOwn(sim.parts, id)));

const triple = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
const goodModules = (list, good) => Array.isArray(list) && list.every((m) => triple(m?.at) && triple(m.dir) && good(m));
// A station's stages are shared out among its modules.
const goodStation = (craft) => craft.modules === undefined || (goodModules(craft.modules, (m) => m.count > 0) &&
  craft.modules.reduce((n, m) => n + m.count, 0) === craft.stages.length);

export function restore(sim, text) {
  const data = JSON.parse(text);
  const ok = data?.version === SAVE_VERSION && Number.isFinite(data.time) &&
    (data.panels === undefined || Number.isFinite(data.panels)) &&
    Number.isFinite(data.r?.x) && Number.isFinite(data.v?.x) && Number.isFinite(data.angle) &&
    sim.system[data.body] && (!sim.state.q || Number.isFinite(data.q?.w)) && goodStages(sim, data.stages) &&
    (data.fleet === undefined || (Array.isArray(data.fleet) && data.fleet.every((c) => sim.system[c?.body] &&
      Number.isFinite(c.r?.x) && Number.isFinite(c.v?.x) && goodStages(sim, c.stages) && goodStation(c)))) &&
    (data.attached == null || goodModules(data.attached.modules, (m) => goodStages(sim, m.stages)));
  if (!ok) throw new Error('Spielstand ist ungültig');
  Object.assign(sim.state, { attached: null }, data);
}
