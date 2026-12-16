import { EconomicReturnsSummary } from '../components/EconomicReturnsSummary';
import { registerGovernanceTranslations } from '../i18n/catalogs/governance';
import { localizeReactTree } from '../i18n/reactTree';
registerGovernanceTranslations();
// TurnReport v29 — 回合后复盘 + 胜利路线仪表盘：计划 → 推进 → 复盘 → 修正计划
import { useGameStore } from '../store/gameStore';
import { Panel, Tag, Btn, Divider, sideRule } from '../components/ui';
import { buildStrategicBrief, type StrategicItem } from '../gameplay/strategicAdvisor';
import { buildTurnReportActions, type TurnReportAction } from '../gameplay/turnReportActions';
import { buildTurnDebrief, type DebriefPoint } from '../gameplay/turnDebrief';
import { buildTurnCausality, type TurnCausality } from '../gameplay/turnCausality';
import type { VictoryRouteCard } from '../gameplay/victoryRoutes';
import NationalPurposePanel from '../components/NationalPurposePanel';
import { useSharedWorldSessionStore } from '../store/sharedWorldSessionStore';
import { EVENT_BY_ID } from '../engine/events';
import { useI18n } from '../i18n';

const FACTION_LABEL: Record<string, string> = { nobles: '贵族', merchants: '商人', military: '军方', commoners: '民众', clergy: '神职' };

function itemTone(t: string): 'good' | 'warn' | 'danger' | 'info' | 'gold' { return t === 'danger' ? 'danger' : t === 'warn' ? 'warn' : t === 'good' ? 'good' : t === 'gold' ? 'gold' : 'info'; }
function borderForAction(a: TurnReportAction): string { return a.tone === 'danger' ? 'var(--war)' : a.tone === 'warn' ? 'var(--warn)' : 'var(--border)'; }
function toneBorder(t: string): string { return t === 'danger' ? 'var(--war)' : t === 'warn' ? 'var(--warn)' : t === 'gold' ? 'var(--gold)' : t === 'good' ? 'var(--good)' : 'var(--border)'; }

