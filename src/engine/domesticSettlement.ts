import type { GameState, Nation, Province } from '../types/game';
import { clamp } from '../utils/math';
import { settleCultureReligion } from './culture';
import { settleEconomy } from './economy';
import { overExtensionPenalty, settlePolitics } from './politics';
import { settlePopulation } from './population';
import { settleTechnology } from './technology';

export function groupByNation<T>(items: T[], nationId: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const id = nationId(item);
    const group = groups.get(id);
    if (group) group.push(item);
    else groups.set(id, [item]);
  }
  return groups;
}

// Only human rulers incur the campaign's additional management penalty.
function applyManagementPenalty(player: Nation, playerProvs: Province[]) {
  if (playerProvs.length > 0 && player.tier !== 'S') {
    const pen = overExtensionPenalty(player, playerProvs.length);
    const stabPen = player.tier === 'A' ? Math.min(pen.stabilityLoss, 2) : Math.min(pen.stabilityLoss, 5);
    const effPen = player.tier === 'A' ? Math.min(pen.taxEffLoss * 20, 5) : Math.min(pen.taxEffLoss * 20, 10);
    if (effPen > 0) player.government.efficiency = clamp(player.government.efficiency - effPen, 0, 100);
    if (stabPen > 0) player.government.stability = clamp(player.government.stability - stabPen, 0, 100);
  }
}

function settleNation(state: GameState, nation: Nation, provinces: Province[], relations: GameState['relations']) {
  const econ = settleEconomy(nation, state, provinces, relations);
  for (const p of provinces) if (p.priorAgriBase !== undefined) delete p.priorAgriBase;
  const pop = settlePopulation(nation, provinces, econ.grain.shortageExpected, true, nation.atWar, false);
  settlePolitics(nation, state, provinces);
  settleTechnology(nation, state);
  settleCultureReligion(nation, state, provinces);
  return { econ, pop };
}

/** Run the same domestic phases for each ruler and AI on the year's opening borders. */
export function settleDomesticAffairs(state: GameState, humanIds: ReadonlySet<string>) {
  const byOwner = groupByNation(Object.values(state.provinces), p => p.ownerId);
  const bySource = groupByNation(state.relations, r => r.from);
  const rulers = new Map([...humanIds].map(id => {
    const nation = state.nations[id];
    const openingProvinces = byOwner.get(id) ?? [];
    const results = settleNation(state, nation, openingProvinces, bySource.get(id) ?? []);
    applyManagementPenalty(nation, openingProvinces);
    return [id, { ...results, openingProvinces, eventIds: [] as string[] }] as const;
  }));
  for (const [id, provinces] of byOwner) {
    const nation = state.nations[id];
    if (!nation || nation.defeated || humanIds.has(id)) continue;
    settleNation(state, nation, provinces, bySource.get(id) ?? []);
  }
  return rulers;
}
