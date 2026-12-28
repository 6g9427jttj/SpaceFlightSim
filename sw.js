// Offline play: serve from the cache, refresh it in the background.
const CACHE = 'spaceflightsim-v25';
const FILES = [
  './', 'index.html', '3d.html', 'css/style.css', 'data/bodies.json', 'data/parts.json', 'data/missions.json',
  'js/main.js',
  'js/app/game.js', 'js/app/panels.js', 'js/app/dialogs.js', 'js/app/library.js', 'js/core/landing.js', 'js/core/records.js', 'js/core/warp.js', 'js/3d/labels.js', 'js/app/screens.js', 'js/app/settings.js', 'js/app/bindings.js', 'js/app/sound.js', 'js/app/gamepad.js',
  'js/core/vec.js', 'js/core/loop.js', 'js/core/bodies.js', 'js/core/orbit.js',
  'js/core/coast.js', 'js/core/vessel.js', 'js/core/sim.js',
  'js/core/quat.js', 'js/core/node.js', 'js/core/station.js', 'js/core/fleet.js', 'js/core/power.js', 'js/core/design.js', 'js/core/mount.js', 'js/core/modules.js', 'js/core/transfer.js', 'js/core/missions.js', 'js/core/attitude3d.js', 'js/core/orbit3.js',
  'js/3d/main.js', 'js/3d/scene.js', 'js/3d/planet.js', 'js/3d/quality.js', 'js/3d/ship.js', 'js/3d/navball.js', 'js/3d/models.js', 'js/3d/explosion.js', 'js/3d/scenery.js', 'js/3d/builder.js', 'js/core/assembly.js', 'js/core/partinfo.js',
  'vendor/three/three.min.js',
  'js/render/world.js', 'js/input/keyboard.js', 'js/input/touch.js', 'js/input/gestures.js', 'js/ui/hud.js', 'js/storage/saves.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('spaceflightsim-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== location.origin) return;
  event.respondWith(caches.open(CACHE).then(async (cache) => {
    const hit = await cache.match(event.request, { ignoreSearch: true });
    const fresh = fetch(event.request).then((res) => {
      if (res.ok) cache.put(event.request, res.clone());
      return res;
    });
    if (hit) {
      event.waitUntil(fresh.catch(() => {}));
      return hit;
    }
    return fresh;
  }));
});
