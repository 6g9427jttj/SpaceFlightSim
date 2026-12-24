// Attitude indicator: the sky around the ship's nose, with flight markers.
import { vec, unit, cross3, dot, scale, len } from '../core/vec.js';
import { rotate } from '../core/quat.js';

export function createNavball(canvas) {
  const ctx = canvas.getContext('2d');
  const size = canvas.width;
  const radius = size / 2 - 1;
  const image = ctx.createImageData(size, size);
  // Ship-frame view direction for every pixel of the ball.
  const rays = [];
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const x = (px + 0.5 - size / 2) / radius;
      const z = -(py + 0.5 - size / 2) / radius;
      const rest = 1 - x * x - z * z;
      if (rest > 0) rays.push([(py * size + px) * 4, x, Math.sqrt(rest), z]);
    }
  }

  return function draw(sim) {
    const s = sim.state;
    const up = unit(s.r);
    const right = rotate(s.q, vec(1));
    const nose = rotate(s.q, vec(0, 1));
    const top = rotate(s.q, vec(0, 0, 1));
    const a = dot(right, up), b = dot(nose, up), c = dot(top, up);
    for (const [at, x, y, z] of rays) {
      const lift = a * x + b * y + c * z;
      const shade = 0.55 + 0.45 * y;
      const horizon = Math.abs(lift) < 0.015;
      // A line every 30 degrees of elevation.
      const degrees = Math.abs(Math.asin(Math.max(-1, Math.min(1, lift))) * 57.3);
      const ring = degrees > 15 && Math.abs(degrees - Math.round(degrees / 30) * 30) < 1;
      const color = horizon || ring ? [235, 235, 235] : lift > 0 ? [52, 120, 200] : [130, 88, 50];
      image.data[at] = color[0] * shade;
      image.data[at + 1] = color[1] * shade;
      image.data[at + 2] = color[2] * shade;
      image.data[at + 3] = 255;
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
    if (len(s.v) > 0.5) {
      const prograde = unit(s.v);
      const h = cross3(s.r, s.v);
      mark(prograde, 'PRO', '#ffe14d');
      mark(scale(prograde, -1), 'RET', '#ffe14d');
      if (len(h) > 1e-3 * len(s.r) * len(s.v)) {
        mark(unit(h), 'NRM', '#e08bff');
        mark(scale(unit(h), -1), 'ANT', '#e08bff');
      }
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
