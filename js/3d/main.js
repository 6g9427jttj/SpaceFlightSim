import { createClock } from '../core/loop.js';
import { predict } from '../core/coast.js';
import { propagate } from '../core/orbit.js';
import { createSim, tick, stage, cycleAssist, effectiveWarp, limitWarp, WARPS } from '../core/sim.js';
import { spatial, MODES } from '../core/attitude3d.js';
import { frame3 } from '../core/orbit3.js';
import { add, sub, scale } from '../core/vec.js';
import { normalize, quat } from '../core/quat.js';
import { createKeyboard } from '../input/keyboard.js';
import { createTouchControls, isTouch } from '../input/touch.js';
import { createHud } from '../ui/hud.js';
import { save, load } from '../storage/saves.js';
import { createScene } from './scene.js';
import { createNavball } from './navball.js';

const AUTO = '3d.auto';
const json = async (url) => (await fetch(url)).json();

async function start() {
  const [bodies, catalog] = await Promise.all([json('data/bodies.json'), json('data/parts.json')]);
  let sim = createSim(bodies, catalog, spatial);
  load(sim, AUTO);

  const scene = createScene(document.querySelector('#world'), sim.system);
  const hudRoot = document.querySelector('#hud');
  if (isTouch()) hudRoot.dataset.crash = 'Menü: Neustart oder Autosave';
  const hud = createHud(hudRoot);
  const navball = createNavball(document.querySelector('#navball'));
  const inclination = document.querySelector('[data-hud="inclination"]');
  const clock = createClock();
  let path = [];
  let predictedAt = 0, savedAt = performance.now(), last = performance.now();
  let previous = snapshot();

  function snapshot() {
    const s = sim.state;
    return { body: s.body, r: s.r, v: s.v, q: s.q, time: s.time };
  }
  function reset() {
    previous = snapshot();
    predictedAt = 0;
  }
  function say(text) {
    sim.state.message = text;
    setTimeout(() => { if (sim.state.message === text) sim.state.message = ''; }, 2500);
  }
  const warp = (step) => {
    sim.state.warpIndex = Math.max(0, Math.min(WARPS.length - 1, sim.state.warpIndex + step));
  };

  const actions = {
    Space: () => stage(sim),
    KeyT: () => cycleAssist(sim.state, MODES),
    KeyV: () => scene.cycleView(),
    KeyM: () => scene.toggleMap(),
    Period: () => warp(1),
    Comma: () => warp(-1),
    KeyX: () => { sim.state.throttle = 0; },
    Backspace: () => { sim = createSim(bodies, catalog, spatial); save(sim, AUTO); reset(); },
    KeyO: () => { if (load(sim, AUTO)) reset(); },
  };
  const keys = createKeyboard(window, (code) => {
    const slot = /^Digit([1-3])$/.exec(code)?.[1];
    if (!slot) return actions[code]?.();
    // Hold F and press a digit to save; a digit alone loads.
    if (keys.held('KeyF')) {
      if (sim.state.status !== 'crashed') say(save(sim, `3d.${slot}`) ? `Gespeichert in Platz ${slot}` : 'Speichern nicht möglich');
    } else if (load(sim, `3d.${slot}`)) {
      reset();
      say(`Platz ${slot} geladen`);
    } else say(`Platz ${slot} ist leer`);
  });
  createTouchControls(document.body, keys);
  window.addEventListener('keydown', (e) => { if (e.code.startsWith('Arrow')) e.preventDefault(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && sim.state.status !== 'crashed') save(sim, AUTO);
  });

  const axis = (plus, minus) => (keys.held(plus) ? 1 : 0) - (keys.held(minus) ? 1 : 0);
  const readInput = () => ({
    throttle: axis('ArrowUp', 'ArrowDown'),
    pitch: axis('KeyS', 'KeyW'),
    yaw: axis('KeyD', 'KeyA'),
    roll: axis('KeyE', 'KeyQ'),
    right: axis('KeyL', 'KeyJ'),
    up: axis('KeyI', 'KeyK'),
    forward: axis('KeyH', 'KeyN'),
  });

  function frame(now) {
    const elapsed = (now - last) / 1000;
    last = now;
    const input = readInput();
    const ticks = clock.advance(elapsed);
    const before = sim.state.status;
    for (let i = 0; i < ticks; i++) {
      limitWarp(sim.state, path);
      previous = snapshot();
      tick(sim, input);
    }

    const s = sim.state;
    if (s.status !== before) {
      predictedAt = 0;
      if (s.status === 'landed') save(sim, AUTO);
    }
    if (now - predictedAt > 100 || path[0]?.orbit.body !== s.body) {
      predictedAt = now;
      path = s.status === 'flying'
        ? predict(sim.system, { body: s.body, t: s.time, r: s.r, v: s.v }, s.time)
        : [];
    }
    if (now - savedAt > 10000 && s.status !== 'crashed') {
      savedAt = now;
      save(sim, AUTO);
    }

    // Draw between the last two physics steps.
    let shown = snapshot();
    if (previous.body === shown.body) {
      const a = clock.alpha;
      const time = previous.time + (shown.time - previous.time) * a;
      const p = previous.q, c = shown.q;
      const q = normalize(quat(p.x + (c.x - p.x) * a, p.y + (c.y - p.y) * a, p.z + (c.z - p.z) * a, p.w + (c.w - p.w) * a));
      const r = s.status === 'flying' && s.orbit && effectiveWarp(s) > 4
        ? propagate(sim.system[s.orbit.body].mu, s.orbit.r, s.orbit.v, time - s.orbit.t).r
        : add(previous.r, scale(sub(shown.r, previous.r), a));
      shown = { ...shown, r, q, time };
    }
    // The prediction is refreshed 10 times a second; the first leg must start at the ship now.
    if (path[0]?.orbit.body === s.body && shown.body === s.body) path[0].state = { r: shown.r, v: s.v };
    scene.draw(sim, shown, path);
    navball(sim);
    hud(sim);
    const orbit = s.status === 'flying' ? frame3(sim.system[s.body].mu, s.r, s.v) : null;
    inclination.textContent = orbit && orbit.p > 1 ? `${(orbit.inclination * 180 / Math.PI).toFixed(1)}°` : '–';
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

start().catch((error) => {
  document.querySelector('[data-hud="message"]').textContent = `Start fehlgeschlagen: ${error.message}`;
});
