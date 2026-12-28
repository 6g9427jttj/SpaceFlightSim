import { altitude } from '../core/bodies.js';
import { frame3 } from '../core/orbit3.js';
import { deltaV } from '../core/vessel.js';
import { effectiveWarp } from '../core/sim.js';
import { len, dot, cross3 } from '../core/vec.js';
import { equipment, link, inSunlight } from '../core/power.js';

const ASSIST = {
  off: 'aus', hold: 'Lage halten', prograde: 'prograd', retrograde: 'retrograd',
  normal: 'normal', antinormal: 'antinormal', node: 'Knoten', target: 'Ziel',
};

export function distance(m) {
  if (!Number.isFinite(m)) return '–';
  const a = Math.abs(m);
  if (a < 10000) return `${Math.round(m)} m`;
  if (a < 1e6) return `${(m / 1000).toFixed(1)} km`;
  return `${Math.round(m / 1000).toLocaleString('de-DE')} km`;
}

const SHOW = 'spaceflightsim.readouts';

export function createHud(root) {
  const field = (name) => root.querySelector(`[data-hud="${name}"]`);
  // In the compact layout the less important values wait behind "mehr".
  const toggle = root.querySelector('[data-expand]');
  if (toggle) {
    const apply = (all) => {
      root.classList.toggle('all', all);
      toggle.textContent = all ? 'weniger' : 'mehr';
      toggle.setAttribute('aria-expanded', String(all));
    };
    let all = false;
    try { all = localStorage.getItem(SHOW) === 'all'; } catch { /* default */ }
    apply(all);
    toggle.addEventListener('click', () => {
      apply(!root.classList.contains('all'));
      try { localStorage.setItem(SHOW, root.classList.contains('all') ? 'all' : 'few'); } catch { /* session only */ }
      toggle.blur();
    });
  }
  // A hidden value comes forward while it matters.
  const raised = new Map();
  const matters = (name, on) => {
    if (raised.get(name) === on) return;
    raised.set(name, on);
    const value = field(name);
    value.classList.toggle('show', on);
    value.previousElementSibling.classList.toggle('show', on);
  };
  const cache = new Map();
  const set = (name, text) => {
    if (cache.get(name) === text) return;
    cache.set(name, text);
    field(name).textContent = text;
  };

  return function update(sim) {
    const s = sim.state;
    const body = sim.system[s.body];
    const R = len(s.r);
    const el = frame3(body.mu, s.r, s.v);
    const landed = s.status !== 'flying';
    set('body', body.name);
    set('altitude', distance(altitude(body, s.r)));
    set('speed', `${len(s.v).toFixed(1)} m/s`);
    set('vertical', `${(dot(s.r, s.v) / R).toFixed(1)} m/s`);
    set('sideways', `${(len(cross3(s.r, s.v)) / R).toFixed(1)} m/s`);
    set('apoapsis', landed ? '–' : distance(el.apoapsis - body.radius));
    set('periapsis', landed ? '–' : distance(el.periapsis - body.radius));
    set('throttle', `${Math.round(s.throttle * 100)} %`);
    set('fuel', `${Math.round(s.stages[0].fuel)} kg`);
    const dv = deltaV(s.stages);
    set('deltav', `${Math.round(dv.reduce((a, b) => a + b, 0))} m/s`);
    set('stages', dv.map((v, i) => `${i + 1}: ${Math.round(v)}`).join(' · '));
    set('warp', `${effectiveWarp(s).toLocaleString('de-DE')}×`);
    set('assist', ASSIST[s.assist]);
    set('gas', `${Math.round(s.gas)} m/s`);
    const size = equipment(sim.parts, s.stages).battery;
    set('power', `${Math.round((100 * s.charge) / size)} % ${inSunlight(sim) ? '☀' : 'Schatten'}`);
    const via = link(sim);
    set('link', via ? (via.length ? `über ${via.at(-1)}` : 'Bodenstation') : 'keine Verbindung');
    matters('body', s.body !== 'home');
    matters('sideways', !landed && altitude(body, s.r) < 2000);
    matters('gas', s.fine || s.gas < 30);
    matters('power', s.charge < 0.3 * size);
    matters('link', !via);
    set('message', s.status === 'crashed' ? `${s.message}. ${root.dataset.crash ?? 'R: Neustart, L: Autosave laden'}` : s.message);
  };
}
