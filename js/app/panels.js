// Panels that both versions share: context actions, maneuver node, missions, station.
import { nodeVector, adjustNode, nodeToApsis, nodeToPlane, nodeToCircle, planeAngle, addNode } from '../core/node.js';
import { moonNormal } from '../core/bodies.js';
import { transferKind, planTransfer, towardsHome } from '../core/transfer.js';
import { target, targetIds, closestApproach, dockingGuide, hasPart, DOCK } from '../core/station.js';
import { landing } from '../core/landing.js';
import { flagProblem } from '../core/records.js';
import { parkProblem } from '../core/fleet.js';
import { moduleCount } from '../core/modules.js';
import { link, powered } from '../core/power.js';
import { heatLimit, shieldCover, thrusting, hasWings, airPressure, CHUTE, LIMITS, WING } from '../core/sim.js';
import { period } from '../core/orbit.js';
import { burnTime } from '../core/vessel.js';
import { len, dot, sub, unit, cross3 } from '../core/vec.js';
import { partInfo, shipParts, mainPart, samePart } from '../core/partinfo.js';
import { cellsOf } from '../core/design.js';
import { distance } from '../ui/hud.js';

const html = (markup) => {
  const box = document.createElement('template');
  box.innerHTML = markup.trim();
  return box.content.firstElementChild;
};
// Normal of the plane to line up with, around the body the ship is at.
function planeOf(system, s, kind) {
  if (kind === 'moon') return s.body === 'home' ? moonNormal(system) : null;
  const near = target(system, s);
  if (!near || near.craft?.status === 'landed' || s.status !== 'flying') return null;
  return unit(cross3(near.at.r, near.at.v));
}
const NO_LINK = 'Keine Funkverbindung: Manöver können nicht geplant werden';
const COURSES = { depart: 'Mondkurs', correct: 'Kurs korrigieren', return: 'Heimkurs', homing: 'Heimkurs korrigieren' };
const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };

export const isNarrow = () => window.matchMedia('(pointer: coarse), (max-width: 700px)').matches;

