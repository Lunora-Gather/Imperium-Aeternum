import { expect, it } from 'vitest';
import { advanceSharedWorld, createSharedWorldSnapshot, sharedNationView } from '../../../scripts/shared-world-engine-entry';
import { advanceTurnPipeline, prepareGameState } from '../../gameplay/turnPipeline';
import { createInitialState } from '../init';
import { processTurn } from '../turn';

it('gives all human borders full AI regardless of the viewing nation', () => {
  const world = createSharedWorldSnapshot();
  const ids = ['n_ea_han', 'n_am_inca'];
  const views = ids.map(id => processTurn(sharedNationView(world, id), { humanNationIds: ids, sharedWorld: true }).state);
  const solo = advanceSharedWorld(world, [ids[0]]);
  expect(solo.nations.n_138.tech.researchProgress).toBeTruthy();
  for (const state of views) {
    expect(state.nations.n_138.tech.researchProgress).toEqual(solo.nations.n_138.tech.researchProgress);
  }
  expect(sharedNationView(views[0], ids[1]).nations).toEqual(views[1].nations);
  expect(views[0].provinces).toEqual(views[1].provinces);
  expect(views[0].pendingEvents).toEqual(views[1].pendingEvents);
});

it('uses no synthetic human turns when nobody controls a country', () => {
  const state = createSharedWorldSnapshot();
  state.nations.n_am_inca.govTransitionTurns = 2;
  const a = processTurn(sharedNationView(state, 'n_am_inca'), { sharedWorld: true, humanNationIds: [] }).state;
  const b = processTurn(sharedNationView(state, 'n_ea_han'), { sharedWorld: true, humanNationIds: [] }).state;
  expect(a.nations.n_am_inca.govTransitionTurns).toBe(1);
  expect(a.lastReport).toBeNull();
  expect(a.pendingEvents).toEqual([]);
  expect(a.nations).toEqual(b.nations);
});

function classic(unrest: number, garrison: number, ...laws: string[]) {
  const state = prepareGameState(createInitialState());
  Object.assign(state.provinces.p02, { unrest, rebellionRisk: 45, garrison });
  state.nations.n01.activeLaws = laws.map(lawId => ({ lawId, enactedTurn: 0 }));
  return state;
}

it.each(['solo', 'shared', 'ai'])('applies annual law deltas to new risk exactly once in %s', (mode) => {
  const settle = (...laws: string[]) => {
    const start = classic(42, 0, ...laws);
    return (mode === 'solo' ? advanceTurnPipeline(start).state : advanceSharedWorld(start, [mode === 'ai' ? 'n02' : 'n01'])).provinces.p02;
  };
  const base = settle();
  expect(settle('law_border_control').rebellionRisk).toBeCloseTo(base.rebellionRisk - 2);
  expect(settle('law_prison_reform').rebellionRisk).toBeCloseTo(base.rebellionRisk + 1);
  const strict = settle('law_strict_punishment');
  expect(strict.unrest).toBeCloseTo(base.unrest - 2);
  expect(strict.rebellionRisk).toBeLessThan(base.rebellionRisk - 3);
  expect(settle('law_strict_punishment', 'law_border_control').rebellionRisk).toBeCloseTo(strict.rebellionRisk - 2);
});

it('applies the annual law modifier before secession at the threshold', () => {
  const state = classic(81, 0);
  state.nations.n01.government.stability = 32;
  expect(advanceTurnPipeline(state).state.provinces.p02.ownerId).toBe('rebel_p02');
  state.nations.n01.activeLaws = [{ lawId: 'law_border_control', enactedTurn: 0 }];
  const protectedTurn = advanceTurnPipeline(state);
  expect(protectedTurn.state.provinces.p02.ownerId).toBe('n01');
  expect(protectedTurn.state.provinces.p02.rebellionRisk).toBeCloseTo(98.82448);
  expect(protectedTurn.report.warnings).not.toContain('⚠ 1 省叛乱');
});

it.each([0, 1, 20, 49, 50])('reports actual secessions with %i garrison', garrison => {
  const state = classic(100, garrison);
  state.nations.n01.government.stability = 32;
  const solo = advanceTurnPipeline(state);
  expect(solo.state.provinces.p02.ownerId).toBe(garrison < 50 ? 'rebel_p02' : 'n01');
  expect(solo.report.warnings.includes('⚠ 1 省叛乱')).toBe(garrison < 50);
  const shared = advanceSharedWorld(state, ['n01']);
  expect(shared.provinces.p02.ownerId).toBe('n01');
  expect(shared.lastReport?.warnings).not.toContain('⚠ 1 省叛乱');
  expect(shared.lastReport?.warnings.some(w => w.includes('叛乱风险'))).toBe(garrison < 50);
});

it('preserves the original focus when the first viewer of a legacy world changes', () => {
  const state = createInitialState();
  state.strategyFocus = 'reform';
  const a = advanceSharedWorld(sharedNationView(state, 'n01'), ['n01', 'n02']);
  const b = advanceSharedWorld(sharedNationView(state, 'n02'), ['n02', 'n01']);
  expect(b.sharedFocuses?.n01).toBe('reform');
  expect(sharedNationView(b, 'n02').strategyFocus).toBe('balance');
  expect(sharedNationView(b, 'n01')).toEqual(sharedNationView(a, 'n01'));
});
