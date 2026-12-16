import { establishTrade } from '../engine/diplomacy';
import { bilateralMemory } from '../engine/diplomaticHistory';
import { nationalProfile, partnerScore, treatyGap, treatyObjection } from '../engine/foreignPolicy';
// 单机 AI 长期战略、外交记忆和领土目标。

import { clamp } from '../utils/math';
import type { AIFocusKind, AIMemoryEntry, AIStrategyEntry, AITerritoryMemory, DiplomaticRelation, GameState, Nation, Province } from '../types/game';
export type { StrategyFocusId } from '../types/game';

export interface AIStrategyInfo {
  kind: AIFocusKind; label: string; targetId?: string; targetName?: string; intensity: number; sinceTurn: number;
  rivalId?: string; rivalName?: string; rivalScore?: number; partnerId?: string; partnerName?: string; partnerScore?: number; watchId?: string; watchName?: string; watchScore?: number;
  coreProvinceId?: string; coreProvinceName?: string; desiredProvinceId?: string; desiredProvinceName?: string; revengeProvinceId?: string; revengeProvinceName?: string; territorialPressure?: number;
}

const AI_LABEL: Record<AIFocusKind, string> = { expansion: '扩张', trade: '贸易', recovery: '修复', defense: '防御', research: '研发' };
interface StrategyIndex {
  provincesByOwner: Map<string, Province[]>;
  neighborsByNation: Map<string, string[]>;
  relations: Map<string, DiplomaticRelation>;
  playerRelevant: Set<string>;
}

function playerId(state: GameState): string { if (state.playerNationId && state.nations[state.playerNationId]) return state.playerNationId; return Object.values(state.nations).find((n) => n.isPlayer && !n.defeated)?.id ?? Object.keys(state.nations)[0]; }
function provincesOf(state: GameState, nationId: string, index?: StrategyIndex): Province[] { return index?.provincesByOwner.get(nationId) ?? Object.values(state.provinces).filter((p) => p.ownerId === nationId); }
function relationOf(state: GameState, from: string, to: string, index?: StrategyIndex): DiplomaticRelation | undefined { return index?.relations.get(`${from}|${to}`) ?? state.relations.find((r) => r.from === from && r.to === to); }
function bothRelations(state: GameState, a: string, b: string, index?: StrategyIndex): DiplomaticRelation[] { return [relationOf(state, a, b, index), relationOf(state, b, a, index)].filter((relation): relation is DiplomaticRelation => !!relation); }
function neighborsOf(state: GameState, nationId: string, index?: StrategyIndex): string[] { if (index) return index.neighborsByNation.get(nationId) ?? []; const ids = new Set<string>(); for (const p of provincesOf(state, nationId)) for (const adjId of p.adjacent) { const adj = state.provinces[adjId]; if (adj && adj.ownerId !== nationId && state.nations[adj.ownerId] && !state.nations[adj.ownerId].defeated) ids.add(adj.ownerId); } return [...ids]; }
function armySize(n: Nation): number { return n.army.reduce((s, a) => s + a.size, 0); }
function isPlayerRelevant(state: GameState, nationId: string, index?: StrategyIndex): boolean { if (index) return index.playerRelevant.has(nationId); const pid = playerId(state); return nationId === pid || neighborsOf(state, pid).includes(nationId) || state.wars.some((w) => [w.attackerId, w.defenderId].includes(pid) && [w.attackerId, w.defenderId].includes(nationId)); }
function provName(state: GameState, id?: string): string | undefined { return id ? state.provinces[id]?.name : undefined; }

