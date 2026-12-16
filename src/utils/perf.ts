// DEC-015. Each simulation has its own clock. Timings never enter saves or replays.
export function createPhaseProfiler<Phase extends string>(now = () => performance.now()) {
  const samples = new Map<Phase, number[]>();
  let start = 0;
  return {
    samples,
    begin(turnStart: number) { start = turnStart; },
    record(phase: Phase) {
      const end = now();
      if (!samples.has(phase)) samples.set(phase, []);
      samples.get(phase)!.push(end - start);
      start = end;
    },
  };
}
