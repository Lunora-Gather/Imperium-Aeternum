import { describe, expect, it } from 'vitest';
import { buildWorldTickPlan } from '../worldClock';

const world = {
  status: 'active', phase: 'planning', snapshotFileId: 's', pauseWhenEmpty: true,
  planningWindowSeconds: 3600, planningDeadlineAt: '2026-07-22T01:00:00Z',
};
const active = { nationId: 'rome', lastActiveAt: '2026-07-22T00:00:00Z' };
const away = { nationId: 'qin', lastActiveAt: '2026-07-20T00:00:00Z' };
const context = {
  world, living: [active, away], readyNationIds: new Set(['rome']), nowMs: Date.parse(world.planningDeadlineAt),
};
describe('shared-world clock', () => {
  it('pauses a scheduled world with no activity in this window', () => {
    expect(buildWorldTickPlan({ ...context, trigger: 'schedule', living: [away] })).toMatchObject({
      shouldAdvance: false, reason: 'empty_world',
    });
  });
  it('retains absent rulers and never substitutes a vote for them', () => {
    expect(buildWorldTickPlan({ ...context, trigger: 'vote' })).toMatchObject({
      shouldAdvance: false, readyCount: 1, requiredCount: 2, humanNationIds: ['rome', 'qin'],
    });
    expect(buildWorldTickPlan({ ...context, trigger: 'vote', readyNationIds: new Set(['rome', 'qin']) }).shouldAdvance).toBe(true);
  });
  it('lets only the scheduler advance a non-unanimous window at its deadline', () => {
    expect(buildWorldTickPlan({ ...context, trigger: 'schedule', nowMs: context.nowMs - 1 }).shouldAdvance).toBe(false);
    expect(buildWorldTickPlan({ ...context, trigger: 'schedule' })).toMatchObject({
      shouldAdvance: true, humanNationIds: ['rome', 'qin'], reason: 'deadline_reached',
    });
    const empty = { ...context, world: { ...world, pauseWhenEmpty: false }, living: [] };
    expect(buildWorldTickPlan({ ...empty, trigger: 'vote' }).shouldAdvance).toBe(false);
    expect(buildWorldTickPlan({ ...empty, trigger: 'schedule' }).shouldAdvance).toBe(true);
  });
});
