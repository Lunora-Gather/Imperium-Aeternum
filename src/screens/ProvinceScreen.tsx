import { ignoreGameShortcut } from '../gameplay/navigationTabs';
import { registerGovernanceTranslations } from '../i18n/catalogs/governance';
import { localizeReactTree } from '../i18n/reactTree';
registerGovernanceTranslations();
// Province v3 — 摘要 → 风险 → 省份操作，减少盲点选省
import { useState, useEffect, useMemo } from 'react';
import { useGameStore } from '../store/gameStore';
import { terrainLabel } from '../data/terrain';
import { translate, useI18n } from '../i18n';
import { recruitedHeadcount } from '../engine/military';
import { provincesOf } from '../engine/init';
import { BUILDINGS } from '../data/buildings';
import { bordersNation, occupationTroops, reclamationBlocker } from '../gameplay/actions/provinceActions';
import { hasTech } from '../gameplay/actions/actionCore';
import { constructionBlocker } from '../gameplay/actions/domesticActions';
import { TECH_BY_ID } from '../data/technologies';
import { computeBuildingYield, constructionCost } from '../engine/economy';
import { Panel, StatRow, Btn, Tag, StatusDot, Divider } from '../components/ui';
import type { BuildingDef, BuildingId } from '../data/buildings';
import type { Nation, Province } from '../types/game';

function techLabel(prereqTech?: string): string {
  if (!prereqTech) return '';
  const t = TECH_BY_ID[prereqTech];
  return t ? t.name : prereqTech;
}

const CLASS_LABEL: Record<string, string> = {
  peasants: '农民', workers: '工人', merchants: '商人', soldiers: '士兵', scholars: '学者', nobles: '贵族', clergy: '神职',
};

function provStatus(p: Province): 'good' | 'warn' | 'danger' | 'neutral' {
  if (p.rebellionRisk > 70) return 'danger';
  if (p.unrest > 50 || p.loyalty < 40) return 'warn';
  if (p.loyalty > 70 && p.unrest < 20) return 'good';
  return 'neutral';
}
function riskScore(p: Province): number {
  return Math.round(p.rebellionRisk * 1.2 + p.unrest + Math.max(0, 50 - p.loyalty) * 0.8 + Math.max(0, 45 - p.assimilation) * 0.35);
}
function formatYield(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace(/\.0$/, '');
}
function yieldText(bid: BuildingId, province: Province, level = 1): string {
  const y = computeBuildingYield(bid, level, province.terrain);
  const parts = [
    y.gold ? `+${formatYield(y.gold)}金` : '', y.food ? `+${formatYield(y.food)}粮` : '',
    y.wood ? `+${formatYield(y.wood)}木` : '', y.iron ? `+${formatYield(y.iron)}铁` : '',
    y.influence ? `+${formatYield(y.influence)}影` : '', y.sciPt ? `+${formatYield(y.sciPt)}科` : '',
    y.supply ? `+${formatYield(y.supply)}补` : '', y.adminPt ? `+${formatYield(y.adminPt)}政` : '',
  ].filter(Boolean);
  return parts.join(' ') || '治理加成';
}
function buildCostText(nation: Nation, building: BuildingDef): string {
  const cost = constructionCost(nation, building);
  return [
    `${cost.gold}金`,
    `${building.costAction}政`,
    cost.wood > 0 ? `${cost.wood}木` : '',
    cost.iron > 0 ? `${cost.iron}铁` : '',
  ].filter(Boolean).join('·');
}

