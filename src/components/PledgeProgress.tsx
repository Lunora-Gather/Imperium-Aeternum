import { useI18n } from '../i18n';
import { settleEconomyPure } from '../engine/economy';
import { PLEDGE_TURN, pledgeMet, TAX_CEILING } from '../gameplay/publicPledge';
import type { GameState } from '../types/game';
import { Btn } from './ui';

export function PledgeProgress({ state, openEconomy, setTaxRate, settled = false }: {
  state: GameState;
  openEconomy?: () => void;
  setTaxRate?: (rate: number) => void;
  settled?: boolean;
}) {
  const { t } = useI18n();
  const pledge = state.publicPledge;
  if (!pledge) return null;
  const nation = state.nations[state.playerNationId];
  const tax = pledge.kind === 'tax';
  const returns = !tax && !settled ? settleEconomyPure(nation, state).economicReturns : undefined;
  const onTrack = pledgeMet(pledge.kind, nation.taxRate, returns);
  const hint = tax
    ? onTrack ? '当前税率符合约定。' : '到经济页将税率调至12%或更低。'
    : onTrack ? '预计今年有商路交货。' : '需有商路带回金或粮。检查贸易协定、商路和余粮。';
  return <aside className="ia-pledge" aria-label={t('三年之诺')}>
    <strong>{t(tax ? '轻税之诺' : '通商之诺')}</strong>
    <div className="ia-pledge-years">
      {pledge.years.map((met, i) => <span key={i} className={met ? 'is-kept' : 'is-missed'}>
        {t('第{{year}}年', { year: PLEDGE_TURN + i + 1 })} · {t(met ? '守诺' : '失约')}
      </span>)}
      {!settled && <span>{t(pledge.years.length === 2 ? '今年定局' : '三年内守诺两年')}</span>}
    </div>
    {!settled && <span className="ia-pledge-hint">{t(hint)}</span>}
    {openEconomy && <Btn variant="ghost" label={t(tax ? '查看税率' : '查看商路')} onClick={openEconomy} />}
    {setTaxRate && tax && !onTrack && <Btn variant="ghost" label={t('降至12%')} onClick={() => setTaxRate(TAX_CEILING)} />}
  </aside>;
}
