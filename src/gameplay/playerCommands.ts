import type { GameState, StrategyFocusId } from '../types/game';
import type { GameActionResult } from './actions';
import { resolvePendingEventChoice } from './pendingEventResolution';
import {
  appeaseFactionAction,
  buildAction,
  culturalExportAction,
  conveneDiplomaticSummitAction,
  declareWarAction,
  demolishBuildingAction,
  developProvinceAction,
  dynasticMarriageAction,
  embargoTradeRouteAction,
  enactLawAction,
  enactPolicyAction,
  espionageAction,
  establishTradeRouteAction,
  formAllianceAction,
  formTradeAction,
  improveRelationAction,
  makePeaceAction,
  moveArmyAction,
  negotiateRebellionAction,
  recruitAction,
  researchAction,
  setTaxRateAction,
  suppressRebellionAction,
  upgradeBuildingAction,
} from './actions';

export type CommandCategory = 'domestic_action' | 'diplomatic_action' | 'military_action';
type Argument = string | number;
type ArgKinds<A extends Argument[]> = { [K in keyof A]: A[K] extends number ? 'number' : 'string' };

// The handler defines the local API. The tuple checks the wire arity and primitive
// types at compile time. Domain checks (including enum values) stay in the handler.
function category(commandType: CommandCategory) {
  return <A extends Argument[]>(
    action: string, run: (state: GameState, ...args: A) => GameActionResult, ...kinds: ArgKinds<A>
  ) => ({
    commandType, action, run, kinds,
    // Store callers are typed. The gateway checks kinds before invoking a command.
    invoke: (state: GameState, args: unknown[]) => run(state, ...args as A),
  });
}

const domestic = category('domestic_action');
const diplomatic = category('diplomatic_action');
const military = category('military_action');
const text = 'string';
const numberArg = 'number';

const FOCUS_LABELS: Record<StrategyFocusId, string> = { balance: '均衡', stability: '安民', prosperity: '富国', military: '强军', diplomacy: '睦邻', reform: '改革' };

function setFocus(state: GameState, focus: StrategyFocusId): GameActionResult {
  if (!Object.prototype.hasOwnProperty.call(FOCUS_LABELS, focus)) {
    return { state, ok: false, messages: ['国策焦点无效'] };
  }
  const next = { ...state, strategyFocus: focus };
  if (state.sharedFocuses) next.sharedFocuses = { ...state.sharedFocuses, [state.playerNationId]: focus };
  return { state: next, ok: true, messages: [state.sharedFocuses ? '国策焦点已更新' : `国策焦点改为：${FOCUS_LABELS[focus]}`] };
}

function resolveEvent(state: GameState, eventId: string, optionIndex: number): GameActionResult {
  const result = resolvePendingEventChoice(state, state.playerNationId, eventId, optionIndex);
  return {
    ok: result.resolved,
    state: result.state,
    messages: result.resolved ? [`事件 ${result.eventTitle}：选择「${result.optionText}」`] : [],
  };
}

export function playerCommands(shared: () => boolean) {
  return {
    setStrategyFocus: domestic('set_strategy_focus', setFocus, text),
    setTaxRate: domestic('set_tax_rate', setTaxRateAction, numberArg),
    appeaseFaction: domestic('appease_faction', appeaseFactionAction, text),
    build: domestic('build', buildAction, text, text),
    recruit: military('recruit', recruitAction, text, numberArg),
    research: domestic('research', researchAction, text),
    improveRelation: diplomatic('improve_relation', improveRelationAction, text),
    formTrade: diplomatic('form_trade', formTradeAction, text),
    formAlliance: diplomatic('form_alliance', formAllianceAction, text),
    conveneDiplomaticSummit: diplomatic('summit', conveneDiplomaticSummitAction, text, text, text),
    espionage: diplomatic('espionage', espionageAction, text, text),
    dynasticMarriage: diplomatic('dynastic_marriage', dynasticMarriageAction, text),
    culturalExport: diplomatic('cultural_export', culturalExportAction, text),
    declareWar: military('declare_war', declareWarAction, text, text),
    makePeace: military('make_peace', (state: GameState, warId: string) => makePeaceAction(state, warId, shared()), text),
    moveArmy: military('move_army', moveArmyAction, text, text),
    enactPolicy: domestic('enact_policy', enactPolicyAction, text),
    enactLaw: domestic('enact_law', enactLawAction, text),
    establishTradeRoute: domestic('establish_trade_route', establishTradeRouteAction, text),
    embargoTradeRoute: domestic('embargo_trade_route', embargoTradeRouteAction, text),
    developProvince: domestic('develop_province', developProvinceAction, text, text),
    upgradeBuilding: domestic('upgrade_building', upgradeBuildingAction, text, text),
    demolishBuilding: domestic('demolish_building', demolishBuildingAction, text, text),
    suppressRebellion: domestic('suppress_rebellion', suppressRebellionAction),
    negotiateRebellion: domestic('negotiate_rebellion', negotiateRebellionAction),
    resolveEvent: domestic('resolve_event', resolveEvent, text, numberArg),
  };
}

export type PlayerCommands = ReturnType<typeof playerCommands>;
export type PlayerActions = {
  [K in keyof PlayerCommands]: PlayerCommands[K]['run'] extends (state: GameState, ...args: infer A) => GameActionResult
    ? (...args: A) => K extends 'setStrategyFocus' | 'setTaxRate' ? void : boolean
    : never;
};
