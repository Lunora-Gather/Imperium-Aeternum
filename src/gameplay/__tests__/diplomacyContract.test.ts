import { it, expect } from 'vitest';
import { applySharedWorldCommand } from '../../../scripts/shared-world-engine-entry';
import { createInitialState, relationPair } from '../../engine/init';
import { dynasticMarriageAction, marriageBlocker, espionageAction, formAllianceAction, formTradeAction, improveRelationAction } from '../actions';

function setup() {
  const state = createInitialState();
  state.nations.n01.resources.influence = 100;
  state.nations.n02.government.efficiency = 10;
  for (const r of relationPair(state, 'n01', 'n02')!) Object.assign(r, { treaty: 'none', relation: 60, trust: 50 });
  return state;
}

it.each([
  ['improve_relation', improveRelationAction, 20, 1, 'none'],
  ['form_trade', formTradeAction, 30, 1, 'trade'],
  ['form_alliance', formAllianceAction, 50, 2, 'alliance'],
] as const)('uses the same two-way agreement and costs for %s', (action, execute, influence, admin, treaty) => {
  const state = setup();
  const local = execute(state, 'n02');
  const shared = applySharedWorldCommand(state, 'n01', { action, args: ['n02'] });
  expect(local.ok).toBe(true);
  for (const next of [local.state, shared.state]) {
    expect(next.nations.n01.resources.influence).toBe(100 - influence);
    expect(next.nations.n01.resources.adminPt).toBe(state.nations.n01.resources.adminPt - admin);
    for (const r of relationPair(next, 'n01', 'n02')!) {
      expect(r.treaty).toBe(treaty);
      if (action === 'improve_relation') expect(r).toMatchObject({ relation: 65, trust: 54 });
    }
  }
});

it('awards research points and charges the same costs for technology intelligence in both modes', () => {
  const state = setup();
  const local = espionageAction(state, 'n02', 'steal_tech');
  const shared = applySharedWorldCommand(state, 'n01', { action: 'espionage', args: ['n02', 'steal_tech'] });
  expect(local.ok).toBe(true);
  for (const next of [local.state, shared.state]) {
    const before = state.nations.n01.resources;
    expect(next.nations.n01.resources).toMatchObject({ sciPt: before.sciPt + 30, influence: 60, adminPt: before.adminPt - 2 });
    expect(next.nations.n02.tech).toEqual(state.nations.n02.tech);
    expect(relationPair(next, 'n01', 'n02')!.map(r => r.trust)).toEqual([45, 45]);
  }
});

it('leaves failed diplomacy transactions untouched', () => {
  const state = setup();
  state.nations.n01.resources.influence = 5;
  const before = structuredClone(state);
  expect(improveRelationAction(state, 'n02').ok).toBe(false);
  expect(espionageAction(state, 'n02', 'steal_tech').state).toBe(state);
  expect(() => applySharedWorldCommand(state, 'n01', { action: 'espionage', args: ['n02', 'steal_tech'] })).toThrow('影响力');
  expect(state).toEqual(before);
});

it('checks the other court’s relation before a marriage in both modes, including at the exact threshold', () => {
  const state = setup();
  const reverse = relationPair(state, 'n01', 'n02')![1];
  const command = { action: 'dynastic_marriage', args: ['n02'] };
  reverse.relation = 19;
  expect(marriageBlocker(state, 'n02')).toBeTruthy();
  expect(dynasticMarriageAction(state, 'n02').state).toBe(state);
  expect(() => applySharedWorldCommand(state, 'n01', command)).toThrow('联姻');
  const eligible = setup();
  relationPair(eligible, 'n01', 'n02')![1].relation = 20;
  expect(marriageBlocker(eligible, 'n02')).toBeNull();
  const local = dynasticMarriageAction(eligible, 'n02');
  const shared = applySharedWorldCommand(eligible, 'n01', command);
  for (const next of [local.state, shared.state]) {
    expect(next.nations.n01.resources).toMatchObject({ influence: 70, gold: state.nations.n01.resources.gold - 80, adminPt: state.nations.n01.resources.adminPt - 2 });
    expect(relationPair(next, 'n01', 'n02')![1].relation).toBe(35);
  }
});
