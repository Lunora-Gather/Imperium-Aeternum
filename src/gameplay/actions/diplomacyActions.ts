import { tradeRelationFloor, treatyObjection } from '../../engine/foreignPolicy';
import { establishTrade, peacefulRelationPair } from '../../engine/diplomacy';
import type { GameState } from '../../types/game';
import { recordDiplomaticIncident } from '../diplomaticMemory';
import { clamp, failure, relationPair, runGameAction, spendAdmin, success, validForeignTarget } from './actionCore';

export type SpyKind = 'steal_tech' | 'foment_rebellion' | 'spy_military';

export function improveRelationAction(state: GameState, targetId: string) {
  return runGameAction(state, (working, player) => {
    const target = validForeignTarget(working, player, targetId);
    const pair = target ? peacefulRelationPair(working, player.id, target.id) : null;
    if (!target || !pair) return failure('当前无法改善关系');
    if (player.resources.influence < 20) return failure('影响力不足');
    const apFailure = spendAdmin(player, 1);
    if (apFailure) return apFailure;
    player.resources.influence -= 20;
    for (const relation of pair) {
      relation.relation = clamp(relation.relation + 5, -100, 100);
      relation.trust = clamp(relation.trust + 4, 0, 100);
    }
    recordDiplomaticIncident(working, target.id, player.id, 'envoy', 7, '派遣使节并兑现了改善关系的承诺');
    return success(`改善了与 ${target.name} 的关系`);
  });
}

export function tradeTreatyBlocker(state: GameState, targetId: string, nationId = state.playerNationId): string | null {
  const player = state.nations[nationId];
  if (!player || player.defeated) return '无法建立贸易';
  const pair = peacefulRelationPair(state, player.id, targetId);
  if (!pair || pair.some(r => r.treaty !== 'none')) return '无法建立贸易';
  const objection = treatyObjection(state, targetId, nationId);
  if (objection) return objection;
  const minimum = tradeRelationFloor(state, nationId, targetId);
  if (pair.some(r => r.relation < minimum)) return '需先改善关系';
  if (player.resources.influence < 30) return '影响力不足';
  return player.resources.adminPt < 1 ? '行动点不足（需 1）' : null;
}

export function formTradeAction(state: GameState, targetId: string) {
  return runGameAction(state, (working, player) => {
    const blocker = tradeTreatyBlocker(working, targetId);
    if (blocker) return failure(blocker);
    const target = working.nations[targetId];
    const pair = relationPair(working, player.id, targetId)!;
    player.resources.adminPt -= 1;
    player.resources.influence -= 30;
    establishTrade(pair);
    recordDiplomaticIncident(working, target.id, player.id, 'trade', 12, '建立了互利贸易关系');
    return success(`与 ${target.name} 建立贸易`);
  });
}

export function allianceBlocker(state: GameState, targetId: string, nationId = state.playerNationId): string | null {
  const player = state.nations[nationId];
  const pair = peacefulRelationPair(state, nationId, targetId);
  if (!player || player.defeated || !pair || pair.some(r => r.relation < 50 || r.treaty === 'alliance')) return '无法结盟';
  const objection = treatyObjection(state, targetId, nationId);
  if (objection) return objection;
  if (player.resources.influence < 50) return '影响力不足';
  return player.resources.adminPt < 2 ? '行动点不足（需 2）' : null;
}

export function formAllianceAction(state: GameState, targetId: string) {
  return runGameAction(state, (working, player) => {
    const blocker = allianceBlocker(working, targetId);
    if (blocker) return failure(blocker);
    const target = working.nations[targetId];
    const pair = relationPair(working, player.id, targetId)!;
    player.resources.adminPt -= 2;
    player.resources.influence -= 50;
    for (const relation of pair) relation.treaty = 'alliance';
    recordDiplomaticIncident(working, target.id, player.id, 'alliance', 20, '签订了正式同盟');
    return success(`与 ${target.name} 结盟`);
  });
}

export function espionageAction(state: GameState, targetId: string, kind: SpyKind) {
  return runGameAction(state, (working, player) => {
    const target = validForeignTarget(working, player, targetId);
    const pair = target ? relationPair(working, player.id, target.id) : null;
    if (!target || !pair || pair.some((relation) => relation.treaty === 'alliance')) return failure('间谍行动条件不足');
    if (!['steal_tech', 'foment_rebellion', 'spy_military'].includes(kind)) return failure('未知间谍行动');
    if (player.resources.influence < 40) return failure('影响力不足');
    const apFailure = spendAdmin(player, 2);
    if (apFailure) return apFailure;
    player.resources.influence -= 40;
    const messages: string[] = [];
    if (kind === 'steal_tech') player.resources.sciPt += 30;
    if (kind === 'foment_rebellion') {
      Object.values(working.provinces).filter((province) => province.ownerId === target.id).slice(0, 2).forEach((province) => {
        province.unrest = clamp(province.unrest + 8, 0, 100);
        province.rebellionRisk = clamp(province.rebellionRisk + 6, 0, 100);
      });
    }
    if (kind === 'spy_military') messages.push(`${target.name} 军力约 ${target.army.reduce((total, army) => total + army.size, 0)}`);
    for (const relation of pair) relation.trust = clamp(relation.trust - 5, 0, 100);
    recordDiplomaticIncident(working, target.id, player.id, 'espionage', -18, '针对本国实施了秘密行动');
    messages.push('间谍行动完成');
    return success(...messages);
  });
}

export function marriageBlocker(state: GameState, targetId: string): string | null {
  const player = state.nations[state.playerNationId];
  const pair = peacefulRelationPair(state, state.playerNationId, targetId);
  if (!player || player.defeated || !pair) return '联姻条件不足';
  if (pair.some(r => r.relation < 20)) return '联姻需要双方关系均达到 20';
  if (player.resources.influence < 30 || player.resources.gold < 80) return '联姻资源不足';
  return player.resources.adminPt < 2 ? '行动点不足（需 2）' : null;
}

export function dynasticMarriageAction(state: GameState, targetId: string) {
  return runGameAction(state, (working, player) => {
    const blocker = marriageBlocker(working, targetId);
    if (blocker) return failure(blocker);
    const target = working.nations[targetId];
    const pair = relationPair(working, player.id, targetId)!;
    player.resources.adminPt -= 2;
    player.resources.influence -= 30;
    player.resources.gold -= 80;
    for (const relation of pair) {
      relation.relation = clamp(relation.relation + 15, -100, 100);
      relation.trust = clamp(relation.trust + 10, 0, 100);
    }
    recordDiplomaticIncident(working, target.id, player.id, 'marriage', 18, '通过王室联姻建立了长期纽带');
    return success(`与 ${target.name} 联姻成功`);
  });
}

export function culturalExportAction(state: GameState, targetId: string) {
  return runGameAction(state, (working, player) => {
    const target = validForeignTarget(working, player, targetId);
    const pair = target ? peacefulRelationPair(working, player.id, target.id) : null;
    if (!target || !pair) return failure('当前无法进行文化输出');
    if (player.tech.culture < 5) return failure('文化输出需要文化科技 Lv5');
    if (player.resources.sciPt < 30) return failure('科研点不足');
    const apFailure = spendAdmin(player, 1);
    if (apFailure) return apFailure;
    player.resources.sciPt -= 30;
    player.resources.influence += 5;
    for (const relation of pair) relation.relation = clamp(relation.relation + 8, -100, 100);
    recordDiplomaticIncident(working, target.id, player.id, 'culture', 8, '推动了受到欢迎的文化交流');
    return success(`对 ${target.name} 的文化输出完成`);
  });
}
