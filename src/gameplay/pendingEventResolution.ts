// 待决事件的原子化结算边界：基于最新状态生成新状态，避免双击/按键重复结算。

import { decisionBlocker, settleCampaignDecision } from './campaignDecisions';
import { Immer } from 'immer';
import type { GameState } from '../types/game';
import { applyEffectPure, applyEffectResult, EVENT_BY_ID, recordEventSnapshot } from '../engine/events';

// Keep untouched world data shared and preserve the engine's mutable snapshots.
const eventUpdates = new Immer({ autoFreeze: false });

export interface PendingEventResolution {
  state: GameState;
  resolved: boolean;
  eventTitle?: string;
  optionText?: string;
}

function pendingIndex(state: GameState, nationId: string, eventId: string): number {
  return state.pendingEvents.findIndex((pending) => pending.nationId === nationId && pending.eventId === eventId);
}

export function resolvePendingEventChoice(
  state: GameState,
  nationId: string,
  eventId: string,
  optionIndex: number,
): PendingEventResolution {
  const event = EVENT_BY_ID[eventId];
  const option = Number.isInteger(optionIndex) ? event?.options?.[optionIndex] : undefined;
  const index = pendingIndex(state, nationId, eventId);
  if (!event || !option || !state.nations[nationId] || index < 0 || decisionBlocker(state, state.pendingEvents[index], optionIndex)) {
    return { state, resolved: false };
  }

  const effects = applyEffectPure(state.nations[nationId], option.effects, state);
  // Draft only the collections touched by this effect. Traversing the full
  // diplomacy graph to settle a harvest is expensive on a world map.
  const { nation, provinces, relations, ...queue } = eventUpdates.produce({
    nation: state.nations[nationId],
    provinces: Object.keys(effects.provPopDeltas).length ? state.provinces : undefined,
    relations: Object.keys(effects.relationOverrides).length ? state.relations : undefined,
    pendingEvents: state.pendingEvents,
    pendingEventOptions: state.pendingEventOptions,
  }, (draft) => {
    applyEffectResult(draft.nation, {
      provinces: draft.provinces ?? {},
      relations: draft.relations ?? [],
      pendingEvents: draft.pendingEvents,
    }, effects);
    draft.pendingEvents.splice(index, 1);
    if (draft.pendingEventOptions?.nationId === nationId && draft.pendingEventOptions.eventId === eventId) draft.pendingEventOptions = null;
  });

  const next = {
    ...state, ...queue, ...recordEventSnapshot(state, nationId, eventId, optionIndex), _relMap: undefined,
    nations: nation === state.nations[nationId] ? state.nations : { ...state.nations, [nationId]: nation },
    provinces: provinces ?? state.provinces,
    relations: relations ?? state.relations,
  };
  const settled = eventUpdates.produce(next, draft => {
    settleCampaignDecision(draft, state.pendingEvents[index], optionIndex);
  });
  return {
    state: settled,
    resolved: true,
    eventTitle: event.title,
    optionText: option.text,
  };
}

export function discardPendingEvent(state: GameState, nationId: string, eventId: string): GameState {
  const index = pendingIndex(state, nationId, eventId);
  if (index < 0) return state;
  return { ...state, _relMap: undefined, pendingEvents: state.pendingEvents.filter((_, i) => i !== index) };
}
