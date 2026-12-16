import { describe, expect, it } from 'vitest';
import { advanceSharedWorld, prepareSharedSnapshot } from '../../../scripts/shared-world-engine-entry';
import { findScenario } from '../../data/scenarios';
import { createInitialState } from '../../engine/init';
import { tradeOffers } from '../../engine/tradeNetwork';
import { compactGameStateForSave, migrate, recoverMigratedSave } from '../../store/persistence';
import { SAVE_VERSION, type GameState } from '../../types/game';
import { embargoTradeRouteAction, establishTradeRouteAction, formTradeAction, setTaxRateAction } from '../actions';
import { createScenarioState } from '../createScenarioState';
import { resolvePendingEventChoice } from '../pendingEventResolution';
import { isPledgeEvent, PLEDGE_EVENT, pledgeForecast, pledgeMet } from '../publicPledge';
import { advanceTurnPipeline, prepareGameState } from '../turnPipeline';

function reload(state: GameState) {
  const gameState = JSON.parse(JSON.stringify(compactGameStateForSave(state)));
  return recoverMigratedSave(migrate({ version: SAVE_VERSION, createdAt: new Date(0).toISOString(), gameState })).gameState;
}

function choose(state: GameState, event: string, option: number) {
  const decision = resolvePendingEventChoice(state, state.playerNationId, event, option);
  expect(decision.resolved, event).toBe(true);
  return decision.state;
}

function year(state: GameState, rate?: number) {
  const before = rate === undefined ? state : setTaxRateAction(state, rate).state;
  let next = advanceTurnPipeline(before).state;
  for (let n = 0; n < 20; n++) {
    const pending = next.pendingEvents.find(p => p.nationId === next.playerNationId && !isPledgeEvent(p.eventId));
    if (!pending) return next;
    next = choose(next, pending.eventId, 0);
  }
  throw new Error('event chain did not end');
}

function audience(state = createInitialState()) {
  const opening = year(prepareGameState(state));
  expect(opening.pendingEvents.some(p => isPledgeEvent(p.eventId))).toBe(false);
  const second = year(opening);
  expect(second.lastReport?.events).toContain(PLEDGE_EVENT);
  return reload(second);
}

describe('three-year public pledge', () => {
  it('lets the ruler decline without a forced penalty or another audience', () => {
    let state = audience();
    const before = state.nations;
    state = choose(state, PLEDGE_EVENT, 2);
    expect(state.nations).toEqual(before);
    for (let i = 0; i < 4; i++) state = year(state);
    expect(state.publicPledge).toBeUndefined();
    expect(state.pendingEvents.some(p => isPledgeEvent(p.eventId))).toBe(false);
  });

  it('counts two distinct tax years, survives reload and grants the chosen reward only once', () => {
    const start = choose(audience(), PLEDGE_EVENT, 0);
    const forecast = pledgeForecast(start);
    expect(forecast.taxLoss).toBeGreaterThan(0);
    const one = year(start, 0.12);
    expect(pledgeForecast(one).taxMet).toBe(true);
    expect(start.publicPledge?.years).toEqual([]);
    expect(one.publicPledge?.years).toEqual([true]);
    const two = year(reload(one), 0.13);
    expect(two.publicPledge?.years).toEqual([true, false]);
    expect(two.lastReport?.strategicNotes?.join('')).toContain('高于12%');
    const three = year(reload(two), 0.11);
    expect(three.turn).toBe(5);
    expect(three.history[three.history.length - 1].events).toContain('evt_tax_kept');
    const saved = reload(three);
    const done = choose(saved, 'evt_tax_kept', 1);
    const id = done.playerNationId;
    expect(done.nations[id].resources.food - saved.nations[id].resources.food).toBe(90);
    expect(done.publicPledge).toBeUndefined();
    expect(done.chronicle.some(entry => entry.title === '荒田生烟')).toBe(true);
    expect(resolvePendingEventChoice(done, id, 'evt_tax_kept', 1).resolved).toBe(false);
    expect(reload(done).pendingEvents.some(p => isPledgeEvent(p.eventId))).toBe(false);
  });

  it('requires actual trade receipts and settles early when a route delivers twice', () => {
    const opening = createScenarioState(findScenario('w8_indianocean'), 9104, 'n_oc_srivijaya');
    const id = opening.playerNationId;
    const route = tradeOffers(opening, opening.nations[id])[0];
    const partner = opening.provinces[route.endpoints[1]].ownerId;
    const signed = formTradeAction(opening, partner);
    expect(signed.ok).toBe(true);
    const state = choose(audience(signed.state), PLEDGE_EVENT, 1);
    expect(year(state).publicPledge?.years).toEqual([false]);
    expect(pledgeForecast(state)).toMatchObject({ tradeMet: false, openingCost: expect.any(Number) });
    const built = establishTradeRouteAction(state, route.id);
    expect(built.ok).toBe(true);
    expect(pledgeForecast(built.state).tradeMet).toBe(true);
    const first = year(built.state);
    expect(first.publicPledge?.years).toEqual([true]);
    const stopped = embargoTradeRouteAction(first, route.id);
    expect(stopped.ok).toBe(true);
    expect(pledgeForecast(stopped.state).tradeMet).toBe(false);
    expect(year(stopped.state).publicPledge?.years).toEqual([true, false]);
    const second = year(reload(first));
    expect(second.turn).toBe(4);
    expect(second.publicPledge?.years).toEqual([true, true]);
    const done = choose(second, 'evt_trade_kept', 0);
    expect(done.nations[id].resources.gold - second.nations[id].resources.gold).toBe(100);
    expect(pledgeMet('trade', 0, { routes: [{ routeId: route.id, opened: true, food: 0, gold: 0, influence: 0 }], harvests: [], grainBalance: 0 })).toBe(false);
  });

  it('keeps a way out of a broken pledge even when payment is unaffordable', () => {
    const broken = year(year(choose(audience(), PLEDGE_EVENT, 0), 0.15), 0.15);
    const id = broken.playerNationId;
    expect(broken.publicPledge?.years).toEqual([false, false]);
    broken.pendingEvents = [];
    const restored = reload(broken);
    expect(restored.pendingEvents.map(p => p.eventId)).toEqual(['evt_pledge_broken']);
    restored.nations[id].resources.gold = 59;
    expect(resolvePendingEventChoice(restored, id, 'evt_pledge_broken', 1).state).toBe(restored);
    const admitted = choose(restored, 'evt_pledge_broken', 0);
    expect(admitted.nations[id].government.legitimacy).toBe(restored.nations[id].government.legitimacy - 5);
    restored.nations[id].resources.gold = 60;
    expect(choose(restored, 'evt_pledge_broken', 1).nations[id].resources.gold).toBe(0);
  });

  it('drops invalid saved progress and stale rewards without blocking the next turn', () => {
    const start = choose(audience(), PLEDGE_EVENT, 1);
    start.pendingEvents.push({ eventId: 'evt_tax_kept', nationId: start.playerNationId });
    Object.assign(start.publicPledge!, { years: 'bad' });
    const restored = reload(start);
    expect(restored.publicPledge).toBeUndefined();
    expect(restored.pendingEvents).toHaveLength(0);
  });

  it('does not open the solo petition in shared worlds', () => {
    const initial = prepareSharedSnapshot(createInitialState());
    const ids = [initial.playerNationId];
    const state = advanceSharedWorld(advanceSharedWorld(initial, ids), ids);
    expect(state.pendingEvents.some(p => isPledgeEvent(p.eventId))).toBe(false);
  });
});
