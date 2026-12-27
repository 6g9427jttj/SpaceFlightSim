// Attitude indicator: the sky around the ship's nose, with flight markers.
import { vec, unit, cross3, dot, scale, len } from '../core/vec.js';
import { rotate } from '../core/quat.js';

export function createNavball(canvas) {
  const ctx = canvas.getContext('2d');
  const size = canvas.width;
  const radius = size / 2 - 1;
  const image = ctx.createImageData(size, size);
  const pixels = new Uint32Array(image.data.buffer);

  // The colour for every shade and height above the horizon, worked out once.
  const SHADES = 32, LIFTS = 1024;
  const table = new Uint32Array(SHADES * LIFTS);
  for (let l = 0; l < LIFTS; l++) {
    const lift = (l / (LIFTS - 1)) * 2 - 1;
    const horizon = Math.abs(lift) < 0.015;
    // A line every 30 degrees of elevation.
    const degrees = Math.abs(Math.asin(lift) * 57.3);
    const ring = degrees > 15 && Math.abs(degrees - Math.round(degrees / 30) * 30) < 1;
    const [r, g, b] = horizon || ring ? [235, 235, 235] : lift > 0 ? [52, 120, 200] : [130, 88, 50];
    for (let i = 0; i < SHADES; i++) {
      const shade = 0.55 + (0.45 * i) / (SHADES - 1);
      // Bytes in the order red, green, blue, opacity.
      table[i * LIFTS + l] = (255 << 24 | (b * shade) << 16 | (g * shade) << 8 | (r * shade)) >>> 0;
    }
  }
  // Ship-frame view direction for every pixel of the ball.
  const rays = [];
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const x = (px + 0.5 - size / 2) / radius;
      const z = -(py + 0.5 - size / 2) / radius;
      const rest = 1 - x * x - z * z;
      if (rest > 0) rays.push({ at: py * size + px, x, y: Math.sqrt(rest), z, row: Math.round(Math.sqrt(rest) * (SHADES - 1)) * LIFTS });
    }
  }

  let shown = '';
  return function draw(sim) {
    const s = sim.state;
    const up = unit(s.r);
    const right = rotate(s.q, vec(1));
    const nose = rotate(s.q, vec(0, 1));
    const top = rotate(s.q, vec(0, 0, 1));
    const a = dot(right, up), b = dot(nose, up), c = dot(top, up);
    const moving = len(s.v) > 0.5;
    const prograde = moving ? unit(s.v) : null;
    const h = cross3(s.r, s.v);
    const across = moving && len(h) > 1e-3 * len(s.r) * len(s.v) ? unit(h) : null;
    // Nothing to do while the ball would look the same as last time.
    const seen = (v) => (v ? `${dot(v, right).toFixed(3)},${dot(v, top).toFixed(3)},${dot(v, nose) < 0}` : '');
    const key = `${a.toFixed(3)},${b.toFixed(3)},${c.toFixed(3)};${seen(prograde)};${seen(across)}`;
    if (key === shown) return;
    shown = key;

    const half = (LIFTS - 1) / 2;
    for (const { at, x, y, z, row } of rays) {
      const lift = a * x + b * y + c * z;
      pixels[at] = table[row + (((lift > 1 ? 1 : lift < -1 ? -1 : lift) + 1) * half + 0.5 | 0)];
    }
    ctx.putImageData(image, 0, 0);

    const mark = (direction, label, color) => {
      if (dot(direction, nose) < 0) return;
      const px = size / 2 + dot(direction, right) * radius;
      const py = size / 2 - dot(direction, top) * radius;
      ctx.strokeStyle = ctx.fillStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = 'bold 11px system-ui';
      ctx.fillText(label, px + 8, py - 5);
    };
    if (prograde) {
      mark(prograde, 'PRO', '#ffe14d');
      mark(scale(prograde, -1), 'RET', '#ffe14d');
    }
    if (across) {
      mark(across, 'NRM', '#e08bff');
      mark(scale(across, -1), 'ANT', '#e08bff');
    }
    // The nose itself.
    ctx.strokeStyle = '#ff6b5e';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(size / 2 - 12, size / 2);
    ctx.lineTo(size / 2 - 4, size / 2);
    ctx.lineTo(size / 2, size / 2 + 5);
    ctx.lineTo(size / 2 + 4, size / 2);
    ctx.lineTo(size / 2 + 12, size / 2);
    ctx.stroke();
  };
}
