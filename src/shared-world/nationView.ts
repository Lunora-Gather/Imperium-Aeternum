import type { GameState } from '../types/game';

function scopeRecords<T extends { nationId?: string }>(entries: T[], owner: string) {
  return entries.some(e => !e.nationId)
    ? entries.map(e => e.nationId ? e : { ...e, nationId: owner })
    : entries;
}

export function sharedNationView(state: GameState, nationId: string): GameState {
  // Bind legacy records before changing perspective, even for a read-only view.
  const sharedHistories = state.sharedHistories ?? {};
  if (!state.sharedHistories) {
    for (const report of state.history) (sharedHistories[report.nationId] ??= []).push(report);
  }
  const sharedFocuses = state.sharedFocuses ?? { [state.playerNationId]: state.strategyFocus ?? 'balance' };
  const history = sharedHistories[nationId] ?? [];
  const lastReport = history[history.length - 1] ?? (state.lastReport?.nationId === nationId ? state.lastReport : null);
  return {
    ...state, playerNationId: nationId, history, lastReport, sharedFocuses, sharedHistories,
    triggeredEvents: scopeRecords(state.triggeredEvents, state.playerNationId),
    eventCooldowns: scopeRecords(state.eventCooldowns, state.playerNationId),
    strategyFocus: sharedFocuses[nationId] ?? 'balance',
    nations: Object.fromEntries(Object.entries(state.nations).map(([id, n]) =>
      [id, n.isPlayer === (id === nationId) ? n : { ...n, isPlayer: id === nationId }])),
  };
}