export default function ProvinceScreen() {
  const state = useGameStore(s => s.state);
  const build = useGameStore(s => s.build);
  const recruit = useGameStore(s => s.recruit);
  const upgradeBuilding = useGameStore(s => s.upgradeBuilding);
  const demolishBuilding = useGameStore(s => s.demolishBuilding);
  const developProvince = useGameStore(s => s.developProvince);
  const pid = state.playerNationId;
  const player = state.nations[pid];
  const { locale } = useI18n();
  const provs = useMemo(() => provincesOf(pid, state.provinces), [pid, state.provinces]);
  const neutralFrontier = useMemo(() => Object.values(state.provinces).filter((p) =>
    !state.nations[p.ownerId] && bordersNation(p, state.provinces, pid)
  ), [pid, state.provinces, state.nations]);
  const pendingId = useGameStore((s) => s.pendingProvinceId);
  const setPendingProvince = useGameStore((s) => s.setPendingProvince);
  const [requestedId, setSelected] = useState(provs[0]?.id ?? '');
  const [provinceQuery, setProvinceQuery] = useState('');
  const [provinceSort, setProvinceSort] = useState<'risk' | 'population' | 'name'>('risk');

  const visibleProvs = useMemo(() => {
    const normalized = provinceQuery.trim().toLocaleLowerCase();
    const filtered = normalized
      ? provs.filter((province) => [province.name, terrainLabel(province.terrain), province.terrain, province.culture, province.religion]
        .some((field) => field.toLocaleLowerCase().includes(normalized) || translate(field, {}, locale).toLocaleLowerCase().includes(normalized)))
      : [...provs];
    filtered.sort((left, right) => {
      if (provinceSort === 'population') return right.population - left.population;
      if (provinceSort === 'name') return translate(left.name, {}, locale).localeCompare(translate(right.name, {}, locale), locale);
      return riskScore(right) - riskScore(left);
    });
    return filtered;
  }, [provs, provinceQuery, provinceSort, locale]);
  const prov = visibleProvs.find((p) => p.id === requestedId) ?? visibleProvs[0];
  const selected = prov?.id;
  const capitalTroops = player.army.reduce((sum, a) => sum + (a.location === player.capital ? a.size : 0), 0);
  const reclaimBlocker = prov && reclamationBlocker(player, prov);

  useEffect(() => {
    if (pendingId && provs.some((p) => p.id === pendingId)) {
      setProvinceQuery('');
      setSelected(pendingId);
      setPendingProvince(null);
    }
  }, [pendingId, provs, setPendingProvince]);

  useEffect(() => {
    if (visibleProvs.length < 2) return;
    const onKey = (e: KeyboardEvent) => {
      if (ignoreGameShortcut(e)) return;
      const hasPending = state.pendingEvents.some((p) => p.nationId === pid);
      if (hasPending || (e.key !== '[' && e.key !== ']')) return;
      e.preventDefault();
      const idx = visibleProvs.findIndex((p) => p.id === selected);
      if (idx < 0) return;
      const next = e.key === '[' ? (idx - 1 + visibleProvs.length) % visibleProvs.length : (idx + 1) % visibleProvs.length;
      setSelected(visibleProvs[next].id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visibleProvs, selected, state.pendingEvents, pid]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (ignoreGameShortcut(e)) return;
      const hasPending = state.pendingEvents.some((p) => p.nationId === pid);
      if (hasPending || !selected) return;
      if (e.key === 'b' || e.key === 'B') { e.preventDefault(); build(selected, 'farm'); }
      if (e.key === 'r' || e.key === 'R') { e.preventDefault(); recruit(selected, 50); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, build, recruit, state.pendingEvents, pid]);

  if (!player || !provs.length) return <Panel title="省份管理"><p className="dim">无省份</p></Panel>;

  const totalPop = provs.reduce((s, p) => s + p.population, 0);
  const avgUnrest = provs.length ? provs.reduce((s, p) => s + p.unrest, 0) / provs.length : 0;
  const avgLoyalty = provs.length ? provs.reduce((s, p) => s + p.loyalty, 0) / provs.length : 0;
  const dangerous = [...provs].sort((a, b) => riskScore(b) - riskScore(a)).slice(0, 4);
  const armySize = player.army.reduce((size, army) => size + army.size, 0);
  const allIds = Object.keys(BUILDINGS) as BuildingId[];
  const unlocked = allIds.filter((bid) => hasTech(player, BUILDINGS[bid].prereqTech));
  const locked = allIds.filter((bid) => !hasTech(player, BUILDINGS[bid].prereqTech));
  const advice = riskScore(dangerous[0]) > 110
    ? '优先处理高风险省：加驻军、降不满、提高忠诚，避免叛乱扩大。'
    : player.resources.food < 0
      ? '粮储为负，优先建农田或开垦农业基础。'
      : player.resources.gold < 100
        ? '国库偏紧，优先建市场或保留行政点处理危机。'
        : '局势尚可，可按国运目标选择经济、科研或军事建设。';

  const renderBuildGrid = (prov: Province, ids: BuildingId[], isLocked = false) => (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(118px, 1fr))', gap: 6, opacity: isLocked ? 0.58 : 1 }}>
      {ids.map((bid) => {
        const b = BUILDINGS[bid];
        const blocker = constructionBlocker(player, prov, b);
        return (
          <button key={bid} className="ia-btn" onClick={() => build(prov.id, bid)} disabled={!!blocker}
            title={isLocked ? `需科技：${techLabel(b.prereqTech)}` : blocker ?? `${translate(terrainLabel(prov.terrain))} · ${yieldText(bid, prov)}`}
            style={{ flexDirection: 'column', alignItems: 'stretch', textAlign: 'left', fontSize: 12, padding: 8 }}>
            <div style={{ fontWeight: 600 }}>{b.name}</div>
            <div style={{ fontSize: 10, color: 'var(--text-dim)', marginTop: 2 }}>
              {buildCostText(player, b)}
              {isLocked && <span style={{ color: 'var(--war)' }}> · 🔒{techLabel(b.prereqTech)}</span>}
            </div>
            <div style={{ fontSize: 9, color: isLocked ? 'var(--text-dim)' : 'var(--good)', marginTop: 2 }}>{yieldText(bid, prov)}</div>
          </button>
        );
      })}
    </div>
  );

  return localizeReactTree(
    <div className="ia-screen-stack">
      <Panel title="省政判断" accent>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10, marginBottom: 10 }}>
          <div className="ia-card" style={{ padding: 10 }}><Tag text="疆土" tone="info" /><div style={{ fontSize: 18, marginTop: 6 }}>{`${provs.length} 省`}</div><div className="dim" style={{ fontSize: 11 }}>{`人口 ${Math.round(totalPop)}`}</div></div>
          <div className="ia-card" style={{ padding: 10 }}><Tag text="平均不满" tone={avgUnrest > 50 ? 'danger' : avgUnrest > 30 ? 'warn' : 'good'} /><div style={{ fontSize: 18, marginTop: 6 }}>{Math.round(avgUnrest)}</div><div className="dim" style={{ fontSize: 11 }}>越低越稳</div></div>
          <div className="ia-card" style={{ padding: 10 }}><Tag text="平均忠诚" tone={avgLoyalty < 40 ? 'danger' : avgLoyalty < 60 ? 'warn' : 'good'} /><div style={{ fontSize: 18, marginTop: 6 }}>{Math.round(avgLoyalty)}</div><div className="dim" style={{ fontSize: 11 }}>越高越稳</div></div>
          <div className="ia-card" style={{ padding: 10 }}><Tag text="建议" tone={riskScore(dangerous[0]) > 110 ? 'danger' : 'info'} /><div style={{ fontSize: 11, lineHeight: 1.55, marginTop: 6 }}>{advice}</div></div>
        </div>
        <Divider label="高风险省份" />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 6 }}>
          {dangerous.map((p) => <button key={p.id} className="ia-btn" onClick={() => { setProvinceQuery(''); setSelected(p.id); }} style={{ justifyContent: 'flex-start', textAlign: 'left' }}><StatusDot status={provStatus(p)} />{p.name}<span className="dim" style={{ marginLeft: 'auto', fontSize: 10 }}>风险 {riskScore(p)}</span></button>)}
        </div>
      </Panel>

      <Panel title={`省份列表（${provs.length}）`}>
        <div className="ia-list-toolbar">
          <input className="ia-input" value={provinceQuery} onChange={(event) => setProvinceQuery(event.target.value)} aria-label="搜索省份" placeholder="搜索省名、地形、文化或宗教" />
          <div className="ia-segmented-control" role="group" aria-label="省份排序">
            <button className={`ia-btn ${provinceSort === 'risk' ? 'ia-btn--primary' : ''}`} onClick={() => setProvinceSort('risk')}>风险优先</button>
            <button className={`ia-btn ${provinceSort === 'population' ? 'ia-btn--primary' : ''}`} onClick={() => setProvinceSort('population')}>人口优先</button>
            <button className={`ia-btn ${provinceSort === 'name' ? 'ia-btn--primary' : ''}`} onClick={() => setProvinceSort('name')}>名称</button>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 6 }}>
          {visibleProvs.map((p) => {
            const st = provStatus(p);
            return (
              <button key={p.id} onClick={() => setSelected(p.id)} aria-pressed={selected === p.id} className="ia-btn" style={selected === p.id ? { background: 'var(--bg-inset)', borderColor: 'var(--border-gold)', color: 'var(--gold)', justifyContent: 'flex-start' } : { justifyContent: 'flex-start', fontSize: 12 }}>
                <StatusDot status={st} />{p.name}{p.isCapital ? ' ★' : ''}<span className="dim" style={{ marginLeft: 'auto', fontSize: 10 }}>{p.population}</span>
              </button>
            );
          })}
          {visibleProvs.length === 0 && <div className="ia-risk-empty">没有符合条件的省份。</div>}
        </div>
        <div style={{ marginTop: 8, fontSize: 11, color: 'var(--text-dim)' }}><StatusDot status="good" />稳定 <StatusDot status="warn" />不满 <StatusDot status="danger" />叛乱风险</div>
      </Panel>

      {neutralFrontier.length > 0 && <Panel title={`边疆拓展（${neutralFrontier.length}）`}>
        <p className="dim" style={{ fontSize: 11, marginBottom: 8 }}>中立省份可交涉归附、移民开拓或军事占领；速度越快，后续治理压力越高。</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 230px), 1fr))', gap: 8 }}>
          {neutralFrontier.map((frontier) => <div key={frontier.id} className="ia-card" style={{ padding: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}><strong>{frontier.name}</strong><Tag text={`驻军 ${frontier.garrison}`} tone={frontier.garrison > 50 ? 'warn' : 'info'} /></div>
            <div className="dim" style={{ fontSize: 10, margin: '5px 0 8px' }}>{terrainLabel(frontier.terrain)} · {translate('人口')} {frontier.population} · {translate('农业')} {frontier.agriBase}</div>
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}><Btn label="交涉 80金·40影响·2政" variant="ghost" onClick={() => developProvince(frontier.id, 'neutral_negotiate')} disabled={player.resources.gold < 80 || player.resources.influence < 40 || player.resources.adminPt < 2} /><Btn label="开拓 120金·150粮·2政" variant="ghost" onClick={() => developProvince(frontier.id, 'neutral_colonize')} disabled={player.resources.gold < 120 || player.resources.food < 150 || player.resources.adminPt < 2} /><Btn label="占领 60补给·1政" variant="ghost" warn onClick={() => developProvince(frontier.id, 'neutral_occupy')} title={translate('需要 {{count}} 兵', { count: occupationTroops(frontier) })} disabled={player.resources.supply < 60 || player.resources.adminPt < 1 || armySize < occupationTroops(frontier)} /></div>
          </div>)}
        </div>
      </Panel>}

      {prov && <Panel title={[translate(prov.name), prov.isCapital && `★ ${translate('首都')}`].filter(Boolean).join(' ')} accent>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: 16 }}>
          <div>
            <div style={{ marginBottom: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}><Tag text={terrainLabel(prov.terrain)} /><Tag text={prov.culture} tone="info" /><Tag text={prov.religion} tone="info" /><Tag text={`风险 ${riskScore(prov)}`} tone={provStatus(prov) === 'danger' ? 'danger' : provStatus(prov) === 'warn' ? 'warn' : 'info'} /></div>
            <div style={{ display: 'flex', gap: '4px 16px', flexWrap: 'wrap', marginBottom: 10, fontSize: 13 }}><span>人口 <strong>{prov.population}</strong></span><span>驻军 <strong>{prov.garrison}</strong></span><span>建筑 <strong>{prov.buildings.length}</strong></span></div>
            <StatRow label="同化" value={prov.assimilation} kind="high" />
            <StatRow label="忠诚" value={prov.loyalty} kind="high" warn={prov.loyalty < 40} />
            <StatRow label="不满" value={prov.unrest} kind="low" warn={prov.unrest > 50} />
            <StatRow label="叛乱" value={prov.rebellionRisk} kind="low" warn={prov.rebellionRisk > 70} />
          </div>
          <div>
            <strong style={{ fontSize: 13 }}>阶层</strong>
            <div style={{ marginTop: 6 }}>{prov.classes.length === 0 ? <span className="dim">暂无阶层数据</span> : prov.classes.map((c) => <div key={c.classId} style={{ display: 'grid', gridTemplateColumns: 'minmax(68px, max-content) 1fr 40px', gap: 6, alignItems: 'center', marginBottom: 4 }}><span style={{ fontSize: 12, color: 'var(--text-mute)' }}>{CLASS_LABEL[c.classId] ?? c.classId}</span><Bar value={c.satisfaction} kind="high" label={`${CLASS_LABEL[c.classId] ?? c.classId}满意度`} /><span style={{ fontSize: 11, textAlign: 'right' }}>{Math.round(c.satisfaction)}</span></div>)}</div>
            <Divider />
            <strong style={{ fontSize: 13 }}>建筑</strong>
            <div style={{ marginTop: 6, display: 'flex', gap: 5, flexWrap: 'wrap' }}>
              {prov.buildings.length === 0 ? <span className="dim">无</span> : prov.buildings.map((b) => {
                const def = BUILDINGS[b.defId];
                const upgCost = def ? Math.round(def.costGold * 0.6 * b.level) : 0;
                const canUpg = b.level < 3 && player.resources.gold >= upgCost;
                const demolishRefund = def ? Math.round(def.costGold * 0.3 * b.level) : 0;
                return <div key={b.id} style={{ display: 'inline-flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}><Tag text={`${def?.name ?? b.defId} Lv${b.level}`} tone={b.level >= 3 ? 'good' : 'info'} /><span className="dim" style={{ fontSize: 10 }}>{def ? yieldText(def.id, prov, b.level) : ''}</span>{b.level < 3 && <Btn label={`↑${upgCost}金`} variant="ghost" onClick={() => upgradeBuilding(prov.id, b.id)} disabled={!canUpg} />}<Btn label={`拆除 +${demolishRefund}金`} variant="ghost" warn onClick={() => demolishBuilding(prov.id, b.id)} /></div>;
              })}
            </div>
          </div>
        </div>

        <Divider label="建设与征兵" />
        {unlocked.length > 0 && <div style={{ fontSize: 10, color: 'var(--good)', marginBottom: 4, letterSpacing: '0.05em' }}>{`▸ 可建（${unlocked.length}）`}</div>}
        {renderBuildGrid(prov, unlocked)}
        {locked.length > 0 && <><div style={{ fontSize: 10, color: 'var(--text-dim)', marginTop: 8, marginBottom: 4, letterSpacing: '0.05em' }}>{`▸ 待解锁（${locked.length}·需科技）`}</div>{renderBuildGrid(prov, locked, true)}</>}
        <div style={{ marginTop: 10, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}><span style={{ fontSize: 12, color: 'var(--text-mute)' }}>征兵</span><Btn label={`+${recruitedHeadcount(player, 50)}`} variant="ghost" onClick={() => recruit(prov.id, 50)} /><Btn label={`+${recruitedHeadcount(player, 100)}`} variant="ghost" onClick={() => recruit(prov.id, 100)} /><span className="dim" style={{ fontSize: 11 }}>消耗人口与补给</span></div>

        <Divider label="开发与驻军" />
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}><Btn label="开垦农田（60金 · 1行动点）" variant="ghost" onClick={() => developProvince(prov.id, 'reclaim')} disabled={!!reclaimBlocker} title={reclaimBlocker ?? undefined} /><Btn label="部署驻军50" disabled={capitalTroops < 50 || player.resources.adminPt < 1} variant="ghost" onClick={() => developProvince(prov.id, 'garrison_deploy')} /><Btn label="召回驻军50" variant="ghost" onClick={() => developProvince(prov.id, 'garrison_recall')} disabled={prov.garrison < 50 || player.resources.adminPt < 1} /><span className="dim" style={{ fontSize: 11 }}>{reclaimBlocker ?? '开垦增产 · 驻军压叛乱'}</span></div>
        <div style={{ marginTop: 6, fontSize: 11, color: 'var(--text-dim)' }}>{`➤ 战略军队调动请至 军事页 · 农业基础 ${prov.agriBase} · 驻军 ${prov.garrison}`}</div>
      </Panel>}
    </div>
  );
}

function Bar({ value, max = 100, kind = 'neutral', label = '进度' }: { value: number; max?: number; kind?: 'high' | 'low' | 'neutral'; label?: string }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  let c = 'var(--bar-good)';
  if (kind === 'high') c = pct >= 60 ? 'var(--bar-good)' : pct >= 30 ? 'var(--bar-warn)' : 'var(--bar-bad)';
  else if (kind === 'low') c = pct <= 30 ? 'var(--bar-good)' : pct <= 60 ? 'var(--bar-warn)' : 'var(--bar-bad)';
  return <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.max(0, Math.min(max, value))} style={{ background: 'var(--meter-track)', borderRadius: 3, height: 'var(--meter-height)', overflow: 'hidden' }}><div style={{ width: `${pct}%`, height: '100%', background: c, transition: 'width 0.25s' }} /></div>;
}
