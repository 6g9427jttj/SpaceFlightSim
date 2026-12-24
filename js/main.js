// The 2D version.
import { startGame, reportStartError } from './app/game.js';
import { planar } from './core/sim.js';
import { wrapAngle, polar } from './core/vec.js';
import { createRenderer, MIN_MPP, MAX_MPP } from './render/world.js';
import { attachGestures } from './input/gestures.js';

const canvas = document.querySelector('#world');
let renderer;
let mpp = 0.2;
const zoom = (factor) => { mpp = Math.min(MAX_MPP, Math.max(MIN_MPP, mpp * factor)); };

startGame({
  prefix: '',
  threeD: false,
  attitude: planar,
  modes: ['off', 'hold', 'prograde', 'retrograde'],
  saveKey: 'KeyK',
  init(sim, catalog) {
    renderer = createRenderer(canvas, catalog);
    attachGestures(canvas, { zoom });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      zoom(Math.exp(e.deltaY * 0.0015));
    }, { passive: false });
    window.addEventListener('resize', renderer.resize);
  },
  actions: ({ restart, restore }) => ({
    KeyM: () => { mpp = mpp < 2000 ? 25000 : 0.2; },
    KeyR: () => { mpp = 0.2; restart(); },
    KeyL: restore,
  }),
  keyList: [
    ['KeyW', 'Mehr Schub'], ['KeyS', 'Weniger Schub'], ['KeyX', 'Schub aus'], ['KeyA', 'Links drehen'],
    ['KeyD', 'Rechts drehen'], ['ArrowUp', 'Düsen vor'], ['ArrowDown', 'Düsen zurück'], ['ArrowLeft', 'Düsen links'],
    ['ArrowRight', 'Düsen rechts'], ['Space', 'Stufe trennen'], ['KeyT', 'Lagehilfe'], ['KeyB', 'Manöverknoten'],
    ['KeyP', 'Fallschirm'], ['KeyU', 'Abdocken'], ['KeyG', 'Tanken'], ['KeyM', 'Karte'], ['Comma', 'Zeitraffer −'],
    ['Period', 'Zeitraffer +'], ['KeyK', 'Speichern (mit 1–3)'], ['KeyL', 'Autosave laden'], ['KeyR', 'Neustart'],
  ],
  gamepad: {
    buttons: { 0: 'Space', 1: 'KeyX', 2: 'KeyT', 3: 'KeyB', 4: 'Comma', 5: 'Period', 6: 'KeyS', 7: 'KeyW',
      8: 'KeyP', 9: 'KeyM', 12: 'ArrowUp', 13: 'ArrowDown', 14: 'ArrowLeft', 15: 'ArrowRight' },
    axes: { 0: ['KeyA', 'KeyD'], 3: ['Equal', 'Minus'] },
  },
  input(keys) {
    const axis = (plus, minus) => (keys.held(plus) ? 1 : 0) - (keys.held(minus) ? 1 : 0);
    return {
      turn: axis('KeyA', 'KeyD'), throttle: axis('KeyW', 'KeyS'),
      right: axis('ArrowRight', 'ArrowLeft'), forward: axis('ArrowUp', 'ArrowDown'),
    };
  },
  zoom(keys, elapsed) {
    if (keys.held('Equal') || keys.held('BracketRight')) zoom(Math.exp(-elapsed * 2));
    if (keys.held('Minus') || keys.held('Slash')) zoom(Math.exp(elapsed * 2));
  },
  basis: (s) => [['vor', polar(s.angle)], ['rechts', polar(s.angle - Math.PI / 2)]],
  blend: (from, to, a) => ({ ...to, angle: from.angle + wrapAngle(to.angle - from.angle) * a }),
  draw: (sim, shown, path, extra) => renderer.draw(sim, shown, path, mpp, extra),
}).catch(reportStartError);
