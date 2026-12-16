// Imperium Aeternum — 世界生成器（W2）
// DEC-011: 根据种子和区域模板生成国家及省份
// 关键国家采用手写设定，其余国家按等级模板生成

import type { GameState, Province } from '../types/game';
import type { NationDef, NationTier } from '../data/nations';
import type { ProvinceDef } from '../data/provinces';
import { defaultAIWeights, NATION_TEMPLATES, KEY_NATIONS, KEY_NATION_REGION } from '../data/world-templates';
import { REGIONS, type RegionTemplate } from '../data/regions';
import { mulberry32 } from '../utils/random';

// ── 世界生成主函数 ──
export interface WorldGenResult {
  nations: NationDef[];
  provinces: ProvinceDef[];
  relations: { from: string; to: string; relation: number; trust: number }[];
}

export function generateWorld(seed: number, playerNationId?: string, regionFilter?: string[]): WorldGenResult {
  const rng = mulberry32(seed);
  const nations: NationDef[] = [];
  const provinces: ProvinceDef[] = [];
  const relations: { from: string; to: string; relation: number; trust: number }[] = [];

  let nationCounter = 0;
  let provinceCounter = 0;

  // C4: 区域筛选剧本（W3东亚/W5地中海/W6美洲）——只生成指定洲
  const regionsToGen = regionFilter && regionFilter.length > 0
    ? REGIONS.filter((r) => regionFilter.includes(r.continent))
    : REGIONS;

  for (const region of regionsToGen) {
    // 1. 为该区域生成国家
    const regionNations = generateRegionNations(region, rng, nationCounter, playerNationId);
    nationCounter += regionNations.length;

    // 2. 为该区域生成省份
    const regionProvinces = generateRegionProvinces(region, regionNations, rng, provinceCounter);
    provinceCounter += regionProvinces.length;

    // 3. 生成区域内稀疏外交关系
    for (let i = 0; i < regionNations.length; i++) {
      for (let j = i + 1; j < regionNations.length; j++) {
        // 只为邻国生成关系（简化：同区域都算邻国）
        const baseRel = rng() > 0.5 ? 10 : -5;
        relations.push({ from: regionNations[i].id, to: regionNations[j].id, relation: baseRel, trust: 50 });
        // UI 和外交行动大量按 from=玩家、to=目标读取，因此必须同时生成反向关系。
        relations.push({ from: regionNations[j].id, to: regionNations[i].id, relation: baseRel, trust: 50 });
      }
    }

    nations.push(...regionNations);
    provinces.push(...regionProvinces);
  }

  return { nations, provinces, relations };
}

// ── 区域国家生成 ──
function generateRegionNations(region: RegionTemplate, rng: () => number, idOffset: number, playerNationId?: string): NationDef[] {
  const result: NationDef[] = [];
  const usedKeyNation = new Set<string>();  // 跟踪已用 keyNation，避免同 region 多 tier 重复匹配
  const tiers: NationTier[] = ['S', 'A', 'B', 'C', 'D'];
  let localId = 0;

  for (const tier of tiers) {
    const count = region.nationCount[tier];
    for (let i = 0; i < count; i++) {
      const nationId = `n_${idOffset + localId + 1}`;
      localId++;

      // 手写关键国按明确区域 + tier 匹配，避免前缀误判和跨区域重复。
      const keyNation = KEY_NATIONS.find((k) => (
        !!k.id
        && KEY_NATION_REGION[k.id] === region.continent
        && k.tier === tier
        && !usedKeyNation.has(k.id)
      ));
      if (keyNation && (tier === 'S' || tier === 'A' || tier === 'B')) {
        usedKeyNation.add(keyNation.id!);
        // 用手写覆盖——保留 key.id，玩家匹配检查 key.id
        const built = buildKeyNation(keyNation, nationId);
        built.isPlayer = playerNationId === keyNation.id;
        result.push(built);
        continue;
      }

      // 模板生成
      const tmpl = NATION_TEMPLATES[tier];
      const nameIdx = Math.floor(rng() * region.nationNamePool.length);
      const name = region.nationNamePool[nameIdx] ?? `${region.nameCn}${tier}${i + 1}`;
      const rulerIdx = Math.floor(rng() * region.rulerNamePool.length);

      const govIdx = Math.floor(rng() * tmpl.governmentPool.length);
      const charIdx = Math.floor(rng() * tmpl.characterPool.length);

      const gold = lerp(tmpl.initGoldRange[0], tmpl.initGoldRange[1], rng()) * region.goldMod;
      const armySize = lerp(tmpl.initArmyRange[0], tmpl.initArmyRange[1], rng()) * region.militaryMod;

      const isPlayer = playerNationId === nationId;

      result.push({
        id: nationId,
        name,
        isPlayer,
        tier,
        government: tmpl.governmentPool[govIdx],
        character: tmpl.characterPool[charIdx],
        capital: '', // 后续由省份分配填充
        initGold: Math.round(gold),
        initFood: Math.round(gold * 0.8 * region.foodMod),
        initWood: Math.round(gold * 0.15),
        initIron: Math.round(gold * 0.05),
        initTaxRate: 0.12 + rng() * 0.08,
        initTech: { ...tmpl.initTech },
        initArmy: { size: Math.round(armySize), morale: 50 + Math.round(rng() * 20), training: 40 + Math.round(rng() * 20), equipment: 35 + Math.round(rng() * 20) },
        ruler: { name: region.rulerNamePool[rulerIdx] ?? '无名', ability: 40 + Math.round(rng() * 25), age: 25 + Math.round(rng() * 40) },
        aiWeights: defaultAIWeights(tier),
        initRelations: [], // 后续由 relations 数组填充
      });
    }
  }

  return result;
}

