import { createWorldState } from '../src/engine/init';
import { addChronicle, CHRONICLE_MAX, personalChronicleOwner } from '../src/engine/chronicle';
import { normalizePendingEvents } from '../src/gameplay/stateHygiene';
import { sharedNationView } from '../src/shared-world/nationView';
import { legacyOceanCapital, restoreCapitalTerrain } from '../src/engine/worldgen';
import { setProvincePopulation } from '../src/engine/provincePopulation';
import { derivePolicyMods } from '../src/engine/politics';
import { processTurn } from '../src/engine/turn';
import type { GameState } from '../src/types/game';
import { playerCommands } from '../src/gameplay/playerCommands';

export { sharedNationView };
export { buildWorldTickPlan, isWorldDue, wasWorldActiveDuringWindow } from '../src/shared-world/worldClock';

export function prepareSharedSnapshot(state: GameState): GameState {
  const next = { ...state };
  normalizePendingEvents(next);
  for (const province of Object.values(state.provinces)) {
    const oceanCapital = legacyOceanCapital(state, province);
    if (!oceanCapital && province.classes?.length && province.classes.every(group => group.weight !== undefined)) continue;
    if (next.provinces === state.provinces) next.provinces = { ...state.provinces };
    const restored = { ...province, classes: (province.classes ?? []).map(group => ({ ...group })) };
    if (oceanCapital) restoreCapitalTerrain(restored);
    setProvincePopulation(restored, province.population);
    next.provinces[province.id] = restored;
  }
  for (const nation of Object.values(state.nations)) {
    if (!nation.activePolicies?.some(policy => policy.policyId === 'crop_rotation') || nation.policyMods?.foodOutputMod !== undefined) continue;
    if (next.nations === state.nations) next.nations = { ...state.nations };
    next.nations[nation.id] = { ...nation, policyMods: derivePolicyMods(nation) };
  }
  if (!next.sharedChronicles) {
    next.chronicle = [];
    next.sharedChronicles = {};
    for (const entry of state.chronicle ?? []) {
      const owner = entry.kind === 'founding'
        ? Object.values(state.nations).find((n) => entry.title === `${n.name} 立国`)?.id
        : undefined;
      if (personalChronicleOwner(entry) || owner) addChronicle(next, owner ? { ...entry, actorId: owner } : entry);
      else next.chronicle.push(entry);
    }
  }
  return next;
}

export function sharedRulerSnapshot(state: GameState, nationId: string): GameState {
  const { sharedFocuses, sharedHistories, sharedChronicles, ...view } = sharedNationView(state, nationId);
  view.chronicle = [...state.chronicle, ...(sharedChronicles?.[nationId] ?? [])]
    .sort((a, b) => a.turn - b.turn).slice(-CHRONICLE_MAX);
  view.triggeredEvents = view.triggeredEvents.filter(entry => entry.nationId === nationId);
  view.eventCooldowns = view.eventCooldowns.filter(entry => entry.nationId === nationId);
  view.pendingEvents = state.pendingEvents.filter((entry) => entry.nationId === nationId);
  const options = state.pendingEventOptions;
  view.pendingEventOptions = options?.nationId === nationId ? options : null;
  return view;
}

type ActionPayload = { action?: string; args?: unknown[] };
const commands = new Map(Object.values(playerCommands(() => true)).map(command => [command.action, command]));

export function assertCommandCategory(commandType: string, action: string) {
  const command = commands.get(action);
  if (!command || command.commandType !== commandType) throw new Error('共享行动类别与操作不匹配');
  return action;
}

export function createSharedWorldSnapshot(): GameState {
  return prepareSharedSnapshot(createWorldState(20260722));
}

function workingNationView(state: GameState, nationId: string) {
  return sharedNationView(state.sharedChronicles ? state : prepareSharedSnapshot(state), nationId);
}

export function applySharedWorldCommand(state: GameState, nationId: string, payload: ActionPayload): { state: GameState; messages: string[] } {
  if (!state.nations[nationId] || state.nations[nationId].defeated) throw new Error('国家不存在或已经覆亡');
  const command = commands.get(payload.action ?? '');
  if (!command) throw new Error('不支持的共享版图行动');
  const args = payload.args === undefined ? [] : payload.args;
  if (!Array.isArray(args) || args.length !== command.kinds.length || command.kinds.some((kind, i) =>
    typeof args[i] !== kind || (kind === 'number' && !Number.isFinite(args[i])))) {
    throw new Error('共享版图行动参数无效');
  }
  const working = workingNationView(structuredClone(state), nationId);
  const result = command.invoke(working, args);
  if (!result.ok && command.action === 'resolve_event') throw new Error('事件不存在或已经处理');
  if (!result.ok) throw new Error(result.messages.join('；') || '行动执行失败');
  return { state: result.state, messages: result.messages };
}

export function advanceSharedWorld(state: GameState, humanNationIds: string[]): GameState {
  const rulers = [...new Set(humanNationIds)].filter((id) => state.nations[id] && !state.nations[id].defeated).sort();
  const reference = rulers[0] ?? Object.values(state.nations).find((n) => !n.defeated)?.id;
  if (!reference) throw new Error('版图已无存续国家');
  const view = workingNationView(state, reference);
  return processTurn(view, { humanNationIds: rulers, sharedWorld: true }).state;
}
