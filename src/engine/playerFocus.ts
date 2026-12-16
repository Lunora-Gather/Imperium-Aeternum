import type { GameState, StrategyFocusId } from '../types/game';
import { clamp } from '../utils/math';
import { provincesOf } from './init';

export function applyPlayerFocus(state: GameState, focus: StrategyFocusId, pid = state.playerNationId) {
  const player = state.nations[pid];
  if (!player) return { state, note: '' };
  const p = { ...player, resources: { ...player.resources }, government: { ...player.government } };
  const next = { ...state, nations: { ...state.nations, [pid]: p } };
  if (pid === state.playerNationId) next.strategyFocus = focus;
  const finish = (note: string) => ({ state: next, note });

  if (focus === 'balance') {
    p.resources.adminPt += 1;
    return finish('均衡国策：行政点 +1');
  }
  if (focus === 'stability' || focus === 'prosperity') {
    const owned = provincesOf(pid, state.provinces);
    const scale = clamp(owned.length, 1, 12);
    if (focus === 'stability') {
      p.government.stability = clamp(p.government.stability + 1);
      p.resources.gold -= Math.max(4, Math.round(scale * 1.5));
      next.provinces = { ...state.provinces };
      for (const prov of owned) {
        next.provinces[prov.id] = { ...prov, unrest: clamp(prov.unrest - 1), rebellionRisk: clamp(prov.rebellionRisk - 1) };
      }
      return finish('安民国策：安定 +1，地方不满下降');
    }
    p.resources.gold += 6 + scale * 3;
    p.resources.food += 8 + scale * 4;
    p.government.corruption = clamp(p.government.corruption + 0.5);
    return finish('富国国策：国库与粮储增长，腐败略升');
  }
  if (focus === 'military') {
    p.resources.supply += 8;
    p.warExhaustion = clamp(p.warExhaustion + 0.5);
    p.army = p.army.map(a => ({
      ...a, morale: clamp(a.morale + 1), training: clamp(a.training + 1), supply: clamp(a.supply + 2),
    }));
    return finish('强军国策：补给增长，军队士气与训练提升');
  }
  if (focus === 'diplomacy') {
    p.resources.influence += 4;
    next.relations = state.relations.map(r => r.from === pid || r.to === pid ? {
      ...r, relation: clamp(r.relation + 1, -100, 100), trust: clamp(r.trust + 0.5), threat: clamp(r.threat - 0.5),
    } : r);
    return finish('睦邻国策：影响力增加，周边关系略有改善');
  }
  p.resources.sciPt += 4;
  p.resources.adminPt += 1;
  p.government.stability = clamp(p.government.stability - 1);
  return finish('改革国策：科研与行政增长，短期安定承压');
}
