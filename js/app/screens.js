// Pause menu, mission log and the overview of parked craft.
import { element, button, sheet } from './dialogs.js';
import { craftState, targetIds } from '../core/station.js';
import { equipment } from '../core/power.js';
import { crewed } from '../core/vessel.js';
import { frame3 } from '../core/orbit3.js';
import { moduleCount } from '../core/modules.js';
import { len } from '../core/vec.js';
import { distance } from '../ui/hud.js';

const title = (textContent) => element('h2', { textContent });
const line = (textContent, className = '') => element('p', { textContent, className });

// entries: [label, action]. The simulation stands still while any dialog is open.
export function createMenu(entries) {
  const dialog = sheet();
  return {
    open() {
      const close = (action) => () => { dialog.close(); action?.(); };
      dialog.replaceChildren(title('Pause'), element('div', { className: 'menulist' },
        button('Weiter', close()), ...entries().map(([label, action]) => button(label, close(action)))));
      dialog.showModal();
    },
  };
}

export function createRecords(records) {
  const dialog = sheet();
  return {
    open() {
      const r = records();
      const rows = [
        ['Starts', r.launches], ['Landungen Heimat', r.landings.home], ['Landungen Mond', r.landings.moon],
        ['Andockmanöver', r.dockings], ['Abstürze', r.crashes], ['Größte Höhe über der Heimat', distance(r.height)],
        ['Höchstes Tempo', `${Math.round(r.speed).toLocaleString('de-DE')} m/s`], ['Gesetzte Flaggen (3D)', r.flags.length],
      ];
      dialog.replaceChildren(title('Rekorde'),
        element('dl', { className: 'records' }, ...rows.flatMap(([name, value]) =>
          [element('dt', { textContent: name }), element('dd', { textContent: String(value) })])),
        button('Schließen', () => dialog.close()));
      dialog.showModal();
    },
  };
}

export function createMissionLog({ missions, done }) {
  const dialog = sheet();
  return {
    open() {
      const next = missions.find((m) => !done().includes(m.id));
      dialog.replaceChildren(
        title('Missionslog'),
        line(`${done().length} von ${missions.length} erfüllt`),
        element('ol', { className: 'log' }, ...missions.map((m) => {
          const state = done().includes(m.id) ? '✓ erfüllt' : m === next ? '▶ als Nächstes' : '○ offen';
          const hints = element('details', {}, element('summary', { textContent: 'Tipps' }),
            element('ul', {}, ...(m.hints ?? []).map((h) => element('li', { textContent: h }))));
          hints.open = m === next;
          return element('li', {}, element('strong', { textContent: `${m.name} · ${state}` }), line(m.goal), hints);
        })),
        button('Schließen', () => dialog.close()),
      );
      dialog.showModal();
    },
  };
}

function describe(sim, craft) {
  const body = sim.system[craft.body];
  const gear = equipment(sim.parts, craft.stages, craft.deploy ? 1 : 0);
  let where = `${body.name}, gelandet`;
  if (craft.status !== 'landed') {
    const at = craftState(sim.system, craft, sim.state.time);
    const orbit = frame3(body.mu, at.r, at.v);
    where = `${body.name}, Bahn ${distance(orbit.periapsis - body.radius)} × ${distance(orbit.apoapsis - body.radius)}, ` +
      `jetzt ${distance(len(at.r) - body.radius)}`;
  }
  const folded = !craft.deploy && equipment(sim.parts, craft.stages, 1).solar > gear.solar;
  const joined = moduleCount(sim.state, craft.id);
  const kit = [
    ...(craft.modules ? [`Station mit ${joined} ${joined === 1 ? 'Modul' : 'Modulen'}`] : []),
    ...(crewed(sim.parts, craft.stages) ? [] : ['unbemannt']),
    craft.stages.some((s) => s.parts.includes('port')) ? 'Kopplungsstutzen' : 'kein Kopplungsstutzen',
    `Funk ${distance(gear.range)}`, gear.solar ? 'Solar' : 'ohne Solar', ...(folded ? ['Flügel eingeklappt'] : []),
  ];
  const fuel = (craft.modules ? craft.stages : craft.stages.slice(0, 1)).reduce((n, s) => n + s.fuel, 0);
  return [where, `Treibstoff ${Math.round(fuel)} kg · ${kit.join(' · ')}`];
}

export function createFleet({ sim, aim, steer, remove }) {
  const dialog = sheet();
  let doomed = null; // removal asks twice

  function render() {
    const s = sim().state;
    const near = targetIds(sim().system, s);
    dialog.replaceChildren(
      title('Flotte'),
      line(s.fleet.length ? '' : 'Noch keine geparkten Schiffe. Auf stabiler Umlaufbahn oder am Boden „Parken“ wählen.'),
      element('ol', { className: 'log' }, ...s.fleet.map((craft) => {
        const name = element('input', { value: craft.name, maxLength: 24, ariaLabel: 'Name' });
        name.addEventListener('change', () => { craft.name = name.value.trim() || craft.name; render(); });
        return element('li', {}, name, ...describe(sim(), craft).map((t) => line(t)),
          element('div', { className: 'row' },
            button('Als Ziel', () => { dialog.close(); aim(craft.id); },
              { disabled: !near.includes(craft.id) || s.status === 'docked' }),
            ...(craft.modules ? [] : [button('Steuern', () => { dialog.close(); steer(craft.id); })]),
            button(doomed === craft.id ? 'Wirklich entfernen?' : 'Entfernen', () => {
              if (doomed !== craft.id) doomed = craft.id;
              else remove(craft.id);
              render();
            }, { disabled: s.dockedTo === craft.id })));
      })),
      button('Schließen', () => dialog.close()),
    );
  }

  return { open() { doomed = null; render(); dialog.showModal(); } };
}
