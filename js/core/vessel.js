export const G0 = 9.81;

export function createStages(catalog) {
  return catalog.starterRocket.map((ids) => {
    const s = { parts: [...ids], dry: 0, fuel: 0, capacity: 0, thrust: 0, isp: 0 };
    for (const id of ids) {
      const p = catalog.parts[id];
      s.dry += p.dry;
      s.capacity += p.fuel ?? 0;
      if (p.thrust) { s.thrust = p.thrust; s.isp = p.isp; }
    }
    s.fuel = s.capacity;
    return s;
  });
}

export const totalMass = (stages) => stages.reduce((m, s) => m + s.dry + s.fuel, 0);

// Rocket equation per stage, lowest (active) stage first.
export function deltaV(stages) {
  return stages.map((s, i) => {
    const full = totalMass(stages.slice(i));
    return s.isp * G0 * Math.log(full / (full - s.fuel));
  });
}
