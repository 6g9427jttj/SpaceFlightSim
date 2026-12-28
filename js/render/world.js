// Draws the world. Everything is made camera-relative before it reaches the canvas.
import { vec, add, sub, scale, len, polar, angleOf, wrapAngle } from '../core/vec.js';
import { bodyState } from '../core/bodies.js';
import { elements } from '../core/orbit.js';
import { layout, layoutHeight, CELL_WIDTH } from '../core/design.js';

export const MIN_MPP = 0.05;
export const MAX_MPP = 50000;
const LOOK = {
  home: { fill: '#1d5fa8', edge: '#5fbf6a' },
  moon: { fill: '#6d7079', edge: '#b8bbc4' },
};
const MAX_PIXEL_RATIO = 2;

export function createRenderer(canvas, catalog) {
  const ctx = canvas.getContext('2d');
  const stars = document.createElement('canvas');
  let width = 0, height = 0, ratio = 1;

  function resize() {
    ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    for (const c of [canvas, stars]) {
      c.width = width * ratio;
      c.height = height * ratio;
    }
    const s = stars.getContext('2d');
    s.fillStyle = '#05070f';
    s.fillRect(0, 0, stars.width, stars.height);
    let seed = 7;
    const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let i = 0; i < 350; i++) {
      s.fillStyle = `rgba(255,255,255,${0.2 + rand() * 0.6})`;
      const size = (rand() < 0.93 ? 1 : 2) * ratio;
      s.fillRect(rand() * stars.width, rand() * stars.height, size, size);
    }
  }

  // view: { centre, mpp, turn }
  let view;
  const screen = (p) => {
    const x = (p.x - view.centre.x) / view.mpp;
    const y = (p.y - view.centre.y) / view.mpp;
    const c = Math.cos(view.turn), s = Math.sin(view.turn);
    return { x: width / 2 + x * c - y * s, y: height / 2 - (x * s + y * c) };
  };

  function drawBody(body, centre, name) {
    const radius = body.radius / view.mpp;
    const mid = screen(centre);
    const reach = Math.hypot(width, height);
    const distance = Math.hypot(mid.x - width / 2, mid.y - height / 2);
    if (distance - radius > reach) return;
    ctx.beginPath();
    if (radius < 4000) {
      ctx.arc(mid.x, mid.y, Math.max(radius, 2), 0, Math.PI * 2);
    } else {
      // Huge circles lose precision, so only the visible arc is built from points.
      const toCamera = angleOf(sub(view.centre, centre));
      const span = Math.min(Math.PI, (reach * 1.5) / radius);
      for (let i = -90; i <= 90; i++) {
        const p = screen(add(centre, polar(toCamera + (span * i) / 90, body.radius)));
        i === -90 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y);
      }
      const depth = Math.max(0, body.radius - reach * view.mpp * 2);
      for (let i = 90; i >= -90; i -= 10) {
        const p = screen(add(centre, polar(toCamera + (span * i) / 90, depth)));
        ctx.lineTo(p.x, p.y);
      }
      ctx.closePath();
    }
    ctx.fillStyle = LOOK[name].fill;
    ctx.fill();
    ctx.strokeStyle = LOOK[name].edge;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Ground marks give a sense of motion close to the surface.
    if (view.mpp < 50) {
      const toCamera = angleOf(sub(view.centre, centre));
      const gap = 50 * 2 ** Math.max(0, Math.ceil(Math.log2(view.mpp)));
      const step = gap / body.radius;
      const count = Math.ceil((reach * view.mpp) / gap);
      const first = Math.round(toCamera / step);
      ctx.beginPath();
      for (let k = first - count; k <= first + count; k++) {
        const a = screen(add(centre, polar(k * step, body.radius)));
        const b = screen(add(centre, polar(k * step, body.radius - 6 * view.mpp)));
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
      ctx.stroke();
    }
  }

  function circle(centre, radius, style) {
    const p = screen(centre);
    const r = radius / view.mpp;
    if (r > 20000) return;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.strokeStyle = style;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 6]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function marker(p, label, color) {
    const q = screen(p);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(q.x, q.y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '12px system-ui';
    ctx.fillText(label, q.x + 7, q.y - 6);
  }

  function drawLeg(system, leg, time, color, plain = false) {
    const body = system[leg.orbit.body];
    // A later leg is drawn around the body's position at the moment it starts.
    const centre = bodyState(system, body.id, Math.max(time, leg.from)).r;
    const el = elements(body.mu, leg.state.r, leg.state.v);
    if (el.p < 1) return;
    const at = (nu) => add(centre, polar(el.omega + el.dir * nu, el.p / (1 + el.e * Math.cos(nu))));
    const limit = el.e >= 1 ? Math.acos(-1 / el.e) - 0.02 : Math.PI;
    let from = el.e < 1 ? el.nu : Math.max(-limit, el.nu);
    let to = el.e < 1 ? el.nu + 2 * Math.PI : limit;
    if (leg.event && leg.event.type !== 'limit') {
      const end = leg.event.state;
      const endNu = elements(body.mu, end.r, end.v).nu;
      to = from + ((((endNu - from) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI));
    }
    ctx.beginPath();
    const n = 360;
    for (let i = 0; i <= n; i++) {
      const p = screen(at(from + ((to - from) * i) / n));
      i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const passes = (nu) => {
      const off = (((nu - from) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      return off <= to - from + 1e-9;
    };
    if (plain) return;
    if (passes(0) && el.periapsis > body.radius) marker(at(0), 'Pe', color);
    if (el.e < 1 && el.e > 1e-3 && passes(Math.PI)) marker(at(Math.PI), 'Ap', color);
    if (leg.event?.type === 'ground') marker(add(centre, leg.event.state.r), 'Aufschlag', '#ff6b5e');
    if (leg.event?.type === 'zone') marker(add(centre, leg.event.state.r), 'Begegnung', '#ffd166');
  }

  // The ship in metres; its position is the bottom of the capsule's column.
  function drawParts(parts, open = 0) {
    let legs = 0; // widest reach of the lowest parts, for the landing legs
    for (const { id, x, y: base, h } of parts) {
      const box = (width, color) => { ctx.fillStyle = color; ctx.fillRect(x - width / 2, -base - h, width, h - 0.08); };
      const trapezoid = (bottom, top, color) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(x - bottom / 2, -base);
        ctx.lineTo(x - top / 2, -base - h);
        ctx.lineTo(x + top / 2, -base - h);
        ctx.lineTo(x + bottom / 2, -base);
        ctx.fill();
      };
      if (id === 'legs') legs = 1;
      else if (id === 'probe') box(2, '#d9ae55');
      else if (id === 'solarWing') {
        // Seen from the front: folded it is a box on the hull, open a long panel.
        const way = x < 0 ? -1 : 1;
        ctx.fillStyle = '#2b5c9e';
        ctx.fillRect(x - 0.5 * way, -base - 1.45, (0.6 + 4.4 * open) * way, 1.3);
      }
      else if (id === 'battery') box(2.6, '#6bbf7a');
      else if (id === 'solar') { ctx.fillStyle = '#2b5c9e'; ctx.fillRect(x - 1.5, -base - 1.4, 3, 1.2); }
      else if (id === 'antenna' || id === 'dish') {
        ctx.strokeStyle = '#c4ccda';
        ctx.lineWidth = 0.15;
        ctx.beginPath();
        ctx.moveTo(x, -base);
        ctx.lineTo(x, -base - 1.8);
        if (id === 'dish') ctx.arc(x, -base - 2.4, 1.2, 0, Math.PI);
        ctx.stroke();
      }
      else if (id === 'booster') trapezoid(2.4, 1.2, '#596070');
      else if (id === 'vacuum') trapezoid(1.8, 0.8, '#596070');
      else if (id === 'heavy') trapezoid(3.1, 1.8, '#4a5163');
      else if (id === 'nose') trapezoid(2.4, 0.15, '#d9534f');
      else if (id === 'gasTank') box(2.6, '#c99a3f');
      else if (id === 'hub') box(3, '#aab3c5');
      else if (id === 'pod') trapezoid(CELL_WIDTH, 1.6, '#ff9f43');
      else if (id === 'chute') trapezoid(1.6, 0.4, '#d9534f');
      else if (id === 'shield') box(3.4, '#8a5a2b');
      else if (id === 'decoupler') box(3.3, '#333a48');
      else if (id === 'port') box(1.4, '#8fd3ff');
      else box(CELL_WIDTH, id === 'tankLarge' ? '#c4ccda' : '#e8ecf4');
    }
    if (legs) {
      const low = parts.filter((p) => p.y < 0.1 && p.id !== 'legs');
      const left = Math.min(0, ...low.map((p) => p.x)), right = Math.max(0, ...low.map((p) => p.x));
      ctx.strokeStyle = '#9aa3b5';
      ctx.lineWidth = 0.25;
      ctx.beginPath();
      for (const [side, x] of [[-1, left], [1, right]]) {
        ctx.moveTo(x + side * 1.5, -2);
        ctx.lineTo(x + side * 2.6, 0);
      }
      ctx.stroke();
    }
  }

  function drawShip(ship, position, heat) {
    const p = screen(position);
    const parts = layout(catalog, ship.stages);
    const meters = layoutHeight(parts);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.PI / 2 - (ship.angle + view.turn));
    const scale = 1 / view.mpp;
    const icon = meters * scale < 18;
    if (heat > 0.3) {
      ctx.fillStyle = `rgba(255,120,40,${Math.min(0.6, heat / 6)})`;
      ctx.beginPath();
      ctx.arc(0, icon ? 0 : (-meters * scale) / 2, icon ? 16 : meters * scale * 0.7, 0, Math.PI * 2);
      ctx.fill();
    }
    if (icon) {
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(6, 8);
      ctx.lineTo(-6, 8);
      ctx.closePath();
      ctx.fillStyle = ship.status === 'crashed' ? '#ff6b5e' : '#fff';
      ctx.fill();
    } else {
      ctx.scale(scale, scale);
      drawParts(parts, ship.panels ?? 0);
      const top = meters;
      if (ship.chute > 0) {
        const size = 2 + 7 * ship.chute;
        ctx.strokeStyle = '#e8ecf4';
        ctx.lineWidth = 0.08;
        ctx.beginPath();
        for (const x of [-size, 0, size]) {
          ctx.moveTo(0, -top);
          ctx.lineTo(x, -top - 10);
        }
        ctx.stroke();
        ctx.fillStyle = '#d9534f';
        ctx.beginPath();
        ctx.ellipse(0, -top - 10, size, size * 0.5, 0, Math.PI, 0);
        ctx.fill();
      }
    }
    if (ship.throttle > 0 && ship.stages[0].fuel > 0 && ship.status === 'flying') {
      const long = (icon ? 18 : 7) * (0.4 + ship.throttle * 0.6);
      const w = icon ? 4 : 1;
      const y = icon ? 8 : 0;
      ctx.fillStyle = '#ffb020';
      ctx.beginPath();
      ctx.moveTo(-w, y);
      ctx.lineTo(w, y);
      ctx.lineTo(0, y + long);
      ctx.fill();
    }
    ctx.restore();
  }

  // The station: a port at the back, a hull and two solar panels, facing along its orbit.
  function drawStation(station, color) {
    const p = screen(station.r);
    if (view.mpp > 8) {
      marker(station.r, station.label, color);
      return;
    }
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(-(Math.atan2(station.v.y, station.v.x) + view.turn));
    ctx.scale(1 / view.mpp, 1 / view.mpp);
    // The ship's nose meets the port, so the station is drawn ahead of the ship's tip.
    ctx.translate(12, 0);
    ctx.fillStyle = '#c4ccda';
    ctx.fillRect(0, -3, 10, 6);
    ctx.fillStyle = '#8fd3ff';
    ctx.fillRect(-1, -1, 1, 2);
    ctx.fillStyle = '#2b5c9e';
    ctx.fillRect(3, -14, 4, 10);
    ctx.fillRect(3, 4, 4, 10);
    ctx.restore();
  }

  // The station and parked craft. Each port meets the nose of the ship being flown.
  function drawOthers(system, others, time, nose) {
    for (const o of others) {
      const centre = bodyState(system, o.body, time).r;
      const color = o.selected ? '#ffd166' : '#8fd3ff';
      if (o.selected && !o.landed) {
        drawLeg(system, { orbit: { body: o.body }, state: o, from: time }, time, '#3b6f8f', true);
      }
      const pro = o.landed ? null : scale(o.v, 1 / len(o.v));
      const port = o.landed ? o.r : add(o.r, scale(pro, nose));
      if (!o.stages) {
        drawStation({ r: add(centre, port), v: o.v, label: o.selected ? '▶ Station' : 'Station' }, color);
        continue;
      }
      const height = layoutHeight(layout(catalog, o.stages));
      // In orbit the craft points backwards, its nose at the port; on the ground it stands upright.
      const bottom = add(centre, o.landed ? o.r : add(port, scale(pro, height)));
      if (height / view.mpp < 18) marker(bottom, o.selected ? `▶ ${o.name}` : o.name, color);
      else {
        const angle = angleOf(o.landed ? o.r : scale(pro, -1));
        drawShip({ stages: o.stages, angle, status: 'parked', throttle: 0, chute: 0, panels: o.panels }, bottom, 0);
      }
    }
  }

  function draw(sim, shown, path, mpp, extra) {
    const { system, state } = sim;
    const host = bodyState(system, shown.body, shown.time).r;
    const position = add(host, shown.r);
    // Close up, local "up" points to the top of the screen; far out the map stays fixed.
    const blend = Math.min(1, Math.max(0, (Math.log10(2000) - Math.log10(mpp)) / 1.5));
    const lift = wrapAngle(Math.PI / 2 - angleOf(shown.r));
    view = { centre: position, mpp, turn: lift * blend };

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(stars, 0, 0);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

    const moon = bodyState(system, 'moon', shown.time).r;
    circle(vec(), system.moon.orbitRadius, 'rgba(255,255,255,0.18)');
    circle(moon, system.moon.soi, 'rgba(255,209,102,0.3)');
    drawBody(system.home, vec(), 'home');
    drawBody(system.moon, moon, 'moon');
    path.forEach((leg, i) => drawLeg(system, leg, shown.time, i ? '#ffd166' : '#6fe3ff'));
    if (path[1]?.orbit.body === 'moon') {
      circle(bodyState(system, 'moon', path[1].from).r, system.moon.radius, '#ffd166');
    }
    if (extra.preview) {
      extra.preview.legs.forEach((leg) => drawLeg(system, leg, shown.time, '#e08bff'));
      marker(add(bodyState(system, shown.body, shown.time).r, extra.preview.at), 'Knoten', '#e08bff');
    }
    drawOthers(system, extra.others, shown.time, layoutHeight(layout(catalog, state.stages)));
    drawShip({ ...state, angle: shown.angle }, position, state.heat);
  }

  resize();
  return { draw, resize };
}
