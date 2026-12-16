// Imperium Aeternum — 政治系统 engine
// 阶段 5b：完整实现 docs/reference/02-system-rules.md §8

import type { Nation, GameState } from '../types/game';
import { stabilityDelta, legitimacyDelta, factionWeightedSat, reformSuccessRate, maxProvinces } from './formulas';
import { clamp } from '../utils/math';
import { provincesOf } from './init';
import { GOVERNMENTS } from '../data/governments';
import { POLICIES } from '../data/policies';
import { LAWS } from '../data/laws';
import { nationalCharacterMods } from '../data/national-characters';
import type { GovernmentId } from '../data/governments';
import type { PolicyId } from '../data/policies';


export interface PoliticsResult {
  stabilityDelta: number;
  legitimacyDelta: number;
}

export function settlePolitics(nation: Nation, state: GameState, provs = provincesOf(nation.id, state.provinces)): PoliticsResult {
  const result = settlePoliticsPure(nation, state, provs);
  Object.assign(nation.government, result.govFinal);
  for (const faction of nation.factions) faction.satisfaction = result.factionSatFinal[faction.id];
  return { stabilityDelta: result.stabilityDelta, legitimacyDelta: result.legitimacyDelta };
}

// 切换政体
export function changeGovernment(nation: Nation, newGov: GovernmentId, _state: GameState): boolean {
  if (nation.government.legitimacy < 40) return false;
  if (nation.resources.gold < 100) return false;
  const def = GOVERNMENTS[newGov];
  if (!def) return false;
  nation.resources.gold -= 100;
  nation.government.type = newGov;
  // B8: 政体切换反弹——合法性一次性 -15（过渡冲击）+ 派系满意度反应
  nation.government.legitimacy = clamp(nation.government.legitimacy - 15, 0, 100);
  nation.government.stability = clamp(nation.government.stability - 10, 0, 100);
  for (const f of nation.factions) {
    f.satisfaction = clamp(f.satisfaction + def.factionSatMod[f.id], 0, 100);
  }
  // B8: 标记反扑窗口——3 回合内可能触发反扑事件（events.ts 检测）
  // 注：civilWar 为独立内战状态，政体切换不改变它
  nation.govTransitionTurns = 3;
  return true;
}

// 推行政策
export function canEnactPolicy(nation: Nation, policyId: PolicyId): { ok: boolean; reason?: string } {
  const def = POLICIES.find((p) => p.id === policyId);
  if (!def) return { ok: false, reason: '政策不存在' };
  if (nation.activePolicies.some((p) => p.policyId === policyId)) {
    return { ok: false, reason: '已推行' };
  }
  if (def.allowedGovernments.length > 0 && !def.allowedGovernments.includes(nation.government.type)) {
    return { ok: false, reason: '政体不允许' };
  }
  if (def.prereqTech && !hasTech(nation, def.prereqTech)) {
    return { ok: false, reason: '缺少前置科技' };
  }
  if (nation.resources.gold < def.costGold) return { ok: false, reason: '金不足' };
  return { ok: true };
}

export function enactPolicy(nation: Nation, policyId: PolicyId, state: GameState): { ok: boolean; reason?: string } {
  const eligibility = canEnactPolicy(nation, policyId);
  if (!eligibility.ok) return eligibility;
  const def = POLICIES.find((p) => p.id === policyId)!;

  nation.resources.gold -= def.costGold;
  nation.activePolicies.push({ policyId, enactedTurn: state.turn });

  // 应用 effects 到国家修正
  if (def.effects.warExhaustion) nation.warExhaustion = clamp(nation.warExhaustion + def.effects.warExhaustion, 0, 100);
  if (def.effects.corruptionMod) nation.government.corruption = clamp(nation.government.corruption + def.effects.corruptionMod, 0, 100);
  if (def.effects.stabilityMod) nation.government.stability = clamp(nation.government.stability + def.effects.stabilityMod, 0, 100);
  if (def.effects.efficiencyMod) nation.government.efficiency = clamp(nation.government.efficiency + def.effects.efficiencyMod, 0, 100);
  if (def.effects.taxRateMod) nation.taxRate = clamp(nation.taxRate + (def.effects.taxRateMod ?? 0), 0, 0.5);

  // 从已推行政策重建持续修正，避免重复调用、AI 与旧存档走出不同结果。
  nation.policyMods = derivePolicyMods(nation, def.effects.assimilationMod);

  // 派系反应
  for (const [fid, delta] of Object.entries(def.factionReaction)) {
    const f = nation.factions.find((x) => x.id === fid);
    if (f) f.satisfaction = clamp(f.satisfaction + (delta as number), 0, 100);
  }
  return { ok: true };
}

