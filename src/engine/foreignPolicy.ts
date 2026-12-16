import { bilateralMemory } from './diplomaticHistory';
import type { NationalCharacterId } from '../data/national-characters';
import type { PolicyId } from '../data/policies';
import type { AIFocusKind, DiplomaticAccord, DiplomaticRelation, GameState, Nation, SummitAgenda, SummitStance } from '../types/game';
import { clamp } from '../utils/math';

type Interest = 'markets' | 'harvest' | 'scholars' | 'court' | 'faith' | 'autonomy' | 'borders';
type Branch = 'agri' | 'admin' | 'culture' | 'mil';

function profile(interest: Interest, focus: AIFocusKind, research: Branch, policy: PolicyId, stance: SummitStance) {
  return { interest, focus, research, policy, stance };
}

// Permanent preferences do not grant the economic bonuses earned through play.
export const PROFILES = {
  balanced: profile('court', 'trade', 'admin', 'census', 'pragmatic'),
  commerce: profile('markets', 'trade', 'admin', 'merchant_guild', 'pragmatic'),
  maritime: profile('markets', 'trade', 'agri', 'infrastructure_plan', 'pragmatic'),
  mercantilist: profile('markets', 'trade', 'admin', 'merchant_guild', 'conciliatory'),
  technocracy: profile('scholars', 'research', 'admin', 'education_reform', 'pragmatic'),
  scholarly: profile('scholars', 'research', 'culture', 'education_reform', 'pragmatic'),
  welfare: profile('harvest', 'trade', 'agri', 'welfare', 'conciliatory'),
  religiosity: profile('faith', 'research', 'culture', 'state_religion', 'conciliatory'),
  militarism: profile('borders', 'expansion', 'mil', 'military_reform', 'firm'),
  expansionist: profile('borders', 'expansion', 'mil', 'infrastructure_plan', 'pragmatic'),
  authoritarian: profile('court', 'defense', 'mil', 'census', 'conciliatory'),
  centralization: profile('court', 'research', 'admin', 'census', 'pragmatic'),
  feudal: profile('court', 'defense', 'agri', 'land_privilege', 'conciliatory'),
  revolutionary: profile('autonomy', 'expansion', 'culture', 'civic_reform', 'firm'),
  isolationist: profile('autonomy', 'defense', 'agri', 'infrastructure_plan', 'conciliatory'),
} satisfies Record<NationalCharacterId, ReturnType<typeof profile>>;

export function nationalProfile(nation: Nation) {
  return Object.prototype.hasOwnProperty.call(PROFILES, nation.character) ? PROFILES[nation.character] : PROFILES.balanced;
}

// A founding concern distinguishes courts with the same constitutional character.
// Generated countries inherit their character and judge partners by actual conditions.
const interests: Record<string, Interest> = {
  n01: 'borders', n02: 'markets', n03: 'scholars', n04: 'court', n05: 'autonomy',
  n_med_rome: 'borders', n_med_carthage: 'markets', n_med_syracuse: 'scholars',
  n_me_persia: 'court', n_me_parthia: 'borders', n_ea_qin: 'borders', n_ea_han: 'scholars',
  n_sa_maurya: 'harvest', n_na_egypt: 'faith', n_na_carthage: 'markets',
  n_am_inca: 'harvest', n_am_aztec: 'faith', n_am_maya: 'scholars',
  n_ee_kievan: 'markets', n_ca_xiongnu: 'autonomy', n_we_frank: 'court', n_oc_srivijaya: 'harvest',
};

export function nationalInterest(nation: Nation): Interest {
  if (Object.prototype.hasOwnProperty.call(interests, nation.id)) return interests[nation.id];
  if (nation.character === 'balanced') {
    switch (nation.government.type) {
      case 'theocracy': case 'priest_king': return 'faith';
      case 'republic': case 'merchant_republic': return 'markets';
      case 'federation': case 'tribe': return 'autonomy';
      case 'empire': case 'junta': return 'borders';
    }
  }
  return nationalProfile(nation).interest;
}

// Markets reopen sooner. Courts that prize independence demand more repair.
export function treatyGap(nation: Nation, memory: number) {
  const interest = nationalInterest(nation);
  const floor = interest === 'markets' ? -13 : interest === 'autonomy' || interest === 'court' ? -5 : -9;
  return Math.max(0, floor - memory);
}

// A live nonaggression pact cushions mild border friction, never a breach of trust.
export function tradeRelationFloor(state: GameState, left: string, right: string) {
  return getActiveAccord(state, left, right, 'security') ? -10 : 0;
}

export function treatyObjection(state: GameState, targetId: string, visitorId: string) {
  const target = state.nations[targetId];
  return target && treatyGap(target, bilateralMemory(state, targetId, visitorId).score)
    ? '旧怨未解，先遣使或会谈修复关系' : null;
}

