import { RANDOM_SCENARIO_REGIONS, type ScenarioDef } from '../data/scenarios';
import { createInitialState, createWorldState } from '../engine/init';
import { openScenarioCouncil } from './campaignDecisions';

// Only new campaigns use these modifiers. Loading a save never replays them.
export function createScenarioState(scenario: ScenarioDef, seed: number, nationId?: string) {
  const regions = scenario.map === 'randomRegion'
    ? [...RANDOM_SCENARIO_REGIONS[seed % RANDOM_SCENARIO_REGIONS.length]]
    : scenario.regionFilter;
  const state = scenario.map === 'classic' ? createInitialState() : createWorldState(seed, nationId, regions);
  state.scenarioId = scenario.id;
  if (!scenario.opening) return state;
  openScenarioCouncil(state, scenario.opening);
  const limits = scenario.opening.pressure;
  if (limits) {
    const { resources, government } = state.nations[state.playerNationId];
    resources.gold = Math.min(resources.gold, limits.maxGold);
    resources.food = Math.min(resources.food, limits.maxFood);
    government.stability = Math.min(government.stability, limits.maxStability);
    government.legitimacy = Math.min(government.legitimacy, limits.maxLegitimacy);
    government.corruption = Math.max(government.corruption, limits.minCorruption);
    for (const province of Object.values(state.provinces)) {
      if (province.ownerId !== state.playerNationId) continue;
      province.unrest = Math.max(province.unrest, limits.minUnrest);
      province.rebellionRisk = Math.max(province.rebellionRisk, limits.minRebellionRisk);
    }
  }
  return state;
}