function buildStrategyIndex(state: GameState): StrategyIndex {
  const provincesByOwner = new Map<string, Province[]>();
  const neighborSets = new Map<string, Set<string>>();
  for (const province of Object.values(state.provinces)) {
    const owned = provincesByOwner.get(province.ownerId);
    if (owned) owned.push(province); else provincesByOwner.set(province.ownerId, [province]);
    if (!state.nations[province.ownerId]) continue;
    const neighbors = neighborSets.get(province.ownerId) ?? new Set<string>();
    for (const adjacentId of province.adjacent) {
      const otherOwner = state.provinces[adjacentId]?.ownerId;
      if (otherOwner && otherOwner !== province.ownerId && state.nations[otherOwner] && !state.nations[otherOwner].defeated) neighbors.add(otherOwner);
    }
    neighborSets.set(province.ownerId, neighbors);
  }
  const neighborsByNation = new Map(Array.from(neighborSets, ([id, neighbors]) => [id, [...neighbors]]));
  const relations = new Map(state.relations.map((relation) => [`${relation.from}|${relation.to}`, relation]));
  const pid = playerId(state);
  const playerRelevant = new Set([pid, ...(neighborsByNation.get(pid) ?? [])]);
  for (const war of state.wars) {
    if (war.attackerId === pid) playerRelevant.add(war.defenderId);
    if (war.defenderId === pid) playerRelevant.add(war.attackerId);
  }
  return { provincesByOwner, neighborsByNation, relations, playerRelevant };
}

function borderProvinces(state: GameState, nationId: string, index?: StrategyIndex): Province[] {
  return provincesOf(state, nationId, index).filter((p) => p.adjacent.some((id) => state.provinces[id] && state.provinces[id].ownerId !== nationId));
}
function bestDesiredProvince(state: GameState, nation: Nation, index: StrategyIndex): { id?: string; score: number } {
  let best: { id?: string; score: number } = { score: 0 };
  for (const p of borderProvinces(state, nation.id, index)) for (const adjId of p.adjacent) {
    const adj = state.provinces[adjId]; if (!adj || adj.ownerId === nation.id) continue;
    const rel = relationOf(state, nation.id, adj.ownerId, index); const enemy = state.nations[adj.ownerId];
    // 中立/蛮族省份没有 Nation 实体，不能按敌国军力评估。
    if (!enemy || enemy.defeated) continue;
    const richness = adj.population * 0.012 + adj.agriBase * 7 + adj.buildings.length * 10 + (adj.isCapital ? 28 : 0);
    const hostility = Math.max(0, -(rel?.relation ?? 0)) * 0.45 + (rel?.threat ?? 0) * 0.35;
    const weakness = Math.max(0, armySize(nation) - armySize(enemy)) / Math.max(80, armySize(enemy) + 1) * 12;
    const score = richness + hostility + weakness;
    if (score > best.score) best = { id: adj.id, score };
  }
  return best;
}
function bestCoreProvince(state: GameState, nation: Nation, index: StrategyIndex): string | undefined {
  const owned = [...provincesOf(state, nation.id, index)];
  return owned.sort((a, b) => (b.isCapital ? 10000 : 0) + b.population + b.agriBase * 50 + b.garrison * 0.5 - ((a.isCapital ? 10000 : 0) + a.population + a.agriBase * 50 + a.garrison * 0.5))[0]?.id;
}
function scoreTargets(state: GameState, nation: Nation, index: StrategyIndex) {
  const neighbors = neighborsOf(state, nation.id, index);
  const myArmy = armySize(nation);
  return [...neighbors].sort().map((id) => {
    const target = state.nations[id]; const rel = relationOf(state, nation.id, id, index);
    const war = state.wars.some((w) => [w.attackerId, w.defenderId].includes(nation.id) && [w.attackerId, w.defenderId].includes(id));
    const otherArmy = target ? armySize(target) : 0;
    const relation = rel?.relation ?? 0; const threat = rel?.threat ?? 0; const trust = rel?.trust ?? 50;
    const weakness = Math.max(0, myArmy - otherArmy) / Math.max(80, otherArmy + 1);
    const remembered = bilateralMemory(state, nation.id, id).score;
    return {
      id, relation, threat, trust, treaty: rel?.treaty ?? 'none',
      rival: (war ? 80 : 0) + threat * 0.8 + Math.max(0, -relation) * 0.7 + weakness * 12 + Math.max(0, -remembered),
      partner: rel && target && !war && rel.treaty !== 'truce' && !treatyGap(nation, remembered)
        ? partnerScore(state, nation, target, rel, remembered) : -Infinity,
      watch: threat * 0.7 + Math.abs(relation) * 0.25 + Math.max(0, otherArmy - myArmy) / Math.max(80, myArmy + 1) * 20,
    };
  }).filter((x) => !!state.nations[x.id] && !state.nations[x.id].defeated);
}

