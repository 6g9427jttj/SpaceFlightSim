// Everything the 2D and 3D versions share. A `view` supplies the drawing and the controls.
import { createClock } from '../core/loop.js';
import { predict } from '../core/coast.js';
import { propagate } from '../core/orbit.js';
import { createSim, tick, stage, cycleAssist, assistModes, effectiveWarp, limitWarp, thrusting,
  openChute, undock, transferFuel, toggleWings, WARPS } from '../core/sim.js';
import { nextStop, skipIndex } from '../core/warp.js';
import { nodePreview } from '../core/node.js';
import { target, targetIds, targetState, cycleTarget, STATION } from '../core/station.js';
import { join, joinProblem } from '../core/modules.js';
import { park, switchTo, world } from '../core/fleet.js';
import { designCatalog, checkDesign, STARTER, toCells } from '../core/design.js';
import { completed } from '../core/missions.js';
import { add, sub, scale } from '../core/vec.js';
import { createKeyboard } from '../input/keyboard.js';
import { createTouchControls, isTouch } from '../input/touch.js';
import { createHud } from '../ui/hud.js';
import { save, load, exportData, importData } from '../storage/saves.js';
import { createPanels } from './panels.js';
import { createBuilder, createOptions } from './dialogs.js';
import { createMenu, createMissionLog, createFleet, createRecords } from './screens.js';
import { readRecords, track, flagProblem, plantFlag } from '../core/records.js';
import { apply as applySettings } from './settings.js';
import { createLibrary } from './library.js';
import { createBindings } from './bindings.js';
import { createSound } from './sound.js';
import { createGamepad } from './gamepad.js';

const json = async (url) => (await fetch(url)).json();
const read = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};
const write = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* keep playing */ }
};