export default function TurnReportScreen({ onContinue, readOnly = false }: { onContinue?: () => void; readOnly?: boolean }) {
  const state = useGameStore(s => s.state);
  const jumpToTab = useGameStore(s => s.jumpToTab);
  const { t } = useI18n();
  const sharedSession = useSharedWorldSessionStore((current) => current.session);
  const r = state.lastReport;
  if (!r) return localizeReactTree(<Panel title="回合报告"><p className="dim">{readOnly ? '尚无年度报告' : '尚无报告。点击「下一回合」开始。'}</p></Panel>);

  const income = r.income.tax + r.income.trade + r.income.building;
  const expense = r.expense.military + r.expense.corruption;
  const net = income - expense;
  const treasuryChange = r.goldDelta;
  const brief = readOnly ? null : buildStrategicBrief(state);
  const actions = readOnly ? [] : buildTurnReportActions(state);
  const debrief = readOnly ? null : buildTurnDebrief(state);
  const causality = readOnly ? null : buildTurnCausality(state);
  const primary = actions[0];

  const stories: { txt: string; tone: 'good' | 'warn' | 'danger' | 'info' }[] = [];
  if (treasuryChange != null && treasuryChange > 0) stories.push({ txt: `国库净增 ${Math.round(treasuryChange)} 金`, tone: 'good' }); else if (treasuryChange != null && treasuryChange < 0) stories.push({ txt: `国库净减 ${Math.round(-treasuryChange)} 金`, tone: 'danger' });
  if (r.foodDelta > 0) stories.push({ txt: t('粮储增加 {{amount}}', { amount: r.foodDelta }), tone: 'good' }); else if (r.foodDelta < 0) stories.push({ txt: t('粮储减少 {{amount}}', { amount: -r.foodDelta }), tone: 'warn' });
  if (r.popDelta > 0) stories.push({ txt: `人口增长 +${r.popDelta}`, tone: 'good' });
  if (r.stabilityDelta > 0) stories.push({ txt: `稳定度 +${r.stabilityDelta}`, tone: 'good' }); else if (r.stabilityDelta < 0) stories.push({ txt: `稳定度 ${r.stabilityDelta}`, tone: 'warn' });
  if (r.legitimacyDelta < 0) stories.push({ txt: `合法性 ${r.legitimacyDelta}`, tone: 'warn' });
  if (r.events.length > 0) stories.push({ txt: `发生 ${r.events.length} 起事件`, tone: 'info' });

  return localizeReactTree(<div className="ia-screen-stack">
    <Panel title={t('第 {{year}} 年 · 年度报告', { year: r.turn })} accent actions={<div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{debrief && <Btn label={`复盘：${debrief.nextFocus.title}`} variant={debrief.nextFocus.tone === 'danger' ? 'warn' : 'primary'} onClick={() => jumpToTab(debrief.nextFocus.tab)} />}{primary && <Btn label={`处理：${primary.title}`} variant={primary.tone === 'danger' ? 'warn' : 'primary'} onClick={() => jumpToTab(primary.tab)} />}{onContinue && <Btn label="← 继续治理" variant="ghost" onClick={onContinue} />}</div>}>
      {brief && <>
        {debrief && <DebriefPanel debrief={debrief} jumpToTab={jumpToTab} />}
        {causality && <TurnCausalityPanel causality={causality} />}
        {!sharedSession && <NationalPurposePanel state={state} compact />}
        {!sharedSession && (r.strategicNotes ?? []).length > 0 && <><Divider label="国运进展" /><div className="ia-purpose-notes">{(r.strategicNotes ?? []).map((note, index) => <div key={`${note}-${index}`}>✦ {note}</div>)}</div></>}

        <div style={{ marginBottom: 12 }}>
          <strong style={{ fontSize: 13, color: 'var(--text-mute)' }}>下一年优先级</strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 8, marginTop: 8 }}>{actions.slice(0, 4).map((a) => <button key={a.id} className="ia-card" onClick={() => jumpToTab(a.tab)} style={{ textAlign: 'left', padding: 10, cursor: 'pointer', border: `1px solid ${borderForAction(a)}` }}><div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}><strong style={{ fontSize: 13 }}>{a.title}</strong><Tag text={a.tag} tone={a.tone} /></div><div style={{ fontSize: 11, color: 'var(--text-dim)', lineHeight: 1.5 }}>{a.body}</div></button>)}</div>
        </div>

        {debrief && <VictoryRoutesPanel routes={debrief.routes} jumpToTab={jumpToTab} />}

        <Divider label="下一阶段路线" />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8, marginBottom: 12 }}>
          <div className="ia-card" style={{ padding: 10 }}><Tag text={brief.phase} tone={brief.score < 40 ? 'danger' : brief.score < 60 ? 'warn' : 'gold'} /><div style={{ marginTop: 6, fontSize: 12 }}><strong>{brief.doctrine}</strong></div><div style={{ fontSize: 11, color: 'var(--text-dim)', lineHeight: 1.5, marginTop: 4 }}>{brief.doctrineBody}</div></div>
          {brief.horizon.map((x, i) => <div key={i} className="ia-card" style={{ padding: 10 }}><Tag text={i === 0 ? '今年' : i === 1 ? '三年内' : '长期'} tone={i === 0 && brief.score < 50 ? 'warn' : 'info'} /><div style={{ marginTop: 6, fontSize: 11, color: 'var(--text-mute)', lineHeight: 1.5 }}>{x}</div></div>)}
        </div>
        {brief.opportunities.length > 0 && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>{brief.opportunities.slice(0, 4).map((x: StrategicItem) => <button key={x.title} className="ia-btn ia-btn--ghost" onClick={() => jumpToTab(x.tab)}><Tag text={x.title} tone={itemTone(x.tone)} /></button>)}</div>}
      </>}
      <div style={{ marginBottom: 12 }}><strong style={{ fontSize: 13, color: 'var(--text-mute)' }}>今年发生了什么</strong><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>{stories.length === 0 ? <span className="dim">风平浪静的一年</span> : stories.map((s, i) => <Tag key={i} text={s.txt} tone={s.tone} />)}</div></div>
      <EconomicReturnsSummary state={state} report={r} />
      <Divider label="财政收支" />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 12 }}><div><strong style={{ fontSize: 13, color: 'var(--good)' }}>{`收入 +${Math.round(income)}`}</strong><div style={{ fontSize: 13, marginTop: 6 }}><Row k="税收" v={r.income.tax} /><Row k="贸易" v={r.income.trade} /><Row k="建筑" v={r.income.building} /></div></div><div><strong style={{ fontSize: 13, color: 'var(--war)' }}>{`支出 −${Math.round(expense)}`}</strong><div style={{ fontSize: 13, marginTop: 6 }}><Row k="军费" v={-r.expense.military} neg /><Row k="腐败" v={-r.expense.corruption} neg /></div></div></div>
      <Row k="常规净收入" v={net} neg={net < 0} />
      {treasuryChange == null
        ? <p className="dim">{t('旧年报未记录国库实际变化。')}</p>
        : <>
          <Row k="其他结算差额" v={treasuryChange - net} neg={treasuryChange < net} />
          <Row k="国库实际变化" v={treasuryChange} neg={treasuryChange < 0} />
          {treasuryChange !== net && <p className="dim">{t('差额包括战事、国策等其他结算，以及分项取整的影响。')}</p>}
        </>}
      <Divider label="社会变化" />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, marginBottom: 12 }}><DeltaBox label="粮食" v={r.foodDelta} /><DeltaBox label="人口" v={r.popDelta} /><DeltaBox label="稳定度" v={r.stabilityDelta} /><DeltaBox label="合法性" v={r.legitimacyDelta} /></div>
      {r.events.length > 0 && <><Divider label="事件" /><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>{r.events.map((e, i) => <Tag key={i} text={EVENT_BY_ID[e]?.title ?? e} tone="info" />)}</div></>}
      {r.warProgress.length > 0 && <><Divider label="战事进展" /><div className="ia-battle-in" style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12, padding: 10, background: 'rgba(162,61,40,0.06)', border: '1px solid var(--war)', borderRadius: 6 }}>{r.warProgress.map((w, i) => { const tone = w.outcome === 'advance' ? 'good' : w.outcome === 'repelled' ? 'danger' : 'warn'; const icon = w.outcome === 'advance' ? '▲' : w.outcome === 'repelled' ? '▼' : '◆'; const txt = w.outcome === 'advance' ? `推进 ${w.target}（+${w.progressDelta}%）` : w.outcome === 'repelled' ? `受挫 ${w.target}（${w.progressDelta}%）` : `胶着 ${w.target}（${w.progressDelta >= 0 ? '+' : ''}${w.progressDelta}%）`; return <Tag key={i} text={`${icon} ${txt}`} tone={tone} />; })}</div></>}
      {r.factionDelta.length > 0 && <><Divider label="派系动向" /><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>{r.factionDelta.map((f, i) => { const tone = f.delta > 0 ? 'good' : 'danger'; const label = FACTION_LABEL[f.id] ?? f.id; return <Tag key={i} text={`${label} ${f.delta >= 0 ? '+' : ''}${f.delta}`} tone={tone} />; })}</div></>}
      {r.worldEvents.length > 0 && <><Divider label="天下大势" /><div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 12, padding: 10, background: 'rgba(42,90,140,0.06)', border: '1px solid var(--border)', borderRadius: 6 }}>{r.worldEvents.map((w, i) => <div key={i} style={{ fontSize: 13, padding: '2px 0' }}>{w}</div>)}</div></>}
      {r.provinceChanges.length > 0 && <><Divider label="疆域变动" /><div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 12 }}>{r.provinceChanges.map((pc, i) => { const gained = pc.to === state.playerNationId; return <div key={i} style={{ fontSize: 13, color: gained ? 'var(--good)' : 'var(--war)' }}>{gained ? '获得' : '失去'} {pc.name}</div>; })}</div></>}
      {r.warnings.length > 0 && <><Divider label="警告" /><div className="ia-pulse" style={{ background: 'rgba(245,166,35,0.08)', border: '1px solid var(--warn)', borderRadius: 6, padding: 10 }}>{r.warnings.map((w, i) => <div key={i} className="warn" style={{ fontSize: 13, padding: '2px 0' }}>{w}</div>)}</div></>}
    </Panel>
  </div>);
}

