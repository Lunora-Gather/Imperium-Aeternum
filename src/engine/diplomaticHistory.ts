import { clamp } from '../utils/math';
import type { AIMemoryEntry, DiplomaticMemoryIncident, GameState } from '../types/game';

// Keep each counterpart's four most recent exchanges. The opening border pact
// also checks for espionage throughout its term, even after later goodwill.
export function recentIncidents(incidents: DiplomaticMemoryIncident[] | undefined, turn: number) {
  if (!Array.isArray(incidents)) return [];
  const counts = new Map<string, number>();
  const spies = new Set<string>();
  const kept: DiplomaticMemoryIncident[] = [];
  for (let i = incidents.length - 1; i >= 0; i--) {
    const entry = incidents[i];
    if (!entry || !Number.isFinite(entry.impact) || !Number.isInteger(entry.turn)
      || entry.turn > turn || turn - entry.turn > 30) continue;
    const actor = entry.actorId;
    const count = counts.get(actor) ?? 0;
    const spy = entry.kind === 'espionage' && !spies.has(actor);
    if (count >= 4 && !spy) continue;
    if (spy) spies.add(actor);
    kept.push(entry);
    counts.set(actor, count + 1);
  }
  return kept.reverse();
}

function ensureMemory(state: GameState, nationId: string): AIMemoryEntry {
  state.aiMemory ??= {};
  return state.aiMemory[nationId] ??= { rivalScore: 0, partnerScore: 0, watchScore: 0, lastUpdated: state.turn };
}

// Record an actual cession, not a projected victory or a battle in progress.
export function rememberCession(state: GameState, provinceId: string, from: string, to: string) {
  const winner = state.aiMemory?.[to]?.territory;
  if (winner?.revengeProvinceId === provinceId) delete winner.revengeProvinceId;
  if (winner?.desiredProvinceId === provinceId) delete winner.desiredProvinceId;
  const loser = ensureMemory(state, from);
  const territory = loser.territory ??= { pressure: 0, lastUpdated: state.turn };
  territory.revengeProvinceId = provinceId;
  territory.pressure = Math.max(territory.pressure, 70);
  territory.lastUpdated = loser.lastUpdated = state.turn;
}

export function recordDiplomaticIncident(
  state: GameState,
  observerId: string,
  actorId: string,
  kind: DiplomaticMemoryIncident['kind'],
  impact: number,
  summary: string,
): void {
  const memory = ensureMemory(state, observerId);
  const incident: DiplomaticMemoryIncident = {
    actorId,
    kind,
    impact: Math.max(-30, Math.min(30, Math.round(impact))),
    turn: state.turn,
    summary,
  };
  const previous = Array.isArray(memory.incidents) ? memory.incidents : [];
  memory.incidents = recentIncidents([...previous, incident], state.turn);
  memory.lastUpdated = state.turn;
  if (impact < 0) {
    memory.rivalId = actorId;
    memory.rivalScore = Math.min(100, Math.max(memory.rivalScore, Math.abs(impact) * 2.5));
  } else {
    memory.partnerId = actorId;
    memory.partnerScore = Math.min(100, Math.max(memory.partnerScore, impact * 2.5));
  }
}

export function bilateralMemory(state: GameState, observer: string, actor: string) {
  const incidents = state.aiMemory?.[observer]?.incidents;
  if (!Array.isArray(incidents) || !incidents.length) return { recent: [], score: 0 };
  const recent = incidents
    .filter(e => e?.actorId === actor && e.turn <= state.turn && state.turn - e.turn <= 30 && Number.isFinite(e.impact))
    .slice(-4);
  const score = recent.reduce((sum, e) => sum + e.impact * (1 - (state.turn - e.turn) / 40), 0);
  return { recent, score: clamp(Math.round(score), -100, 100) };
}
