import { describe, expect, it } from 'vitest';
import { formAllianceAction, formTradeAction, improveRelationAction } from '../../gameplay/actions/diplomacyActions';
import { applyAIStrategy } from '../../gameplay/strategyFocus';
import { compactGameStateForSave, normalizeGameState } from '../../store/persistence';
import { executeAIAction, planAITurn, processAITurnLite } from '../ai';
import { decideAiWar } from '../aiWarDecision';
import { bilateralMemory, recordDiplomaticIncident } from '../diplomaticHistory';
import { aiChooseOption, EVENT_BY_ID } from '../events';
import { PROFILES } from '../foreignPolicy';
import { createInitialState, createWorldState } from '../init';
import { declareWar, makePeace } from '../military';
import { calculateDiplomaticSummitResolution, previewDiplomaticSummit, settleDiplomaticAccords } from '../summits';

function neutralState() {
  const state = createInitialState();
  state.turn = 6;
  for (const n of Object.values(state.nations)) {
    Object.assign(n.resources, { influence: 150, adminPt: 10, gold: 1000, food: 1000 });
    Object.assign(n.government, { stability: 70, legitimacy: 70 });
    Object.assign(n.tech, { mil: 1, agri: 1, culture: 1, admin: 1, researchProgress: null });
  }
  for (const r of state.relations) Object.assign(r, { relation: 35, trust: 55, threat: 0, treaty: 'none' });
  return state;
}

