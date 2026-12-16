import { NATIONAL_CHARACTERS } from '../data/national-characters';
import type { NationalCharacterId } from '../data/national-characters';
import type { GameState, Nation } from '../types/game';
import { clamp } from '../utils/math';
import { groupByNation } from './domesticSettlement';
import { processAITurn } from './ai';
import { aiChooseOption, applyEffect, createEventAvailabilityIndex, EVENT_BY_ID, type EventAvailabilityIndex, recordEvent, resolvePendingEventsForAI, rollEvents } from './events';
import { activateTendency } from './formulas';

function refreshActiveCharacters(nation: Nation): void {
  const activated = activateTendency(nation.tendency) as NationalCharacterId[];
  nation.activeCharacterBonuses = activated.filter((id) => id !== 'balanced' && NATIONAL_CHARACTERS[id]);
}

export interface AITurnPhaseOptions {
  humanNationIds: ReadonlySet<string>;
  eventAvailability?: EventAvailabilityIndex;
  openingNations?: GameState['nations'];
}

export function runAITurnPhase(state: GameState, rng: () => number, options: AITurnPhaseOptions): void {
  const humanNationIds = options.humanNationIds;
  processAITurn(state, humanNationIds, options.openingNations);
  const eventAvailability = options.eventAvailability ?? createEventAvailabilityIndex(state);

  // AI peace agreements may change which provinces are eligible for events.
  const provincesByOwner = groupByNation(Object.values(state.provinces), p => p.ownerId);

  for (const nation of Object.values(state.nations)) {
    if (nation.defeated) continue;
    if (humanNationIds.has(nation.id)) {
      refreshActiveCharacters(nation);
      continue;
    }
    const provinces = provincesByOwner.get(nation.id);
    if (!provinces?.length) continue;

    nation.resources.influence = Math.min(nation.resources.influence + 3, 100);

    // A departing ruler may still have a full batch of unanswered events.
    const draws = state.pendingEvents.some(entry => entry.nationId === nation.id)
      ? [] : rollEvents(nation, state, rng, 1, eventAvailability, provinces, 'ai');
    for (const eventId of draws) {
      const event = EVENT_BY_ID[eventId];
      if (!event) continue;
      const optionIndex = aiChooseOption(event, rng, nation);
      const option = event.options[optionIndex];
      if (option) applyEffect(nation, option.effects, state, eventAvailability);
      recordEvent(state, nation.id, eventId, optionIndex, eventAvailability);
    }
    resolvePendingEventsForAI(nation, state, rng, undefined, eventAvailability);

    if (state.turn % 10 === 0) {
      for (const key of Object.keys(nation.tendency) as (keyof typeof nation.tendency)[]) {
        nation.tendency[key] = clamp(nation.tendency[key] - 2, 0, 100);
      }
    }
    refreshActiveCharacters(nation);
  }
  // A change of controller cannot freeze or restart a government transition.
  for (const nation of Object.values(state.nations)) {
    if (!nation.defeated && nation.govTransitionTurns && nation.govTransitionTurns > 0) nation.govTransitionTurns--;
  }
}