function TurnCausalityPanel({ causality }: { causality: TurnCausality }) {
  return localizeReactTree(<div style={{ marginBottom: 12 }}>
    <Divider label="变化因果" />
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 8 }}>
      {causality.lines.map((line) => <div key={line.id} className="ia-card" style={{ padding: 10, borderLeft: sideRule(toneBorder(line.tone)) }}><strong style={{ fontSize: 12 }}>{line.title}</strong><div style={{ fontSize: 11, color: 'var(--text-dim)', lineHeight: 1.55, marginTop: 4 }}>{line.detail}</div></div>)}
    </div>
  </div>);
}

function DebriefPanel({ debrief, jumpToTab }: { debrief: NonNullable<ReturnType<typeof buildTurnDebrief>>; jumpToTab: (tab: string) => void }) {
  const points = [...debrief.worsened, ...debrief.improved].slice(0, 4);
  return localizeReactTree(<div style={{ marginBottom: 12 }}><Divider label="年度复盘" /><div className="ia-card" style={{ padding: 10, borderLeft: sideRule(toneBorder(debrief.tone)), marginBottom: 8 }}><div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}><div><strong style={{ fontSize: 14 }}>{debrief.title}</strong><div style={{ fontSize: 11, color: 'var(--text-dim)', marginTop: 4, lineHeight: 1.5 }}>{debrief.verdict}</div></div><Tag text={`${debrief.score}/100`} tone={itemTone(debrief.tone)} /></div></div><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>{points.length === 0 ? <div className="ia-card" style={{ padding: 10, color: 'var(--text-mute)', fontSize: 12 }}>没有明显波动，下一年按路线图稳步推进。</div> : points.map((p) => <DebriefPointCard key={p.id} point={p} jumpToTab={jumpToTab} />)}</div></div>);
}

