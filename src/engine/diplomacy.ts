// Imperium Aeternum — 外交系统 engine
// 阶段 5b：完整实现 docs/reference/02-system-rules.md §12
// W1.3: 外交稀疏化 + getDefaultRelation API（DEC-013）

import type { GameState, Nation, DiplomaticRelation } from '../types/game';
import { relationDrift, computeThreat } from './formulas';
import { clamp } from '../utils/math';
import { provincesOf, getRelationObj, relationPair } from './init';
import { addChronicle } from './chronicle';

// ── DEC-013: 默认关系即时计算（稀疏外交核心） ──
// 对于没有显式 DiplomaticRelation 的国家对，按文化/宗教/距离算默认值
export function getDefaultRelation(from: Nation, to: Nation, state: GameState): number {
  let base = 0;  // 中立起点
  // 同文化 +10
  const fromProvs = provincesOf(from.id, state.provinces);
  const toProvs = provincesOf(to.id, state.provinces);
  if (fromProvs.length > 0 && toProvs.length > 0) {
    if (fromProvs[0].culture === toProvs[0].culture) base += 10;
    if (fromProvs[0].religion === toProvs[0].religion) base += 8;
    // 不同宗教 -10
    else base -= 10;
  }
  // 同政体 +5
  if (from.government.type === to.government.type) base += 5;
  // 军国主义对弱国威胁感
  if (from.activeCharacterBonuses.includes('militarism')) base -= 5;
  return clamp(base, -50, 50);
}

// 获取两国外交关系（稀疏优先，无则用默认值）
export function getRelation(from: string, to: string, state: GameState): number {
  const explicit = getRelationObj(from, to, state);
  if (explicit) return explicit.relation;
  const fromN = state.nations[from];
  const toN = state.nations[to];
  if (!fromN || !toN) return 0;
  return getDefaultRelation(fromN, toN, state);
}

// 获取两国外交关系对象（稀疏优先，无则 null）
export function findRelationExplicit(from: string, to: string, state: GameState): DiplomaticRelation | null {
  return getRelationObj(from, to, state) ?? null;
}

// 每回合关系自然漂移
export function settleDiplomacy(state: GameState): void {
  const result = settleDiplomacyPure(state);
  for (const r of state.relations) Object.assign(r, result.relationsFinal[`${r.from}_${r.to}`]);
  for (const [id, final] of Object.entries(result.nationsGovFinal)) Object.assign(state.nations[id].government, final);
  for (const entry of result.newChronicle) addChronicle(state, entry);
}

export function peacefulRelationPair(state: GameState, from: string, to: string) {
  if (from === to || !state.nations[to] || state.nations[to].defeated) return null;
  const pair = relationPair(state, from, to);
  return pair?.every((r) => r.treaty !== 'war' && r.treaty !== 'truce') ? pair : null;
}

export function establishTrade(pair: DiplomaticRelation[]): void {
  for (const r of pair) {
    r.treaty = 'trade';
    r.tradeDep = Math.max(r.tradeDep, 20);
  }
}

export function breakTreaty(nation: Nation, target: string, state: GameState): void {
  const pair = peacefulRelationPair(state, nation.id, target);
  if (!pair || pair.every((r) => r.treaty === 'none')) return;
  for (const r of pair) { r.treaty = 'none'; r.trust = clamp(r.trust - 30, 0, 100); }
  pair[0].relation = clamp(pair[0].relation - 20, -100, 100);
}

export { relationDrift };

