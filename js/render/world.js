// Draws the world. Everything is made camera-relative before it reaches the canvas.
import { vec, add, sub, len, polar, angleOf, wrapAngle } from '../core/vec.js';
import { bodyState } from '../core/bodies.js';
import { elements, propagate } from '../core/orbit.js';

export const MIN_MPP = 0.05;
export const MAX_MPP = 50000;
const LOOK = {
  home: { fill: '#1d5fa8', edge: '#5fbf6a' },
  moon: { fill: '#6d7079', edge: '#b8bbc4' },
};
const MAX_PIXEL_RATIO = 2;

export function createRenderer(canvas) {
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

  function drawLeg(system, leg, time, color) {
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
    if (passes(0) && el.periapsis > body.radius) marker(at(0), 'Pe', color);
    if (el.e < 1 && el.e > 1e-3 && passes(Math.PI)) marker(at(Math.PI), 'Ap', color);
    if (leg.event?.type === 'ground') marker(add(centre, leg.event.state.r), 'Aufschlag', '#ff6b5e');
    if (leg.event?.type === 'zone') marker(add(centre, leg.event.state.r), 'Begegnung', '#ffd166');
  }

  function drawShip(ship, position) {
    const p = screen(position);
    const meters = 6 + 8 * (ship.stages.length - 1);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.PI / 2 - (ship.angle + view.turn));
    const scale = 1 / view.mpp;
    if (meters * scale < 18) {
      // Icon when zoomed out.
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(6, 8);
      ctx.lineTo(-6, 8);
      ctx.closePath();
      ctx.fillStyle = ship.status === 'crashed' ? '#ff6b5e' : '#fff';
      ctx.fill();
    } else {
      // The ship's position is the bottom of the stack.
      ctx.scale(scale, scale);
      let base = 0;
      ship.stages.forEach((s, i) => {
        const h = i === ship.stages.length - 1 ? 6 : 8;
        ctx.fillStyle = i === ship.stages.length - 1 ? '#e8ecf4' : '#c4ccda';
        ctx.fillRect(-1.6, -base - h, 3.2, h - 0.2);
        ctx.fillStyle = '#596070';
        ctx.beginPath();
        ctx.moveTo(-0.6, -base - 0.8);
        ctx.lineTo(0.6, -base - 0.8);
        ctx.lineTo(1.2, -base);
        ctx.lineTo(-1.2, -base);
        ctx.fill();
        base += h;
      });
      ctx.fillStyle = '#ff9f43';
      ctx.beginPath();
      ctx.moveTo(-1.6, -base);
      ctx.lineTo(0, -base - 2.5);
      ctx.lineTo(1.6, -base);
      ctx.fill();
    }
    if (ship.throttle > 0 && ship.stages[0].fuel > 0 && ship.status === 'flying') {
      const px = meters * scale < 18;
      const long = (px ? 18 : 7) * (0.4 + ship.throttle * 0.6);
      const w = px ? 4 : 1;
      const y = px ? 8 : 0;
      ctx.fillStyle = '#ffb020';
      ctx.beginPath();
      ctx.moveTo(-w, y);
      ctx.lineTo(w, y);
      ctx.lineTo(0, y + long);
      ctx.fill();
    }
    ctx.restore();
  }

  function draw(sim, shown, path, mpp) {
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
    drawShip({ ...state, angle: shown.angle }, position);
  }

  resize();
  return { draw, resize };
}
