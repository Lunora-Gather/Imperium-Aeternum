import { createPhaseProfiler } from '../src/utils/perf';
import { createInitialState, createWorldState } from '../src/engine/init';
import { auditStateInvariants } from '../src/gameplay/stateInvariants';
import { resolvePendingEventChoice } from '../src/gameplay/pendingEventResolution';
import { type TurnPhase, advanceTurnPipeline, prepareGameState } from '../src/gameplay/turnPipeline';
import { analyzeCampaignReports } from '../src/gameplay/campaignHealth';
import type { GameState, TurnReport } from '../src/types/game';

interface SimulationCase {
  id: string;
  turns: number;
  create: (sample: number) => GameState;
  budgetMsPerTurn: number;
}

const args = process.argv.slice(2);
const legacyTurnsArg = args.find((arg) => /^\d+$/.test(arg));
const requestedTurns = Number(legacyTurnsArg);
const overrideTurns = Number.isSafeInteger(requestedTurns) && requestedTurns > 0 ? requestedTurns : null;
const samplesArg = args.find((arg) => arg.startsWith('--samples='));
const requestedSamples = Number(samplesArg?.split('=')[1] ?? 1);
const sampleCount = Number.isSafeInteger(requestedSamples) && requestedSamples > 0 ? requestedSamples : 1;
const cases: SimulationCase[] = [
  { id: 'classic', turns: overrideTurns ?? 20, create: () => createInitialState(), budgetMsPerTurn: 150 },
  { id: 'regional', turns: overrideTurns ?? 10, create: (sample) => createWorldState(9102 + sample, 'n_med_rome', ['mediterranean', 'europe_w', 'middle_east', 'africa_n']), budgetMsPerTurn: 600 },
  { id: 'world', turns: overrideTurns ?? 5, create: (sample) => createWorldState(9103 + sample, 'n_ea_qin'), budgetMsPerTurn: 1_200 },
];

function resolvePlayerQueue(state: GameState): GameState {
  let next = state;
  for (let guard = 0; guard < 20; guard += 1) {
    const pending = next.pendingEvents.find((entry) => entry.nationId === next.playerNationId);
    if (!pending) return next;
    const resolved = resolvePendingEventChoice(next, pending.nationId, pending.eventId, 0);
    if (!resolved.resolved) throw new Error(`${pending.eventId} 无法结算`);
    next = resolved.state;
  }
  throw new Error('玩家事件链超过 20 步，疑似循环');
}

function percentile(values: number[], ratio: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * ratio) - 1))];
}

for (const simulation of cases) {
  const measurements: number[] = [];
  const profiler = args.includes('--profile') ? createPhaseProfiler<TurnPhase | 'choices'>() : undefined;
  const runs = [];
  let slowestTurn = { sample: 0, turn: 0, ms: 0 };
  for (let sample = 0; sample < sampleCount; sample += 1) {
    let state = prepareGameState(simulation.create(sample));
    const startedAt = performance.now();
    let completedTurns = 0;
    let firstVictory: { type: string; turn: number } | null = null;
    const reports: TurnReport[] = [];
    for (; completedTurns < simulation.turns; completedTurns += 1) {
      // A stability run must cover the requested horizon. Record the first real
      // ending, then clear it only inside this synthetic stress harness.
      if (state.victory.type) {
        firstVictory ??= { type: state.victory.type, turn: state.turn };
        state = { ...state, victory: { type: null } };
      }
      const turnStart = performance.now();
      profiler?.begin(turnStart);
      const advanced = advanceTurnPipeline(state, profiler?.record);
      reports.push(advanced.report);
      state = resolvePlayerQueue(advanced.state);
      profiler?.record('choices');
      const ms = performance.now() - turnStart;
      measurements.push(ms);
      if (ms > slowestTurn.ms) slowestTurn = { sample: sample + 1, turn: state.turn, ms };
      const issues = auditStateInvariants(state);
      if (issues.length > 0) {
        throw new Error(`${simulation.id} 样本 ${sample + 1} 第 ${state.turn} 回合：${issues.map((issue) => `${issue.severity}/${issue.id} ${issue.detail}`).join('; ')}`);
      }
    }
    if (state.victory.type && !firstVictory) firstVictory = { type: state.victory.type, turn: state.turn };
    const elapsedMs = performance.now() - startedAt;
    runs.push({
      sample: sample + 1,
      turns: completedTurns,
      elapsedMs: Math.round(elapsedMs),
      nations: Object.keys(state.nations).length,
      provinces: Object.keys(state.provinces).length,
      firstVictory,
      finalStateKiB: Math.round(Buffer.byteLength(JSON.stringify(state), 'utf8') / 1024 * 10) / 10,
      campaignHealth: analyzeCampaignReports(reports),
    });
  }

  const p95 = percentile(measurements, 0.95);
  console.log(JSON.stringify({
    scenario: simulation.id,
    samples: sampleCount,
    measuredTurns: measurements.length,
    perTurnMs: {
      min: Math.round(percentile(measurements, 0)),
      avg: Math.round(measurements.reduce((sum, ms) => sum + ms, 0) / measurements.length),
      p50: Math.round(percentile(measurements, 0.5)),
      p95: Math.round(p95),
      max: Math.round(slowestTurn.ms),
    },
    slowestTurn: { ...slowestTurn, ms: Math.round(slowestTurn.ms) },
    phasesMs: profiler && Object.fromEntries([...profiler.samples].map(([phase, times]) => [phase, {
      avg: Number((times.reduce((sum, ms) => sum + ms, 0) / times.length).toFixed(2)),
      p95: Number(percentile(times, 0.95).toFixed(2)),
    }])),
    runs,
  }));
  if (p95 > simulation.budgetMsPerTurn) {
    throw new Error(`${simulation.id} P95 回合耗时 ${Math.round(p95)}ms，超过预算 ${simulation.budgetMsPerTurn}ms`);
  }
}
