// The 3D ship builder: drag parts from the shelf onto the ship, where they snap on.
import * as THREE from '../../vendor/three/three.min.js';
import { element, button } from '../app/dialogs.js';
import { checkDesign, designStats, reach, toStages, toCells, rowsOf, isRadial, STARTER, MOON_SHIP, SATELLITE } from '../core/design.js';
import { mount, footprint } from '../core/mount.js';
import { CENTRE, mirrored, occupant, openSpots, snap, insertPair, remove, moduleAbove, move } from '../core/assembly.js';
import { equipment } from '../core/power.js';
import { totalMass, createStages, crewed } from '../core/vessel.js';
import { grouped, legsAround, merge, rod, shipMaterial, environmentFor } from './models.js';

const EMPTY_ROW = 1.6;
const number = (n) => Math.round(n).toLocaleString('de-DE');
const STAGE_COLOURS = ['#6bff9e', '#ffd166', '#6fe3ff', '#e08bff'];
// The shelf's drawers: [the `group` of the parts, label].
const DRAWERS = [['', 'Alle'], ['drive', 'Antrieb'], ['control', 'Steuerung'], ['power', 'Strom & Funk'], ['station', 'Station'], ['gear', 'Ausrüstung']];

export function createBuilder(catalog, { design, launch, library }) {
  const canvas = element('canvas', { className: 'stage3d' });
  canvas.setAttribute('aria-label', 'Bauplatz: Teile ziehen, leere Fläche ziehen zum Drehen und Verschieben');
  const info = element('div', { className: 'info', role: 'status' });
  const hint = element('p', { className: 'hint' });
  const shelf = element('div', { className: 'shelf' });
  const tools = element('div', { className: 'bar' });
  const actions = element('div', { className: 'bar' });
  const drawers = element('div', { className: 'bar drawers' });
  const dialog = element('dialog', { className: 'builder3d' }, tools,
    element('div', { className: 'work' }, canvas, info, hint), actions, drawers, shelf);
  document.body.append(dialog);

  let cells = [], undo = [], redo = [];
  let held = null, selected = null, symmetry = true, whole = false, note = '';
  let drag = null; // { id, group, origin, target, moved }
  let renderer, scene, camera, ghost, marks, ship, ring, bands;
  let floor = [0];
  let placing = mount(catalog, []); // where the parts of the design stand
  const view = { yaw: 0.35, y: 9, distance: 34 };
  let material, ghostMaterial, drawer = '';
  const meshes = new Map(); // cell -> mesh
  const thumbs = new Map();

  const height = (id) => catalog.parts[id].h;
  const name = (id) => catalog.parts[id].name;

  // Row heights in metres, so that parts sit on each other as they will in flight.
  function measureRows() {
    const rows = [];
    for (const c of cells) {
      const n = rowsOf(catalog, c.id);
      for (let i = 0; i < n; i++) rows[c.y + i] = Math.max(rows[c.y + i] ?? 0, height(c.id) / n);
    }
    floor = [0];
    for (let y = 0; y < 18; y++) floor[y + 1] = floor[y] + (rows[y] || (rows[y] === 0 ? 0.8 : EMPTY_ROW));
  }

  const stand = (list) => mount(catalog, list, { floor, cap: true });

  function meshOf(p, parts, mat) {
    // Landing legs stand around the base wherever the part sits, just as in flight.
    const group = p.id === 'legs' ? { pieces: legsAround(footprint(parts)) } : grouped(p);
    return new THREE.Mesh(merge([group]), mat);
  }

  // Meshes for `moved` cells, placed as they would be among `others`.
  function phantom(others, moved) {
    const { parts } = stand([...others, ...moved]);
    return parts.slice(others.length).map((p) => meshOf(p, parts, ghostMaterial));
  }

  function setup() {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0a1022);
    camera = new THREE.PerspectiveCamera(40, 1, 0.5, 500);
    const sun = new THREE.DirectionalLight(0xffffff, 2);
    sun.position.set(0.5, 0.8, 1);
    scene.add(sun, new THREE.AmbientLight(0xffffff, 0.5));
    const environment = environmentFor(renderer, sun.position);
    material = shipMaterial(environment);
    ghostMaterial = shipMaterial(environment, { transparent: true, opacity: 0.6, depthWrite: false });
    const grid = new THREE.GridHelper(48, 24, 0x2e4a7a, 0x18233f);
    grid.position.y = -0.2;
    scene.add(grid);
    ship = new THREE.Group();
    ring = new THREE.Box3Helper(new THREE.Box3(), 0xffd166);
    marks = new THREE.Group();
    bands = new THREE.Group();
    scene.add(ship, ring, marks, bands);
    makeThumbs();
    new ResizeObserver(resize).observe(canvas);
  }

  // A small picture of each part for the shelf.
  function makeThumbs() {
    const small = new THREE.Scene();
    const eye = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    const light = new THREE.DirectionalLight(0xffffff, 2);
    light.position.set(0.5, 0.8, 1);
    small.add(light, new THREE.AmbientLight(0xffffff, 0.6));
    renderer.setPixelRatio(1);
    renderer.setSize(96, 96, false);
    for (const id of Object.keys(catalog.parts)) {
      // Side parts turn their face to the viewer.
      const radial = isRadial(catalog, id);
      // Wings and legs are long sideways and are shown from the front.
      const flat = id === 'solarWing' || id === 'legs';
      const mesh = new THREE.Mesh(merge([grouped({
        id, x: 0, y: 0, z: 0, yaw: radial && !flat ? -1.1 : 0, h: height(id) || 1.6, face: radial ? 'side' : 'stack',
        r: catalog.parts[id].r ?? 1.2, slope: 0,
      }, 1)]), material);
      small.add(mesh);
      mesh.geometry.computeBoundingSphere();
      const { center, radius } = mesh.geometry.boundingSphere;
      const far = radius / Math.sin((15 * Math.PI) / 180);
      eye.position.set(center.x + far * 0.45, center.y + far * 0.3, center.z + far * 0.84);
      eye.lookAt(center);
      renderer.render(small, eye);
      thumbs.set(id, canvas.toDataURL());
      small.remove(mesh);
      mesh.geometry.dispose();
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  }

  let queued = false;
  // Draws only when something changed.
  function paint() {
    if (queued || !renderer) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (!dialog.open) return;
      const s = Math.sin(view.yaw), c = Math.cos(view.yaw);
      camera.position.set(s * view.distance, view.y + view.distance * 0.12, c * view.distance);
      camera.lookAt(0, view.y, 0);
      renderer.render(scene, camera);
    });
  }

  function resize() {
    if (!canvas.clientWidth || !canvas.clientHeight) return;
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    camera.aspect = canvas.clientWidth / canvas.clientHeight;
    camera.updateProjectionMatrix();
    paint();
  }

  // Brings the whole ship into view.
  function frameShip() {
    const top = cells.reduce((t, c) => Math.max(t, floor[c.y + rowsOf(catalog, c.id)]), 8);
    const reach = placing.parts.filter((p) => p.face === 'stack').reduce((w, p) => Math.max(w, Math.abs(p.x) + p.r), 3);
    const tan = Math.tan((20 * Math.PI) / 180);
    const aspect = canvas.clientWidth / canvas.clientHeight || 1;
    // On a narrow screen the figures lie across the view, so the ship stands below them.
    const covered = canvas.clientWidth < 700 ? Math.min(0.4, info.offsetHeight / (canvas.clientHeight || 1)) : 0;
    view.distance = Math.max((top / 2 + 1 + 2 * (1 - covered)) / (tan * (1 - covered)), (reach + 3.5) / (tan * aspect));
    view.y = top / 2 + covered * view.distance * tan * 0.85;
    paint();
  }

  function rebuild() {
    for (const mesh of ship.children) mesh.geometry.dispose();
    meshes.clear();
    ship.clear();
    measureRows();
    placing = stand(cells);
    const lifted = drag?.moved ? drag.group : null;
    for (const p of placing.parts) {
      if (lifted?.includes(p.cell)) continue;
      const mesh = meshOf(p, placing.parts, material);
      mesh.userData.cell = p.cell;
      meshes.set(p.cell, mesh);
      ship.add(mesh);
    }
    for (const strut of placing.struts) {
      if (!lifted?.includes(strut.cell)) ship.add(new THREE.Mesh(merge([{ pieces: [rod(strut.from, strut.to, 0.07, 0x6b7385)] }]), material));
    }
    highlight();
  }

  // A coloured bar beside the ship for the height of every stage.
  function showBands() {
    for (const band of bands.children) { band.geometry.dispose(); band.material.dispose(); }
    bands.clear();
    const stages = toStages(catalog, cells);
    if (stages.length < 2) return;
    const left = Math.min(...placing.parts.filter((p) => p.face === 'stack').map((p) => p.x - p.r)) - 1.2;
    stages.forEach((parts, i) => {
      const low = floor[Math.min(...parts.map((c) => c.y))];
      const high = floor[Math.max(...parts.map((c) => c.y + rowsOf(catalog, c.id)))];
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.3, Math.max(0.2, high - low - 0.15), 0.3),
        new THREE.MeshBasicMaterial({ color: STAGE_COLOURS[i % STAGE_COLOURS.length] }));
      // Behind the plane of the ship, so that wings pass in front of it.
      band.position.set(left, (low + high) / 2, -1.4);
      bands.add(band);
    });
  }

  function highlight() {
    const mesh = selected && meshes.get(selected);
    ring.visible = Boolean(mesh);
    if (mesh) ring.box.setFromObject(mesh).expandByScalar(0.12);
    paint();
  }

  // Dots where the carried part would connect.
  function showSpots(id, without) {
    marks.clear();
    if (!id) return;
    const dot = new THREE.SphereGeometry(0.22, 10, 8);
    const look = new THREE.MeshBasicMaterial({ color: 0x6bff9e, transparent: true, opacity: 0.55 });
    for (const { x, y } of openSpots(catalog, without, id)) {
      const mesh = new THREE.Mesh(dot, look);
      const spot = stand([...without, { id, x, y }]).parts.at(-1);
      if (spot.face === 'stack') mesh.position.set(spot.x, (floor[y] + floor[y + rowsOf(catalog, id)]) / 2, 0);
      else if (spot.face === 'top') mesh.position.set(spot.x, spot.y + 0.35, 0);
      else mesh.position.set(spot.x + Math.cos(spot.yaw) * 0.25, spot.y + spot.h / 2, spot.z - Math.sin(spot.yaw) * 0.25);
      marks.add(mesh);
    }
  }

  function showGhost(parts) {
    if (ghost) {
      for (const m of ghost.children) m.geometry.dispose();
      scene.remove(ghost);
      ghost = null;
    }
    if (parts) {
      ghost = new THREE.Group();
      ghost.add(...parts);
      scene.add(ghost);
    }
    paint();
  }

  function change(next) {
    undo.push(cells);
    if (undo.length > 100) undo.shift();
    redo = [];
    cells = next;
    selected = null;
    update();
  }
  function step(from, to) {
    if (!from.length) return;
    to.push(cells);
    cells = from.pop();
    selected = null;
    update();
  }

  function removeSelected() {
    if (!selected) return;
    const gone = whole ? moduleAbove(catalog, cells, selected) : [selected];
    if (symmetry && !whole && selected.x !== CENTRE) {
      const twin = occupant(catalog, cells, mirrored(selected.x), selected.y);
      if (twin && twin.id === selected.id) gone.push(twin);
    }
    change(remove(catalog, cells, gone));
  }

  function place(id, x, y) {
    const next = insertPair(catalog, cells, id, x, y, symmetry);
    note = next ? '' : 'Dafür ist hier kein Platz';
    if (next) change(next);
    else update();
  }

  // Grid position (fractional) under a screen point.
  const ray = new THREE.Raycaster(), pointer = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  function aim(e) {
    const box = canvas.getBoundingClientRect();
    if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) return null;
    pointer.set(((e.clientX - box.left) / box.width) * 2 - 1, -((e.clientY - box.top) / box.height) * 2 + 1);
    ray.setFromCamera(pointer, camera);
    const point = ray.ray.intersectPlane(plane, new THREE.Vector3());
    if (!point) return null;
    let row = 0;
    while (row < floor.length - 2 && floor[row + 1] < point.y) row++;
    // The nearest column, and how far to its left or right the pointer is.
    const at = placing.columns;
    const column = at.reduce((best, x, i) => (Math.abs(point.x - x) < Math.abs(point.x - at[best]) ? i : best), 0);
    return { x: column + (point.x - at[column]) / 3, y: row + (point.y - floor[row]) / (floor[row + 1] - floor[row]), ray };
  }

  function pick(e) {
    const at = aim(e);
    if (!at) return null;
    const hit = ray.intersectObjects(ship.children.filter((m) => m.userData.cell), false)[0];
    return hit?.object.userData.cell ?? occupant(catalog, cells, Math.round(at.x), Math.floor(at.y)) ?? null;
  }

  // Carrying a part: a new one from the shelf, or one already on the ship.
  function carry(e) {
    const at = aim(e);
    drag.target = null;
    if (!at) return showGhost(null);
    if (drag.group) {
      const root = drag.origin;
      const x = Math.round(at.x), y = Math.round(at.y - rowsOf(catalog, root.id) / 2);
      const rest = cells.filter((c) => !drag.group.includes(c));
      if (drag.group.length === 1) {
        drag.target = snap(catalog, rest, root.id, at.x, at.y);
        const t = drag.target;
        return showGhost(t ? phantom(rest, [{ id: root.id, x: t.x, y: t.y }]) : null);
      }
      const dx = x - root.x, dy = y - root.y;
      if (move(catalog, cells, drag.group, dx, dy)) drag.target = { dx, dy };
      return showGhost(drag.target
        ? phantom(rest, drag.group.map((c) => ({ id: c.id, x: c.x + dx, y: c.y + dy }))) : null);
    }
    drag.target = snap(catalog, cells, drag.id, at.x, at.y);
    const t = drag.target;
    showGhost(t ? shadow(drag.id, t) : null);
  }

  // A new part where it would go, with its mirror image if symmetry is on.
  function shadow(id, { x, y }) {
    const moved = [{ id, x, y }];
    if (symmetry && x !== CENTRE && !occupant(catalog, cells, mirrored(x), y)) moved.push({ id, x: mirrored(x), y });
    return phantom(cells, moved);
  }

  function startCarry(next) {
    drag = next;
    selected = null;
    ring.visible = false;
    hint.textContent = describe(drag.id);
    rebuild();
    showSpots(drag.id, drag.group ? cells.filter((c) => !drag.group.includes(c)) : cells);
  }

  function drop(e) {
    carry(e);
    const { id, group, origin, target } = drag;
    drag = null;
    showGhost(null);
    showSpots(null);
    if (!group) {
      if (target) place(id, target.x, target.y);
      else update();
      return;
    }
    // Dropped outside the building area: thrown away.
    if (!aim(e)) return change(remove(catalog, cells, group));
    if (!target) return update();
    if ('dx' in target) return change(move(catalog, cells, group, target.dx, target.dy));
    const rest = remove(catalog, cells, group);
    // Closing the gap may have shifted the rows below the pointer.
    const at = aim(e);
    const to = snap(catalog, rest, origin.id, at.x, at.y) ?? target;
    const next = insertPair(catalog, rest, origin.id, to.x, to.y, false);
    if (next) change(next);
    else update();
  }

  // Pointers on the canvas: move parts, turn and pan the view, pinch to zoom.
  const fingers = new Map();
  let press = null;
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    press = fingers.size === 1 ? { x: e.clientX, y: e.clientY, cell: pick(e), moved: false } : null;
  });
  canvas.addEventListener('pointermove', (e) => {
    const finger = fingers.get(e.pointerId);
    if (!finger) {
      // A mouse without a button shows where the selected shelf part would go.
      if (e.pointerType === 'mouse' && held && !drag) preview(e);
      return;
    }
    const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    const before = fingers.size === 2 ? spread() : 0;
    const dx = e.clientX - finger.x, dy = e.clientY - finger.y;
    finger.x = e.clientX;
    finger.y = e.clientY;
    if (fingers.size === 2) {
      if (before > 0) zoom(before / (spread() || before));
      return;
    }
    if (!press) return;
    if (!press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) < 7) return;
    if (!press.moved) {
      press.moved = true;
      showGhost(null);
      if (press.cell) {
        const group = whole ? moduleAbove(catalog, cells, press.cell) : [press.cell];
        startCarry({ id: press.cell.id, origin: press.cell, group, moved: true });
      }
    }
    if (drag) carry(e);
    else {
      view.yaw = Math.max(-1.3, Math.min(1.3, view.yaw - dx * 0.008));
      view.y = Math.max(0, Math.min(32, view.y + (dy * view.distance * 0.73) / canvas.clientHeight));
      paint();
    }
  });
  function release(e) {
    fingers.delete(e.pointerId);
    if (!press) return;
    const { moved, cell } = press;
    press = null;
    if (e.type === 'pointercancel') {
      drag = null;
      showGhost(null);
      showSpots(null);
      return rebuild();
    }
    if (drag) return drop(e);
    if (moved) return;
    // With a side part in hand, a tap on a hull fixes it there.
    const attach = held && isRadial(catalog, held) && cell && !isRadial(catalog, cell.id);
    if (cell && !attach) {
      selected = cell;
      held = null;
      update();
    } else if (held) {
      const at = aim(e);
      const to = at && snap(catalog, cells, held, at.x, at.y);
      showGhost(null);
      // A tap far from the ship only puts the shelf part away again.
      if (to && to.mode !== 'float') {
        const id = held;
        if (attach) held = null;
        place(id, to.x, to.y);
      } else {
        held = null;
        note = '';
        update();
      }
    } else {
      selected = null;
      update();
    }
  }
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('pointerleave', () => { if (!drag && !fingers.size) showGhost(null); });

  function preview(e) {
    const at = aim(e);
    const to = at && (isRadial(catalog, held) || !pick(e)) && snap(catalog, cells, held, at.x, at.y);
    showGhost(to ? shadow(held, to) : null);
  }

  function zoom(factor) {
    view.distance = Math.max(12, Math.min(140, view.distance * factor));
    paint();
  }
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoom(Math.exp(e.deltaY * 0.0012));
  }, { passive: false });

  // A shelf card: tap to pick up, or drag straight onto the ship.
  function card(id) {
    const node = element('button', { type: 'button', className: 'card' },
      element('img', { src: thumbs.get(id), alt: '', draggable: false }),
      element('span', { textContent: name(id) }));
    node.dataset.part = id;
    let start = null;
    node.addEventListener('pointerdown', (e) => {
      start = { x: e.clientX, y: e.clientY, carrying: false };
      node.setPointerCapture(e.pointerId);
    });
    node.addEventListener('pointermove', (e) => {
      if (!start) return;
      if (!start.carrying) {
        if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 8) return;
        start.carrying = true;
        held = id;
        mark();
        startCarry({ id });
      }
      carry(e);
    });
    node.addEventListener('pointerup', (e) => {
      if (start?.carrying) drop(e);
      start = null;
    });
    node.addEventListener('pointercancel', () => {
      start = null;
      if (!drag) return;
      drag = null;
      showGhost(null);
      showSpots(null);
    });
    node.onclick = () => {
      held = id;
      selected = null;
      note = '';
      update();
    };
    return node;
  }

  function mark() {
    for (const node of shelf.children) node.setAttribute('aria-pressed', node.dataset.part === held);
  }

  function open(group) {
    drawer = group;
    for (const node of shelf.children) node.hidden = Boolean(drawer) && catalog.parts[node.dataset.part].group !== drawer;
    for (const node of drawers.children) node.setAttribute('aria-pressed', node.dataset.group === drawer);
    shelf.scrollLeft = 0;
  }

  function describe(id) {
    const p = catalog.parts[id];
    return [`${p.name}: ${number(p.dry)} kg`,
      p.fuel && `${number(p.fuel)} kg Treibstoff`, p.thrust && `${number(p.thrust / 1000)} kN, Isp ${p.isp} s`,
      p.gas && `+${p.gas} m/s Düsengas`, p.streamlined && 'weniger Luftwiderstand', p.solar && `+${p.solar} Strom/s`,
      p.wing && `ausgefahren +${p.wing} Strom/s (Taste 0)`, p.battery && `Akku ${p.battery}`,
      p.range && `Funk ${number(p.range / 1000)} km`, p.command && !p.crew && 'steuert ohne Besatzung',
      p.berths && `in einer Station ${p.berths} weitere Anlegeplätze`,
      isRadial(catalog, id) && id !== 'legs' && 'wird am Rumpf befestigt',
    ].filter(Boolean).join(' · ');
  }

  function update() {
    rebuild();
    mark();
    const problems = checkDesign(catalog, cells);
    const lines = [];
    if (cells.length) {
      const stages = createStages({ ...catalog, starterRocket: [cells.map((c) => ({ id: c.id }))] });
      const gear = equipment(catalog.parts, [{ parts: cells.map((c) => c.id) }]);
      const whole = [{ parts: cells.map((c) => c.id) }];
      const unfolded = equipment(catalog.parts, whole, 1).solar;
      lines.push(element('p', { textContent: `${cells.length} Teile · ${(totalMass(stages) / 1000).toFixed(1)} t` +
        (crewed(catalog.parts, whole) ? '' : ' · unbemannt') }));
      lines.push(element('p', { textContent: `Akku ${gear.battery} · Solar ${gear.solar.toFixed(2)}/s` +
        (unfolded > gear.solar ? ` (ausgefahren ${unfolded.toFixed(2)}/s)` : '') + ` · Funk ${number(gear.range / 1000)} km` }));
    }
    if (problems.length) lines.push(...problems.map((p) => element('p', { className: 'problem', textContent: p })));
    else {
      const stats = designStats(catalog, cells);
      lines.push(...stats.map((s, i) => {
        const line = element('p', {
          className: s.twr < 1 && i === 0 ? 'problem' : '',
          textContent: s.twr ? `Stufe ${i + 1}: ${number(s.deltaV)} m/s · Schub/Gewicht ${s.twr.toFixed(2)}`
            : `Stufe ${i + 1}: Nutzlast ohne Antrieb`,
        });
        if (stats.length > 1) line.style.borderLeft = `4px solid ${STAGE_COLOURS[i % STAGE_COLOURS.length]}`;
        line.style.paddingLeft = stats.length > 1 ? '4px' : '';
        return line;
      }), element('p', { className: 'reach', textContent: reach(stats) }));
    }
    if (renderer) showBands();
    info.replaceChildren(...lines);
    const id = selected?.id ?? held;
    hint.textContent = note || (id ? describe(id) : 'Teil antippen oder aus dem Regal ziehen');
    for (const [node, on] of [[undoButton, undo.length], [redoButton, redo.length], [removeButton, selected],
      [launchButton, !problems.length]]) node.disabled = !on;
    paint();
  }

  const toggle = (label, get, set) => {
    const node = button(label, () => { set(!get()); node.setAttribute('aria-pressed', get()); });
    node.setAttribute('aria-pressed', get());
    return node;
  };
  const load = (list) => { change([...list]); measureRows(); frameShip(); };
  const undoButton = button('↶', () => step(undo, redo), { ariaLabel: 'Rückgängig' });
  const redoButton = button('↷', () => step(redo, undo), { ariaLabel: 'Wiederholen' });
  const removeButton = button('Entfernen', removeSelected);
  const launchButton = button('Starten', () => { dialog.close(); launch([...cells]); }, { className: 'primary' });
  tools.append(undoButton, redoButton,
    toggle('Spiegeln', () => symmetry, (v) => { symmetry = v; }),
    toggle('Modul', () => whole, (v) => { whole = v; }),
    button('Zentrieren', () => { view.yaw = 0.35; frameShip(); }),
    button('Standard', () => load(STARTER)),
    button('Mond', () => load(MOON_SHIP)),
    button('Satellit', () => load(SATELLITE)),
    button('Leeren', () => load([])),
    button('Meine Schiffe', () => library.open(() => cells, load)));
  actions.append(removeButton, launchButton, button('Schließen', () => dialog.close()));
  drawers.append(...DRAWERS.map(([group, label]) => {
    const node = button(label, () => open(group));
    node.dataset.group = group;
    return node;
  }));

  dialog.addEventListener('keydown', (e) => {
    // Flight keys must not act while building.
    e.stopPropagation();
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') step(e.shiftKey ? redo : undo, e.shiftKey ? undo : redo);
    else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') step(redo, undo);
    else if (e.code === 'Delete' || e.code === 'Backspace') removeSelected();
    else if (e.code.startsWith('Arrow') && selected) {
      const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.code];
      const group = whole ? moduleAbove(catalog, cells, selected) : [selected];
      const id = selected.id, x = selected.x + dx, y = selected.y + dy;
      const next = move(catalog, cells, group, dx, dy);
      if (next) {
        change(next);
        selected = cells.find((c) => c.id === id && c.x === x && c.y === y) ?? null;
        update();
      }
    } else return;
    e.preventDefault();
  });
  dialog.addEventListener('close', () => { drag = null; showGhost(null); });

  return {
    open() {
      cells = toCells(catalog, design());
      undo = [];
      redo = [];
      selected = null;
      held = null;
      note = '';
      dialog.showModal();
      if (!renderer) {
        setup();
        shelf.append(...Object.keys(catalog.parts).map(card));
        open('');
      }
      resize();
      update();
      frameShip();
    },
    get isOpen() { return dialog.open; },
  };
}