function hasTech(nation: Nation, techId: string): boolean {
  const match = /^(agri|mil|admin|culture)_lv(\d+)$/.exec(techId);
  if (!match) return false;
  const branch = match[1] as 'agri' | 'mil' | 'admin' | 'culture';
  return nation.tech[branch] >= Number(match[2]);
}

export function derivePolicyMods(nation: Nation, addedAssimilation = 0): NonNullable<Nation['policyMods']> {
  const mods: NonNullable<Nation['policyMods']> = {};
  for (const active of nation.activePolicies) {
    const effects = POLICIES.find((policy) => policy.id === active.policyId)?.effects;
    if (!effects) continue;
    if (effects.taxEffMod) mods.taxEffMod = (mods.taxEffMod ?? 1) * effects.taxEffMod;
    if (effects.combatMod) mods.combatMod = (mods.combatMod ?? 1) * effects.combatMod;
    if (effects.mobilizationMod) mods.mobilizationMod = (mods.mobilizationMod ?? 1) * effects.mobilizationMod;
    if (effects.foodOutputMod) mods.foodOutputMod = (mods.foodOutputMod ?? 1) * effects.foodOutputMod;
    if (effects.popGrowthMod) mods.popGrowthMod = (mods.popGrowthMod ?? 1) * effects.popGrowthMod;
    if (effects.influenceMod) {
      // 早期数据用 “+3/-3” 百分点，扩展数据用 “1.15” 倍率；在引擎边界统一语义。
      const influenceMultiplier = Math.abs(effects.influenceMod) >= 2
        ? 1 + effects.influenceMod / 100
        : effects.influenceMod;
      mods.influenceMod = (mods.influenceMod ?? 1) * influenceMultiplier;
    }
    if (effects.assimilationMod) mods.assimilationMod = (mods.assimilationMod ?? 0) + effects.assimilationMod;
  }
  // Events add permanent assimilation to the same persisted total as policies.
  // Keep that contribution when loading or adding the newly enacted policy.
  const saved = nation.policyMods?.assimilationMod;
  if (saved !== undefined && Number.isFinite(saved)) {
    mods.assimilationMod = Math.max(mods.assimilationMod ?? 0, saved + addedAssimilation);
  }
  return mods;
}