// ── C1: 纯函数版本 settleDiplomacyPure ──
// 不 mutate state，返回 relations 覆写值 + nations gov delta + chronicle entries
// 与原 settleDiplomacy 并存（零回归）
export interface DiplomacyPartial {
  // 每条 relation 的覆写值（threat/relation/truceTurns/treaty 最终值）
  relationsFinal: Record<string, { threat: number; relation: number; truceTurns: number; treaty: string }>;
  // 联军反制影响的 nation gov 覆写值（stability/legitimacy 最终值）
  nationsGovFinal: Record<string, { stability: number; legitimacy: number }>;
  // 新增 chronicle 条目（processTurn 合并时 push）
  newChronicle: Array<{ id: string; turn: number; kind: 'milestone_diplomacy'; title: string; desc: string; actorId: string }>;
}
export function settleDiplomacyPure(state: GameState): DiplomacyPartial {
  const counts = new Map<string, number>();
  const neighbors = new Map<string, Set<string>>();
  for (const p of Object.values(state.provinces)) {
    counts.set(p.ownerId, (counts.get(p.ownerId) ?? 0) + 1);
    let borders = neighbors.get(p.ownerId);
    if (!borders) { borders = new Set(); neighbors.set(p.ownerId, borders); }
    for (const id of p.adjacent) {
      const owner = state.provinces[id]?.ownerId;
      if (owner && owner !== p.ownerId) borders.add(owner);
    }
  }
  const armies = new Map(Object.values(state.nations).map((n) => [n.id, n.army.reduce((sum, a) => sum + a.size, 0)]));
  const warOpponents = new Map<string, Set<string>>();
  for (const w of state.wars) {
    let s1 = warOpponents.get(w.attackerId);
    if (!s1) { s1 = new Set(); warOpponents.set(w.attackerId, s1); }
    s1.add(w.defenderId);
    let s2 = warOpponents.get(w.defenderId);
    if (!s2) { s2 = new Set(); warOpponents.set(w.defenderId, s2); }
    s2.add(w.attackerId);
  }

  // 用 relation key `${from}_${to}` 索引
  const relationsFinal: Record<string, { threat: number; relation: number; truceTurns: number; treaty: string }> = {};
  // nationsGovFinal 延后联军反制填，先记原值
  const nationsGovFinal: Record<string, { stability: number; legitimacy: number }> = {};
  const newChronicle: DiplomacyPartial['newChronicle'] = [];

  // 先建 relation key → relation 对象索引（纯函数不 mutate，用 key 引用原对象算 final）
  const relKey = (r: { from: string; to: string }) => `${r.from}_${r.to}`;
  // 第一遍：算每条 relation final
  for (const r of state.relations) {
    let finalTruceTurns = r.truceTurns;
    let finalTreaty = r.treaty;
    if (r.treaty === 'truce') {
      finalTruceTurns = Math.max(0, r.truceTurns - 1);
      if (finalTruceTurns === 0) finalTreaty = 'none';
    }
    const borderClash = neighbors.get(r.from)?.has(r.to) ?? false;
    const fromOps = warOpponents.get(r.from);
    const toOps = warOpponents.get(r.to);
    const atWarWithEachOther = !!(fromOps?.has(r.to));
    const commonEnemy = atWarWithEachOther ? false : !!(fromOps && toOps && [...fromOps].some((o) => toOps.has(o)));
    const fromMil = armies.get(r.from), toMil = armies.get(r.to);
    const finalThreat = fromMil === undefined || toMil === undefined ? r.threat : computeThreat(fromMil, toMil, counts.get(r.to) ?? 0, r.relation);
    let finalRelation = r.relation;
    if (finalTreaty !== 'war') {
      const d = relationDrift(finalTreaty, borderClash, finalThreat, commonEnemy, r.relation, r.trust);
      finalRelation = clamp(r.relation + d, -100, 100);
    }
    relationsFinal[relKey(r)] = { threat: finalThreat, relation: finalRelation, truceTurns: finalTruceTurns, treaty: finalTreaty };
  }

  // 第二遍：联军反制（用 relationsFinal 的 threat 判断，等价原函数 mutate 后值）
  const threatThreshold = 70;
  const coalitionMin = 3;
  for (const nation of Object.values(state.nations)) {
    if (nation.defeated) continue;
    const neighborIds = neighbors.get(nation.id);
    if (!neighborIds) continue;
    let resisters = 0;
    const resisterIds: string[] = [];
    for (const nid of neighborIds) {
      if (nid === 'rebel' || state.nations[nid]?.rebelOf) continue;
      const rf = relationsFinal[`${nid}_${nation.id}`];
      if (rf && rf.threat >= threatThreshold) { resisters++; resisterIds.push(nid); }
    }
    if (resisters >= coalitionMin) {
      nationsGovFinal[nation.id] = {
        stability: clamp(nation.government.stability - 5, 0, 100),
        legitimacy: clamp(nation.government.legitimacy - 3, 0, 100),
      };
      for (const nid of resisterIds) {
        const rf = relationsFinal[`${nid}_${nation.id}`];
        if (rf) {
          rf.relation = clamp(rf.relation - 10, -100, 100);
          rf.threat = clamp(rf.threat + 5, 0, 100);
        }
      }
      newChronicle.push({
        id: `coalition_${nation.id}_${state.turn}`,
        turn: state.turn, kind: 'milestone_diplomacy',
        title: `${nation.name} 遭联军反制`,
        desc: `${resisters} 个邻国因威胁过大联合抵制，稳定 -5、合法性 -3。`,
        actorId: nation.id,
      });
    }
  }

  return { relationsFinal, nationsGovFinal, newChronicle };
}