type Targets = ReturnType<typeof scoreTargets>;

function updateAIMemory(state: GameState, nation: Nation, index: StrategyIndex, scored: Targets): AIMemoryEntry {
  state.aiMemory = state.aiMemory ?? {};
  const old = state.aiMemory[nation.id] ?? { rivalScore: 0, partnerScore: 0, watchScore: 0, lastUpdated: state.turn };
  const rival = [...scored].sort((a, b) => b.rival - a.rival)[0]; const partner = [...scored].sort((a, b) => b.partner - a.partner)[0]; const watch = [...scored].sort((a, b) => b.watch - a.watch)[0];
  const desired = bestDesiredProvince(state, nation, index);
  const oldTerr = old.territory;
  const foreign = (id?: string) => id && state.provinces[id] && state.provinces[id].ownerId !== nation.id ? id : undefined;
  const terr: AITerritoryMemory = {
    coreProvinceId: bestCoreProvince(state, nation, index),
    desiredProvinceId: desired.score >= 32 ? desired.id : foreign(oldTerr?.desiredProvinceId),
    revengeProvinceId: foreign(oldTerr?.revengeProvinceId),
    pressure: clamp(Math.max((oldTerr?.pressure ?? 0) * 0.8, desired.score)),
    lastUpdated: state.turn,
  };
  const rivalScore = clamp(Math.max((old.rivalScore ?? 0) * 0.72, rival?.rival ?? 0));
  const partnerScoreNow = clamp(Math.max((old.partnerScore ?? 0) * 0.76, partner?.partner ?? 0));
  const watchScore = clamp(Math.max((old.watchScore ?? 0) * 0.78, watch?.watch ?? 0));
  const next: AIMemoryEntry = {
    rivalId: rival && rival.rival >= 35 ? rival.id
      : rivalScore >= 20 && scored.some(row => row.id === old.rivalId) ? old.rivalId : undefined,
    rivalScore,
    partnerId: partner && partner.partner >= 45 ? partner.id
      : partnerScoreNow >= 25 && scored.some(row => row.id === old.partnerId && Number.isFinite(row.partner)) ? old.partnerId : undefined,
    partnerScore: partnerScoreNow,
    watchId: watch && watch.watch >= 30 ? watch.id
      : watchScore >= 15 && scored.some(row => row.id === old.watchId) ? old.watchId : undefined,
    watchScore,
    territory: terr,
    incidents: old.incidents,
    lastUpdated: state.turn,
  };
  state.aiMemory[nation.id] = next; return next;
}

function chooseAITarget(scored: Targets, focus: AIFocusKind, memory: AIMemoryEntry) {
  if (focus === 'recovery') return undefined;
  if (focus === 'trade' || focus === 'research') {
    return scored.filter(row => Number.isFinite(row.partner)).sort((a, b) => b.partner - a.partner)[0]?.id;
  }
  const rivals = scored.filter(row => row.treaty !== 'alliance' && row.treaty !== 'trade' && row.treaty !== 'truce');
  if (rivals.some(row => row.id === memory.rivalId)) return memory.rivalId;
  if (focus === 'defense') return rivals.filter(row => row.watch >= 30).sort((a, b) => b.watch - a.watch)[0]?.id;
  return rivals.sort((a, b) => b.rival - a.rival)[0]?.id;
}

