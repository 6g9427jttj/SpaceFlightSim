// Names written next to the markers on the map, as ordinary text over the canvas.
import * as THREE from '../../vendor/three/three.min.js';

export function createLabels(canvas) {
  const layer = Object.assign(document.createElement('div'), { className: 'maplabels' });
  // Directly after the canvas, so every panel lies above the names.
  canvas.after(layer);
  const spans = [];
  const point = new THREE.Vector3();

  return {
    // `items` are { at, text } with `at` relative to the camera.
    show(camera, items) {
      camera.updateMatrixWorld();
      const placed = [];
      for (const { at, text } of items) {
        point.copy(at).applyMatrix4(camera.matrixWorldInverse);
        if (point.z >= 0) continue; // behind the camera
        point.applyMatrix4(camera.projectionMatrix);
        placed.push({ x: ((point.x + 1) / 2) * canvas.clientWidth + 8, y: ((1 - point.y) / 2) * canvas.clientHeight - 8, text });
      }
      // Names that would cover one another are moved down.
      placed.sort((a, b) => a.y - b.y);
      placed.forEach((item, i) => {
        for (const above of placed.slice(0, i)) {
          if (Math.abs(above.x - item.x) < 90 && item.y - above.y < 15 && item.y >= above.y - 15) item.y = above.y + 15;
        }
      });
      while (spans.length < placed.length) spans.push(layer.appendChild(document.createElement('span')));
      spans.forEach((span, i) => {
        const item = placed[i];
        span.hidden = !item;
        if (!item) return;
        if (span.textContent !== item.text) span.textContent = item.text;
        span.style.transform = `translate(${item.x.toFixed(1)}px, ${item.y.toFixed(1)}px)`;
      });
    },
    clear() {
      for (const span of spans) span.hidden = true;
    },
  };
}
