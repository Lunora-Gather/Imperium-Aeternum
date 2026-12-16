import { availableTradeRoutes, settleEconomyPure, taxIncomeAtRate } from '../engine/economy';
import { provincesOf } from '../engine/init';
import type { EconomicReturns, GameState, PublicPledge } from '../types/game';

export const PLEDGE_EVENT = 'evt_public_pledge';
export const TAX_CEILING = 0.12;
export const PLEDGE_TURN = 2;
const kept = { tax: 'evt_tax_kept', trade: 'evt_trade_kept' };
const broken = 'evt_pledge_broken';
const outcomes = [kept.tax, kept.trade, broken];

function outcome({ kind, years }: PublicPledge) {
  const successes = years.filter(Boolean).length;
  if (successes >= 2) return kept[kind];
  if (years.length - successes >= 2) return broken;
}

export function pledgeMet(kind: PublicPledge['kind'], rate: number, returns?: EconomicReturns) {
  return kind === 'tax' ? rate <= TAX_CEILING
    : !!returns?.routes.some(row => row.gold > 0 || row.food > 0);
}

export function pledgeForecast(state: GameState) {
  const nation = state.nations[state.playerNationId];
  const provinces = provincesOf(nation.id, state.provinces);
  const current = taxIncomeAtRate(nation, provinces, nation.taxRate);
  const ceiling = taxIncomeAtRate(nation, provinces, TAX_CEILING);
  const deliveries = settleEconomyPure(nation, state, provinces).economicReturns;
  const costs = availableTradeRoutes(nation, state).filter(route => route.can).map(route => route.def.costGold);
  return {
    taxLoss: Math.max(0, Math.round(current - ceiling)),
    taxMet: pledgeMet('tax', nation.taxRate),
    tradeMet: pledgeMet('trade', nation.taxRate, deliveries),
    openingCost: costs.length ? Math.min(...costs) : null,
  };
}

function alreadyResolved(state: GameState, eventId: string) {
  return state.eventCooldowns.some(row => row.eventId === eventId && (row.nationId ?? state.playerNationId) === state.playerNationId);
}

// The opening is offered once, only in the local campaign pipeline. A trade
// treaty alone does not count. Read actual shipments before later diplomacy.
export function reviewPledge(state: GameState, previous: GameState) {
  const id = state.playerNationId;
  const report = state.lastReport;
  if (!report || state.nations[id].defeated) return;
  const pledge = state.publicPledge;
  let eventId: string | undefined;
  if (state.turn === PLEDGE_TURN && !state.victory.type && !pledge) {
    eventId = PLEDGE_EVENT;
  } else if (pledge && !outcome(pledge) && previous.turn === PLEDGE_TURN + pledge.years.length) {
    const met = pledgeMet(pledge.kind, previous.nations[id].taxRate, report.economicReturns);
    pledge.years.push(met);
    const note = pledge.kind === 'tax'
      ? met ? '轻税之诺如期兑现。' : '本年税率高于12%，轻税之诺未兑现。'
      : met ? '商队带回了货款或粮食，本年如约通商。' : '商路没有带回货款或粮食，本年通商失约。';
    report.strategicNotes = [...(report.strategicNotes ?? []), note].slice(-8);
    eventId = outcome(pledge);
  }
  if (!eventId || alreadyResolved(state, eventId) || state.pendingEvents.some(p => p.nationId === id && p.eventId === eventId)) return;
  state.pendingEvents.push({ nationId: id, eventId });
  report.events.push(eventId);
}

export function isPledgeEvent(eventId: string) {
  return eventId === PLEDGE_EVENT || outcomes.includes(eventId);
}

export function validPledgeDecision(state: GameState, nationId: string, eventId: string) {
  if (!isPledgeEvent(eventId)) return true;
  if (nationId !== state.playerNationId || state.sharedChronicles || alreadyResolved(state, eventId)) return false;
  return eventId === PLEDGE_EVENT ? state.turn === PLEDGE_TURN && !state.publicPledge
    : !!state.publicPledge && outcome(state.publicPledge) === eventId;
}

export function settlePledge(state: GameState, eventId: string, option: number) {
  if (eventId === PLEDGE_EVENT && option < 2) {
    state.publicPledge = { kind: option === 0 ? 'tax' : 'trade', years: [] };
  } else {
    delete state.publicPledge;
  }
}

export function normalizePledge(state: GameState) {
  const pledge = state.publicPledge;
  if (pledge === undefined) return;
  if (!pledge || state.sharedChronicles || !alreadyResolved(state, PLEDGE_EVENT)
    || (pledge.kind !== 'tax' && pledge.kind !== 'trade') || !Array.isArray(pledge.years)
    || pledge.years.length > 3 || pledge.years.length !== state.turn - PLEDGE_TURN
    || pledge.years.some(value => typeof value !== 'boolean')
    || (pledge.years.length === 3 && pledge.years[0] === pledge.years[1])
    || outcomes.some(id => alreadyResolved(state, id))) {
    delete state.publicPledge;
    return;
  }
  const eventId = outcome(pledge);
  if (eventId && !state.pendingEvents.some(p => p?.nationId === state.playerNationId && p.eventId === eventId)) {
    state.pendingEvents.push({ nationId: state.playerNationId, eventId });
  }
}
