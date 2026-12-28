// Camera-relative 3D view: the camera sits at the origin and the world moves around it.
import * as THREE from '../../vendor/three/three.min.js';
import { vec, add, sub, scale, len, unit, cross3, dot } from '../core/vec.js';
import { rotate, fromAxis, turnTowards } from '../core/quat.js';
import { bodyState } from '../core/bodies.js';
import { frame3 } from '../core/orbit3.js';
import { dockingGuide, STATION } from '../core/station.js';
import { landing } from '../core/landing.js';
import { LIMITS } from '../core/sim.js';
import { box, rod, merge, partMaterial, environmentFor } from './models.js';
import { apsisTimes } from '../core/orbit3.js';
import { createLabels } from './labels.js';
import { distance } from '../ui/hud.js';
import { clock } from '../app/panels.js';
import { createPlanet } from './planet.js';
import { createShip, createStation } from './ship.js';
import { modulesOf } from '../core/modules.js';
import { createExplosion, createDiscard } from './explosion.js';
import { createLaunchSite, createSun, createHalo, createSmoke } from './scenery.js';
import { attachGestures } from '../input/gestures.js';
import { graphics } from '../app/settings.js';
import { createQuality } from './quality.js';

export const VIEWS = ['chase', 'cockpit', 'map'];
const POINTS = 360;
const toThree = (target, v) => target.set(v.x, v.y, v.z);
// Farther away than this, another craft is smaller than a pixel.
const SEEN = 20000;

