// Imperium Aeternum — AI 国家决策 engine
// 阶段 5b：完整实现 docs/reference/02-system-rules.md §17
// W1.4: AI 三档结算（DEC-014）— full / lite / static

import { establishTrade } from './diplomacy';
import type { DiplomaticRelation, GameState, Nation, Province } from '../types/game';
import { defaultAIWeights } from '../data/world-templates';
import { NATIONS, AI_NATIONS } from '../data/nations';
import { provincesOf, getRelationObj, relationPair } from './init';
import { declareWar, makePeace, recruit, relocateArmy, warDeclarationBlocker } from './military';
import { clamp } from '../utils/math';
import { mulberry32, stableHash } from '../utils/random';
import { allocateEntityId } from '../utils/id';
import { canAfford, constructionCost, spend } from './economy';
import { BUILDINGS } from '../data/buildings';
import { POLICIES } from '../data/policies';
import { canEnactPolicy, enactPolicy } from './politics';
import { groupByNation } from './domesticSettlement';
import { buildAiWarActionPlan } from './aiWarActionAdapter';
import { bilateralMemory, recordDiplomaticIncident } from './diplomaticHistory';
import { nationalProfile, partnerScore, tradeRelationFloor, treatyGap } from './foreignPolicy';
import { startResearch } from './technology';

export { defaultAIWeights };

export type AIActionId =
  | 'tax_up' | 'tax_down' | 'build_farm' | 'build_market'
  | 'recruit' | 'research' | 'appease' | 'suppress' | 'improve_relation'
  | 'declare_war' | 'make_peace' | 'establish_trade' | 'move_army'
  | 'enact_policy';

export interface AIAction {
  actionId: AIActionId;
  weight: number;
  target?: string;
  targetProvinceId?: string;
  reason?: 'desired' | 'revenge' | 'weak_neighbor' | 'frontier';
}

function armySize(nation: Nation | undefined): number {
  return nation ? nation.army.reduce((s, a) => s + a.size, 0) : 0;
}

function isAttackableProvince(nation: Nation, state: GameState, provinceId: string): Province | null {
  const target = state.provinces[provinceId];
  if (!target || target.ownerId === nation.id) return null;
  if (warDeclarationBlocker(state, nation.id, target.ownerId)) return null;
  const ownFront = provincesOf(nation.id, state.provinces).some((p) => p.adjacent.includes(target.id));
  return ownFront ? target : null;
}

function scoreBorderProvince(nation: Nation, state: GameState, province: Province): number {
  const defender = state.nations[province.ownerId];
  const rel = getRelationObj(nation.id, province.ownerId, state);
  const richness = province.population * 0.012 + province.agriBase * 7 + province.buildings.length * 10 + (province.isCapital ? 28 : 0);
  const hostility = Math.max(0, -(rel?.relation ?? 0)) * 0.45 + (rel?.threat ?? 0) * 0.35;
  const weakness = Math.max(0, armySize(nation) - armySize(defender)) / Math.max(80, armySize(defender) + 1) * 12;
  return richness + hostility + weakness;
}

// Assess legality and readiness once. Territorial preferences may raise the
// priority of that exact objective but cannot override an unfavorable verdict.
function expansionPlan(nation: Nation, state: GameState, weight: number, provs: Province[]) {
  const { action } = buildAiWarActionPlan(state, nation.id, provs);
  if (!action) return null;
  const territory = state.aiMemory?.[nation.id]?.territory;
  const target = action.targetProvinceId;
  const revenge = target === territory?.revengeProvinceId;
  const desired = target === territory?.desiredProvinceId;
  const ratio = revenge ? 1.2 : desired ? 1.35 : 1.5;
  if (armySize(nation) > Math.max(1, armySize(state.nations[action.target])) * ratio) {
    const priority = revenge || desired ? (revenge ? 11 : 10) + (territory?.pressure ?? 0) / 18
      : 6 + Math.min(8, scoreBorderProvince(nation, state, state.provinces[target]) / 18);
    action.weight = Math.max(action.weight, priority * weight);
    if (revenge || desired) action.reason = revenge ? 'revenge' : 'desired';
  }
  return action;
}