function decideAIFocus(state: GameState, nation: Nation, index: StrategyIndex, memory: AIMemoryEntry): AIFocusKind {
  const owned = provincesOf(state, nation.id, index);
  const unrest = owned.reduce((sum, p) => sum + p.unrest + p.rebellionRisk * 0.6, 0) / Math.max(1, owned.length);
  if (nation.resources.gold < 60 || nation.resources.food < 80 || nation.government.stability < 35 || unrest > 55) return 'recovery';
  if (nation.atWar || nation.warExhaustion > 45 || memory.watchScore > 70) return 'defense';
  const profile = nationalProfile(nation);
  if (nation.character !== 'balanced') {
    if (memory.partnerScore > 75 && profile.focus === 'defense') return 'trade';
    return profile.focus;
  }
  if (nation.government.type === 'merchant_republic' || memory.partnerScore > 75) return 'trade';
  if (nation.tech.admin + nation.tech.agri + nation.tech.mil + nation.tech.culture < 8) return 'research';
  if (armySize(nation) > Math.max(120, owned.length * 70) || memory.rivalScore > 65 || (memory.territory?.pressure ?? 0) > 65) return 'expansion';
  return nation.tier === 'S' || nation.tier === 'A' ? 'expansion' : 'trade';
}
function reinforceBorder(state: GameState, nation: Nation, index: StrategyIndex): void { const border = borderProvinces(state, nation.id, index)[0]; if (border) border.garrison = clamp(Math.round(border.garrison + 8), 0, 600); }
function applyAIFocusEffect(state: GameState, nation: Nation, entry: AIStrategyEntry, index: StrategyIndex): void { const target = entry.targetId; const intensity = clamp(entry.intensity, 1, 6); if (entry.kind === 'recovery') { nation.government.stability = clamp(nation.government.stability + 1); nation.government.corruption = clamp(nation.government.corruption - 0.5); const troubled = [...provincesOf(state, nation.id, index)].sort((a, b) => (b.unrest + b.rebellionRisk) - (a.unrest + a.rebellionRisk))[0]; if (troubled) { troubled.unrest = clamp(troubled.unrest - 3); troubled.rebellionRisk = clamp(troubled.rebellionRisk - 2); } if (nation.tier === 'C' || nation.tier === 'D') nation.resources.gold += 4; return; } if (entry.kind === 'defense') { nation.warExhaustion = clamp(nation.warExhaustion - 1); reinforceBorder(state, nation, index); if (target) for (const r of bothRelations(state, nation.id, target, index)) r.threat = clamp(r.threat + intensity); return; } if (entry.kind === 'trade') { nation.resources.influence = clamp(nation.resources.influence + 2, 0, 9999); if (target) {
    const pair = bothRelations(state, nation.id, target, index);
    for (const r of pair) {
      if (r.treaty === 'war' || r.treaty === 'truce') continue;
      r.relation = clamp(r.relation + 2, -100, 100);
      r.trust = clamp(r.trust + 1);
    }
    if (pair.length === 2 && pair.every((r) => r.treaty === 'none' && r.relation >= 55 && r.trust >= 45 && !treatyObjection(state, r.from, r.to))) {
      establishTrade(pair);
    }
  } return; } if (entry.kind === 'research') { nation.resources.sciPt = clamp(nation.resources.sciPt + 4 + Math.floor(nation.tech.admin / 2), 0, 99999); nation.resources.influence = clamp(nation.resources.influence + 1, 0, 9999); if (target) for (const r of bothRelations(state, nation.id, target, index)) if (r.treaty !== 'war') r.trust = clamp(r.trust + 1); return; } nation.resources.supply = clamp(nation.resources.supply + 3, 0, 99999); reinforceBorder(state, nation, index); if (target) for (const r of bothRelations(state, nation.id, target, index)) if (r.treaty !== 'alliance' && r.treaty !== 'trade') { r.threat = clamp(r.threat + 2 + intensity); r.relation = clamp(r.relation - 1 - Math.floor(intensity / 3), -100, 100); } }
function appendWorldEvent(state: GameState, text: string): void { if (!state.lastReport) return; const old = state.lastReport.worldEvents ?? []; if (old.includes(text)) return; state.lastReport = { ...state.lastReport, worldEvents: [...old, text].slice(-10) }; if (Array.isArray(state.history) && state.history.length > 0) { const last = state.history[state.history.length - 1]; if (last.turn === state.lastReport.turn) state.history[state.history.length - 1] = state.lastReport; } }

