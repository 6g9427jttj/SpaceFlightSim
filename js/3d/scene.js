// Camera-relative 3D view: the camera sits at the origin and the world moves around it.
import * as THREE from '../../vendor/three/three.min.js';
import { vec, add, sub, scale, len, unit, cross3, dot } from '../core/vec.js';
import { rotate, fromAxis, turnTowards } from '../core/quat.js';
import { bodyState } from '../core/bodies.js';
import { frame3 } from '../core/orbit3.js';
import { createPlanet } from './planet.js';
import { createShip, createStation } from './ship.js';
import { attachGestures } from '../input/gestures.js';

export const VIEWS = ['chase', 'cockpit', 'map'];
const POINTS = 360;
const toThree = (target, v) => target.set(v.x, v.y, v.z);

export function createScene(canvas, system, catalog) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 2e9);
  const sunDirection = new THREE.Vector3(0.5, 0.75, 0.45).normalize();

  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.copy(sunDirection);
  scene.add(sun, new THREE.AmbientLight(0xffffff, 0.6));

  const home = createPlanet(system.home.radius, false, sunDirection);
  const moon = createPlanet(system.moon.radius, true, sunDirection);
  const ship = createShip(catalog);
  const station = createStation();
  scene.add(home.mesh, moon.mesh, ship.group, station);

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
  const stationDot = dotMarker(0x8fd3ff, 8);
  const parked = new Map(); // craft id -> { ship, dot }

  function parkedCraft(id) {
    if (!parked.has(id)) {
      const made = { ship: createShip(catalog), dot: dotMarker(0x8fd3ff, 8) };
      scene.add(made.ship.group);
      parked.set(id, made);
    }
    return parked.get(id);
  }

  // Camera control: drag to look around, wheel to zoom.
  const chase = { yaw: 0, pitch: 0.15, distance: 40 };
  const map = { yaw: 0, pitch: 1.2, distance: 4e6 };
  let view = 'chase';
  function zoom(factor) {
    if (view === 'map') map.distance = Math.min(8e7, Math.max(8e5, map.distance * factor));
    else chase.distance = Math.min(2000, Math.max(12, chase.distance * factor));
  }
  attachGestures(canvas, {
    zoom,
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

  function resize() {
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    camera.aspect = canvas.clientWidth / canvas.clientHeight;
    // On a tall screen, widen the view so the sides are not cut off.
    camera.fov = camera.aspect < 1 ? 75 : 60;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  // One predicted leg as a line around the body where it will be.
  function drawLeg(object, leg, time, relative) {
    const body = system[leg.orbit.body];
    const centre = bodyState(system, body.id, Math.max(time, leg.from)).r;
    const shape = frame3(body.mu, leg.state.r, leg.state.v);
    if (shape.p < 1) return null;
    const limit = shape.e >= 1 ? Math.acos(-1 / shape.e) - 0.02 : Math.PI;
    const from = shape.e < 1 ? shape.nu : Math.max(-limit, shape.nu);
    let to = shape.e < 1 ? from + Math.PI * 2 : limit;
    const event = leg.event && leg.event.type !== 'limit' ? leg.event : null;
    if (event) to = from + ((((shape.nuOf(event.state.r) - from) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2));
    const at = (nu) => relative(add(centre, shape.at(nu)));
    // Points crowd towards both ends, so the line stays smooth next to the ship.
    setLine(object, (f) => at(from + (to - from) * (f - (0.98 * Math.sin(2 * Math.PI * f)) / (2 * Math.PI))));
    return { body, centre, shape, event, at };
  }

  function draw(sim, shown, path, extra) {
    const state = sim.state;
    const host = bodyState(system, shown.body, shown.time).r;
    const shipAt = add(host, shown.r);
    const moonAt = bodyState(system, 'moon', shown.time).r;
    const up = unit(shown.r);
    let level = sub(heading, scale(up, dot(heading, up)));
    if (len(level) < 0.05) level = cross3(up, vec(0, 0, 1));
    heading = unit(level);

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

    toThree(camera.up, top);
    camera.lookAt(toThree(new THREE.Vector3(), relative(target)));
    home.update(relative(vec()));
    moon.update(relative(moonAt));

    ship.update({ ...state, q: shown.q });
    // Ports meet the nose of the ship being flown.
    stationDot.visible = false;
    station.visible = false;
    for (const [id, p] of parked) {
      if (extra.others.some((o) => o.id === id)) continue;
      scene.remove(p.ship.group, p.dot);
      parked.delete(id);
    }
    let aimed = null;
    for (const o of extra.others) {
      const centre = bodyState(system, o.body, shown.time).r;
      const pro = o.landed ? null : unit(o.v);
      const port = o.landed ? o.r : add(o.r, scale(pro, ship.height));
      const color = o.selected ? 0xffd166 : 0x8fd3ff;
      if (o.selected && !o.landed) aimed = o;
      let marker = stationDot;
      if (!o.stages) {
        toThree(station.position, relative(add(centre, port)));
        station.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), toThree(new THREE.Vector3(), pro));
        station.visible = view !== 'map';
      } else {
        const craft = parkedCraft(o.id);
        marker = craft.dot;
        const nose = o.landed ? unit(o.r) : scale(pro, -1);
        const q = turnTowards(fromAxis(vec(0, 1), 0), vec(0, 1), nose, Math.PI);
        craft.ship.update({ stages: o.stages, q, status: 'parked', throttle: 0, chute: 0, heat: 0 });
        const bottom = o.landed ? o.r : add(port, scale(pro, craft.ship.height));
        toThree(craft.ship.group.position, relative(add(centre, bottom)));
        craft.ship.group.visible = view !== 'map';
      }
      marker.visible = view === 'map';
      marker.material.color.set(color);
      toThree(marker.position, relative(add(centre, o.r)));
    }
    toThree(ship.group.position, relative(shipAt));
    ship.group.visible = view === 'chase';

    // Blue sky close to the home planet's surface.
    const height = shown.body === 'home' && view !== 'map' ? len(shown.r) - system.home.radius : Infinity;
    const sky = Math.max(0, 1 - height / 40000);
    renderer.setClearColor(new THREE.Color(0x03050b).lerp(new THREE.Color(0x6aa8e8), sky));
    starMaterial.opacity = 1 - sky;

    // Orbit lines and markers.
    [...lines, ...planned].forEach((l) => { l.visible = false; });
    periapsisDot.visible = apoapsisDot.visible = eventDot.visible = nodeDot.visible = false;
    path.forEach((leg, i) => {
      const drawn = drawLeg(lines[i], leg, shown.time, relative);
      if (!drawn || view !== 'map') return;
      const { body, centre, shape, event, at } = drawn;
      if (i === 0 && shape.periapsis > body.radius) {
        periapsisDot.visible = true;
        toThree(periapsisDot.position, at(0));
        if (shape.e < 1) {
          apoapsisDot.visible = true;
          toThree(apoapsisDot.position, at(Math.PI));
        }
      }
      if (event && !eventDot.visible) {
        eventDot.visible = true;
        eventDot.material.color.set(event.type === 'ground' ? 0xff6b5e : 0xffd166);
        toThree(eventDot.position, relative(add(centre, event.state.r)));
      }
    });
    if (extra.preview) {
      extra.preview.legs.forEach((leg, i) => drawLeg(planned[i], leg, shown.time, relative));
      nodeDot.visible = true;
      toThree(nodeDot.position, relative(add(host, extra.preview.at)));
    }
    stationOrbit.visible = false;
    if (view === 'map' && aimed) {
      drawLeg(stationOrbit, { orbit: { body: aimed.body }, state: aimed, from: shown.time }, shown.time, relative);
    }

    moonOrbit.visible = view === 'map';
    if (view === 'map') {
      setLine(moonOrbit, (f) => relative(vec(Math.cos(f * Math.PI * 2) * system.moon.orbitRadius,
        Math.sin(f * Math.PI * 2) * system.moon.orbitRadius, 0)));
    }
    shipDot.visible = view === 'map';
    toThree(shipDot.position, relative(shipAt));

    // A ring straight below the ship helps with landing.
    const altitude = len(shown.r) - system[shown.body].radius;
    landingRing.visible = false;
    if (view !== 'map' && state.status === 'flying' && altitude < 3000) {
      const e1 = unit(cross3(up, heading)), e2 = cross3(up, e1);
      const foot = add(host, scale(up, system[shown.body].radius + 0.2 + altitude * 0.002));
      setLine(landingRing, (f) => relative(add(foot, add(scale(e1, 6 * Math.cos(f * Math.PI * 2)), scale(e2, 6 * Math.sin(f * Math.PI * 2))))), 48);
    }

    renderer.render(scene, camera);
  }

  return {
    draw,
    get view() { return view; },
    cycleView() { view = VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length]; },
    toggleMap() { view = view === 'map' ? 'chase' : 'map'; },
    setView(name) { view = name; },
  };
}
