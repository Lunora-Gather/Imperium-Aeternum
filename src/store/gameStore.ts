import { queueCloudSaveUpload } from '../gameplay/cloudSyncCoordinator';
// Imperium Aeternum — 安全主状态层
// 目标：保留页面接口，降低大文件维护风险，避免选国/回退/行动点状态卡死。

import { create } from 'zustand';
import type { GameState, TurnReport } from '../types/game';
import { createInitialState } from '../engine/init';
import { hasSave, clearAllSaves, saveGameToSlot, loadSlotCheckpoint, slotStorageValue, deleteSlot, type ExpectedSlot, type SlotSaveResult, type snapshotSaveList } from './persistence';
import { createScenarioState } from '../gameplay/createScenarioState';
import { advanceTurnPipeline, prepareGameState } from '../gameplay/turnPipeline';
import type { PlayerActions } from '../gameplay/playerCommands';
import { bindPlayerActions } from './commandDispatch';
import { sharedNationView } from '../shared-world/nationView';
import { findScenario, type ScenarioId } from '../data/scenarios';
import { currentSharedSession, enqueueSharedCommand, pendingSharedOrders, sharedOrderFailures, useSharedWorldSessionStore } from './sharedWorldSessionStore';
export { SCENARIOS } from '../data/scenarios';
export type { ScenarioDef, ScenarioId } from '../data/scenarios';

export interface GameStore extends PlayerActions {
  state: GameState;
  log: string[];
  logSeq: number;
  justProcessedTurn: boolean;
  scene: 'menu' | 'playing';
  returnTab: string | null;
  setReturnTab: (t: string | null) => void;
  pendingProvinceId: string | null;
  setPendingProvince: (id: string | null) => void;
  pendingTab: string | null;
  jumpToTab: (tab: string) => void;
  consumePendingTab: () => void;
  startScenario: (id: ScenarioId, nationId?: string) => void;
  startWithNation: (nationId: string) => void;
  startSharedWorld: (state: GameState, nationId: string, worldName: string) => void;
  backToMenu: () => void;
  newGame: () => void;
  load: () => boolean;
  save: () => SlotSaveResult;
  clearSave: () => void;
  hasSave: () => boolean;
  saveToSlot: (slot: number, expectedRaw?: ExpectedSlot) => SlotSaveResult;
  loadFromSlot: (slot: number, expectedStored?: string | null) => boolean;
  deleteSlotSave: (slot: number, expectedRaw?: ExpectedSlot) => void;
  nextTurn: () => TurnReport | null;
  continueLegacy: () => boolean;
  clearTurnFlag: () => void;
  logMsg: (msg: string) => void;
}

let pendingScenario: { id: ScenarioId; seed: number } | null = null;
function log(get: () => GameStore, msg: string) { get().logMsg(msg); }

export type StoreSet = (partial: Partial<GameStore> | ((state: GameStore) => Partial<GameStore>)) => void;
let autoVersion: string | null = null;
let ownsAutoSlot = false;
const checkpoints = new WeakMap<GameState, { slot: number; stored: string }>();
const clearedAutosaves = new WeakSet<GameState>();

function beginLocalCampaign() {
  ownsAutoSlot = false;
  try { autoVersion = slotStorageValue(0); } catch { autoVersion = null; }
}

function rememberCheckpoint(state: GameState, slot: number, stored: string) {
  checkpoints.set(state, { slot, stored });
  if (slot === 0) {
    clearedAutosaves.delete(state);
    autoVersion = stored;
    ownsAutoSlot = true;
  }
}

function deleteCampaignSlot(slot: number, expected?: ExpectedSlot): boolean {
  if (!deleteSlot(slot, expected)) return false;
  if (slot === 0) {
    autoVersion = null;
    ownsAutoSlot = false;
    clearedAutosaves.add(useGameStore.getState().state);
  }
  return true;
}

export function clearCampaignSaves(snapshot: ReturnType<typeof snapshotSaveList>): boolean {
  return clearAllSaves(snapshot, deleteCampaignSlot);
}

function saveLocalSlot(get: () => GameStore, slot: number, successLabel?: string, expectedRaw?: ExpectedSlot): SlotSaveResult {
  if (useSharedWorldSessionStore.getState().session) {
    const error = '共享版图由服务器自动保存，无需手动存档';
    log(get, error);
    return { ok: false, error };
  }
  const state = get().state;
  const result = saveGameToSlot(state, slot, expectedRaw);
  if (result.ok) {
    rememberCheckpoint(state, slot, result.stored);
    queueCloudSaveUpload(slot, result);
    if (successLabel) log(get, `${successLabel}（${result.sizeKB}KB）`);
  } else {
    log(get, result.error);
  }
  return result;
}