export function applyAIStrategy(state: GameState): GameState {
  const next = state; next.aiStrategyMeta = next.aiStrategyMeta ?? {}; next.aiMemory = next.aiMemory ?? {}; const messages: string[] = []; const index = buildStrategyIndex(next);
  for (const nation of Object.values(next.nations)) {
    if (nation.defeated || nation.id === playerId(next)) continue;
    const before = next.aiMemory[nation.id];
    const scored = scoreTargets(next, nation, index);
    const memory = updateAIMemory(next, nation, index, scored);
    const focus = decideAIFocus(next, nation, index, memory);
    const current = next.aiStrategyMeta[nation.id];
    const target = chooseAITarget(scored, focus, memory);
    const changed = !current || current.kind !== focus || current.targetId !== target; const intensity = changed ? 1 : clamp((current?.intensity ?? 1) + 1, 1, 6); const entry: AIStrategyEntry = { kind: focus, targetId: target, sinceTurn: changed ? next.turn : (current?.sinceTurn ?? next.turn), intensity };
    next.aiStrategyMeta[nation.id] = entry; applyAIFocusEffect(next, nation, entry, index);
    const relevant = isPlayerRelevant(next, nation.id, index);
    if (changed && relevant) { const targetName = target ? `：${next.nations[target]?.name ?? target}` : ''; messages.push(`◇ ${nation.name} 转向${AI_LABEL[focus]}战略${targetName}`); }
    if (relevant && before?.rivalId !== memory.rivalId && memory.rivalId) messages.push(`◇ ${nation.name} 将 ${next.nations[memory.rivalId]?.name ?? memory.rivalId} 视为宿敌`);
    if (relevant && before?.partnerId !== memory.partnerId && memory.partnerId) messages.push(`◇ ${nation.name} 倾向亲近 ${next.nations[memory.partnerId]?.name ?? memory.partnerId}`);
    if (relevant && before?.territory?.desiredProvinceId !== memory.territory?.desiredProvinceId && memory.territory?.desiredProvinceId) messages.push(`◇ ${nation.name} 觊觎 ${provName(next, memory.territory.desiredProvinceId) ?? memory.territory.desiredProvinceId}`);
  }
  for (const msg of messages.slice(0, 6)) appendWorldEvent(next, msg); next._relMap = undefined; return next;
}

export function getAIStrategyInfo(state: GameState, nationId: string): AIStrategyInfo | null { const entry = state.aiStrategyMeta?.[nationId]; const mem = state.aiMemory?.[nationId]; if (!entry && !mem) return null; const terr = mem?.territory; return { kind: entry?.kind ?? 'trade', label: entry ? AI_LABEL[entry.kind] : '观察', targetId: entry?.targetId, targetName: entry?.targetId ? state.nations[entry.targetId]?.name : undefined, intensity: entry?.intensity ?? 0, sinceTurn: entry?.sinceTurn ?? mem?.lastUpdated ?? state.turn, rivalId: mem?.rivalId, rivalName: mem?.rivalId ? state.nations[mem.rivalId]?.name : undefined, rivalScore: mem?.rivalScore, partnerId: mem?.partnerId, partnerName: mem?.partnerId ? state.nations[mem.partnerId]?.name : undefined, partnerScore: mem?.partnerScore, watchId: mem?.watchId, watchName: mem?.watchId ? state.nations[mem.watchId]?.name : undefined, watchScore: mem?.watchScore, coreProvinceId: terr?.coreProvinceId, coreProvinceName: provName(state, terr?.coreProvinceId), desiredProvinceId: terr?.desiredProvinceId, desiredProvinceName: provName(state, terr?.desiredProvinceId), revengeProvinceId: terr?.revengeProvinceId, revengeProvinceName: provName(state, terr?.revengeProvinceId), territorialPressure: terr?.pressure } }
