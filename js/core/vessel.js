export const G0 = 9.81;

export function createStages(catalog) {
  return catalog.starterRocket.map((entries) => {
    const ids = entries.map((e) => e.id ?? e);
    const s = { parts: ids, dry: 0, fuel: 0, capacity: 0, thrust: 0, isp: 0 };
    if (entries[0]?.id) s.cells = entries.map((c) => ({ ...c }));
    let flow = 0; // thrust / isp, summed over all engines
    for (const id of ids) {
      const p = catalog.parts[id];
      s.dry += p.dry;
      s.capacity += p.fuel ?? 0;
      if (p.thrust) { s.thrust += p.thrust; flow += p.thrust / p.isp; }
    }
    s.isp = flow ? s.thrust / flow : 0;
    s.fuel = s.capacity;
    return s;
  });
}

// Thruster gas a ship can carry, as speed change: a small built-in supply plus tanks.
export const GAS = 200;
export const gasCapacity = (parts, stages) =>
  stages.reduce((sum, s) => s.parts.reduce((n, id) => n + (parts[id].gas ?? 0), sum), GAS);

// Whether people are on board.
export const crewed = (parts, stages) => stages.some((s) => s.parts.some((id) => parts[id].crew));

export const totalMass = (stages) => stages.reduce((m, s) => m + s.dry + s.fuel, 0);

// Rocket equation per stage, lowest (active) stage first.
export function deltaV(stages) {
  return stages.map((s, i) => {
    const full = totalMass(stages.slice(i));
    return s.isp * G0 * Math.log(full / (full - s.fuel));
  });
}

// A full-throttle burn for a speed change, going on to the next stage when one runs dry.
export function burnTime(stages, dv) {
  const available = deltaV(stages);
  let left = dv, seconds = 0;
  for (let i = 0; i < stages.length && left > 1e-9; i++) {
    const { thrust, isp } = stages[i];
    const use = Math.min(left, available[i]);
    if (!(thrust > 0 && use > 0)) continue;
    const speed = isp * G0; // of the exhaust
    seconds += (totalMass(stages.slice(i)) * (1 - Math.exp(-use / speed)) * speed) / thrust;
    left -= use;
  }
  return { seconds, enough: left <= 1e-6, stageEnough: dv <= available[0] };
}
