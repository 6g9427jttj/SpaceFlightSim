// Ship designs are lists of part ids from top to bottom; decouplers split the stages.
import { createStages, totalMass, deltaV } from './vessel.js';

export const MAX_PARTS = 24;
export const STARTER = ['chute', 'pod', 'shield', 'tankSmall', 'tankSmall', 'legs', 'vacuum',
  'decoupler', 'tankLarge', 'tankLarge', 'tankLarge', 'booster'];

export function toStages(design) {
  const stages = [[]];
  for (const id of design) {
    if (id === 'decoupler') stages.push([]);
    stages.at(-1).push(id);
  }
  return stages.reverse();
}

export function checkDesign(catalog, design) {
  const problems = [];
  if (design.some((id) => !catalog.parts[id])) return ['Unbekanntes Teil'];
  if (design.length > MAX_PARTS) problems.push(`Höchstens ${MAX_PARTS} Teile`);
  if (design.filter((id) => id === 'pod').length !== 1) problems.push('Genau eine Kommandokapsel nötig');
  const stages = toStages(design);
  if (!stages.at(-1).includes('pod')) problems.push('Die Kapsel gehört in die oberste Stufe');
  stages.forEach((ids, i) => {
    const engines = ids.filter((id) => catalog.parts[id].thrust).length;
    if (engines !== 1) problems.push(`Stufe ${i + 1} braucht genau ein Triebwerk`);
    if (!ids.some((id) => catalog.parts[id].fuel)) problems.push(`Stufe ${i + 1} braucht einen Tank`);
  });
  return problems;
}

export const designCatalog = (catalog, design) => ({ ...catalog, starterRocket: toStages(design) });

// Delta-v and thrust-to-weight for each stage, first stage first.
export function designStats(catalog, design) {
  const stages = createStages(designCatalog(catalog, design));
  const dv = deltaV(stages);
  return stages.map((s, i) => ({ deltaV: dv[i] || 0, twr: s.thrust / (totalMass(stages.slice(i)) * 9.81) }));
}

const RANK = { booster: 0, vacuum: 0, tankSmall: 1, tankLarge: 1, legs: 2, shield: 3, pod: 4, chute: 5, port: 6, decoupler: 7 };

// The parts as they are drawn, from the bottom up.
export const visualStack = (stages) =>
  stages.flatMap((s) => [...s.parts].sort((a, b) => RANK[a] - RANK[b]));
