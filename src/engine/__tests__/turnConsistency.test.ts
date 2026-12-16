import { describe, expect, it } from 'vitest';
import { applySharedWorldCommand } from '../../../scripts/shared-world-engine-entry';
import { formAllianceAction, formTradeAction } from '../../gameplay/actions/diplomacyActions';
import { invariantErrors } from '../../gameplay/stateInvariants';
import { prepareGameState } from '../../gameplay/prepareGameState';
import { advanceTurnPipeline } from '../../gameplay/turnPipeline';
import { migrate, recoverMigratedSave } from '../../store/persistence';
import { SAVE_VERSION, type GameState } from '../../types/game';
import { executeAIAction, planAITurn, processAITurn } from '../ai';
import { bilateralMemory, recordDiplomaticIncident } from '../diplomaticHistory';
import { settleEconomyPure } from '../economy';
import { createInitialState, createWorldState, getRelationObj, provincesOf, relationPair } from '../init';
import { declareWar, makePeace } from '../military';
import { operatingRoutes, tradeOffers } from '../tradeNetwork';
import { settleDiplomaticAccords } from '../summits';

function reload(state: GameState) {
  return recoverMigratedSave(migrate({ version: SAVE_VERSION, createdAt: new Date(0).toISOString(), gameState: state })).gameState;
}

function neighbors() {
  const state = prepareGameState(createInitialState());
  state.nations.n01.resources.influence = 150;
  for (const r of relationPair(state, 'n01', 'n02')!) Object.assign(r, { relation: 60, trust: 55 });
  return state;
}