function autoSaveCampaign(get: () => GameStore) {
  if (autoVersion !== null && !ownsAutoSlot) {
    log(get, '已保留原自动档，请在存档页保存当前战役。');
    return;
  }
  saveLocalSlot(get, 0, undefined, { stored: autoVersion });
}

function restoreLocalSlot(get: () => GameStore, set: StoreSet, slot?: number, expectedStored?: string | null): boolean {
  if (useSharedWorldSessionStore.getState().session && pendingSharedOrders() > 0) {
    log(get, '共享操作正在提交，请等待确认后再读档。');
    return false;
  }
  const checkpoint = loadSlotCheckpoint(slot ?? 0, expectedStored);
  if (!checkpoint) {
    log(get, '读档失败：存档不存在或损坏');
    return false;
  }
  const { state, stored } = checkpoint;
  beginLocalCampaign();
  rememberCheckpoint(state, slot ?? 0, stored);
  useSharedWorldSessionStore.getState().leave();
  pendingScenario = null;
  const message = slot === undefined ? '读档成功' : `已读取槽位 ${slot} 存档`;
  set({ state, scene: 'playing', pendingProvinceId: null, returnTab: null, pendingTab: state.victory.type ? 'dashboard' : null, log: [message], logSeq: get().logSeq + 1, justProcessedTurn: false });
  return true;
}

function hasCurrentCheckpoint(state: GameState): boolean {
  const saved = checkpoints.get(state);
  try { return !!saved && slotStorageValue(saved.slot) === saved.stored; }
  catch { return false; }
}

export function saveCampaignForExit(): string | null {
  if (hasCurrentCheckpoint(useGameStore.getState().state)) return null;
  const result = saveLocalSlot(useGameStore.getState, 0, '已存档', { stored: autoVersion });
  return result.ok ? null : result.error;
}

export function checkpointBeforeUnload(): boolean {
  const { scene, state } = useGameStore.getState();
  if (scene !== 'playing') return true;
  if (useSharedWorldSessionStore.getState().session) return pendingSharedOrders() === 0;
  try {
    if (hasCurrentCheckpoint(state)) return true;
    if (clearedAutosaves.has(state)) return false;
    const stored = slotStorageValue(0);
    if (stored !== autoVersion || (stored !== null && (!ownsAutoSlot || state.victory.type?.startsWith('fail')))) return false;
    return saveLocalSlot(useGameStore.getState, 0, undefined, { stored }).ok;
  } catch { return false; }
}

export function watchCampaignExit() {
  const beforeUnload = (event: BeforeUnloadEvent) => {
    if (!checkpointBeforeUnload()) { event.preventDefault(); event.returnValue = ''; }
  };
  const onVisibility = () => { if (document.hidden) checkpointBeforeUnload(); };
  window.addEventListener('beforeunload', beforeUnload);
  window.addEventListener('pagehide', checkpointBeforeUnload);
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    window.removeEventListener('beforeunload', beforeUnload);
    window.removeEventListener('pagehide', checkpointBeforeUnload);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}


