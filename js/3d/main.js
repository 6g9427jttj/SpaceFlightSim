// The 3D version.
import { startGame, reportStartError } from '../app/game.js';
import { spatial, MODES } from '../core/attitude3d.js';
import { frame3 } from '../core/orbit3.js';
import { vec } from '../core/vec.js';
import { normalize, quat, rotate } from '../core/quat.js';
import { createScene } from './scene.js';
import { createNavball } from './navball.js';
import { createBuilder } from './builder.js';
import { planeAngle } from '../core/node.js';
import { moonNormal } from '../core/bodies.js';

let scene, navball, inclination;
let navAt = 0, inclinationText = '';

startGame({
  prefix: '3d.',
  threeD: true,
  attitude: spatial,
  modes: MODES,
  saveKey: 'KeyF',
  createBuilder,
  // Parts can be tapped, so their options need no permanent buttons.
  tapParts: true,
  init(sim, catalog, handlers) {
    scene = createScene(document.querySelector('#world'), sim.system, catalog, handlers);
    navball = createNavball(document.querySelector('#navball'));
    inclination = document.querySelector('[data-hud="inclination"]');
  },
  actions: ({ restart, restore }) => ({
    KeyV: () => scene.cycleView(),
    KeyM: () => scene.toggleMap(),
    Backspace: restart,
    KeyO: restore,
  }),
  keyList: [
    ['ArrowUp', 'Mehr Schub'], ['ArrowDown', 'Weniger Schub'], ['KeyX', 'Schub aus'], ['KeyW', 'Nase neigen (ab)'],
    ['KeyS', 'Nase ziehen (auf)'], ['KeyA', 'Gieren links'], ['KeyD', 'Gieren rechts'], ['KeyQ', 'Rollen links'],
    ['KeyE', 'Rollen rechts'], ['KeyI', 'Düsen oben'], ['KeyK', 'Düsen unten'], ['KeyJ', 'Düsen links'],
    ['KeyL', 'Düsen rechts'], ['KeyH', 'Düsen vor'], ['KeyN', 'Düsen zurück'], ['Space', 'Stufe trennen'],
    ['KeyT', 'Lagehilfe'], ['KeyB', 'Manöverknoten'], ['KeyP', 'Fallschirm'], ['KeyU', 'Abdocken'],
    ['KeyG', 'Tanken'], ['KeyV', 'Ansicht'], ['KeyM', 'Karte'], ['Comma', 'Zeitraffer −'], ['Period', 'Zeitraffer +'],
    ['KeyF', 'Speichern (mit 1–3)'], ['KeyO', 'Autosave laden'], ['Backspace', 'Neustart'],
  ],
  gamepad: {
    buttons: { 0: 'Space', 1: 'KeyX', 2: 'KeyT', 3: 'KeyB', 4: 'KeyQ', 5: 'KeyE', 6: 'ArrowDown', 7: 'ArrowUp',
      8: 'KeyV', 9: 'KeyM', 10: 'KeyP', 12: 'KeyI', 13: 'KeyK', 14: 'KeyJ', 15: 'KeyL' },
    axes: { 0: ['KeyA', 'KeyD'], 1: ['KeyW', 'KeyS'], 3: ['KeyH', 'KeyN'] },
  },
  input(keys) {
    const axis = (plus, minus) => (keys.held(plus) ? 1 : 0) - (keys.held(minus) ? 1 : 0);
    return {
      throttle: axis('ArrowUp', 'ArrowDown'),
      pitch: axis('KeyS', 'KeyW'),
      yaw: axis('KeyD', 'KeyA'),
      roll: axis('KeyE', 'KeyQ'),
      right: axis('KeyL', 'KeyJ'),
      up: axis('KeyI', 'KeyK'),
      forward: axis('KeyH', 'KeyN'),
    };
  },
  basis: (s) => [['vor', rotate(s.q, vec(0, 1))], ['rechts', rotate(s.q, vec(1))], ['oben', rotate(s.q, vec(0, 0, 1))]],
  blend(from, to, a) {
    const p = from.q, c = to.q;
    return { ...to, q: normalize(quat(p.x + (c.x - p.x) * a, p.y + (c.y - p.y) * a, p.z + (c.z - p.z) * a, p.w + (c.w - p.w) * a)) };
  },
  draw(sim, shown, path, extra) {
    scene.draw(sim, shown, path, extra);
    // The instruments do not need the full frame rate.
    const now = performance.now();
    if (now - navAt < 33) return;
    navAt = now;
    const s = sim.state;
    navball(sim);
    const orbit = s.status === 'flying' ? frame3(sim.system[s.body].mu, s.r, s.v) : null;
    let text = orbit && orbit.p > 1 ? `${(orbit.inclination * 180 / Math.PI).toFixed(1)}°` : '–';
    // Near home, also how far the path leans against the Moon's orbit.
    if (orbit && orbit.p > 1 && s.body === 'home') {
      // Kept short, the panel is narrow on phones.
      text = `${Math.round(orbit.inclination * 180 / Math.PI)}° ☾${Math.round(planeAngle(s, moonNormal(sim.system)) * 180 / Math.PI)}°`;
    }
    if (text !== inclinationText) inclination.textContent = inclinationText = text;
  },
}).catch(reportStartError);