function DebriefPointCard({ point, jumpToTab }: { point: DebriefPoint; jumpToTab: (tab: string) => void }) {
  return localizeReactTree(<button className="ia-card" onClick={() => jumpToTab(point.tab)} style={{ padding: 10, textAlign: 'left', cursor: 'pointer', border: `1px solid ${toneBorder(point.tone)}` }}><div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}><strong style={{ fontSize: 13 }}>{point.title}</strong><Tag text={point.tone === 'danger' ? '恶化' : point.tone === 'warn' ? '关注' : '改善'} tone={itemTone(point.tone)} /></div><div style={{ fontSize: 11, color: 'var(--text-dim)', lineHeight: 1.5 }}>{point.body}</div></button>);
}

function VictoryRoutesPanel({ routes, jumpToTab }: { routes: VictoryRouteCard[]; jumpToTab: (tab: string) => void }) {
  return localizeReactTree(<div style={{ marginBottom: 12 }}><Divider label="胜利路线仪表盘" /><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>{routes.map((route) => <button key={route.id} className="ia-card" onClick={() => jumpToTab(route.tab)} style={{ padding: 10, textAlign: 'left', cursor: 'pointer', border: `1px solid ${toneBorder(route.tone)}` }}><div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}><strong style={{ fontSize: 13 }}>{route.label}</strong><Tag text={`${route.progress}%`} tone={itemTone(route.tone)} /></div><Bar value={route.progress} max={100} positive={route.tone !== 'danger'} label={`${route.label}进度`} /><div style={{ fontSize: 11, color: 'var(--text-dim)', lineHeight: 1.45, marginTop: 6 }}>{`${route.current} / ${route.target}`}</div><div style={{ fontSize: 11, color: 'var(--text-mute)', lineHeight: 1.45, marginTop: 4 }}>{route.warning ?? route.next}</div></button>)}</div></div>);
}

function Row({ k, v, neg }: { k: string; v: number; neg?: boolean }) { return localizeReactTree(<div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0', borderBottom: '1px solid rgba(42,58,90,0.3)' }}><span style={{ color: 'var(--text-mute)' }}>{k}</span><span style={{ fontVariantNumeric: 'tabular-nums', color: neg ? 'var(--war)' : 'var(--good)', fontWeight: 600 }}>{v >= 0 ? '+' : ''}{Math.round(v)}</span></div>); }
function DeltaBox({ label, v }: { label: string; v: number }) { const good = v >= 0; return localizeReactTree(<div className="ia-card" style={{ textAlign: 'center' }}><div style={{ fontSize: 11, color: 'var(--text-mute)', marginBottom: 4 }}>{label}</div><div style={{ fontSize: 18, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: good ? 'var(--good)' : 'var(--war)' }}>{good ? '+' : ''}{Math.round(v)}</div></div>); }
function Bar({ value, max, positive, label }: { value: number; max: number; positive: boolean; label: string }) { const pct = Math.max(0, Math.min(100, (value / max) * 100)); return <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.max(0, Math.min(max, value))} style={{ background: 'var(--meter-track)', borderRadius: 3, height: 'var(--meter-height)', overflow: 'hidden' }}><div style={{ width: `${pct}%`, height: '100%', background: positive ? 'var(--good)' : 'var(--war)', transition: 'width 0.3s' }} /></div>; }
