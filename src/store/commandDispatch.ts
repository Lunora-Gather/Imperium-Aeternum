import type { GameState } from '../types/game';
import type { GameActionResult } from '../gameplay/actions';
import { playerCommands, type PlayerActions, type CommandCategory } from '../gameplay/playerCommands';
import type { SharedWorldInstance } from '../shared-world/types';
import type { GameStore, StoreSet } from './gameStore';
import { currentSharedSession, enqueueSharedCommand, projectedSharedState, recordSharedOrderFailure, useSharedWorldSessionStore } from './sharedWorldSessionStore';

type SharedAction = { commandType: CommandCategory; action: string; args: unknown[] };

export function bindPlayerActions(get: () => GameStore, set: StoreSet): PlayerActions {
  const commands = playerCommands(() => !!useSharedWorldSessionStore.getState().session);
  // Object.entries erases the key/argument pairing. Each closure forwards its
  // own tuple unchanged to the same handler for local execution and replay.
  return Object.fromEntries(Object.entries(commands).map(([key, { commandType, action, invoke }]) => [
    key, (...args: unknown[]) => {
      if (key === 'setStrategyFocus' && (get().state.strategyFocus ?? 'balance') === args[0]) return;
      const applied = commitAction(get, set, state => invoke(state, args), { commandType, action, args });
      if (key !== 'setStrategyFocus' && key !== 'setTaxRate') return applied;
    },
  ])) as PlayerActions;
}

function commitAction(get: () => GameStore, set: StoreSet, apply: (state: GameState) => GameActionResult, sharedAction: SharedAction): boolean {
  const session = useSharedWorldSessionStore.getState().session;
  const state = get().state;
  if (session && state.nations[session.nationId]?.defeated) return false;
  if (state.victory.type && !session) {
    get().logMsg('本局已结束，请查看结局或读取存档。');
    return false;
  }
  const result = apply(state);
  if (result.ok) {
    const ended = result.state.victory.type && !session;
    set({ state: result.state, ...(ended && { pendingTab: 'dashboard' }) });
  }
  result.messages.forEach((message) => get().logMsg(message));
  if (result.ok && session) {
    void enqueueSharedCommand(session, async (current) => {
      const applySnapshot = (res: { world: SharedWorldInstance; state: GameState; ready?: boolean }) => {
        const state = useSharedWorldSessionStore.getState().update(res.world, res.state, res.ready);
        if (state) set({ state, ...(state.turn > current.turn && { justProcessedTurn: true }) });
      };
      try {
        const { submitSharedWorldAction } = await import('../services/appwrite/sharedWorldService');
        if (!currentSharedSession(current)) return;
        const response = await submitSharedWorldAction(current.worldId, current.nationId, current.revision, sharedAction.commandType, sharedAction.action, sharedAction.args);
        if (!currentSharedSession(current)) return;
        applySnapshot(response);
      } catch (error) {
        if (!currentSharedSession(current)) return;
        get().logMsg(error instanceof Error ? `共享行动未同步：${error.message}` : '共享行动同步失败');
        try {
          const { enterSharedWorld } = await import('../services/appwrite/sharedWorldService');
          if (!currentSharedSession(current)) return;
          const refreshed = await enterSharedWorld(current.worldId, current.nationId);
          if (!currentSharedSession(current)) return;
          applySnapshot(refreshed);
        } catch {
          const confirmed = currentSharedSession(current);
          if (confirmed) set({ state: projectedSharedState(confirmed.state) });
        } finally {
          recordSharedOrderFailure(current);
        }
      }
    }, 'order', apply).catch(error => { if (currentSharedSession(session)) get().logMsg(error.message); });
  }
  return result.ok;
}