const priorities: Record<Interest, [SummitAgenda, string]> = {
  markets: ['trade', '商会要找有钱收货的买家。'],
  harvest: ['trade', '粮仓比国库重要，我们看重有余粮的伙伴。'],
  scholars: ['technology', '让学者带着新知识回来，互访才有意义。'],
  court: ['security', '我们更信任政局稳定、守得住承诺的朝廷。'],
  faith: ['normalization', '信仰相近容易交心，异乡来客先谈和解。'],
  autonomy: ['security', '互不干涉是底线，威胁越少越好。'],
  borders: ['security', '边境要安宁，邻国也得有守约的实力。'],
};

export function nationalPriority(nation: Nation) {
  return priorities[nationalInterest(nation)][1];
}

function partnerFit(state: GameState, nation: Nation, other: Nation, rel: DiplomaticRelation) {
  switch (nationalInterest(nation)) {
    case 'markets': return clamp(other.resources.gold / 80, 0, 16);
    case 'harvest': return clamp(other.resources.food / 60, 0, 16);
    case 'scholars': return Math.min(16, (other.tech.admin + other.tech.culture) * 3);
    case 'court': return (other.government.stability + other.government.legitimacy) / 12;
    case 'faith': {
      const belief = state.provinces[nation.capital]?.religion;
      return belief && belief === state.provinces[other.capital]?.religion ? 16 : 0;
    }
    case 'autonomy': return 16 - rel.threat * 0.35;
    case 'borders': return Math.min(16, other.army.reduce((sum, unit) => sum + unit.size, 0) / 60);
  }
}

export function pairMatches(a: string, b: string, left: string, right: string): boolean {
  return (a === left && b === right) || (a === right && b === left);
}

export function isAccordActive(state: GameState, accord: DiplomaticAccord): boolean {
  const left = state.nations[accord.partyA];
  const right = state.nations[accord.partyB];
  return accord.expiresTurn >= state.turn && !!left && !left.defeated && !!right && !right.defeated;
}

export function getActiveAccord(
  state: GameState,
  left: string,
  right: string,
  agenda?: SummitAgenda,
): DiplomaticAccord | undefined {
  return state.diplomaticAccords.find((accord) =>
    pairMatches(accord.partyA, accord.partyB, left, right)
    && isAccordActive(state, accord)
    && (!agenda || accord.agenda === agenda),
  );
}

export function partnerScore(state: GameState, nation: Nation, other: Nation, rel: DiplomaticRelation,
  memory = bilateralMemory(state, nation.id, other.id).score) {
  const pact = getActiveAccord(state, nation.id, other.id, 'security');
  // A mutual guarantee makes even a much larger neighbor a viable trading partner.
  return Math.round(rel.relation * 0.65 + rel.trust * 0.4 + (pact ? 16 : -rel.threat * 0.2) + memory
    + partnerFit(state, nation, other, rel) + (rel.treaty === 'trade' ? 45 : rel.treaty === 'alliance' ? 55 : 0));
}

export interface NegotiatingPosition {
  agenda: SummitAgenda;
  stance: SummitStance;
  reason: string;
  memory: number;
  fit: number;
}

export function negotiatingPosition(state: GameState, nation: Nation, visitor: Nation, rel: DiplomaticRelation, relation = rel.relation): NegotiatingPosition {
  const memory = bilateralMemory(state, nation.id, visitor.id).score;
  const fit = Math.round((partnerFit(state, nation, visitor, rel) - 8) / 2);
  let [agenda, reason] = priorities[nationalInterest(nation)];
  let stance = nationalProfile(nation).stance;
  const grievance = treatyGap(nation, memory);
  if (rel.treaty === 'truce' || relation < -20 || grievance) {
    agenda = 'normalization';
    if (grievance) stance = 'conciliatory';
    reason = grievance ? '旧账还没算清。先拿出和解的诚意。' : '先恢复往来，再谈更长远的事。';
  } else if (nation.atWar || nation.warExhaustion > 45) {
    agenda = 'security';
    reason = '眼下无暇两面应付，先约定互不侵犯。';
  } else if (nation.resources.gold < 60 || nation.resources.food < 80) {
    agenda = 'trade';
    stance = 'pragmatic';
    reason = '库藏告急，能尽快通商才是当务之急。';
  }
  // Once ties are already warm, a new normalization agreement is not an option.
  if (agenda === 'normalization' && relation >= 55 && rel.treaty !== 'truce') {
    agenda = 'security';
    reason = '已有交情，下一步是把互不侵犯写进约书。';
  }
  // Build on a live pact instead of proposing the same agreement twice.
  const covered = (topic: SummitAgenda) => getActiveAccord(state, nation.id, visitor.id, topic);
  if (rel.treaty !== 'truce' && covered(agenda)) {
    if (!covered('security')) {
      agenda = 'security';
      reason = '已有交情，下一步是把互不侵犯写进约书。';
    } else if (!covered('trade') && !grievance && relation >= 5) {
      agenda = 'trade';
      reason = '边境已有保障，现在可以谈通商了。';
    }
  }
  return { agenda, stance, reason, memory, fit };
}
