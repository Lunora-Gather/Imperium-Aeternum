import { bilateralMemory } from '../engine/diplomaticHistory';
import type { DiplomaticMemoryIncident, GameState } from '../types/game';
export { recordDiplomaticIncident } from '../engine/diplomaticHistory';

export interface DiplomaticMemoryBrief {
  attitude: 'grateful' | 'guarded' | 'hostile' | 'neutral';
  label: string;
  score: number;
  summary: string;
  recent: DiplomaticMemoryIncident[];
}

export function getDiplomaticMemoryBrief(state: GameState, observerId: string, actorId = state.playerNationId): DiplomaticMemoryBrief {
  const { recent, score: rounded } = bilateralMemory(state, observerId, actorId);
  const latest = recent[recent.length - 1];
  if (rounded >= 18) return { attitude: 'grateful', label: '记得善意', score: rounded, summary: `近期的善意仍在影响其判断：${latest?.summary ?? '双方往来顺利'}。`, recent };
  if (rounded <= -35) return { attitude: 'hostile', label: '牢记敌意', score: rounded, summary: `其决策仍受旧怨驱动：${latest?.summary ?? '双方存在严重冲突'}。`, recent };
  if (rounded <= -10) return { attitude: 'guarded', label: '保持戒备', score: rounded, summary: `其仍对近期行为有所顾虑：${latest?.summary ?? '信任尚未恢复'}。`, recent };
  return { attitude: 'neutral', label: recent.length ? '旧事渐淡' : '暂无旧账', score: rounded, summary: recent.length ? '近期往来的影响正在消退，新的行动会改变其判断。' : '双方尚未留下足以影响长期判断的重大往来。', recent };
}
