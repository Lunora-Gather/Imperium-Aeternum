// Imperium Aeternum — 文化与宗教系统 engine
// 阶段 5b：完整实现 docs/reference/02-system-rules.md §14

import type { Nation, GameState, Province } from '../types/game';
import { assimilationDelta, loyaltyDelta, computeRebellion } from './formulas';
import { clamp } from '../utils/math';
import { provincesOf } from './init';
import { annualLawModifiers } from './politics';

export interface CultureReligionPartial {
  provFinal: Record<string, Pick<Province, 'unrest' | 'assimilation' | 'loyalty' | 'rebellionRisk'>>;
}

function settleCulture(
  nation: Nation, state: GameState, provs: Province[], provFinal?: CultureReligionPartial['provFinal'],
): void {
  const { unrestReduction, rebellionReduction } = annualLawModifiers(nation);
  const culturePolicy: 'assimilate' | 'respect' = 'assimilate';
  const religionPolicy: 'tolerant' | 'state' | 'persecute' = 'tolerant';
  const capital = state.provinces[nation.capital];
  const cultureTechBonus = nation.tech.culture * 0.5 + (nation.policyMods?.assimilationMod ?? 0);

  for (const p of provs) {
    const unrest = clamp(p.unrest - unrestReduction, 0, 100);
    const cultureDiff = !!capital && p.culture !== capital.culture;
    const religionDiff = !!capital && p.religion !== capital.religion;
    const farFromCapital = !capital || (p.id !== capital.id && !capital.adjacent.includes(p.id)
      && !capital.adjacent.some(id => state.provinces[id]?.adjacent.includes(p.id)));
    const dAssim = assimilationDelta(
      p.buildings.filter((b) => b.defId === 'road').length,
      culturePolicy, nation.government.efficiency, cultureDiff, farFromCapital,
    ) + cultureTechBonus;
    const finalAssim = clamp(p.assimilation + dAssim, 0, 100);
    // loyalty 用 finalAssim（等价原函数 mutate 后值）
    const dLoy = loyaltyDelta(
      nation.government.stability, finalAssim, p.garrison > 0, unrest,
      nation.activeCharacterBonuses.includes('welfare'),
    );
    const finalLoy = clamp(p.loyalty + dLoy, 0, 100);
    const finalReb = clamp(computeRebellion({
      unrest, cultureDiff, religionDiff, religionPolicy,
      garrison: p.garrison, stability: nation.government.stability,
    }) - rebellionReduction, 0, 100);
    if (provFinal) provFinal[p.id] = { unrest, assimilation: finalAssim, loyalty: finalLoy, rebellionRisk: finalReb };
    else {
      p.unrest = unrest;
      p.assimilation = finalAssim;
      p.loyalty = finalLoy;
      p.rebellionRisk = finalReb;
    }
  }
}

export function settleCultureReligion(nation: Nation, state: GameState, provs = provincesOf(nation.id, state.provinces)): void {
  settleCulture(nation, state, provs);
}

export function settleCultureReligionPure(nation: Nation, state: GameState, provs = provincesOf(nation.id, state.provinces)): CultureReligionPartial {
  const provFinal: CultureReligionPartial['provFinal'] = {};
  settleCulture(nation, state, provs, provFinal);
  return { provFinal };
}

export { assimilationDelta, loyaltyDelta };