export function planAITurn(nation: Nation, state: GameState, rng: () => number, foodReserve = nation.resources.food,
  provs = provincesOf(nation.id, state.provinces), outgoing = state.relations): AIAction[] {
  void rng;
  const actions: AIAction[] = [];
  if (provs.length === 0) return [];

  const def = NATIONS.find((n) => n.id === nation.id);
  const w = def && !def.isPlayer ? def.aiWeights : defaultAIWeights(nation.tier);
  const lowGold = nation.resources.gold < 100;
  const population = provs.reduce((s, p) => s + p.population, 0);
  const lowFood = foodReserve < population * 0.3;
  const emergency = foodReserve < population * 0.2;
  const lowStab = nation.government.stability < 40;
  const hasRebellionRisk = provs.some((p) => p.rebellionRisk > 50);
  const atWar = nation.atWar;
  const lowTech = nation.tech.agri < 3 || nation.tech.mil < 3 || nation.tech.admin < 3 || nation.tech.culture < 3;

  if (lowGold && nation.taxRate < 0.5) actions.push({ actionId: 'tax_up', weight: 10 * w.taxUp });
  else if (!lowGold && emergency && nation.taxRate > 0.10) actions.push({ actionId: 'tax_down', weight: 1 });
  const farm = BUILDINGS.farm;
  const farmTarget = lowFood && canAfford(nation, farm.costGold, farm.costWood, farm.costIron) ? leastFarmProvince(provs) : undefined;
  if (farmTarget) actions.push({ actionId: 'build_farm', weight: emergency ? 99 : 12 * w.buildFarm, target: farmTarget });
  if (hasRebellionRisk) actions.push({ actionId: 'suppress', weight: 8 * w.suppress, target: provs.find((p) => p.rebellionRisk > 50)?.id });
  if (lowStab) actions.push({ actionId: 'appease', weight: 6 });
  if (lowTech && !nation.tech.researchProgress) actions.push({ actionId: 'research', weight: 8 * w.research });

  if (!atWar) {
    const expansion = expansionPlan(nation, state, w.declareWar, provs);
    if (expansion) actions.push(expansion);

    const partners = diplomaticCandidates(nation, state, outgoing).filter(row => row.id !== expansion?.target);
    const trade = nation.resources.influence >= 10 ? partners.find(row => row.trade) : undefined;
    const profile = nationalProfile(nation);
    if (trade) actions.push({ actionId: 'establish_trade', weight: (profile.focus === 'trade' ? 17 : 11) * w.alliance, target: trade.id });
    const envoy = partners.find(row => !row.trade);
    if (envoy && nation.resources.influence >= (trade ? 30 : 20)) {
      actions.push({ actionId: 'improve_relation', weight: 4 * w.alliance, target: envoy.id });
    }
  } else {
    if (nation.warExhaustion > 50) actions.push({ actionId: 'make_peace', weight: 8 });
    for (const w of state.wars) {
      if (w.attackerId !== nation.id) continue;
      const targetProv = state.provinces[w.targetProvinceId];
      if (!targetProv) continue;
      const hasFrontArmy = nation.army.some((a) =>
        a.size > 0 && (a.location === w.targetProvinceId ||
          (targetProv.adjacent.includes(a.location) && state.provinces[a.location]?.ownerId === nation.id))
      );
      if (!hasFrontArmy) { actions.push({ actionId: 'move_army', weight: 10, target: w.id }); break; }
    }
    actions.push({ actionId: 'recruit', weight: 8 * w.expandArmy, target: nation.capital });
  }

  if (nation.government.stability > 50 && nation.resources.gold > 200 && nation.activePolicies.length < 2) actions.push({ actionId: 'enact_policy', weight: 5 * (w.research ?? 1) });

  actions.sort((a, b) => b.weight - a.weight);
  return actions.slice(0, 3);
}