describe('外交与经济结算的一致性', () => {
  it('第三国的来往不会抹去旧怨，经过年结和读档仍生效，超过三十年后消退', () => {
    const state = neighbors();
    recordDiplomaticIncident(state, 'n02', 'n01', 'accord', -24, '毁约');
    for (let i = 0; i < 12; i++) recordDiplomaticIncident(state, 'n02', 'n03', 'envoy', 7, '遣使');
    expect(state.aiMemory?.n02.incidents).toHaveLength(5);
    const next = reload(advanceTurnPipeline(state).state);
    expect(bilateralMemory(next, 'n02', 'n01').score).toBe(-23);
    expect(formTradeAction(next, 'n02').messages[0]).toContain('旧怨');
    expect(bilateralMemory({ ...next, turn: 31 }, 'n02', 'n01').score).toBe(0);
  });

  it('使节可以修复信誉，边约仍会保留约期内的间谍记录', () => {
    const state = neighbors();
    recordDiplomaticIncident(state, 'n02', 'n01', 'espionage', -18, '刺探');
    for (let i = 0; i < 12; i++) recordDiplomaticIncident(state, 'n02', 'n01', 'envoy', 7, '遣使');
    const next = reload(state);
    expect(bilateralMemory(next, 'n02', 'n01').score).toBe(28);
    expect(next.aiMemory?.n02.incidents?.filter(i => i.kind === 'espionage')).toHaveLength(1);
  });

  it('改变外交记录顺序后仍只向原来的两国写入协定', () => {
    const state = neighbors();
    getRelationObj('n01', 'n02', state);
    state.relations.reverse();
    expect(relationPair(state, 'n01', 'n02')!.map(r => [r.from, r.to])).toEqual([['n01', 'n02'], ['n02', 'n01']]);
    executeAIAction(state.nations.n01, { actionId: 'establish_trade', weight: 1, target: 'n02' }, state);
    expect(state.relations.filter(r => r.treaty === 'trade').map(r => r.from).sort()).toEqual(['n01', 'n02']);
  });

  it('双向通商和结盟都检查对方态度，生效的边约只缓和轻微摩擦', () => {
    const state = neighbors();
    const reverse = getRelationObj('n02', 'n01', state)!;
    reverse.relation = -8;
    expect(formTradeAction(state, 'n02').state).toBe(state);
    expect(formAllianceAction(state, 'n02').state).toBe(state);
    expect(() => applySharedWorldCommand(state, 'n01', { action: 'form_trade', args: ['n02'] })).toThrow('改善关系');
    const protectedState = structuredClone(state);
    protectedState.diplomaticAccords.push({ id: 'guard', agenda: 'security', partyA: 'n02', partyB: 'n01', startedTurn: 0, expiresTurn: 3, strength: 1 });
    expect(formTradeAction(protectedState, 'n02').ok).toBe(true);
    expect(formAllianceAction(protectedState, 'n02').ok).toBe(false);
    expect(formTradeAction({ ...protectedState, turn: 4 }, 'n02').ok).toBe(false);
  });

  it('通商升级为同盟后，双方的贸易收入均保留且只结算一次', () => {
    const state = neighbors();
    const trade = formTradeAction(state, 'n02').state;
    const ally = formAllianceAction(trade, 'n02').state;
    expect(getRelationObj('n01', 'n02', ally)?.treaty).toBe('alliance');
    for (const id of ['n01', 'n02']) {
      const income = (s: GameState) => settleEconomyPure(s.nations[id], s).tradeIncome;
      expect(income(trade)).toBeGreaterThan(income(state));
      expect(income(ally)).toBeCloseTo(income(trade));
    }
  });

  it('经典跨国路线在交战期间双向停运，国内粮道不受影响，议和后复通', () => {
    const state = neighbors();
    const { n01, n02 } = state.nations;
    for (const nation of [n01, n02]) nation.activeTradeRoutes.push({ routeId: 'route_mediterranean', establishedTurn: 0 });
    n01.activeTradeRoutes.push({ routeId: 'route_grain_route', establishedTurn: 0 });
    const war = declareWar(state, 'n02', 'n01', 'p01')!;
    expect(operatingRoutes(n01, state).map(r => r.id)).toEqual(['route_grain_route']);
    expect(operatingRoutes(n02, state)).toEqual([]);
    expect(settleEconomyPure(n01, state).economicReturns?.routes).toHaveLength(1);
    war.progress = 50;
    makePeace(state, war);
    expect(operatingRoutes(n01, state)).toHaveLength(2);
    expect(operatingRoutes(n02, state)).toHaveLength(1);
  });

  it('恢复重复商路和反向重叠协议后不会重复交货或重复发放年度奖励', () => {
    const state = neighbors();
    for (const id of ['one', 'two']) {
      state.nations.n01.activeTradeRoutes.push({ routeId: 'route_grain_route', establishedTurn: 0 });
      state.diplomaticAccords.push({ id, partyA: id === 'one' ? 'n01' : 'n02', partyB: id === 'one' ? 'n02' : 'n01',
        agenda: 'technology', startedTurn: 0, expiresTurn: 3, strength: 1 });
    }
    expect(operatingRoutes(state.nations.n01, state)).toHaveLength(1);
    const next = reload(state);
    expect(invariantErrors(next)).toEqual([]);
    expect(next.nations.n01.activeTradeRoutes).toHaveLength(1);
    const science = next.nations.n01.resources.sciPt;
    next.turn++;
    settleDiplomaticAccords(next);
    expect(next.nations.n01.resources.sciPt).toBe(science + 4);
  });

  it('世界地图已签约的远方市场不会被三个近邻挤出可开线路', () => {
    const state = createWorldState(9103, 'n_ea_qin');
    const nation = state.nations[state.playerNationId];
    const partners = () => new Set(tradeOffers(state, nation).map(o => state.provinces[o.endpoints[1]].ownerId));
    const near = partners();
    const distant = state.relations.find(r => r.from === nation.id && !near.has(r.to))!.to;
    for (const r of relationPair(state, nation.id, distant)!) r.treaty = 'alliance';
    expect(partners().has(distant)).toBe(true);
  });
});

describe('AI 托管与粮荒', () => {
  it('罗马由 AI 托管时使用有效优先级，国库和粮储同时告急只做一次税率决定', () => {
    const state = neighbors();
    const rome = state.nations.n01;
    state.playerNationId = 'n02';
    rome.isPlayer = false;
    const plan = () => planAITurn(rome, state, () => 0);
    expect(plan().find(a => a.actionId === 'research')?.weight).toBeGreaterThan(0);
    Object.assign(rome.resources, { gold: 0, food: 0, influence: 0 });
    Object.assign(rome.tech, { admin: 3, mil: 3, culture: 3, agri: 3 });
    expect(plan().filter(a => a.actionId.startsWith('tax_')).map(a => a.actionId)).toEqual(['tax_up']);
  });

  it('远方城邦每年检查粮情，十年例行调整时也只补一座农场', () => {
    const state = createInitialState();
    const town = state.nations.n05;
    town.tier = 'D';
    town.resources.food = 0;
    const owned = provincesOf(town.id, state.provinces);
    for (const p of owned) p.buildings = [];
    const count = () => owned.flatMap(p => p.buildings.filter(b => b.defId === 'farm')).length;
    for (const turn of [1, 10]) {
      state.turn = turn;
      const before = count();
      processAITurn(state, new Set());
      expect(count()).toBe(before + 1);
    }
  });
});