// ── C2: 推行法律 ──
// 返回 {ok, reason}。成功则扣金、加 activeLaws、应用 effects、派系反应。
export function enactLaw(nation: Nation, lawId: string, state: GameState): { ok: boolean; reason?: string } {
  const def = LAWS.find((l) => l.id === lawId);
  if (!def) return { ok: false, reason: '法律不存在' };
  if (nation.activeLaws.some((l) => l.lawId === lawId)) return { ok: false, reason: '已推行' };
  // 政体限制
  if (def.allowedGovernments.length > 0 && !def.allowedGovernments.includes(nation.government.type)) {
    return { ok: false, reason: '政体不允许' };
  }
  // 前置行政科技
  if (nation.tech.admin < def.prereqAdminLevel) return { ok: false, reason: `需行政Lv${def.prereqAdminLevel}` };
  // 互斥
  if (def.conflictsWith) {
    for (const c of def.conflictsWith) {
      if (nation.activeLaws.some((l) => l.lawId === c)) {
        return { ok: false, reason: `与已推行的 ${LAWS.find((x) => x.id === c)?.name ?? c} 冲突` };
      }
    }
  }
  if (nation.resources.gold < def.costGold) return { ok: false, reason: '金不足' };

  nation.resources.gold -= def.costGold;
  nation.activeLaws.push({ lawId, enactedTurn: state.turn });

  // 应用 effects
  const e = def.effects;
  if (e.corruptionMod) nation.government.corruption = clamp(nation.government.corruption + e.corruptionMod, 0, 100);
  if (e.stabilityMod) nation.government.stability = clamp(nation.government.stability + e.stabilityMod, 0, 100);
  if (e.efficiencyMod) nation.government.efficiency = clamp(nation.government.efficiency + e.efficiencyMod, 0, 100);
  if (e.legitimacyMod) nation.government.legitimacy = clamp(nation.government.legitimacy + e.legitimacyMod, 0, 100);
  // taxEffMod 是乘数，暂存到 efficiency（简化：没有独立 taxEff 字段，用 efficiency 近似）
  if (e.taxEffMod && e.taxEffMod !== 1) nation.government.efficiency = clamp(nation.government.efficiency * e.taxEffMod, 0, 100);

  // 派系反应
  for (const f of nation.factions) {
    const delta = def.factionReaction[f.id];
    if (delta) f.satisfaction = clamp(f.satisfaction + delta, 0, 100);
  }
  return { ok: true };
}

// Aggregate once per nation. The province pass applies these to this year's inputs.
export function annualLawModifiers(nation: Nation) {
  let unrestReduction = 0;
  let rebellionReduction = 0;
  for (const { lawId } of nation.activeLaws) {
    const effects = LAWS.find(law => law.id === lawId)?.effects;
    unrestReduction += effects?.unrestReduction ?? 0;
    rebellionReduction += effects?.rebellionReduction ?? 0;
  }
  return { unrestReduction, rebellionReduction };
}

// 可管理省份数
export function maxManageableProvinces(nation: Nation): number {
  return maxProvinces(
    nation.tech.admin,
    nation.government.efficiency,
    nation.activeCharacterBonuses.includes('centralization'),
    nation.tier,
  );
}

// 超出可管省 → 惩罚
export function overExtensionPenalty(nation: Nation, provinceCount: number): { taxEffLoss: number; stabilityLoss: number } {
  const max = maxManageableProvinces(nation);
  const over = Math.max(0, provinceCount - max);
  return { taxEffLoss: over * 0.05, stabilityLoss: over * 2 };
}

export { reformSuccessRate };