export function createPanels({ sim, missions, done, records, threeD, basis, skip, warn, joining = () => false, tapParts = false }) {
  const actions = html(`<nav class="actions">
    <button type="button" data-key="KeyB">Knoten</button>
    <button type="button" data-key="Transfer">Mondkurs</button>
    <button type="button" data-key="KeyP">Schirm</button>
    <button type="button" data-key="KeyU">Abdocken</button>
    <button type="button" data-key="KeyG">Tanken</button>
    <button type="button" data-key="Digit6">Geben</button>
    <button type="button" data-key="Join">Fest verbinden</button>
    <button type="button" data-key="KeyC">Ziel</button>
    <button type="button" data-key="Digit5">Steuern</button>
    <button type="button" data-key="Digit4">Parken</button>
    <button type="button" data-key="Digit0">Solar auf</button>
    <button type="button" data-key="Digit7">Flagge</button>
    <button type="button" data-key="Digit8">Vorspulen</button>
    <button type="button" data-key="Space" hidden>Stufe trennen</button>
  </nav>`);
  const buttons = Object.fromEntries([...actions.children].map((b) => [b.dataset.key, b]));

  // With parts that can be tapped, their actions live on the part's card instead of on screen.
  const card = html(`<section class="panel part" hidden aria-label="Schiffsteil">
    <header><button type="button" data-turn="-1" aria-label="Voriges Teil">‹</button><h2></h2>
      <button type="button" data-turn="1" aria-label="Nächstes Teil">›</button>
      <button type="button" data-close aria-label="Schließen">✕</button></header>
    <p></p>
    <nav></nav>
  </section>`);
  const shipButton = html(`<button type="button" data-part>Schiff</button>`);
  // Opening the parachute cannot wait for a search through the parts.
  const hurry = html(`<button type="button" data-key="KeyP" hidden>Fallschirm öffnen</button>`);
  const station = html(`<section class="panel station" hidden><p></p><nav></nav></section>`);
  let chosen = null; // the part whose card is open
  if (tapParts) {
    card.querySelector('nav').append(...['Space', 'KeyP', 'Digit0', 'KeyU', 'KeyG', 'Digit6', 'Join', 'Digit4', 'Digit7'].map((code) => buttons[code]));
    station.querySelector('nav').append(buttons.KeyC, buttons.Digit5);
    actions.append(shipButton, hurry);
    document.body.append(card);
  }
  const parts = () => shipParts(sim(), cellsOf({ parts: sim().parts }, sim().state.stages));
  function select(cell) {
    chosen = cell;
    renderCard();
  }
  function renderCard() {
    if (!tapParts) return;
    const list = chosen && sim().state.status !== 'crashed' ? parts() : [];
    const entry = list.find((p) => samePart(p.cell, chosen));
    card.hidden = !entry;
    if (!entry) {
      chosen = null;
      return;
    }
    const info = partInfo(sim(), entry);
    setText(card.querySelector('h2'), info.title);
    setText(card.querySelector('p'), info.facts.join('\n'));
    // Buttons of other parts stay out of sight.
    for (const b of card.querySelector('nav').children) b.classList.toggle('elsewhere', !info.actions.includes(b.dataset.key));
  }
  const open = (id) => {
    const list = parts();
    select((list.findLast((p) => p.id === id) ?? mainPart(sim(), list))?.cell ?? null);
  };
  card.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b?.dataset.turn) {
      const list = parts();
      const at = list.findIndex((p) => samePart(p.cell, chosen));
      select(list[(at + Number(b.dataset.turn) + list.length) % list.length].cell);
    } else if (b && 'close' in b.dataset) select(null);
    b?.blur();
  });
  let wasDocked = false;
  shipButton.addEventListener('click', () => {
    const docked = sim().state.status === 'docked';
    if (chosen) select(null);
    else open(docked ? 'port' : null);
    shipButton.blur();
  });

  const tools = html(`<div class="tools">
    <button type="button" data-open="builder">Raketenbau</button>
    <button type="button" data-open="menu">Pause</button>
  </div>`);
  document.body.append(actions);
  const sheet = document.querySelector('.sheet');
  (isNarrow() && sheet ? sheet : actions).append(tools);

  const mission = html(`<details class="panel mission"><summary></summary><p class="goal"></p><ul></ul></details>`);
  // Open for the first steps only; after that it is as the player left it.
  const MISSION = 'spaceflightsim.mission';
  let wanted = null;
  try { wanted = JSON.parse(localStorage.getItem(MISSION)); } catch { /* default */ }
  mission.open = wanted ?? (!isNarrow() && !done().length);
  mission.querySelector('summary').addEventListener('click', () => {
    try { localStorage.setItem(MISSION, JSON.stringify(!mission.open)); } catch { /* session only */ }
  });
  document.body.append(mission);

  const rows = ['prograde', 'radial', ...(threeD ? ['normal'] : [])];
  const names = { prograde: 'Prograd', radial: 'Radial', normal: 'Normal' };
  const node = html(`<section class="panel node" hidden>
    <p class="summary"></p>
    <p class="burn"></p>
    <div class="adjusts">
    ${rows.map((f) => `<div class="adjust"><span>${names[f]}</span>
      <button type="button" data-adjust="${f}:-1">−</button><output data-value="${f}"></output>
      <button type="button" data-adjust="${f}:1">+</button></div>`).join('')}
    <div class="adjust"><span>Zeit</span><button type="button" data-adjust="t:-10">−</button><output data-value="t"></output>
      <button type="button" data-adjust="t:10">+</button></div>
    </div>
    <div class="row"><button type="button" data-step>Schritt 10</button><button type="button" data-apsis="apo">zur Ap</button>
      <button type="button" data-apsis="peri">zur Pe</button>
      <button type="button" data-circle>Kreisen</button>
      <button type="button" data-plane="moon">Mondebene</button><button type="button" data-plane="target">Zielebene</button><button type="button" data-delete>Löschen</button></div>
  </section>`);
  document.body.append(node);
  let step = 10;
  node.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const { system, state } = sim();
    // Planning needs the ground's computers; deleting always works.
    if (!('delete' in b.dataset) && !link(sim())) {
      state.message = NO_LINK;
    } else if (b.dataset.adjust) {
      const [field, sign] = b.dataset.adjust.split(':');
      adjustNode(state, field, Number(sign) * step);
    } else if ('step' in b.dataset) {
      step = step === 100 ? 1 : step * 10;
      b.textContent = `Schritt ${step}`;
    } else if (b.dataset.apsis) nodeToApsis(system, state, b.dataset.apsis);
    else if ('circle' in b.dataset) nodeToCircle(system, state);
    else if (b.dataset.plane) {
      const normal = planeOf(system, state, b.dataset.plane);
      if (!normal || !nodeToPlane(system, state, normal)) state.message = 'Die Bahn liegt schon in dieser Ebene';
    }
    else state.node = null;
    b.blur();
  });

  document.body.append(station);
  const extra = html(`<div class="panel warnings" hidden></div>`);
  document.body.append(extra);
  let approach = null, approachAt = 0;

  function renderMission() {
    const next = missions.find((m) => !done().includes(m.id));
    const count = done().length;
    setText(mission.querySelector('summary'), next
      ? `Mission ${missions.indexOf(next) + 1}/${missions.length}: ${next.name}`
      : 'Alle Missionen geschafft');
    setText(mission.querySelector('.goal'), next ? next.goal : `${count} von ${missions.length} erfüllt.`);
    const list = mission.querySelector('ul');
    const key = next?.id ?? '';
    if (list.dataset.for !== key) {
      list.dataset.for = key;
      list.replaceChildren(...(next?.hints ?? []).map((h) => Object.assign(document.createElement('li'), { textContent: h })));
    }
  }

  function update(now) {
    const { system, state: s } = sim();
    const air = system[s.body].atmosphere;
    const height = len(s.r) - system[s.body].radius;
    const show = (code, visible) => { buttons[code].hidden = !visible; };
    show('KeyB', s.status === 'flying' && !s.node);
    const course = !s.node && transferKind(system, s);
    show('Transfer', Boolean(course));
    if (course) setText(buttons.Transfer, COURSES[course]);
    show('KeyP', s.status === 'flying' && !s.chute && Boolean(air) && height < CHUTE.altitude && hasPart(s, 'chute'));
    show('KeyU', s.status === 'docked');
    show('KeyG', s.status === 'docked');
    const near = target(system, s);
    show('Digit6', s.status === 'docked' && Boolean(near?.craft));
    show('KeyC', s.status !== 'docked' && targetIds(system, s).length > 1);
    // A parked craft around another body can still be taken over, a station cannot.
    show('Digit5', Boolean(near?.craft) && !near.craft.modules);
    show('Join', tapParts && s.status === 'docked');
    setText(buttons.Join, joining() ? 'Wirklich verbinden?' : 'Fest verbinden');
    show('Digit4', !parkProblem(system, s));
    show('Digit7', threeD && !flagProblem(records(), sim()));
    show('Digit0', s.status !== 'crashed' && hasWings(sim()));
    setText(buttons.Digit0, s.deploy ? 'Solar einfahren' : 'Solar ausfahren');
    const heading = skip();
    show('Digit8', s.status === 'flying' && (Boolean(heading) || !thrusting(s)));
    setText(buttons.Digit8, heading ? 'Stopp' : 'Vorspulen');
    show('Space', tapParts && s.status === 'flying' && s.stages.length > 1);
    setText(shipButton, s.status === 'docked' ? 'Kopplung' : 'Schiff');
    // Docking brings up what can be done at the port.
    if (s.status === 'docked' && !wasDocked) open('port');
    // Once away, the station's distances are what matters.
    else if (s.status !== 'docked' && wasDocked) select(null);
    wasDocked = s.status === 'docked';
    renderCard();
    renderMission();

    node.hidden = !s.node;
    if (s.node) {
      const dv = len(nodeVector(system, s));
      const left = s.node.t - s.time;
      setText(node.querySelector('.summary'), `${s.node.left ? 'Rest' : 'Manöver'}: ${dv.toFixed(1)} m/s · ` +
        (left >= 0 ? `in ${clock(left)}` : `seit ${clock(-left)}`));
      // Half of the burn comes before the node, half after it.
      const burn = burnTime(s.stages, dv);
      const lead = left - burn.seconds / 2;
      let timing = '';
      if (dv >= 0.5) {
        if (!burn.enough) timing = 'Treibstoff reicht nicht';
        else {
          timing = `Brenndauer ${clock(burn.seconds)}`;
          if (!s.node.left) timing += lead > 0 ? ` · zünden in ${clock(lead)}` : ' · jetzt zünden';
          if (!burn.stageEnough) timing += ' · Stufe unterwegs trennen';
        }
      }
      setText(node.querySelector('.burn'), timing);
      for (const f of rows) setText(node.querySelector(`[data-value="${f}"]`), `${Math.round(s.node.dv[f])} m/s`);
      setText(node.querySelector('[data-value="t"]'), clock(Math.max(0, left)));
      for (const kind of ['moon', 'target']) {
        const normal = threeD && planeOf(system, s, kind);
        node.querySelector(`[data-plane="${kind}"]`).hidden = !normal || planeAngle(s, normal) < 0.002;
      }
    }

    station.hidden = !(near && (near.distance < 100000 || near.craft) && s.status !== 'docked' && s.status !== 'crashed');
    if (!station.hidden) {
      const flying = s.status === 'flying';
      if (flying && (now - approachAt > 1000 || approach?.id !== near.id)) {
        approachAt = now;
        const T = period(system[s.body].mu, s.r, s.v);
        approach = { id: near.id, ...closestApproach(system, s, Number.isFinite(T) ? T : 3600, near.id) };
      }
      // Position of the target in the ship's own directions.
      const axes = basis(s);
      // Distance to the target and own speed along each of them: what docking is steered by.
      const metres = (v) => v.toFixed(Math.abs(v) < 100 ? 1 : 0);
      const along = axes.map(([label, axis]) => [label, metres(dot(near.offset, axis)), dot(near.velocity, axis).toFixed(2)]);
      const joined = moduleCount(s, near.id);
      const lines = [`${near.name}${joined ? ` (${joined} ${joined === 1 ? 'Modul' : 'Module'})` : ''}: ${distance(near.distance)} · ${near.speed.toFixed(2)} m/s`];
      // Small screens get the three directions side by side, to leave the ship in view.
      if (isNarrow()) {
        lines.push(`${along.map(([label, m]) => `${label} ${m}`).join(' · ')} m`, `${along.map(([, , v]) => v).join(' · ')} m/s`);
      } else lines.push(...along.map(([label, m, v]) => `${label} ${m} m, ${v} m/s`));
      const guide = near.distance < 500 && flying && dockingGuide(system, s, axes[0][1]);
      if (guide) {
        const mark = (ok) => (ok ? '✓' : '✗');
        lines.push(`Anflug: ${guide.along.toFixed(1)} m voraus · ${guide.lateral.toFixed(1)} m daneben ${mark(guide.lateral <= 1.5)}`,
          `Ausrichtung ${(guide.angle * 180 / Math.PI).toFixed(0)}° ${mark(guide.angle <= DOCK.angle)} · Tempo ${mark(guide.slow)}`);
      } else if (flying) lines.push(`Nächste Annäherung ${distance(approach.distance)} in ${clock(approach.t - s.time)}`);
      if (!hasPart(s, 'port') || (near.craft && !hasPart(near.craft, 'port'))) lines.push('Kein Andocken: Kopplungsstutzen fehlt');
      if (s.fine) lines.push('Feindüsen aktiv');
      setText(station.querySelector('p'), lines.join('\n'));
    }

    const notes = [];
    if (heading) notes.push(`Vorspulen: ${heading.label} in ${clock(Math.max(0, heading.t - s.time))}`);
    if (s.heat > 0.2) {
      const share = s.heat / heatLimit(sim());
      notes.push(`Hitze ${Math.round(100 * share)} %${share > 0.7 ? ' – Gefahr!' : ''}`);
      if (hasPart(s, 'shield')) {
        notes.push(shieldCover(sim()) >= 0.5 ? `Hitzeschild ${Math.round(100 * s.ablator)} %`
          : 'Schild wirkt nicht: retrograd fliegen, Unterstufen abwerfen');
      }
    }
    if (s.chute > 0) notes.push('Fallschirm offen');
    const flimsy = s.panels > 0 && airPressure(sim()) > WING.warn;
    if (flimsy) notes.push('Solarflügel einfahren!');
    const down = landing(system, s);
    let brakeNow = false, chuteNow = false;
    if (down) {
      if (down.height < 300) {
        notes.push(`Sinken ${(-down.vertical).toFixed(1)} m/s (bis ${LIMITS.vertical}) · seitlich ${down.sideways.toFixed(1)} m/s (bis ${LIMITS.sideways})`);
      } else notes.push(`Aufschlag in ${clock(down.time)}`);
      // With an open parachute the air does the braking.
      if (!s.chute && (down.impact > LIMITS.vertical || down.sideways > LIMITS.sideways)) {
        if (air && hasPart(s, 'chute')) {
          chuteNow = height < CHUTE.altitude;
          notes.push(chuteNow ? 'Fallschirm öffnen!' : `Fallschirm unter ${distance(CHUTE.altitude)} öffnen`);
        } else if (!Number.isFinite(down.brake)) notes.push('Schub reicht nicht zum Bremsen');
        else if (height < down.brake * 1.2 + 50) { notes.push('Jetzt bremsen!'); brakeNow = true; }
        else notes.push(`Bremsen ab ${distance(down.brake * 1.2 + 50)}`);
      }
    }
    hurry.hidden = !chuteNow;
    if (!powered(s)) notes.push('Batterie leer: keine Steuerung');
    if (s.node && !link(sim())) notes.push('Keine Funkverbindung');
    if (s.status === 'docked') {
      // A station shares all its tanks, another ship only the one that is burning next.
      const tanks = near.craft?.modules ? near.craft.stages : near.craft?.stages.slice(0, 1);
      notes.push(near.craft
        ? `Angedockt an ${near.name} · Tank dort ${Math.round(tanks.reduce((n, t) => n + t.fuel, 0))} kg`
        : `Angedockt · Stationstank ${Math.round(s.stationFuel)} kg`);
    }
    extra.hidden = !notes.length;
    setText(extra, notes.join(' · '));
    const danger = brakeNow || flimsy || s.heat > 0.7 * heatLimit(sim());
    if (danger && s.status === 'flying') warn();
    extra.classList.toggle('danger', danger);
  }

  function newNode() {
    if (link(sim())) addNode(sim().system, sim().state);
    else sim().state.message = NO_LINK;
  }

  // A node that leads to the Moon, worked out for the player.
  function newCourse() {
    const { system, state } = sim();
    if (state.node || !transferKind(system, state)) return;
    if (!link(sim())) {
      state.message = NO_LINK;
      return;
    }
    const kind = transferKind(system, state);
    const plan = planTransfer(system, state);
    if (plan?.onCourse) {
      const where = towardsHome(kind) ? 'tiefster Punkt über der Heimat' : 'nächster Punkt über dem Mond';
      state.message = `Der Kurs stimmt schon: ${where} ${distance(Math.max(0, plan.periapsis))}`;
    } else if (towardsHome(kind)) {
      state.message = plan
        ? `Kurs geplant: tiefster Punkt ${distance(Math.max(0, plan.periapsis))} über der Heimat`
        : 'Kein Heimkurs gefunden: erst eine niedrige, runde Bahn um den Mond fliegen';
    } else {
      state.message = plan
        // A large sideways part of the burn is fuel that matching the planes first would save.
        ? `Kurs geplant: nächster Punkt ${distance(Math.max(0, plan.periapsis))} über dem Mond` +
          (Math.abs(plan.dv.normal) > 300 ? ' · sparsamer: erst „Mondebene“' : '')
        : 'Keine Begegnung gefunden: erst die Bahn an die Mondebene angleichen';
    }
  }

  return { update, addNode: newNode, addCourse: newCourse, tools, select, get selected() { return chosen; } };
}

export function clock(seconds) {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${s % 60} s`;
  return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
}