function buildKeyNation(key: Partial<NationDef>, nationId: string): NationDef {
  return {
    id: key.id ?? nationId,
    name: key.name ?? '未名',
    isPlayer: false,
    tier: key.tier ?? 'B',
    government: key.government ?? 'monarchy',
    character: key.character ?? 'balanced',
    capital: '',
    initGold: key.initGold ?? 300,
    initFood: key.initFood ?? 300,
    initWood: Math.round((key.initGold ?? 300) * 0.15),
    initIron: Math.round((key.initGold ?? 300) * 0.05),
    initTaxRate: 0.15,
    initTech: { agri: 1, mil: 1, admin: 1 },
    initArmy: key.initArmy ?? { size: 200, morale: 50, training: 50, equipment: 40 },
    ruler: { name: '无名', ability: 50, age: 40 },
    aiWeights: defaultAIWeights(key.tier ?? 'B'),
    initRelations: [],
  };
}

// ── 单省生成辅助 ──
function addProvince(nation: NationDef, region: RegionTemplate, rng: () => number, idOffset: number, provIdx: number, result: ProvinceDef[], isCapital: boolean): void {
  const provId = `p_${idOffset + provIdx + 1}`;
  const nameIdx = Math.floor(rng() * region.provinceNamePool.length);
  const terrainIdx = Math.floor(rng() * region.terrainBias.length);
  const drawnTerrain = region.terrainBias[terrainIdx];
  const terrain = isCapital && drawnTerrain === 'ocean' ? 'coast' : drawnTerrain;
  const x = lerp(region.xRange[0], region.xRange[1], rng());
  const y = lerp(region.yRange[0], region.yRange[1], rng());
  const pop = isCapital ? Math.round(lerp(800, 2000, rng()) * (nation.tier === 'S' ? 2 : 1)) : Math.round(lerp(200, 800, rng()));
  result.push({
    id: provId, name: `${region.provinceNamePool[nameIdx % region.provinceNamePool.length]}${!isCapital ? ` ${provIdx}` : ''}`,
    terrain, type: isCapital ? 'capital' : (terrain === 'ocean' ? 'ocean' : 'land'),
    ownerId: nation.id, isCapital, agriBase: drawnTerrain === 'ocean' ? Number(isCapital) : lerp(0.5, 1.5, rng()),
    culture: region.culture, religion: region.religion, initPop: terrain === 'ocean' ? 0 : pop,
    initClassRatio: terrain === 'ocean' ? { peasants: 0, workers: 0, merchants: 0, soldiers: 0, scholars: 0, nobles: 0, clergy: 0 } : { peasants: 0.5, workers: 0.2, merchants: 0.1, soldiers: 0.08, scholars: 0.04, nobles: 0.04, clergy: 0.04 },
    baseResources: { wood: Math.round(rng() * 5), iron: Math.round(rng() * 3) },
    adjacent: [], distToPlayerCapital: 0,
    elevation: terrain === 'mountain' ? 'high' : (terrain === 'hill' ? 'medium' : 'low'),
    climate: region.climate, hasRiver: rng() > 0.6, isTradeNode: isCapital || rng() > 0.85,
    tradeNodeTier: isCapital ? 2 : (rng() > 0.7 ? 1 : undefined) as 1 | 2 | 3 | undefined,
    fortressLevel: isCapital ? 1 : 0, x, y,
  });
  if (isCapital) nation.capital = provId;
}

