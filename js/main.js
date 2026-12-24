import { createClock } from './core/loop.js';
import { predict } from './core/coast.js';
import { propagate } from './core/orbit.js';
import { createSim, tick, stage, cycleAssist, effectiveWarp, thrusting, WARPS } from './core/sim.js';
import { add, sub, scale, wrapAngle } from './core/vec.js';
import { createRenderer, MIN_MPP, MAX_MPP } from './render/world.js';
import { createKeyboard } from './input/keyboard.js';
import { createHud } from './ui/hud.js';
import { save, load } from './storage/saves.js';

const AUTOSAVE_MS = 10000;
const PREDICT_MS = 100;

const json = async (url) => (await fetch(url)).json();

async function start() {
  const [bodies, catalog] = await Promise.all([json('data/bodies.json'), json('data/parts.json')]);
  let sim = createSim(bodies, catalog);
  load(sim, 'auto');

  const canvas = document.querySelector('#world');
  const renderer = createRenderer(canvas);
  const hud = createHud(document.querySelector('#hud'));
  const clock = createClock();
  let mpp = 0.2;
  let path = [];
  let predictedAt = 0, savedAt = performance.now(), last = performance.now();
  let previous = snapshot();
  let note = '';

  function snapshot() {
    const s = sim.state;
    return { body: s.body, r: s.r, v: s.v, angle: s.angle, time: s.time };
  }
  function reset() {
    previous = snapshot();
    predictedAt = 0;
  }
  function say(text) {
    sim.state.message = note = text;
    setTimeout(() => { if (sim.state.message === note) sim.state.message = ''; }, 2500);
  }
  const zoom = (factor) => { mpp = Math.min(MAX_MPP, Math.max(MIN_MPP, mpp * factor)); };

  const actions = {
    Space: () => stage(sim),
    KeyT: () => cycleAssist(sim.state),
    Period: () => { sim.state.warpIndex = Math.min(WARPS.length - 1, sim.state.warpIndex + 1); },
    Comma: () => { sim.state.warpIndex = Math.max(0, sim.state.warpIndex - 1); },
    KeyX: () => { sim.state.throttle = 0; },
    KeyM: () => { mpp = mpp < 2000 ? 25000 : 0.2; },
    KeyR: () => {
      sim = createSim(bodies, catalog);
      mpp = 0.2;
      save(sim, 'auto');
      reset();
    },
    KeyL: () => { if (load(sim, 'auto')) reset(); },
  };
  const keys = createKeyboard(window, (code) => {
    const slot = /^Digit([1-3])$/.exec(code)?.[1];
    if (slot) {
      // Hold K and press a digit to save; a digit alone loads.
      if (keys.held('KeyK')) {
        if (sim.state.status !== 'crashed') say(save(sim, slot) ? `Gespeichert in Platz ${slot}` : 'Speichern nicht möglich');
      } else if (load(sim, slot)) {
        reset();
        say(`Platz ${slot} geladen`);
      } else say(`Platz ${slot} ist leer`);
      return;
    }
    actions[code]?.();
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoom(Math.exp(e.deltaY * 0.0015));
  }, { passive: false });
  window.addEventListener('resize', renderer.resize);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && sim.state.status !== 'crashed') save(sim, 'auto');
  });

  // Keeps the warp low enough that an impact or encounter does not flash past.
  function limitWarp() {
    const s = sim.state;
    const event = path[0]?.event;
    if (s.status !== 'flying' || !event || event.type === 'limit' || thrusting(s)) return;
    // Right after a zone change the old prediction no longer applies.
    if (path[0].orbit.body !== s.body || event.t <= s.time) return;
    const left = event.t - s.time;
    while (s.warpIndex > 0 && WARPS[s.warpIndex] > Math.max(1, left / 2)) s.warpIndex--;
  }

  function frame(now) {
    const elapsed = (now - last) / 1000;
    last = now;
    if (keys.held('Equal') || keys.held('BracketRight')) zoom(Math.exp(-elapsed * 2));
    if (keys.held('Minus') || keys.held('Slash')) zoom(Math.exp(elapsed * 2));

    const input = keys.read();
    const ticks = clock.advance(elapsed);
    const before = sim.state.status;
    for (let i = 0; i < ticks; i++) {
      limitWarp();
      previous = snapshot();
      tick(sim, input);
    }

    const s = sim.state;
    if (s.status !== before) {
      predictedAt = 0;
      if (s.status === 'landed') save(sim, 'auto');
    }
    if (now - predictedAt > PREDICT_MS || path[0]?.orbit.body !== s.body) {
      predictedAt = now;
      path = s.status === 'flying'
        ? predict(sim.system, { body: s.body, t: s.time, r: s.r, v: s.v }, s.time)
        : [];
    }
    if (now - savedAt > AUTOSAVE_MS && s.status !== 'crashed') {
      savedAt = now;
      save(sim, 'auto');
    }

    // Draw between the last two physics steps.
    let shown = snapshot();
    if (previous.body === shown.body) {
      const a = clock.alpha;
      const time = previous.time + (shown.time - previous.time) * a;
      const angle = previous.angle + wrapAngle(shown.angle - previous.angle) * a;
      let r = add(previous.r, scale(sub(shown.r, previous.r), a));
      if (s.status === 'flying' && s.orbit && effectiveWarp(s) > 4) {
        r = predictAt(s.orbit, time);
      }
      shown = { ...shown, r, angle, time };
    }
    renderer.draw(sim, shown, path, mpp);
    hud(sim);
    requestAnimationFrame(frame);
  }

  // Under high warp a straight line between steps would cut across the orbit.
  function predictAt(orbit, time) {
    return propagate(sim.system[orbit.body].mu, orbit.r, orbit.v, time - orbit.t).r;
  }

  requestAnimationFrame(frame);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

start().catch((error) => {
  document.querySelector('[data-hud="message"]').textContent = `Start fehlgeschlagen: ${error.message}`;
});
