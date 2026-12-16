import { describe, expect, it } from 'vitest';
import { assertCommandCategory as gatewayCategory } from '../../../functions/shared-world-gateway/src/policy.js';
import { applySharedWorldCommand, assertCommandCategory } from '../../../scripts/shared-world-engine-entry';
import { findScenario } from '../../data/scenarios';
import { createInitialState } from '../../engine/init';
import { createScenarioState } from '../createScenarioState';
import { playerCommands } from '../playerCommands';

describe('player command contract', () => {
  it('binds each wire name to exactly one category in the source and built gateway', () => {
    const commands = Object.values(playerCommands(() => false));
    expect(new Set(commands.map(command => command.action)).size).toBe(commands.length);
    for (const check of [assertCommandCategory, gatewayCategory]) {
      for (const { commandType, action } of commands) {
        expect(check(commandType, action)).toBe(action);
        const wrong = commandType === 'domestic_action' ? 'military_action' : 'domestic_action';
        expect(() => check(wrong, action)).toThrow();
      }
      expect(() => check('domestic_action', 'constructor')).toThrow();
    }
  });

  it('rejects malformed payloads without changing the confirmed state', () => {
    const state = createInitialState();
    const before = JSON.stringify(state);
    for (const args of [[], [0.2, 1], [null], [false], ['0.2'], [Infinity], [NaN]]) {
      expect(() => applySharedWorldCommand(state, state.playerNationId, { action: 'set_tax_rate', args })).toThrow(/参数无效/);
    }
    const result = applySharedWorldCommand(state, state.playerNationId, { action: 'set_tax_rate', args: [0.31] });
    expect(result.state.nations[state.playerNationId].taxRate).toBe(0.31);
    expect(JSON.stringify(state)).toBe(before);
  });
});

it('uses the opening configuration independently of the scenario id', () => {
  const classic = findScenario('classic');
  const state = createScenarioState({
    ...classic, opening: { ...findScenario('challenge_survival').opening, event: { id: 'evt_eastern_reform' } },
  }, 42);
  expect(state.nations[state.playerNationId].resources.gold).toBeLessThanOrEqual(120);
  expect(state.pendingEvents).toContainEqual({ nationId: state.playerNationId, eventId: 'evt_eastern_reform' });
  expect(classic.opening).toBeUndefined();
});
