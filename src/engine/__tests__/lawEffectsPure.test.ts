import { describe, expect, it } from 'vitest';
import { createInitialState, provincesOf } from '../init';
import { annualLawModifiers } from '../politics';
import { settleCultureReligion, settleCultureReligionPure } from '../culture';

describe('annual law effects', () => {
  it('sums modifiers before computing this year’s unrest and risk, independently of last year’s risk', () => {
    const state = createInitialState();
    const nation = state.nations.n01;
    const provs = provincesOf(nation.id, state.provinces);
    nation.activeLaws = ['law_strict_punishment', 'law_land_reform'].map(lawId => ({ lawId, enactedTurn: 0 }));
    expect(annualLawModifiers(nation)).toEqual({ unrestReduction: 3, rebellionReduction: 3 });
    for (const p of provs) Object.assign(p, { unrest: 10, rebellionRisk: 10 });
    const before = structuredClone(provs);
    const { provFinal } = settleCultureReligionPure(nation, state, provs);
    expect(provs).toEqual(before);
    for (const p of provs) {
      expect(provFinal[p.id].unrest).toBe(7);
      p.rebellionRisk = 100;
    }
    settleCultureReligion(nation, state, provs);
    for (const p of provs) expect(p).toMatchObject(provFinal[p.id]);
  });

  it('combines opposing laws before clamping and respects both risk bounds', () => {
    const state = createInitialState();
    const nation = state.nations.n01;
    nation.activeLaws = ['law_prison_reform', 'law_border_control'].map(lawId => ({ lawId, enactedTurn: 0 }));
    expect(annualLawModifiers(nation).rebellionReduction).toBe(1);
    const p = state.provinces.p02;
    Object.assign(p, { unrest: 0, garrison: 0 });
    settleCultureReligion(nation, state, [p]);
    expect(p.rebellionRisk).toBe(0);
    p.unrest = 100;
    nation.government.stability = 10;
    settleCultureReligion(nation, state, [p]);
    expect(p.rebellionRisk).toBe(100);
  });
});
