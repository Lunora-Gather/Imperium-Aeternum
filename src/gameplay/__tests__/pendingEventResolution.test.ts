import { deepStrictEqual } from 'node:assert';
import { EVENTS, applyEffect, recordEvent } from '../../engine/events';
import { decisionBlocker, settleCampaignDecision } from '../campaignDecisions';
import { describe, expect, it } from 'vitest';
import { createInitialState, getRelationObj } from '../../engine/init';
import { setTaxRateAction } from '../actions/domesticActions';
import { resolvePendingEventChoice } from '../pendingEventResolution';

describe('pending event resolution', () => {
  it('matches full snapshot settlement for every authored option on the classic map', () => {
    const base = createInitialState();
    const pid = base.playerNationId;
    for (const event of EVENTS) {
      for (const [index, option] of event.options.entries()) {
        const pending = { eventId: event.id, nationId: pid };
        const state = { ...base, pendingEvents: [pending] };
        const expected = structuredClone(state);
        const result = resolvePendingEventChoice(state, pid, event.id, index);
        if (decisionBlocker(expected, pending, index)) {
          expect(result.resolved).toBe(false);
          expect(result.state).toBe(state);
          continue;
        }
        expected._relMap = undefined;
        applyEffect(expected.nations[pid], option.effects, expected);
        settleCampaignDecision(expected, pending, index);
        recordEvent(expected, pid, event.id, index);
        expected.pendingEvents.shift();
        deepStrictEqual(result.state, expected, event.id + '/' + index);
      }
    }
  });

  it('resolves from an immutable snapshot and cannot apply the same pending event twice', () => {
    const state = createInitialState();
    const pid = state.playerNationId;
    state.pendingEvents.push({ nationId: pid, eventId: 'evt_famine' });
    const snapshot = JSON.parse(JSON.stringify({ ...state, _relMap: undefined }));
    const foodBefore = state.nations[pid].resources.food;

    const first = resolvePendingEventChoice(state, pid, 'evt_famine', 0);

    expect(first.resolved).toBe(true);
    expect(JSON.parse(JSON.stringify({ ...state, _relMap: undefined }))).toEqual(snapshot);
    expect(first.state).not.toBe(state);
    expect(first.state.nations[pid].resources.food).toBe(foodBefore - 100);
    expect(first.state.pendingEvents).not.toContainEqual({ nationId: pid, eventId: 'evt_famine' });
    expect(first.state.triggeredEvents.filter((entry) => entry.eventId === 'evt_famine')).toHaveLength(1);

    const second = resolvePendingEventChoice(first.state, pid, 'evt_famine', 0);
    expect(second.resolved).toBe(false);
    expect(second.state).toBe(first.state);
    expect(second.state.nations[pid].resources.food).toBe(foodBefore - 100);
    expect(second.state.triggeredEvents.filter((entry) => entry.eventId === 'evt_famine')).toHaveLength(1);
  });

  it('updates only the first matching cooldown including legacy unscoped records', () => {
    const state = createInitialState();
    const pid = state.playerNationId;
    const eventId = 'evt_famine';
    state.turn = 10;
    state.pendingEvents.push({ nationId: pid, eventId });
    state.eventCooldowns = [
      { nationId: 'n02', eventId, lastTriggeredTurn: 1 },
      { eventId, lastTriggeredTurn: 2 },
      { nationId: pid, eventId, lastTriggeredTurn: 3 },
    ];
    const next = resolvePendingEventChoice(state, pid, eventId, 0).state;
    expect(next.eventCooldowns).toHaveLength(3);
    expect(next.eventCooldowns[0]).toBe(state.eventCooldowns[0]);
    expect(next.eventCooldowns[1]).toEqual({ nationId: pid, eventId, lastTriggeredTurn: 10 });
    expect(next.eventCooldowns[2]).toBe(state.eventCooldowns[2]);
    expect(state.eventCooldowns[1]).toEqual({ eventId, lastTriggeredTurn: 2 });
  });

  it('allows a gold deficit but not negative influence when buying emergency food', () => {
    const state = createInitialState();
    const pid = state.playerNationId;
    const resources = state.nations[pid].resources;
    resources.gold = 10;
    resources.influence = 1;
    state.pendingEvents.push({ nationId: pid, eventId: 'evt_famine' });

    const result = resolvePendingEventChoice(state, pid, 'evt_famine', 1);

    expect(result.resolved).toBe(true);
    expect(result.state.nations[pid].resources).toMatchObject({ gold: -140, food: resources.food + 80, influence: 0 });
    expect(resources.influence).toBe(1);
    const nextOrder = setTaxRateAction(result.state, 0.25);
    expect(nextOrder.ok).toBe(true);
    expect(nextOrder.state.nations[pid].taxRate).toBe(0.25);
  });

  it('does not leak the transient relation index after a diplomatic choice', () => {
    const state = createInitialState();
    const pid = state.playerNationId;
    state._relMap = new Map();
    const relation = getRelationObj(pid, 'n02', state)!;
    const before = relation.relation;
    state.pendingEvents.push({ nationId: pid, eventId: 'evt_border_clash' });

    const result = resolvePendingEventChoice(state, pid, 'evt_border_clash', 0);

    expect(result.resolved).toBe(true);
    expect(result.state._relMap).toBeUndefined();
    expect(relation.relation).toBe(before);
    expect(getRelationObj(pid, 'n02', result.state)?.relation).toBe(Math.min(100, before + 10));
    expect(result.state.provinces).toBe(state.provinces);
    expect(result.state.nations.n02).toBe(state.nations.n02);
  });
});