function leastFarmProvince(provs: Province[], fewest = BUILDINGS.farm.maxPerProvince): string | undefined {
  let best: string | undefined;
  for (const p of provs) {
    const count = p.buildings.filter((b) => b.defId === 'farm').length;
    if (count < fewest) { best = p.id; fewest = count; }
  }
  return best;
}

function buildAIImprovement(state: GameState, nation: Nation, province: Province | undefined, id: 'farm' | 'market'): void {
  const def = BUILDINGS[id];
  if (!province || province.ownerId !== nation.id || province.buildings.filter((b) => b.defId === id).length >= def.maxPerProvince) return;
  const { gold, wood, iron } = constructionCost(nation, def);
  if (!canAfford(nation, gold, wood, iron)) return;
  spend(nation, gold, wood, iron);
  province.buildings.push({ id: allocateEntityId(state, 'building'), defId: id, provinceId: province.id, level: 1 });
}

function moveCapitalArmyToFront(nation: Nation, state: GameState, targetProvinceId: string): void {
  const target = state.provinces[targetProvinceId];
  if (!target) return;
  const provs = provincesOf(nation.id, state.provinces);
  const frontProv = provs.find((p) => p.adjacent.includes(target.id));
  if (!frontProv) return;
  const capitalArmy = nation.army.find((a) => a.location === nation.capital && a.size > 0);
  if (!capitalArmy || frontProv.id === capitalArmy.location) return;
  relocateArmy(state, nation, capitalArmy, frontProv.id);
}

// An envoy improves both relations but only the receiving court's memory.
// Ignore partners whose objections a single mission cannot address.
function tradeProspect(state: GameState, nation: Nation, partner: Nation, rel: DiplomaticRelation, reverse: DiplomaticRelation) {
  if (rel.treaty !== 'none' || reverse.treaty !== 'none') return;
  const gap = tradeRelationFloor(state, nation.id, partner.id) - Math.min(rel.relation, reverse.relation);
  if (gap > 5) return;
  const own = bilateralMemory(state, nation.id, partner.id).score;
  if (treatyGap(nation, own)) return;
  const other = bilateralMemory(state, partner.id, nation.id).score;
  const grievance = treatyGap(partner, other);
  if (grievance <= 7) return { trade: gap <= 0 && !grievance, own, other };
}

