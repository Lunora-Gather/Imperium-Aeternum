import type { NationControl } from './types';

interface Schedule {
  status?: string;
  phase?: string;
  snapshotFileId?: string | null;
  pauseWhenEmpty?: boolean;
  planningDeadlineAt: string;
  planningWindowSeconds?: number;
}

type Activity = Partial<Pick<NationControl, 'claimedAt' | 'lastActiveAt'>>;

export function wasWorldActiveDuringWindow(world: Schedule, controls: readonly Activity[]) {
  if (!world.pauseWhenEmpty) return true;
  const deadline = Date.parse(world.planningDeadlineAt);
  const windowMs = Number(world.planningWindowSeconds) * 1000;
  if (!Number.isFinite(deadline) || !Number.isFinite(windowMs) || windowMs <= 0) return false;
  const openedAt = deadline - windowMs;
  return controls.some(c => Date.parse(c.lastActiveAt ?? c.claimedAt ?? '') >= openedAt);
}

function inPlanning(world: Schedule) {
  return world.status === 'active' && world.phase === 'planning' && !!world.snapshotFileId;
}

export function isWorldDue(world: Schedule, nowMs = Date.now()) {
  return inPlanning(world) && Date.parse(world.planningDeadlineAt) <= nowMs;
}

interface WorldTickContext {
  world: Schedule;
  /** The gateway has already removed expired leases and defeated nations. */
  living: readonly (Activity & Pick<NationControl, 'nationId'>)[];
  readyNationIds: ReadonlySet<string>;
  trigger: 'vote' | 'schedule';
  nowMs: number;
}

// Votes and reconnects must never act as the scheduler, even after the deadline.
export function buildWorldTickPlan({ world, living, readyNationIds, trigger, nowMs }: WorldTickContext) {
  const humanNationIds = living.map(c => c.nationId);
  const requiredCount = humanNationIds.length;
  const readyCount = humanNationIds.filter(id => readyNationIds.has(id)).length;
  const result = (shouldAdvance: boolean, reason: string) =>
    ({ shouldAdvance, reason, readyCount, requiredCount, humanNationIds });
  if (!inPlanning(world)) return result(false, 'world_inactive');
  if (trigger === 'schedule') {
    if (!isWorldDue(world, nowMs)) return result(false, 'not_due');
    if (!wasWorldActiveDuringWindow(world, living)) return result(false, 'empty_world');
    return result(true, 'deadline_reached');
  }
  if (!requiredCount) return result(false, 'empty_world');
  if (readyCount !== requiredCount) return result(false, 'waiting_for_players');
  return result(true, 'all_ready');
}