export function createScene(canvas, system, catalog, { onPart, onCraft } = {}) {
  let quality = createQuality(graphics(), window.devicePixelRatio);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality.antialias, logarithmicDepthBuffer: true });
  renderer.setPixelRatio(quality.ratio);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 2e9);
  const sunDirection = new THREE.Vector3(0.5, 0.75, 0.45).normalize();

  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.copy(sunDirection);
  scene.add(sun, new THREE.AmbientLight(0xffffff, 0.6));

  const home = createPlanet(system.home.radius, false, sunDirection);
  const moon = createPlanet(system.moon.radius, true, sunDirection);
  const environment = environmentFor(renderer, sunDirection);
  const ship = createShip(catalog, environment);
  const station = createStation(catalog, environment);
  const explosion = createExplosion(environment);
  const discard = createDiscard(environment);
  const site = createLaunchSite();
  const sunSprite = createSun(sunDirection);
  const halo = createHalo(system.home.radius, system.home.atmosphere.top * 0.6, sunDirection);
  const smoke = createSmoke();
  ship.group.add(discard.group);
  scene.add(home.mesh, moon.mesh, ship.group, station.group, explosion.group, site, sunSprite, halo.mesh, smoke.group);
  let flown = null, stageCount = 0; // to notice a separation
  const nozzle = new THREE.Vector3(), back = new THREE.Vector3();
  let exploded = null; // the impact being shown
  let drawnAt = performance.now();
  const skyColor = new THREE.Color(), space = new THREE.Color(0x03050b), air = new THREE.Color(0x6aa8e8);
  const aim = new THREE.Vector3(), from = new THREE.Vector3(0, 1, 0);

  const starPositions = [];
  let seed = 11;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < 1500; i++) {
    const z = random() * 2 - 1, a = random() * Math.PI * 2, s = Math.sqrt(1 - z * z);
    starPositions.push(s * Math.cos(a) * 8e8, s * Math.sin(a) * 8e8, z * 8e8);
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
  const starMaterial = new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true });
  scene.add(new THREE.Points(starGeometry, starMaterial));

  function line(color) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array((POINTS + 1) * 3), 3));
    const object = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color }));
    object.frustumCulled = false;
    scene.add(object);
    return object;
  }
  const lines = [line(0x6fe3ff), line(0xffd166)];
  const planned = [line(0xe08bff), line(0xb45fd9)];
  const stationOrbit = line(0x3b6f8f);
  const moonOrbit = line(0x555b6e);
  const landingRing = line(0x6bff9e);
  const spotRing = line(0xffd166);
  // Rings in front of the target port: fly through them with the nose.
  const guideRings = [4, 12, 22, 34, 48, 64].map((back) => ({ back, line: line(0x6bff9e) }));
  const SAFE = 0x6bff9e, CARE = 0xffd166, DANGER = 0xff6b5e;

  const flagGeometry = merge([{ pieces: [
    rod([0, 0, 0], [0, 3.2, 0], 0.07, 0xaab3c5),
    box(1.3, 0.8, 0.05, 0xd9772f, [0.7, 2.75, 0]),
  ] }]);
  const flagMaterial = partMaterial({ emissive: 0x222222 });
  const flagMeshes = [];
  function drawFlags(flags, time, eye, relative) {
    while (flagMeshes.length < flags.length) {
      const mesh = new THREE.Mesh(flagGeometry, flagMaterial);
      scene.add(mesh);
      flagMeshes.push(mesh);
    }
    flagMeshes.forEach((mesh, i) => {
      const flag = flags[i];
      mesh.visible = false;
      if (!flag || view === 'map') return;
      const up = unit(flag.r);
      let side = cross3(up, vec(0, 0, 1));
      if (len(side) < 0.1) side = cross3(up, vec(1, 0, 0));
      // Beside the ship that planted it, not inside.
      const at = add(bodyState(system, flag.body, time).r, add(flag.r, scale(unit(side), 6)));
      if (len(sub(at, eye)) > 5000) return;
      mesh.visible = true;
      mesh.quaternion.setFromUnitVectors(from, toThree(aim, up));
      toThree(mesh.position, relative(at));
    });
  }

  // A circle lying across `normal`.
  function setCircle(object, centre, normal, radius, relative) {
    let e1 = cross3(normal, vec(0, 0, 1));
    if (len(e1) < 0.1) e1 = cross3(normal, vec(1, 0, 0));
    e1 = unit(e1);
    const e2 = cross3(normal, e1);
    setLine(object, (f) => relative(add(centre, add(scale(e1, radius * Math.cos(f * Math.PI * 2)), scale(e2, radius * Math.sin(f * Math.PI * 2))))), 48);
  }

  // Points are stored relative to an anchor, so a line need not be rebuilt when the camera moves.
  function setLine(object, pointAt, count = POINTS) {
    const attribute = object.geometry.attributes.position;
    for (let i = 0; i <= count; i++) {
      const p = pointAt(i / count);
      attribute.setXYZ(i, p.x, p.y, p.z);
    }
    object.geometry.setDrawRange(0, count + 1);
    attribute.needsUpdate = true;
    object.visible = true;
  }

  // Screen-sized dots for the map.
  function dotMarker(color, size) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
    const point = new THREE.Points(geometry, new THREE.PointsMaterial({ color, size, sizeAttenuation: false, depthTest: false }));
    point.frustumCulled = false;
    scene.add(point);
    return point;
  }
  const shipDot = dotMarker(0xffffff, 9);
  const periapsisDot = dotMarker(0x6fe3ff, 7);
  const apoapsisDot = dotMarker(0x3d7bff, 7);
  const eventDot = dotMarker(0xff6b5e, 8);
  const nodeDot = dotMarker(0xe08bff, 11);
  // The points of the path after an encounter and of the planned one.
  const nextDot = dotMarker(0x6fe3ff, 7);
  const plannedDots = [dotMarker(0xe08bff, 7), dotMarker(0xb45fd9, 7)];
  const moonLabel = new THREE.Object3D(); // only marks where the Moon's name goes
  const labels = createLabels(canvas);
  const texts = new Map(); // the label texts are only worked out twice a second
  let textsAt = 0;
  const stationDot = dotMarker(0x8fd3ff, 8);
  const parked = new Map(); // craft id -> { ship, dot }
  const built = new Map(); // station id -> { station, dot }, of the player's own
  station.dot = stationDot;

  function ownStation(id) {
    if (!built.has(id)) {
      const made = createStation(catalog, environment);
      made.dot = dotMarker(0x8fd3ff, 8);
      scene.add(made.group);
      built.set(id, made);
    }
    return built.get(id);
  }

  // Stations are only rebuilt when a module has joined them.
  function assemble(made, state, o) {
    const count = o.modules?.length ?? 0;
    if (made.done && made.list === o.modules && made.count === count && made.open === o.panels) return;
    Object.assign(made, { list: o.modules, count, open: o.panels, done: true });
    made.build(modulesOf(state, o.id), { builtin: o.id === STATION, open: o.panels });
  }
  // Stations keep their port to the rear, their wide side level, and turn once per orbit.
  const basis = new THREE.Matrix4(), axisX = new THREE.Vector3(), axisY = new THREE.Vector3(), axisZ = new THREE.Vector3();
  function alongOrbit(quaternion, r, pro) {
    toThree(axisY, scale(pro, -1));
    toThree(axisX, unit(cross3(r, pro)));
    axisZ.crossVectors(axisX, axisY);
    quaternion.setFromRotationMatrix(basis.makeBasis(axisX, axisY, axisZ));
  }

  function parkedCraft(id) {
    if (!parked.has(id)) {
      const made = { ship: createShip(catalog, environment), dot: dotMarker(0x8fd3ff, 8) };
      scene.add(made.ship.group);
      parked.set(id, made);
    }
    return parked.get(id);
  }

  // Camera control: drag to look around, wheel to zoom.
  const chase = { yaw: 0, pitch: 0.15, distance: 40 };
  const map = { yaw: 0, pitch: 1.2, distance: 4e6 };
  let view = 'chase';
  // Until the player zooms the map themselves, it opens wide enough for the orbit.
  let zoomed = false, fitted = false;
  const clampMap = (distance) => Math.min(8e7, Math.max(8e5, distance));
  function fit(path, preview) {
    let extent = 0;
    for (const leg of [path[0], preview?.legs[0]]) {
      if (!leg) continue;
      const body = system[leg.orbit.body];
      const shape = frame3(body.mu, leg.orbit.r, leg.orbit.v);
      // Around the Moon the map has to reach from the home planet all the way out.
      const reach = body.id === 'moon' ? system.moon.orbitRadius + body.radius
        : Math.min(shape.apoapsis, system.moon.orbitRadius);
      extent = Math.max(extent, reach);
    }
    extent = Math.max(extent, system.home.radius * 1.3);
    const half = Math.tan((camera.fov * Math.PI) / 360) * Math.min(1, camera.aspect);
    map.distance = clampMap((extent * 1.15) / half);
  }
  function zoom(factor) {
    if (view === 'map') {
      map.distance = clampMap(map.distance * factor);
      zoomed = true;
    }
    else chase.distance = Math.min(2000, Math.max(12, chase.distance * factor));
  }
  // A tap on a part of the ship, or on another craft, opens its options.
  const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2();
  function tap(e) {
    if (view !== 'chase') return;
    const frame = canvas.getBoundingClientRect();
    const x = e.clientX - frame.left, y = e.clientY - frame.top;
    pointer.set((x / frame.width) * 2 - 1, 1 - (y / frame.height) * 2);
    raycaster.setFromCamera(pointer, camera);
    const cell = ship.group.visible ? ship.pick(raycaster, camera, x, y, frame.width, frame.height) : null;
    if (cell) return onPart?.(cell);
    const others = [station.group, ...[...built.values()].map((s) => s.group), ...[...parked.values()].map((p) => p.ship.group)]
      .filter((o) => o.visible);
    let hit = raycaster.intersectObjects(others, true)[0]?.object;
    const id = [...parked].find(([, p]) => p.ship.group === hit?.parent)?.[0] ??
      [...built].find(([, s]) => s.group === hit)?.[0];
    if (hit === station.group) onCraft?.(STATION);
    else if (id) onCraft?.(id);
    else onPart?.(null);
  }
  // A frame around the part whose options are open.
  const selection = new THREE.Box3Helper(new THREE.Box3(), 0xffd166);
  ship.group.add(selection);
  selection.visible = false;
  let boxed = null; // the part the frame was fitted to
  attachGestures(canvas, {
    zoom,
    tap,
    drag(dx, dy) {
      if (view === 'cockpit') return;
      const c = view === 'map' ? map : chase;
      c.yaw -= dx * 0.006;
      c.pitch = Math.min(1.5, Math.max(-1.5, c.pitch + dy * 0.006));
    },
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoom(Math.exp(e.deltaY * 0.0012));
  }, { passive: false });

  // A level reference direction, carried along as the ship moves around a body.
  let heading = vec(1);

  let shifted = 0; // how far the picture is moved up
  function resize() {
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    camera.aspect = canvas.clientWidth / canvas.clientHeight;
    // On a tall screen, widen the view so the sides are not cut off.
    camera.fov = camera.aspect < 1 ? 75 : 60;
    camera.updateProjectionMatrix();
    shifted = -1; // the offset has to be set again for the new size
  }
  window.addEventListener('resize', resize);
  setDetail();

  // One predicted leg as a line around the body where it will be. The points are
  // relative to that body and only recomputed when the prediction changes.
  function drawLeg(object, leg, time, relative) {
    const body = system[leg.orbit.body];
    const centre = bodyState(system, body.id, Math.max(time, leg.from)).r;
    const key = leg.key ?? leg;
    const known = object.userData.key === key ? object.userData.drawn : undefined;
    // The points are densest where the ship was, so the line is drawn anew once it has moved on.
    const moved = known ? known.shape.nuOf(leg.state.r) - known.from : 0;
    if (known === null) return null;
    if (known && Math.abs(Math.atan2(Math.sin(moved), Math.cos(moved))) < 0.01) {
      object.visible = true;
      toThree(object.position, relative(centre));
      return { ...known, centre, at: (nu) => relative(add(centre, known.shape.at(nu))) };
    }
    object.userData = { key, drawn: null };
    const shape = frame3(body.mu, leg.state.r, leg.state.v);
    if (shape.p < 1) return null;
    const limit = shape.e >= 1 ? Math.acos(-1 / shape.e) - 0.02 : Math.PI;
    const from = shape.e < 1 ? shape.nu : Math.max(-limit, shape.nu);
    let to = shape.e < 1 ? from + Math.PI * 2 : limit;
    const event = leg.event && leg.event.type !== 'limit' ? leg.event : null;
    if (event) to = from + ((((shape.nuOf(event.state.r) - from) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2));
    const at = (nu) => relative(add(centre, shape.at(nu)));
    // Points crowd towards both ends, so the line stays smooth next to the ship.
    setLine(object, (f) => shape.at(from + (to - from) * (f - (0.98 * Math.sin(2 * Math.PI * f)) / (2 * Math.PI))));
    toThree(object.position, relative(centre));
    // Where the ship is on the new line, which may be clipped on an open path.
    object.userData.drawn = { body, shape, event, from: shape.nu };
    return { body, centre, shape, event, at };
  }

  // The chosen graphics setting, or what this device can keep up with.
  function setDetail() {
    renderer.setPixelRatio(quality.ratio);
    home.detail(quality.fine);
    moon.detail(quality.fine);
    resize();
  }
  function adapt(elapsed) {
    if (quality.mode !== graphics()) quality = createQuality(graphics(), window.devicePixelRatio);
    else if (!quality.frame(elapsed)) return;
    setDetail();
  }

  // "Pe 35 km · 4 min 10 s" for the low or high point of an orbit.
  function apsisText(name, leg, shape, time) {
    const body = system[leg.orbit.body];
    const high = name.endsWith('Ap');
    const height = (high ? shape.p / (1 - shape.e) : shape.p / (1 + shape.e)) - body.radius;
    const ahead = apsisTimes(body.mu, leg.orbit.r, leg.orbit.v)[high ? 'apo' : 'peri'];
    const left = ahead === null ? -1 : leg.orbit.t + ahead - time;
    return `${name} ${distance(height)}${left > 0 && shape.e > 0.003 ? ` · ${clock(left)}` : ''}`;
  }

  function draw(sim, shown, path, extra) {
    const state = sim.state;
    const now = performance.now();
    const elapsed = (now - drawnAt) / 1000;
    drawnAt = now;
    adapt(elapsed);
    const host = bodyState(system, shown.body, shown.time).r;
    const shipAt = add(host, shown.r);
    const moonAt = bodyState(system, 'moon', shown.time).r;
    const up = unit(shown.r);
    let level = sub(heading, scale(up, dot(heading, up)));
    if (len(level) < 0.05) level = cross3(up, vec(0, 0, 1));
    heading = unit(level);

    if (view !== 'map') fitted = false;
    else if (!fitted && !zoomed) {
      fit(path, extra.preview);
      fitted = true;
    }

    // Camera position and aim in world coordinates.
    let eye, target, top;
    if (view === 'cockpit') {
      eye = add(shipAt, rotate(shown.q, vec(0, ship.height + 1, 0)));
      target = add(eye, rotate(shown.q, vec(0, 10, 0)));
      top = rotate(shown.q, vec(0, 0, 1));
    } else if (view === 'map') {
      const c = Math.cos(map.pitch);
      const offset = vec(Math.cos(map.yaw - Math.PI / 2) * c, Math.sin(map.yaw - Math.PI / 2) * c, Math.sin(map.pitch));
      target = host;
      eye = add(host, scale(offset, map.distance));
      top = vec(0, 0, 1);
    } else {
      const side = cross3(up, heading);
      const flat = add(scale(heading, Math.cos(chase.yaw)), scale(side, Math.sin(chase.yaw)));
      const offset = add(scale(flat, Math.cos(chase.pitch)), scale(up, Math.sin(chase.pitch)));
      target = add(shipAt, scale(up, ship.height / 2));
      eye = add(target, scale(offset, chase.distance));
      // Never let the camera sink into the ground.
      const centre = shown.body === 'moon' ? moonAt : vec();
      const low = system[shown.body].radius + 1.5;
      if (len(sub(eye, centre)) < low) eye = add(centre, scale(unit(sub(eye, centre)), low));
      top = up;
    }
    const relative = (p) => sub(p, eye);
    // On a tall screen the node panel covers the lower part: move the map up, out from under it.
    const shift = view === 'map' && state.node && camera.aspect < 1 ? 0.14 : 0;
    if (shift !== shifted) {
      shifted = shift;
      const { clientWidth: w, clientHeight: h } = canvas;
      if (shift) camera.setViewOffset(w, h, 0, h * shift, w, h);
      else camera.clearViewOffset();
    }

    toThree(camera.up, top);
    camera.lookAt(toThree(aim, relative(target)));
    home.update(relative(vec()));
    moon.update(relative(moonAt));

    // One stage fewer on the same ship: the lower one has just been dropped.
    if (state.stages === flown && state.stages.length === stageCount - 1) {
      discard.start(ship.pieces.filter((p) => p.stage === 0));
    } else if (state.stages !== flown) discard.clear();
    flown = state.stages;
    stageCount = state.stages.length;
    ship.update({ ...state, q: shown.q });
    const chosen = extra.selected ?? null;
    selection.visible = Boolean(chosen);
    // Wings and lost parts change shape, so the frame is refitted now and then.
    if (chosen && (chosen !== boxed || state.panels % 1 || now - textsAt > 500)) ship.boxOf(chosen, selection.box).expandByScalar(0.1);
    boxed = chosen;
    discard.update(elapsed);
    // Ports meet the nose of the ship being flown.
    stationDot.visible = false;
    station.group.visible = false;
    for (const [id, p] of parked) {
      if (extra.others.some((o) => o.id === id && !o.modules)) continue;
      scene.remove(p.ship.group, p.dot);
      parked.delete(id);
    }
    for (const [id, made] of built) {
      if (extra.others.some((o) => o.id === id && o.modules)) continue;
      scene.remove(made.group, made.dot);
      made.group.geometry.dispose();
      built.delete(id);
    }
    let aimed = null, approach = null;
    const named = []; // [marker, key, text()] for the map
    if (now - textsAt > 500) {
      textsAt = now;
      texts.clear();
    }
    const guide = view !== 'map' && state.status === 'flying' ? dockingGuide(system, state, rotate(state.q, vec(0, 1))) : null;
    for (const o of extra.others) {
      const centre = bodyState(system, o.body, shown.time).r;
      const pro = o.landed ? null : unit(o.v);
      const port = o.landed ? o.r : add(o.r, scale(pro, ship.height));
      const color = o.selected ? 0xffd166 : 0x8fd3ff;
      if (o.selected && !o.landed) aimed = o;
      if (guide && guide.id === o.id && guide.distance < 500) approach = { port: add(centre, port), axis: pro };
      let marker;
      if (o.id === STATION || o.modules) {
        const made = o.id === STATION ? station : ownStation(o.id);
        marker = made.dot;
        assemble(made, state, o);
        // The port meets the ship's nose; everything else lies ahead of it.
        toThree(made.group.position, relative(add(centre, add(port, scale(pro, made.height)))));
        alongOrbit(made.group.quaternion, o.r, pro);
        made.group.visible = view !== 'map' && len(sub(add(centre, port), eye)) < SEEN;
      } else {
        const craft = parkedCraft(o.id);
        marker = craft.dot;
        const nose = o.landed ? unit(o.r) : scale(pro, -1);
        // A craft too far away to see needs no new model; its height is known after the first one.
        if (!craft.ship.height || (view !== 'map' && len(sub(add(centre, o.r), eye)) < SEEN + 500)) {
          const q = turnTowards(fromAxis(vec(0, 1), 0), vec(0, 1), nose, Math.PI);
          craft.ship.update({ stages: o.stages, q, status: 'parked', throttle: 0, chute: 0, heat: 0, panels: o.panels });
        }
        const bottom = o.landed ? o.r : add(port, scale(pro, craft.ship.height));
        toThree(craft.ship.group.position, relative(add(centre, bottom)));
        craft.ship.group.visible = view !== 'map' && len(sub(add(centre, bottom), eye)) < SEEN;
      }
      marker.visible = view === 'map';
      marker.material.color.set(color);
      toThree(marker.position, relative(add(centre, o.r)));
      named.push([marker, o.id, () => o.name]);
    }
    toThree(ship.group.position, relative(shipAt));
    const crashed = state.status === 'crashed' && state.impact;
    ship.group.visible = view === 'chase' && !crashed;
    if (!crashed) {
      exploded = null;
      explosion.clear();
    } else if (exploded !== state.impact) {
      exploded = state.impact;
      explosion.start({
        pieces: ship.pieces,
        quaternion: ship.group.quaternion,
        normal: toThree(aim, up),
        speed: state.impact.speed,
        onGround: len(shown.r) - system[shown.body].radius < 5,
      });
    }
    if (explosion.active) {
      toThree(explosion.group.position, relative(shipAt));
      explosion.group.visible = true;
      explosion.update(elapsed);
    }

    // Blue sky close to the home planet's surface.
    const height = shown.body === 'home' && view !== 'map' ? len(shown.r) - system.home.radius : Infinity;
    const sky = Math.max(0, 1 - height / 40000);
    renderer.setClearColor(skyColor.copy(space).lerp(air, sky));
    starMaterial.opacity = 1 - sky;

    // Scenery.
    toThree(sunSprite.position, sunSprite.userData.offset);
    const above = len(shown.r) - system.home.radius;
    const far = shown.body !== 'home' || view === 'map' || above > 15000;
    halo.update(relative(vec()), far ? 1 - sky * 0.9 : 0);
    const pad = vec(0, system.home.radius, 0);
    site.visible = view !== 'map' && len(sub(pad, eye)) < 20000;
    if (site.visible) toThree(site.position, relative(pad));
    const inAir = shown.body === 'home' && view !== 'map';
    if (!inAir) smoke.clear();
    else {
      back.set(0, -1, 0).applyQuaternion(ship.group.quaternion);
      smoke.update(elapsed, {
        burn: state.status !== 'crashed' && state.stages[0].fuel > 0 && state.status !== 'docked' ? state.throttle : 0,
        nozzle: toThree(nozzle, shipAt),
        back,
        ground: above < 30,
        height: above,
        eye,
      });
    }

    // Orbit lines and markers.
    [...lines, ...planned].forEach((l) => { l.visible = false; });
    periapsisDot.visible = apoapsisDot.visible = eventDot.visible = nodeDot.visible = false;
    nextDot.visible = plannedDots[0].visible = plannedDots[1].visible = false;
    path.forEach((leg, i) => {
      const drawn = drawLeg(lines[i], leg, shown.time, relative);
      if (!drawn || view !== 'map') return;
      const { body, centre, shape, event, at } = drawn;
      if (i === 0 && shape.periapsis > body.radius) {
        periapsisDot.visible = true;
        toThree(periapsisDot.position, at(0));
        named.push([periapsisDot, 'pe', () => apsisText('Pe', leg, shape, shown.time)]);
        if (shape.e < 1) {
          apoapsisDot.visible = true;
          toThree(apoapsisDot.position, at(Math.PI));
          named.push([apoapsisDot, 'ap', () => apsisText('Ap', leg, shape, shown.time)]);
        }
      }
      // The closest point of the coming encounter.
      if (i === 1 && shape.periapsis > body.radius) {
        nextDot.visible = true;
        toThree(nextDot.position, at(0));
        named.push([nextDot, 'next', () => apsisText(body.id === 'moon' ? 'Mond-Pe' : 'Pe danach', leg, shape, shown.time)]);
      }
      if (event && !eventDot.visible) {
        eventDot.visible = true;
        eventDot.material.color.set(event.type === 'ground' ? 0xff6b5e : 0xffd166);
        toThree(eventDot.position, relative(add(centre, event.state.r)));
        const what = event.type === 'ground' ? 'Aufschlag' : body.id === 'home' ? 'Mond-Einfluss' : 'Mond verlassen';
        named.push([eventDot, 'event', () => `${what} · ${clock(event.t - shown.time)}`]);
      }
    });
    if (extra.preview) {
      extra.preview.legs.forEach((leg, i) => {
        const drawn = drawLeg(planned[i], leg, shown.time, relative);
        if (!drawn || view !== 'map') return;
        const { body, shape, at } = drawn;
        if (shape.periapsis <= body.radius) return;
        // After the burn: the height on the far side is what a node is usually set by.
        const high = i === 0 && shape.e < 1;
        plannedDots[i].visible = true;
        toThree(plannedDots[i].position, at(high ? Math.PI : 0));
        const name = high ? 'Neu: Ap' : i === 0 ? 'Neu: Pe' : body.id === 'moon' ? 'Neu: Mond-Pe' : 'Neu: Pe danach';
        named.push([plannedDots[i], `planned${i}`, () => apsisText(name, leg, shape, shown.time)]);
      });
      nodeDot.visible = true;
      toThree(nodeDot.position, relative(add(host, extra.preview.at)));
      if (sim.state.node) named.push([nodeDot, 'node', () => `Knoten · ${clock(Math.max(0, sim.state.node?.t - shown.time))}`]);
    }
    stationOrbit.visible = false;
    if (view === 'map' && aimed) {
      // The target's orbit hardly changes: redraw it once a second.
      const key = `${aimed.id}|${Math.floor(now / 1000)}`;
      drawLeg(stationOrbit, { key, orbit: { body: aimed.body }, state: aimed, from: shown.time }, shown.time, relative);
    }

    moonOrbit.visible = view === 'map';
    if (view === 'map') {
      if (!moonOrbit.userData.built) {
        moonOrbit.userData.built = true;
        setLine(moonOrbit, (f) => bodyState(system, 'moon', (f * Math.PI * 2) / system.moon.rate).r);
      }
      toThree(moonOrbit.position, relative(vec()));
    }
    shipDot.visible = view === 'map';
    toThree(shipDot.position, relative(shipAt));

    // A ring straight below the ship helps with landing: green once slow enough to touch down.
    const radius = system[shown.body].radius;
    const altitude = len(shown.r) - radius;
    landingRing.visible = spotRing.visible = false;
    if (view !== 'map' && state.status === 'flying') {
      const vertical = dot(shown.v, up);
      const safe = vertical >= -LIMITS.vertical && len(sub(shown.v, scale(up, vertical))) <= LIMITS.sideways;
      if (altitude < 3000) {
        landingRing.material.color.set(safe ? SAFE : altitude < 100 ? DANGER : CARE);
        setCircle(landingRing, add(host, scale(up, radius + 0.2 + altitude * 0.002)), up, 6, relative);
      }
      // A second ring where the ship will hit the ground if nothing changes.
      const down = landing(system, state);
      if (down && down.height > 30) {
        const normal = unit(down.spot);
        const far = len(sub(add(host, down.spot), eye));
        setCircle(spotRing, add(host, scale(normal, radius + 0.5 + far * 0.002)), normal, Math.max(8, far * 0.012), relative);
      }
    }

    if (guide) {
      const color = !guide.slow ? DANGER : guide.aligned ? SAFE : CARE;
      for (const ring of guideRings) {
        if (!approach) break;
        ring.line.material.color.set(color);
        setCircle(ring.line, sub(approach.port, scale(approach.axis, ring.back)), approach.axis, 1.5 + ring.back * 0.05, relative);
      }
    }
    if (!approach) for (const ring of guideRings) ring.line.visible = false;
    drawFlags(extra.flags ?? [], shown.time, eye, relative);

    renderer.render(scene, camera);

    if (view !== 'map') labels.clear();
    else {
      moonLabel.position.copy(toThree(aim, relative(moonAt)));
      named.push([moonLabel, 'moon', () => 'Mond']);
      labels.show(camera, named.filter(([marker]) => marker.visible).map(([marker, key, text]) => {
        if (!texts.has(key)) texts.set(key, text());
        return { at: marker.position, text: texts.get(key) };
      }));
    }
  }

  return {
    draw,
    get view() { return view; },
    cycleView() { view = VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length]; },
    toggleMap() { view = view === 'map' ? 'chase' : 'map'; },
    setView(name) { view = name; },
  };
}