function diplomaticCandidates(nation: Nation, state: GameState, outgoing: DiplomaticRelation[]) {
  const candidates = [];
  for (const rel of outgoing) {
    if (rel.from !== nation.id || rel.treaty !== 'none' || rel.to === nation.id) continue;
    const partner = state.nations[rel.to];
    if (!partner || partner.defeated) continue;
    const reverse = getRelationObj(partner.id, nation.id, state);
    const prospect = reverse && tradeProspect(state, nation, partner, rel, reverse);
    if (!reverse || !prospect) continue;
    const score = partnerScore(state, nation, partner, rel, prospect.own) * 2
      + partnerScore(state, partner, nation, reverse, prospect.other);
    candidates.push({ id: partner.id, score, trade: prospect.trade });
  }
  return candidates.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function signAITrade(state: GameState, nation: Nation, target: string, cost: number): void {
  const partner = state.nations[target];
  if (!partner || partner.defeated || target === nation.id || nation.resources.influence < cost) return;
  const pair = relationPair(state, nation.id, target);
  if (!pair || !tradeProspect(state, nation, partner, ...pair)?.trade) return;
  nation.resources.influence -= cost;
  establishTrade(pair);
}

export function executeAIAction(nation: Nation, action: AIAction, state: GameState): void {
  switch (action.actionId) {
    case 'tax_up': nation.taxRate = clamp(nation.taxRate + 0.02, 0, 0.5); break;
    case 'tax_down': nation.taxRate = clamp(nation.taxRate - 0.02, 0, 0.5); break;
    case 'build_farm':
    case 'build_market':
      if (action.target) buildAIImprovement(state, nation, state.provinces[action.target], action.actionId === 'build_farm' ? 'farm' : 'market');
      break;
    case 'recruit': {
      const province = action.target && state.provinces[action.target];
      if (province) recruit(state, nation, province, 50);
      break;
    }
    case 'research': {
      const branches = ['agri', 'mil', 'admin', 'culture'] as const;
      const preferred = nationalProfile(nation).research;
      const minBranch = branches.reduce((min, b) => nation.tech[b] < nation.tech[min] ? b : min, preferred);
      startResearch(nation, `${minBranch}_lv${nation.tech[minBranch] + 1}`);
      break;
    }
    case 'appease': {
      const low = [...nation.factions].sort((a, b) => a.satisfaction - b.satisfaction)[0];
      if (low && nation.resources.gold >= 30) { nation.resources.gold -= 30; low.satisfaction = clamp(low.satisfaction + 8, 0, 100); }
      break;
    }
    case 'suppress': {
      if (!action.target) break;
      const p = state.provinces[action.target];
      if (p?.ownerId === nation.id && nation.resources.gold >= 50) { nation.resources.gold -= 50; p.unrest = clamp(p.unrest - 15, 0, 100); }
      break;
    }
    case 'improve_relation': {
      if (!action.target) break;
      const pair = relationPair(state, nation.id, action.target);
      const partner = state.nations[action.target];
      if (partner && !partner.defeated && partner !== nation && nation.resources.influence >= 20 && pair?.every(r => r.treaty === 'none')) {
        nation.resources.influence -= 20;
        for (const r of pair) {
          r.relation = clamp(r.relation + 5, -100, 100);
          r.trust = clamp(r.trust + 4);
        }
        recordDiplomaticIncident(state, action.target, nation.id, 'envoy', 7, '派遣使节并兑现了改善关系的承诺');
      }
      break;
    }
    case 'declare_war': {
      const id = action.targetProvinceId ?? provincesOf(nation.id, state.provinces).flatMap((p) => p.adjacent)
        .find((id) => state.provinces[id]?.ownerId === action.target);
      const target = id && isAttackableProvince(nation, state, id);
      if (!target || (action.target && target.ownerId !== action.target)) break;
      if (declareWar(state, nation.id, target.ownerId, target.id)) moveCapitalArmyToFront(nation, state, target.id);
      break;
    }
    case 'make_peace': {
      const warsToEnd = state.wars.filter((w) => w.attackerId === nation.id || w.defenderId === nation.id);
      for (const w of warsToEnd) makePeace(state, w);
      break;
    }
    case 'move_army': {
      if (!action.target) break;
      const war = state.wars.find((w) => w.id === action.target && w.attackerId === nation.id);
      if (!war) break;
      moveCapitalArmyToFront(nation, state, war.targetProvinceId);
      break;
    }
    case 'establish_trade':
      if (action.target) signAITrade(state, nation, action.target, 10);
      break;
    case 'enact_policy': {
      const aiPolicyIds = new Set(['census', 'merchant_guild', 'military_reform', 'infrastructure_plan', 'education_reform', 'welfare']);
      const preferred = nationalProfile(nation).policy;
      aiPolicyIds.add(preferred);
      const avail = POLICIES.filter((policy) => aiPolicyIds.has(policy.id) && canEnactPolicy(nation, policy.id).ok);
      if (avail.length > 0) {
        const prng = mulberry32((state.seed ^ 0x5DEECE) ^ (state.turn * 31) ^ stableHash(nation.id));
        const pick = avail.find(policy => policy.id === preferred) ?? avail[Math.floor(prng() * avail.length)];
        enactPolicy(nation, pick.id, state);
      }
      break;
    }
  }
}

export function processAITurnFull(nation: Nation, state: GameState, rng: () => number, foodReserve = nation.resources.food, owned?: Province[], outgoing = state.relations): void {
  const actions = planAITurn(nation, state, rng, foodReserve, owned, outgoing);
  for (const a of actions) executeAIAction(nation, a, state);
}

export function processAITurnLite(nation: Nation, state: GameState, rng: () => number, owned?: Province[], outgoing = state.relations): void {
  if (nation.taxRate > 0.20) nation.taxRate = clamp(nation.taxRate - 0.01, 0, 0.5);
  if (nation.taxRate < 0.10) nation.taxRate = clamp(nation.taxRate + 0.01, 0, 0.5);
  if (state.turn % 5 === 0 && nation.resources.gold >= 50) {
    const provs = owned ?? provincesOf(nation.id, state.provinces);
    if (provs.length > 0) {
      const p = provs[Math.floor(rng() * provs.length)];
      const focus = nationalProfile(nation);
      const farmChance = focus.research === 'agri' ? 0.75 : focus.focus === 'trade' ? 0.25 : 0.5;
      const bType = rng() < farmChance ? 'farm' : 'market';
      buildAIImprovement(state, nation, p, bType);
    }
  }
  if (state.turn % 2 === 0 && nation.resources.influence >= 5) {
    const candidates = diplomaticCandidates(nation, state, outgoing);
    const partner = candidates.find(row => row.trade);
    if (partner) signAITrade(state, nation, partner.id, 5);
    else if (!nation.atWar && candidates.length && nation.resources.influence >= 20) {
      executeAIAction(nation, { actionId: 'improve_relation', target: candidates[0].id, weight: 1 }, state);
    }
  }
}

// DEC-024: subsistence farms are free for distant D-tier states, capped at three.
function ensureSubsistence(state: GameState, owned: Province[], foodReserve: number) {
  if (foodReserve >= owned.reduce((s, p) => s + p.population, 0) * 0.2) return;
  const id = leastFarmProvince(owned, 3);
  if (id) state.provinces[id].buildings.push({ id: allocateEntityId(state, 'building'), defId: 'farm', provinceId: id, level: 1 });
}

export function processAITurnStatic(nation: Nation, state: GameState, foodReserve = nation.resources.food,
  owned = provincesOf(nation.id, state.provinces)): void {
  if (nation.government.stability < 45) nation.government.stability += 0.5;
  if (nation.government.stability > 55) nation.government.stability -= 0.5;
  ensureSubsistence(state, owned, foodReserve);
}

function humanNeighbors(state: GameState, humans: ReadonlySet<string>): Set<string> {
  const neighbors = new Set<string>();
  if (!humans.size) return neighbors;
  for (const province of Object.values(state.provinces)) {
    if (!humans.has(province.ownerId)) continue;
    for (const id of province.adjacent) {
      const owner = state.provinces[id]?.ownerId;
      if (owner && !humans.has(owner)) neighbors.add(owner);
    }
  }
  return neighbors;
}

export function processAITurn(state: GameState, humanNationIds: ReadonlySet<string> = new Set([state.playerNationId]), openingNations = state.nations): GameState {
  const rng = mulberry32(state.seed ^ 0x5DEECE66D);
  const playerNeighbors = humanNeighbors(state, humanNationIds);
  const groupProvinces = () => groupByNation(Object.values(state.provinces), p => p.ownerId);
  const relations = groupByNation(state.relations, r => r.from);
  let byOwner = groupProvinces();
  for (const nation of Object.values(state.nations) as Nation[]) {
    if (humanNationIds.has(nation.id)) continue;
    if (nation.defeated) continue;
    // A harvest can refill the granary after the nation began the year short of food.
    const foodReserve = Math.min(nation.resources.food, openingNations[nation.id]?.resources.food ?? nation.resources.food);
    const tier = nation.tier;
    const owned = byOwner.get(nation.id) ?? [];
    const outgoing = relations.get(nation.id) ?? [];
    if (tier === 'S' || tier === 'A' || playerNeighbors.has(nation.id)) {
      const wars = state.wars.length;
      processAITurnFull(nation, state, rng, foodReserve, owned, outgoing);
      // Only a peace settlement can change borders during this phase.
      if (state.wars.length < wars) byOwner = groupProvinces();
    } else if (tier === 'B' || tier === 'C') processAITurnLite(nation, state, rng, owned, outgoing);
    else if (state.turn % 10 === 0) processAITurnStatic(nation, state, foodReserve, owned);
    else ensureSubsistence(state, owned, foodReserve);
  }
  return state;
}

export { AI_NATIONS };
