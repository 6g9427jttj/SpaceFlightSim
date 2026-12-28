// What the game has to say about one part of the ship, and which actions belong to it.
import { deltaV, gasCapacity } from './vessel.js';
import { equipment, link, inSunlight } from './power.js';
import { LIMITS, CHUTE } from './sim.js';

const number = (n) => Math.round(n).toLocaleString('de-DE');
const percent = (share) => `${Math.round(100 * share)} %`;

// The same place on the ship, also after the part lists have been made anew.
export const samePart = (a, b) => Boolean(a && b) && a.id === b.id && a.x === b.x && a.y === b.y;

// The parts of the ship in flight, bottom to top: { cell, id, stage }.
export function shipParts(sim, cells) {
  const stageOf = new Map();
  sim.state.stages.forEach((s, i) => s.cells?.forEach((c) => stageOf.set(c, i)));
  return [...cells].sort((a, b) => a.y - b.y || a.x - b.x).map((cell) => ({ cell, id: cell.id, stage: stageOf.get(cell) ?? 0 }));
}

// Where to start: the capsule or probe that flies the ship.
export const mainPart = (sim, list) => list.findLast((p) => p.id === 'pod') ?? list.findLast((p) => sim.parts[p.id].command) ?? list.at(-1);

// { title, facts: [lines], actions: [key codes] }. Which actions are possible right now
// is for the caller to decide; this only says where they belong.
export function partInfo(sim, { id, stage }) {
  const s = sim.state;
  const part = sim.parts[id];
  const own = s.stages[stage] ?? s.stages[0];
  const facts = [], actions = [];
  const charge = () => {
    const size = equipment(sim.parts, s.stages).battery;
    return `Akku ${percent(size ? s.charge / size : 0)} (${number(s.charge)} von ${number(size)})`;
  };
  const radio = () => {
    const via = link(sim);
    return via ? `Funk: ${via.length ? `über ${via.at(-1)}` : 'Bodenstation'}` : 'Funk: keine Verbindung';
  };
  const stageText = () => (s.stages.length > 1 ? `Stufe ${stage + 1} von ${s.stages.length}` : null);
  const fuel = () => `Treibstoff ${number(own.fuel)} von ${number(own.capacity)} kg`;
  const dv = () => `Delta-v dieser Stufe ${number(deltaV(s.stages)[stage] ?? 0)} m/s`;

  if (part.command) {
    facts.push(part.crew ? 'Besatzung an Bord' : 'Steuert ohne Besatzung', charge(), radio(), `Düsengas ${number(s.gas)} m/s`);
    actions.push('Digit4', 'Digit7');
    if (s.status === 'docked') actions.push('KeyU', 'KeyG', 'Digit6', 'Join');
  }
  if (part.fuel) facts.push(fuel(), dv(), stageText());
  if (part.thrust) {
    facts.push(`Schub ${number(part.thrust / 1000)} kN · Isp ${part.isp} s`, fuel(), dv(),
      stage === 0 ? stageText() : `${stageText()}: zündet nach der Stufentrennung`);
  }
  if (id === 'decoupler') facts.push('Trennt alles darunter ab', stageText());
  if (stage === 0 && s.stages.length > 1 && (part.thrust || id === 'decoupler')) actions.push('Space');
  if (id === 'chute') {
    facts.push(s.chute > 0 ? 'Offen' : 'Eingepackt', `Öffnet in der Luft unter ${CHUTE.altitude / 1000} km und ${CHUTE.speed} m/s`);
    actions.push('KeyP');
  }
  if (part.wing) {
    facts.push(s.deploy ? 'Ausgefahren' : 'Eingefahren', `Ausgefahren +${part.wing} Strom/s`, charge(), 'Starker Luftstrom reißt ihn ab');
    actions.push('Digit0');
  }
  if (part.solar && !part.command) facts.push(`+${part.solar} Strom/s · ${inSunlight(sim) ? 'in der Sonne' : 'im Schatten'}`, charge());
  if (part.battery && !part.command) facts.push(`Speichert ${number(part.battery)}`, charge());
  if (part.range && !part.command) facts.push(`Reichweite ${number(part.range / 1000)} km`, radio());
  if (part.gas) facts.push(`Düsengas ${number(s.gas)} von ${number(gasCapacity(sim.parts, s.stages))} m/s`);
  if (id === 'shield') facts.push(`Zustand ${percent(s.ablator)}`, 'Wirkt nur mit dem Heck voran und ohne Unterstufen');
  if (id === 'port') {
    facts.push(s.status === 'docked' ? 'Angedockt' : 'Mit der Spitze voran langsam ans Ziel fliegen');
    actions.push('KeyU', 'KeyG', 'Digit6', 'Join');
  }
  if (part.berths) facts.push(`${part.berths} seitliche Anlegeplätze, wenn er Teil einer Station ist`);
  if (id === 'habitat') facts.push('Wohnraum für eine Stationsbesatzung');
  if (id === 'legs') facts.push(`Landen bis ${LIMITS.vertical} m/s senkrecht und ${LIMITS.sideways} m/s seitlich`);
  if (part.streamlined) facts.push('Verringert den Luftwiderstand');
  facts.push(`Leergewicht ${number(part.dry)} kg`);
  return { title: part.name, facts: facts.filter(Boolean), actions };
}