export async function startGame(view) {
  applySettings();
  const [bodies, catalog, missions] = await Promise.all(['bodies', 'parts', 'missions'].map((n) => json(`data/${n}.json`)));
  const prefix = view.prefix;
  const slot = (name) => `${prefix}${name}`;
  const doneKey = `spaceflightsim.${prefix}missions`;
  const designKey = `spaceflightsim.${prefix}design`;
  const recordsKey = `spaceflightsim.${prefix}records`;
  let done = read(doneKey, []);
  let records = readRecords(read(recordsKey, null));
  let recordsDirty = false;
  let design = read(designKey, STARTER);
  design = checkDesign(catalog, design).length ? STARTER : toCells(catalog, design);

  const fresh = () => createSim(bodies, designCatalog(catalog, design), view.attitude);
  let sim = fresh();
  load(sim, slot('auto'));

  view.init(sim, catalog, {
    onPart: (cell) => panels.select(cell),
    onCraft: (id) => { sim.state.selected = id; },
  });
  const hudRoot = document.querySelector('#hud');
  if (isTouch()) hudRoot.dataset.crash = 'Menü: Neustart oder Autosave';
  const hud = createHud(hudRoot);
  const sound = createSound();
  const bindings = createBindings(`spaceflightsim.${prefix}bindings`);
  let skip = null; // where fast-forward is heading: { t, label }
  let joining = 0; // until when a second press joins the ship to the station
  const panels = createPanels({
    sim: () => sim, missions, done: () => done, records: () => records, threeD: view.threeD, basis: view.basis,
    tapParts: view.tapParts,
    skip: () => skip,
    joining: () => performance.now() < joining,
    warn: () => { if (!document.querySelector('dialog[open]')) sound.alarm(); },
  });

  const loopClock = createClock();
  let path = [], preview = null;
  // What the path was worked out for: while the ship only coasts it stays the same.
  let pathOrbit = null, pathNode = '', pathAt = 0;
  let drawnPaused = false; // nothing moves behind a dialog, one picture is enough
  window.addEventListener('resize', () => { drawnPaused = false; });
  let predictedAt = 0, hudAt = 0, recordsAt = 0, savedAt = performance.now(), checkedAt = 0, last = performance.now();
  let previous = snapshot();
  let message = '';

  function snapshot() {
    const s = sim.state;
    return { body: s.body, r: s.r, v: s.v, angle: s.angle, q: s.q, time: s.time };
  }
  function reset() {
    skip = null;
    previous = snapshot();
    predictedAt = 0;
  }
  function say(text) {
    sim.state.message = text;
    setTimeout(() => { if (sim.state.message === text) sim.state.message = ''; }, 2500);
  }
  // A loaded game starts from a clean state, so nothing of the old flight lingers.
  function restoreFrom(name) {
    const next = fresh();
    if (!load(next, slot(name))) return false;
    sim = next;
    reset();
    return true;
  }
  // Parked craft, the station and the clock carry over to the next flight.
  function restart() {
    const kept = world(sim.state);
    sim = fresh();
    Object.assign(sim.state, kept);
    save(sim, slot('auto'));
    reset();
  }
  function steer(id) {
    if (switchTo(sim, id)) {
      reset();
      save(sim, slot('auto'));
    }
  }
  const warp = (step) => {
    sim.state.warpIndex = Math.max(0, Math.min(WARPS.length - 1, sim.state.warpIndex + step));
  };

  function stopSkip() {
    skip = null;
    sim.state.warpIndex = 0;
  }
  // Photo mode: nothing but the view, and one faint button to get back.
  // The list of keys stays closed once the player has closed it.
  const help = document.querySelector('.help');
  if (help) {
    help.open = read('spaceflightsim.help', !view.tapParts);
    help.addEventListener('toggle', () => write('spaceflightsim.help', help.open));
  }
  const back = Object.assign(document.createElement('button'), { type: 'button', className: 'photo-exit', textContent: 'Anzeigen' });
  back.addEventListener('click', () => photo());
  document.body.append(back);
  function photo() {
    document.body.classList.toggle('photo');
  }

  const actions = {
    Space: () => { if (stage(sim)) sound.separate(); },
    KeyT: () => cycleAssist(sim.state, assistModes(sim, view.modes)),
    KeyX: () => { sim.state.throttle = 0; },
    Period: () => { skip = null; warp(1); },
    Comma: () => { skip = null; warp(-1); },
    Digit8: () => {
      if (skip) return stopSkip();
      if (thrusting(sim.state)) return say('Zuerst den Schub abschalten');
      skip = nextStop(sim.system, sim.state);
      if (!skip) say(sim.state.status === 'flying' ? 'Kein Ereignis in Sicht' : 'Vorspulen geht nur im Flug');
    },
    Digit9: () => photo(),
    Digit0: () => { if (toggleWings(sim)) sound.clunk(); },
    KeyB: () => { if (!sim.state.node) panels.addNode(); else sim.state.node = null; },
    // Only the action button sends this one; no key stands for it.
    Transfer: () => {
      if (skip) stopSkip();
      sim.state.warpIndex = 0;
      panels.addCourse();
    },
    KeyP: () => openChute(sim),
    KeyU: () => { if (sim.state.status === 'docked') { undock(sim); sound.clunk(); } },
    KeyG: () => transferFuel(sim),
    KeyC: () => { const t = cycleTarget(sim.system, sim.state); if (t) say(`Ziel: ${t.name}`); },
    Digit4: () => {
      const craft = park(sim);
      if (!craft) return;
      restart();
      say(`${craft.name} geparkt`);
    },
    Digit5: () => {
      const id = target(sim.system, sim.state)?.id;
      if (!id || id === STATION) return say('Zuerst ein geparktes Schiff als Ziel wählen');
      steer(id);
    },
    Escape: () => menu.open(),
    Digit7: () => {
      if (!view.threeD) return;
      const problem = flagProblem(records, sim);
      if (problem) return say(problem);
      plantFlag(records, sim);
      write(recordsKey, records);
      say('Flagge gesetzt');
    },
    Digit6: () => transferFuel(sim, 500, true),
    // Only the action button sends this one. It cannot be undone, so it asks twice.
    Join: () => {
      const problem = joinProblem(sim);
      if (problem) return say(problem);
      if (performance.now() > joining) {
        joining = performance.now() + 4000;
        return say('Noch einmal drücken: das Schiff wird fester Teil der Station');
      }
      joining = 0;
      const done = join(sim);
      sound.clunk();
      restart();
      say(`${done.station}: ${done.count} ${done.count === 1 ? 'Modul' : 'Module'} verbunden`);
    },
    ...view.actions({ restart, restore: () => restoreFrom('auto') }),
  };
  const keys = createKeyboard(window, (code) => {
    const number = /^Digit([1-3])$/.exec(code)?.[1];
    if (!number) return actions[code]?.();
    // Hold the save key and press a digit to save; a digit alone loads.
    if (keys.held(view.saveKey)) {
      if (sim.state.status !== 'crashed') say(save(sim, slot(number)) ? `Gespeichert in Platz ${number}` : 'Speichern nicht möglich');
    } else if (restoreFrom(number)) say(`Platz ${number} geladen`);
    else say(`Platz ${number} ist leer`);
  }, bindings.translate);
  const pad = createGamepad(keys, view.gamepad);

  const builder = (view.createBuilder ?? createBuilder)(catalog, {
    design: () => design,
    library: createLibrary(catalog, `spaceflightsim.${prefix}ships`),
    launch(parts) {
      design = parts;
      write(designKey, design);
      restart();
    },
  });
  const options = createOptions({
    actions: [...view.keyList, ['KeyC', 'Ziel wählen'], ['Digit4', 'Schiff parken'], ['Digit5', 'Ziel steuern'],
      ['Digit6', 'Treibstoff geben'], ['Digit8', 'Vorspulen'], ['Digit9', 'Fotomodus'], ['Digit0', 'Solarflügel auf/zu'], ...(view.threeD ? [['Digit7', 'Flagge setzen']] : [])],
    bindings, sound, threeD: view.threeD,
  });
  const log = createMissionLog({ missions, done: () => done });
  const board = createRecords(() => records);
  const fleet = createFleet({
    sim: () => sim,
    aim(id) { sim.state.selected = id; },
    steer,
    remove(id) {
      sim.state.fleet = sim.state.fleet.filter((c) => c.id !== id);
      save(sim, slot('auto'));
    },
  });
  const menu = createMenu(() => [
    ['Missionslog', log.open],
    ['Rekorde', board.open],
    ['Fotomodus', photo],
    [`Flotte (${sim.state.fleet.length})`, fleet.open],
    ['Raketenbau', builder.open],
    ['Optionen', options.open],
    ['Spielstände als Datei sichern', download],
    ['Datei laden', upload],
  ]);

  function download() {
    if (sim.state.status !== 'crashed') save(sim, slot('auto'));
    try {
      const url = URL.createObjectURL(new Blob([exportData(prefix)], { type: 'application/json' }));
      Object.assign(document.createElement('a'), { href: url, download: `spaceflightsim${prefix ? '-3d' : ''}.json` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { say('Sichern nicht möglich'); }
  }
  const picker = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json', hidden: true });
  document.body.append(picker);
  picker.addEventListener('change', async () => {
    const file = picker.files[0];
    picker.value = '';
    if (!file) return;
    try {
      importData(prefix, await file.text(), fresh);
    } catch (error) {
      say(error instanceof SyntaxError ? 'Die Datei ist beschädigt' : error.message);
      return;
    }
    done = read(doneKey, []);
    records = readRecords(read(recordsKey, null));
    const saved = read(designKey, STARTER);
    design = checkDesign(catalog, saved).length ? STARTER : toCells(catalog, saved);
    if (!restoreFrom('auto')) restart();
    say('Datei geladen');
  });
  function upload() { picker.click(); }
  panels.tools.addEventListener('click', (e) => {
    const open = e.target.closest('button')?.dataset.open;
    if (!open) return;
    e.target.closest('details.menu')?.removeAttribute('open');
    ({ builder, menu })[open].open();
  });
  createTouchControls(document.body, keys);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    if (recordsDirty) write(recordsKey, records);
    if (sim.state.status !== 'crashed') save(sim, slot('auto'));
  });

  // Time warp must not jump past the station.
  function slowNearStation(s) {
    const near = s.status === 'flying' && target(sim.system, s);
    if (!near || near.distance > 20000) return;
    const room = Math.max(1, near.distance / (near.speed * 2 + 1));
    while (s.warpIndex > 0 && WARPS[s.warpIndex] > room) s.warpIndex--;
  }

  // Everything else in the world, placed for drawing.
  function others(shown) {
    const s = sim.state;
    const aim = target(sim.system, s);
    const all = [
      // The station's solar wings, joined ones included, are always out.
      { id: STATION, name: 'Station', body: 'home', modules: s.attached?.modules, deploy: true },
      ...s.fleet,
    ];
    return all.map((o) => {
      const here = s.status === 'docked' && aim?.id === o.id;
      const at = here ? { r: shown.r, v: s.v }
        : o.id === STATION ? targetState(sim.system, { ...s, body: 'home' }, STATION, shown.time)
          : targetState(sim.system, { ...s, body: o.body }, o.id, shown.time);
      return {
        id: o.id, name: o.name, body: o.body, r: at.r, v: at.v, stages: o.stages, panels: o.deploy ? 1 : 0,
        landed: o.status === 'landed', selected: aim?.id === o.id, modules: o.modules,
      };
    });
  }

  function frame(now) {
    const elapsed = (now - last) / 1000;
    last = now;
    pad();
    view.zoom?.(keys, elapsed);
    const paused = Boolean(document.querySelector('dialog[open]'));
    const input = paused ? {} : view.input(keys);
    const ticks = paused ? (loopClock.advance(elapsed), 0) : loopClock.advance(elapsed);
    const before = sim.state.status;
    for (let i = 0; i < ticks; i++) {
      if (skip) {
        // Events are found exactly while coasting, so only the destination limits the warp.
        const left = skip.t - sim.state.time;
        if (sim.state.status !== 'flying' || thrusting(sim.state) || left <= 0.5) {
          const { label } = skip;
          stopSkip();
          if (left <= 0.5) say(`${label} erreicht`);
        } else sim.state.warpIndex = skipIndex(left);
      } else limitWarp(sim.state, path);
      slowNearStation(sim.state);
      previous = snapshot();
      tick(sim, input);
    }

    const s = sim.state;
    if (s.status !== before) {
      if (s.status === 'docked') sound.clunk();
      else if (before === 'flying' && s.status === 'landed') sound.thud();
    }
    const changed = ticks > 0 && track(records, sim, before);
    recordsDirty ||= changed;
    if (recordsDirty && (s.status !== before || now - recordsAt > 5000)) {
      recordsAt = now;
      recordsDirty = false;
      write(recordsKey, records);
    }
    if (s.status !== before) {
      predictedAt = 0;
      if (s.status === 'landed' || s.status === 'docked') save(sim, slot('auto'));
    }
    if (now - predictedAt > 100 || (path.length && path[0].orbit.body !== s.body)) {
      predictedAt = now;
      const flying = s.status === 'flying';
      const orbit = flying && !thrusting(s) ? s.orbit : null;
      const node = s.node ? JSON.stringify(s.node) : '';
      // Looked at again now and then: far events only come into range later.
      if (!orbit || orbit !== pathOrbit || node !== pathNode || now - pathAt > 4000) {
        pathOrbit = orbit;
        pathNode = node;
        pathAt = now;
        path = flying ? predict(sim.system, { body: s.body, t: s.time, r: s.r, v: s.v }, s.time) : [];
        preview = flying ? nodePreview(sim.system, s) : null;
      }
    }
    if (now - savedAt > 10000 && s.status !== 'crashed') {
      savedAt = now;
      save(sim, slot('auto'));
    }
    if (now - checkedAt > 250) {
      checkedAt = now;
      const fulfilled = completed(missions, sim, done);
      if (fulfilled.length) {
        done = [...done, ...fulfilled];
        write(doneKey, done);
        say(`Mission erfüllt: ${missions.find((m) => m.id === fulfilled.at(-1)).name}`);
        sound.beep(880, 0.4);
      }
      panels.update(now);
    }
    if (s.message !== message) {
      message = s.message;
      if (message) {
        if (s.status === 'crashed') sound.boom(s.impact?.speed);
        else sound.beep(520);
      }
    }
    sound.engine(!paused && thrusting(s) && s.status === 'flying' ? Math.max(0.15, s.throttle) : 0);

    // Draw between the last two physics steps.
    let shown = snapshot();
    if (previous.body === shown.body) {
      const a = loopClock.alpha;
      const time = previous.time + (shown.time - previous.time) * a;
      const r = s.status === 'flying' && s.orbit && effectiveWarp(s) > 4
        ? propagate(sim.system[s.orbit.body].mu, s.orbit.r, s.orbit.v, time - s.orbit.t).r
        : add(previous.r, scale(sub(shown.r, previous.r), a));
      shown = { ...view.blend(previous, shown, a), r, time };
    }
    // The prediction is refreshed 10 times a second; the first leg must start at the ship now.
    if (path[0]?.orbit.body === s.body && shown.body === s.body) path[0].state = { r: shown.r, v: s.v };
    // Behind the 3D builder there is no need to draw the flight.
    if (!builder.isOpen && !(paused && drawnPaused)) {
      view.draw(sim, shown, path, { preview, others: others(shown), flags: records.flags, selected: panels.selected });
      drawnPaused = paused;
    }
    // Text read-outs 15 times a second are plenty.
    if (now - hudAt > 66 || s.status !== before) {
      hudAt = now;
      hud(sim);
    }
    requestAnimationFrame(frame);
  }

  if (view.tapParts && !read('spaceflightsim.tapHint', false)) {
    sim.state.message = 'Tipp: Ein Teil deines Schiffs antippen zeigt seine Werte und Knöpfe';
    const shownHint = sim.state.message;
    setTimeout(() => { if (sim.state.message === shownHint) sim.state.message = ''; }, 9000);
    write('spaceflightsim.tapHint', true);
  }
  requestAnimationFrame(frame);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

export function reportStartError(error) {
  document.querySelector('[data-hud="message"]').textContent = `Start fehlgeschlagen: ${error.message}`;
  console.error(error);
}