describe('国家性格与双边信誉', () => {
  it('新世界使用完整性格池，重开和存读档后仍保留各国性格', () => {
    const world = createWorldState(9103, 'n_ea_qin');
    const roster = (s: typeof world) => Object.values(s.nations).map(n => [n.id, n.character]);
    expect(new Set(roster(world).map(row => row[1]))).toEqual(new Set(Object.keys(PROFILES)));
    expect(roster(createWorldState(9103, 'n_ea_qin'))).toEqual(roster(world));
    world.nations.n_ea_qin.character = 'isolationist';
    expect(roster(normalizeGameState(JSON.parse(JSON.stringify(compactGameStateForSave(world)))))).toEqual(roster(world));
  });

  it('相同国力与关系下，各国对会谈的诉求、姿态和意愿不同，试拟不消耗资源', () => {
    const s = neutralState();
    const costs = { ...s.nations.n01.resources };
    const offer = (target: string) => previewDiplomaticSummit(s, 'n01', target, 'trade', 'pragmatic');
    expect(['n02', 'n03', 'n04', 'n05'].map(id => {
      const position = offer(id).position!;
      return [position.agenda, position.stance];
    })).toEqual([['trade', 'pragmatic'], ['technology', 'pragmatic'], ['security', 'conciliatory'], ['security', 'firm']]);
    for (const target of ['n02', 'n03']) {
      const trade = offer(target);
      const research = previewDiplomaticSummit(s, 'n01', target, 'technology', 'pragmatic');
      expect(trade.eligible && research.eligible).toBe(true);
      expect(trade.willingness > research.willingness).toBe(target === 'n02');
      const resolve = () => calculateDiplomaticSummitResolution(s, 'n01', target, 'trade', 'pragmatic');
      expect(Math.abs(resolve().record.score - trade.willingness)).toBeLessThanOrEqual(8);
      expect(resolve()).toEqual(resolve());
    }
    expect(s.nations.n01.resources).toEqual(costs);
    expect(s.diplomaticSummits).toHaveLength(0);
  });

  it('已签不侵犯约的朝廷会转谈通商，协议到期后重新重视安全', () => {
    const s = neutralState();
    const offer = () => previewDiplomaticSummit(s, 'n01', 'n04', 'security', 'pragmatic');
    s.diplomaticAccords.push({ id: 'border', partyA: 'n04', partyB: 'n01', agenda: 'security', strength: 1, startedTurn: 1, expiresTurn: s.turn });
    expect(offer().position?.agenda).toBe('trade');
    expect(offer().eligible).toBe(false);
    s.turn++;
    expect(offer().position?.agenda).toBe('security');
    expect(offer().eligible).toBe(true);
  });

  it('同一边境局势下，扩张型国家更愿冒险，守约的邻国更少遭到攻击', () => {
    const s = neutralState();
    const nation = s.nations.n02;
    for (const r of s.relations) r.treaty = 'trade';
    const trade = decideAiWar(s, nation.id).candidate!;
    nation.character = 'expansionist';
    const expansion = decideAiWar(s, nation.id).candidate!;
    expect(expansion.score).toBeGreaterThan(trade.score);
    for (const n of Object.values(s.nations)) {
      if (n !== nation) recordDiplomaticIncident(s, nation.id, n.id, 'accord', 10, '守约');
    }
    expect(decideAiWar(s, nation.id).candidate!.score).toBeLessThan(expansion.score);
  });

  it('同一事件和随机数下，学者与商人选择不同，国库无法支付时改用可行方案', () => {
    const { n02, n03 } = neutralState().nations;
    const event = EVENT_BY_ID.evt_plague;
    const choose = (n: typeof n02) => aiChooseOption(event, () => 0.62, n);
    expect(choose(n02)).toBe(1);
    expect(choose(n03)).toBe(2);
    n03.resources.gold = 0;
    expect(choose(n03)).toBe(1);
  });

  it('科技同级优先本国所长，缺粮时先恢复国力', () => {
    const s = neutralState();
    for (const id of ['n02', 'n05']) executeAIAction(s.nations[id], { actionId: 'research', weight: 1 }, s);
    expect(s.nations.n02.tech.researchProgress?.techId).toBe('admin_lv2');
    expect(s.nations.n05.tech.researchProgress?.techId).toBe('mil_lv2');
    s.nations.n03.resources.food = 0;
    expect(previewDiplomaticSummit(s, 'n01', 'n03', 'technology', 'pragmatic').position?.agenda).toBe('trade');
    expect(applyAIStrategy(s).aiStrategyMeta?.n03.kind).toBe('recovery');
  });

  it.each([true, false])('商国择富而交，完整和简化决策不受外交表顺序影响（反向 %s）', reverse => {
    const s = neutralState();
    s.relations = s.relations.filter(r => [r.to, r.from].includes('n02') && [r.to, r.from].every(id => ['n01', 'n02', 'n03'].includes(id)));
    if (reverse) s.relations.reverse();
    s._relMap = undefined;
    const nation = s.nations.n02;
    s.nations.n01.resources.gold = 20;
    s.nations.n03.resources.gold = 1600;
    const trade = planAITurn(nation, s, () => 0).find(a => a.actionId === 'establish_trade');
    expect(trade?.target).toBe('n03');
    processAITurnLite(nation, s, () => 0);
    expect(s.relations.filter(r => r.treaty === 'trade').map(r => r.from).sort()).toEqual(['n02', 'n03']);
  });

  it('使节能修复旧怨，商国和重礼的朝廷要求不同，旧事会随年份淡去', () => {
    const s = neutralState();
    for (const r of s.relations) r.relation = 50;
    for (const id of ['n02', 'n04']) recordDiplomaticIncident(s, id, 'n01', 'espionage', -18, '秘密行动');
    expect(formTradeAction(s, 'n02').state).toBe(s);
    expect(formTradeAction(s, 'n03').ok).toBe(true);
    expect(previewDiplomaticSummit(s, 'n01', 'n02', 'trade', 'pragmatic').position).toMatchObject({ agenda: 'normalization', stance: 'conciliatory' });
    expect(formTradeAction(improveRelationAction(s, 'n02').state, 'n02').ok).toBe(true);
    const first = improveRelationAction(s, 'n04').state;
    expect(formAllianceAction(first, 'n04').ok).toBe(false);
    expect(formAllianceAction(improveRelationAction(first, 'n04').state, 'n04').ok).toBe(true);
    const restored = normalizeGameState(JSON.parse(JSON.stringify(compactGameStateForSave(first))));
    expect(bilateralMemory(restored, 'n04', 'n01').score).toBe(-11);
    restored.turn += 31;
    expect(bilateralMemory(restored, 'n04', 'n01').score).toBe(0);
  });

  it('AI 执行前复核旧怨，遣使修复后才能签约', () => {
    const s = neutralState();
    const actor = s.nations.n03;
    const trade = { actionId: 'establish_trade', target: 'n02', weight: 1 } as const;
    recordDiplomaticIncident(s, 'n02', 'n03', 'espionage', -18, '秘密行动');
    executeAIAction(actor, trade, s);
    expect(actor.resources.influence).toBe(150);
    executeAIAction(actor, { ...trade, actionId: 'improve_relation' }, s);
    executeAIAction(actor, trade, s);
    expect(s.relations.find(r => r.from === 'n03' && r.to === 'n02')?.treaty).toBe('trade');
  });

  it('正常期满双方各得一次信誉，最后一年宣战后立即议和仍由发起方承担毁约', () => {
    for (const breach of [true, false]) {
      const s = neutralState();
      s.diplomaticAccords.push({ id: 'terms', agenda: 'technology', partyA: 'n02', partyB: 'n01', strength: 1, startedTurn: 1, expiresTurn: s.turn });
      if (breach) {
        const war = declareWar(s, 'n01', 'n02', s.nations.n02.capital);
        expect(war).toBeTruthy();
        makePeace(s, war!);
      }
      s.turn++;
      settleDiplomaticAccords(s);
      settleDiplomaticAccords(s);
      expect(s.diplomaticAccords).toHaveLength(0);
      expect(bilateralMemory(s, 'n02', 'n01').recent.map(e => e.impact)).toEqual([breach ? -24 : 10]);
      expect(bilateralMemory(s, 'n01', 'n02').recent.map(e => e.impact)).toEqual(breach ? [] : [10]);
    }
  });
});