export const useGameStore = create<GameStore>((set, get) => ({
  state: createInitialState(), log: [], logSeq: 0, justProcessedTurn: false, scene: 'menu',
  returnTab: null, pendingProvinceId: null, pendingTab: null,
  setReturnTab: (returnTab) => set({ returnTab }),
  setPendingProvince: (pendingProvinceId) => set({ pendingProvinceId }),
  jumpToTab: (pendingTab) => set({ pendingTab }),
  consumePendingTab: () => set({ pendingTab: null }),
  startScenario: (id, nationId) => {
    const scenario = findScenario(id);
    const seed = pendingScenario?.id === id ? pendingScenario.seed : Math.floor(Math.random() * 1e9);
    if (scenario.needsNationPick && !nationId) {
      pendingScenario = { id, seed };
      log(get, `已选剧本：${scenario.name}，请选择你的邦国`);
      return;
    }
    if (nationId && !scenario.playableNations?.some((nation) => nation.id === nationId)) {
      log(get, '该邦国不在当前剧本中，请重新选择。');
      return;
    }
    const state = createScenarioState(scenario, seed, nationId);
    if (nationId && state.playerNationId !== nationId) {
      log(get, '该邦国不在当前剧本中，请重新选择。');
      return;
    }
    beginLocalCampaign();
    pendingScenario = null;
    useSharedWorldSessionStore.getState().leave();
    set({
      state: prepareGameState(state), scene: 'playing', justProcessedTurn: false,
      pendingTab: null, pendingProvinceId: null, returnTab: null,
      log: [nationId ? `新游戏开始：${scenario.name} · 你执掌 ${state.nations[nationId].name} · 第 1 年` : `新游戏开始：${scenario.name} · 第 1 年`],
      logSeq: get().logSeq + 1,
    });
  },
  startWithNation: (nationId) => {
    if (pendingScenario) get().startScenario(pendingScenario.id, nationId);
  },
  startSharedWorld: (state, nationId, worldName) => {
    pendingScenario = null;
    set({ state: sharedNationView(state, nationId), scene: 'playing', log: [`已进入共享版图：${worldName} · 你执掌 ${state.nations[nationId]?.name ?? nationId}`], logSeq: get().logSeq + 1, justProcessedTurn: false, pendingTab: null, pendingProvinceId: null, returnTab: null });
  },
  backToMenu: () => {
    pendingScenario = null;
    useSharedWorldSessionStore.getState().leave();
    set({ scene: 'menu', log: [], pendingTab: null, pendingProvinceId: null, returnTab: null, justProcessedTurn: false });
  },
  newGame: () => get().startScenario('classic'),
  load: () => restoreLocalSlot(get, set),
  save: () => saveLocalSlot(get, 0, '已存档', { stored: autoVersion }),
  clearSave: () => log(get, deleteCampaignSlot(0, { stored: autoVersion }) ? '已删档' : '删除失败，请刷新存档体检。'),
  hasSave: () => hasSave(),
  saveToSlot: (slot, expectedRaw) => saveLocalSlot(get, slot, slot === 0 ? '自动存档' : `已存档到槽位 ${slot}`, expectedRaw),
  loadFromSlot: (slot, expectedStored) => restoreLocalSlot(get, set, slot, expectedStored),
  deleteSlotSave: (slot, expectedRaw) => log(get, deleteCampaignSlot(slot, expectedRaw) ? `已删除槽位 ${slot} 存档` : '删除失败，请刷新存档体检。'),
  nextTurn: () => {
    const cur = get().state;
    const session = useSharedWorldSessionStore.getState().session;
    if (session ? cur.nations[session.nationId]?.defeated : cur.victory.type) return null;
    if (cur.pendingEvents.some((pending) => pending.nationId === cur.playerNationId)) {
      log(get, '请先处理待决事件');
      return null;
    }
    if (session) {
      const voting = useSharedWorldSessionStore.getState().voting;
      if (voting?.id === session.id && voting.turn === session.turn) return null;
      useSharedWorldSessionStore.setState({ voting: session });
      const failuresAtConfirmation = sharedOrderFailures();
      void enqueueSharedCommand(session, async () => {
        if (sharedOrderFailures() !== failuresAtConfirmation) {
          log(get, '有行动未获确认，请核对当前版图后重新准备。');
          return;
        }
        const { useSharedWorldStore } = await import('./sharedWorldStore');
        if (!currentSharedSession(session)) return;
        const state = await useSharedWorldStore.getState().setReady();
        if (!currentSharedSession(session)) return;
        if (state) set({ state, justProcessedTurn: state.turn > session.turn });
        const message = useSharedWorldStore.getState().message;
        if (message) log(get, message);
      }).catch(error => { if (currentSharedSession(session)) log(get, error.message); }).finally(() => {
        if (useSharedWorldSessionStore.getState().voting === session) useSharedWorldSessionStore.setState({ voting: null });
      });
      return null;
    }
    const result = advanceTurnPipeline(cur);
    set({ state: result.state, justProcessedTurn: true });
    if (result.report.warnings.length) log(get, result.report.warnings.join('; '));
    result.notes.forEach((note) => log(get, note));
    log(get, `进入第 ${result.state.turn + 1} 年`);
    if (result.state.victory.type?.startsWith('win') || (!result.state.victory.type && result.state.turn > 0 && result.state.turn % 10 === 0)) {
      autoSaveCampaign(get);
    }
    return result.report;
  },
  continueLegacy: () => {
    const current = get().state;
    if (!current.victory.type?.startsWith('win') || useSharedWorldSessionStore.getState().session) return false;
    const state = prepareGameState({ ...current, victory: { type: null }, legacyMode: true });
    set({ state, justProcessedTurn: false });
    log(get, '已进入传世经营，不再重复判定胜利');
    autoSaveCampaign(get);
    return true;
  },
  clearTurnFlag: () => set({ justProcessedTurn: false }),
  ...bindPlayerActions(get, set),
  logMsg: (msg) => set((s) => ({ log: [...s.log.slice(-30), msg], logSeq: s.logSeq + 1 })),
}));