// 玩家与 AI 共用同一套政治公式，返回本年政府和派系的最终值。
export interface PoliticsPartial extends PoliticsResult {
  // government 最终值（覆写，非增量——clamp 后值）
  govFinal: {
    stability: number;
    legitimacy: number;
    corruption: number;
    efficiency: number;
  };
  // 每派系 satisfaction 最终值（覆写）
  factionSatFinal: Record<string, number>;
}
export function settlePoliticsPure(nation: Nation, state: GameState, provs = provincesOf(nation.id, state.provinces)): PoliticsPartial {
  const fw = factionWeightedSat(nation.factions);
  const avgUnrest = provs.length ? provs.reduce((s, p) => s + p.unrest, 0) / provs.length : 0;
  const rebellionProvCount = provs.filter((p) => p.rebellionRisk >= 100).length;

  const dStab = stabilityDelta(
    nation.government.legitimacy, fw.weighted, fw.totalPower,
    avgUnrest, nation.warExhaustion, rebellionProvCount,
  );
  let finalDelta = dStab;
  if (nation.civilWar?.active) finalDelta -= 3;
  const stab = nation.government.stability;
  // 内战削弱低稳定度时的自然回升。
  const atWar = nation.civilWar?.active;
  if (stab < 40) finalDelta = Math.max(finalDelta, atWar ? 2 : 5);
  else if (stab < 60) finalDelta = Math.max(finalDelta, atWar ? 1 : 3);
  else if (stab < 75) finalDelta = Math.max(finalDelta, atWar ? 0 : 1.5);
  else finalDelta = Math.max(finalDelta, -2);
  // 用临时变量算 final，不 mutate
  let finalStab = clamp(nation.government.stability + finalDelta, 0, 100);

  const reformShockTurns = nation.activePolicies.some(p => state.turn - p.enactedTurn < 3) ? 1 : 0;
  const dLegit = legitimacyDelta(fw.avgSat, nation.government.corruption, nation.warExhaustion, reformShockTurns);
  let finalLegit = clamp(nation.government.legitimacy + dLegit, 0, 100);
  finalLegit = clamp(finalLegit + nation.tech.culture * 0.3, 0, 100);

  // 腐败：用 finalStab 判断（等价原函数 mutate 后的 stability）
  const hasAntiCorruption = nation.activePolicies.some((p) => p.policyId === 'anti_corruption');
  let corruptionDelta: number;
  if (hasAntiCorruption) corruptionDelta = -1;
  else if (finalStab >= 70) corruptionDelta = -0.2;
  else if (finalStab >= 50) corruptionDelta = 0.1;
  else corruptionDelta = 0.4;
  let finalCorruption = clamp(nation.government.corruption + corruptionDelta, 0, 100);

  let finalEfficiency = nation.government.efficiency;
  const cm = nationalCharacterMods(nation.activeCharacterBonuses);
  if (cm.stabilityMod) finalStab = clamp(finalStab + cm.stabilityMod, 0, 100);
  if (cm.legitimacyMod) finalLegit = clamp(finalLegit + cm.legitimacyMod, 0, 100);
  if (cm.efficiencyMod) finalEfficiency = clamp(finalEfficiency + cm.efficiencyMod, 0, 100);
  if (cm.corruptionMod) finalCorruption = clamp(finalCorruption + cm.corruptionMod, 0, 100);

  // 派系满意度：性格 + 政体 perTurn
  const factionSatFinal: Record<string, number> = {};
  const factionSatMap: Record<string, number | undefined> = { nobles: cm.noblesSat, merchants: cm.merchantsSat, military: cm.militarySat, commoners: cm.commonersSat, clergy: cm.clergySat };
  for (const f of nation.factions) {
    let sat = f.satisfaction;
    const d = factionSatMap[f.id];
    if (d) sat = clamp(sat + d * 0.1, 0, 100);
    factionSatFinal[f.id] = sat;
  }

  const govDef = GOVERNMENTS[nation.government.type as GovernmentId];
  if (govDef?.perTurn) {
    const pt = govDef.perTurn;
    if (pt.legitimacy) finalLegit = clamp(finalLegit + pt.legitimacy, 0, 100);
    if (pt.stability) finalStab = clamp(finalStab + pt.stability, 0, 100);
    if (pt.efficiency) finalEfficiency = clamp(finalEfficiency + pt.efficiency, 0, 100);
    if (pt.corruption) finalCorruption = clamp(finalCorruption + pt.corruption, 0, 100);
    if (pt.factionSat) {
      const fsMap: Record<string, number | undefined> = pt.factionSat as Record<string, number | undefined>;
      for (const f of nation.factions) {
        const d = fsMap[f.id];
        if (d) factionSatFinal[f.id] = clamp(factionSatFinal[f.id] + d, 0, 100);
      }
    }
  }

  return {
    stabilityDelta: dStab, legitimacyDelta: dLegit,
    govFinal: { stability: finalStab, legitimacy: finalLegit, corruption: finalCorruption, efficiency: finalEfficiency },
    factionSatFinal,
  };
}