describe('AI 外交执行边界', () => {
  const isolatedPair = (relation: number) => {
    const s = neutralState();
    s.relations = s.relations.filter(r => [r.from, r.to].every(id => ['n02', 'n03'].includes(id)));
    for (const r of s.relations) r.relation = relation;
    return s;
  };

  it.each([0, -10])('简化决策在实际签约边界 %i 正常成交', relation => {
    const s = isolatedPair(relation);
    if (relation < 0) s.diplomaticAccords.push({ id: 'terms', agenda: 'security', partyA: 'n02', partyB: 'n03', strength: 1, startedTurn: 1, expiresTurn: s.turn });
    processAITurnLite(s.nations.n02, s, () => 0);
    expect(s.relations.map(r => r.treaty)).toEqual(['trade', 'trade']);
    expect(s.nations.n02.resources.influence).toBe(145);
  });

  it('双向关系不足时先付费遣使，后续再签约，不为无法修复的关系浪费影响力', () => {
    const s = isolatedPair(10);
    const nation = s.nations.n02;
    s.relations.find(r => r.to === nation.id)!.relation = -6;
    const choose = () => planAITurn(nation, s, () => 0).find(a => a.actionId === 'improve_relation');
    expect(choose()).toBeUndefined();
    processAITurnLite(nation, s, () => 0);
    expect(nation.resources.influence).toBe(150);
    s.relations.find(r => r.to === nation.id)!.relation = -5;
    expect(choose()?.target).toBe('n03');
    processAITurnLite(nation, s, () => 0);
    expect(nation.resources.influence).toBe(130);
    expect(s.relations.every(r => r.treaty === 'none')).toBe(true);
    s.turn += 2;
    processAITurnLite(nation, s, () => 0);
    expect(s.relations.every(r => r.treaty === 'trade')).toBe(true);
    expect(nation.resources.influence).toBe(125);
  });

  it('使节不能消除本国对另一方的不信任', () => {
    const s = isolatedPair(10);
    recordDiplomaticIncident(s, 'n02', 'n03', 'espionage', -18, '秘密行动');
    processAITurnLite(s.nations.n02, s, () => 0);
    expect(s.nations.n02.resources.influence).toBe(150);
    expect(s.relations.every(r => r.treaty === 'none')).toBe(true);
  });

  it('扩张国只对无约束的长期敌对邻国增加压力，平分时按省份标识稳定排序', () => {
    const s = neutralState();
    s.nations.n02.character = 'expansionist';
    const score = () => decideAiWar(s, 'n02').candidate!;
    const baseline = score().score;
    for (const r of s.relations) r.relation = -100;
    const enemy = score();
    expect(enemy.score).toBeGreaterThan(baseline);
    for (const p of Object.values(s.provinces)) p.adjacent.reverse();
    expect(score().targetProvinceId).toBe(enemy.targetProvinceId);
    for (const r of s.relations) r.treaty = 'trade';
    expect(score().score).toBeCloseTo(enemy.score - 5);
  });
});

it('失地记忆只随割让和收复更新，战况领先不等于失地', () => {
  const s = neutralState();
  const target = s.nations.n03.capital;
  const war = declareWar(s, 'n02', 'n03', target)!;
  war.progress = 58;
  applyAIStrategy(s);
  const memory = (id: string) => s.aiMemory?.[id]?.territory?.revengeProvinceId;
  expect(memory('n02')).toBeUndefined();
  expect(memory('n03')).toBeUndefined();
  war.progress = 65;
  makePeace(s, war);
  expect(memory('n03')).toBe(target);
  expect(memory('n02')).toBeUndefined();
  expect(compactGameStateForSave(s).aiMemory?.n03.territory?.revengeProvinceId).toBe(target);
  for (const r of s.relations) Object.assign(r, { treaty: 'none', truceTurns: 0 });
  const retake = declareWar(s, 'n03', 'n02', target)!;
  retake.progress = 65;
  makePeace(s, retake);
  expect(memory('n03')).toBeUndefined();
  expect(memory('n02')).toBe(target);
});

it('长期商贸战略达成的协定同样计入双方贸易依赖', () => {
  const s = neutralState();
  for (const r of s.relations) Object.assign(r, { relation: 60, tradeDep: 0 });
  applyAIStrategy(s);
  const signed = s.relations.filter(r => r.treaty === 'trade');
  expect(signed.length).toBeGreaterThanOrEqual(2);
  expect(signed.every(r => r.tradeDep >= 20)).toBe(true);
});