// ── 区域省份生成 ──
function generateRegionProvinces(region: RegionTemplate, regionNations: NationDef[], rng: () => number, idOffset: number): ProvinceDef[] {
  const result: ProvinceDef[] = [];

  // 按国家 tier 分配省份（S 先挑，沿海+平原优先）
  // W-fix: 保证每国至少1省（D级城邦必须有地）
  const sortedNations = [...regionNations].sort((a, b) => {
    const tierOrder: Record<NationTier, number> = { S: 0, A: 1, B: 2, C: 3, D: 4 };
    return tierOrder[a.tier] - tierOrder[b.tier];
  });

  // 先给每国分配至少1省
  const minProvinces = sortedNations.length;
  const totalProvinces = Math.max(minProvinces, Math.round(regionNations.reduce((s, nation) => s + lerp(
    NATION_TEMPLATES[nation.tier].provinceCountRange[0],
    NATION_TEMPLATES[nation.tier].provinceCountRange[1],
    rng(),
  ), 0)));

  let provIdx = 0;
  // W-fix: Round 1 - give every nation at least 1 province (capital)
  for (const nation of sortedNations) {
    if (provIdx >= totalProvinces) break;
    addProvince(nation, region, rng, idOffset, provIdx, result, true);
    provIdx++;
  }
  // Round 2 - distribute remaining provinces by tier
  for (const nation of sortedNations) {
    const extraCount = Math.max(0, Math.round(lerp(
      NATION_TEMPLATES[nation.tier].provinceCountRange[0],
      NATION_TEMPLATES[nation.tier].provinceCountRange[1],
      rng(),
    )) - 1);
    for (let i = 0; i < extraCount && provIdx < totalProvinces; i++) {
      addProvince(nation, region, rng, idOffset, provIdx, result, false);
      provIdx++;
    }
  }

  // Fill adjacency
  // 填充相邻关系（简化：同区域同国家省份互为相邻，跨区域留空由后续连通算法处理）
  for (let i = 0; i < result.length; i++) {
    for (let j = i + 1; j < result.length; j++) {
      const a = result[i], b = result[j];
      // 同国家且距离 < 阈值 → 相邻
      if (a.ownerId === b.ownerId) {
        const dist = Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
        if (dist < 80) {
          a.adjacent.push(b.id);
          b.adjacent.push(a.id);
        }
      }
      // 跨国家但距离很近 → 边境相邻
      else {
        const dist = Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
        if (dist < 50) {
          a.adjacent.push(b.id);
          b.adjacent.push(a.id);
        }
      }
    }
  }

  return result;
}

// ── 工具 ──
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

// ── 统计 ──
export function worldStats(result: WorldGenResult): string {
  const tierCounts: Record<string, number> = {};
  for (const n of result.nations) tierCounts[n.tier] = (tierCounts[n.tier] ?? 0) + 1;
  return `${result.nations.length} 国 / ${result.provinces.length} 省 / ${result.relations.length} 外交关系 | S:${tierCounts['S'] ?? 0} A:${tierCounts['A'] ?? 0} B:${tierCounts['B'] ?? 0} C:${tierCounts['C'] ?? 0} D:${tierCounts['D'] ?? 0}`;
}

/** Early generated maps sometimes assigned open water to an inhabited nation's seat. */
export function legacyOceanCapital(state: GameState, p: Province): boolean {
  return p.terrain === 'ocean' && p.id.startsWith('p_') && state.nations[p.ownerId]?.capital === p.id;
}

export function restoreCapitalTerrain(p: Province): void {
  p.terrain = 'coast';
  p.agriBase = Math.max(1, p.agriBase);
}
