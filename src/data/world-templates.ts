import type { NationDef, NationTier } from './nations';
import type { GovernmentId } from './governments';
import type { NationalCharacterId } from './national-characters';
import type { RegionTemplate } from './regions';

// ── 国家模板（5 级）──
interface NationTemplate {
  tier: NationTier;
  provinceCountRange: [number, number];
  initGoldRange: [number, number];
  initArmyRange: [number, number];
  initTech: { agri: number; mil: number; admin: number };
  governmentPool: GovernmentId[];
  characterPool: NationalCharacterId[];
}

export const NATION_TEMPLATES: Record<NationTier, NationTemplate> = {
  S: { tier: 'S', provinceCountRange: [15, 25], initGoldRange: [1500, 2500], initArmyRange: [1200, 1800], initTech: { agri: 2, mil: 2, admin: 2 }, governmentPool: ['empire', 'monarchy'], characterPool: ['authoritarian', 'balanced', 'centralization', 'expansionist'] },
  A: { tier: 'A', provinceCountRange: [6, 12], initGoldRange: [800, 1200], initArmyRange: [600, 1000], initTech: { agri: 2, mil: 1, admin: 2 }, governmentPool: ['empire', 'monarchy', 'republic'], characterPool: ['balanced', 'commerce', 'technocracy', 'centralization', 'expansionist', 'mercantilist', 'scholarly'] },
  B: { tier: 'B', provinceCountRange: [3, 6], initGoldRange: [400, 600], initArmyRange: [300, 500], initTech: { agri: 1, mil: 1, admin: 1 }, governmentPool: ['monarchy', 'republic', 'federation'], characterPool: ['balanced', 'commerce', 'technocracy', 'welfare', 'maritime', 'scholarly', 'revolutionary', 'centralization', 'expansionist'] },
  C: { tier: 'C', provinceCountRange: [2, 4], initGoldRange: [200, 300], initArmyRange: [150, 250], initTech: { agri: 1, mil: 1, admin: 1 }, governmentPool: ['monarchy', 'republic', 'tribe'], characterPool: ['balanced', 'feudal', 'commerce', 'isolationist', 'maritime', 'welfare', 'mercantilist', 'religiosity', 'scholarly', 'revolutionary'] },
  D: { tier: 'D', provinceCountRange: [1, 2], initGoldRange: [100, 150], initArmyRange: [80, 120], initTech: { agri: 1, mil: 1, admin: 1 }, governmentPool: ['tribe', 'junta', 'theocracy'], characterPool: ['militarism', 'feudal', 'balanced', 'isolationist', 'religiosity', 'revolutionary', 'welfare', 'centralization', 'expansionist'] },
};

// ── 手写 S/A/B 级关键国 ──
// 这些国家有独特名字/性格/资源，生成器会按所属区域精确放置。
export const KEY_NATIONS: Partial<NationDef>[] = [
  // 地中海
  { id: 'n_med_rome', name: '罗马', tier: 'A', government: 'monarchy', character: 'balanced', initGold: 300, initFood: 400, initArmy: { size: 200, morale: 60, training: 50, equipment: 40 } },
  { id: 'n_med_carthage', name: '迦太基', tier: 'A', government: 'republic', character: 'commerce', initGold: 500, initFood: 350, initArmy: { size: 150, morale: 50, training: 45, equipment: 50 } },
  { id: 'n_med_syracuse', name: '叙拉古', tier: 'B', government: 'republic', character: 'technocracy', initGold: 350, initFood: 300, initArmy: { size: 180, morale: 55, training: 55, equipment: 55 } },
  // 中东
  { id: 'n_me_persia', name: '波斯帝国', tier: 'S', government: 'empire', character: 'authoritarian', initGold: 2000, initFood: 500, initArmy: { size: 1500, morale: 60, training: 55, equipment: 55 } },
  { id: 'n_me_parthia', name: '帕提亚', tier: 'A', government: 'monarchy', character: 'militarism', initGold: 800, initFood: 300, initArmy: { size: 800, morale: 65, training: 50, equipment: 50 } },
  // 东亚
  { id: 'n_ea_qin', name: '秦帝国', tier: 'S', government: 'empire', character: 'authoritarian', initGold: 1800, initFood: 600, initArmy: { size: 1600, morale: 55, training: 60, equipment: 50 } },
  { id: 'n_ea_han', name: '汉', tier: 'A', government: 'monarchy', character: 'balanced', initGold: 1000, initFood: 500, initArmy: { size: 700, morale: 50, training: 50, equipment: 45 } },
  // 南亚
  { id: 'n_sa_maurya', name: '孔雀帝国', tier: 'A', government: 'empire', character: 'welfare', initGold: 900, initFood: 450, initArmy: { size: 650, morale: 50, training: 50, equipment: 45 } },
  // 北非
  { id: 'n_na_egypt', name: '埃及', tier: 'B', government: 'theocracy', character: 'religiosity', initGold: 400, initFood: 350, initArmy: { size: 300, morale: 50, training: 45, equipment: 40 } },
  { id: 'n_na_carthage', name: '努米底亚', tier: 'B', government: 'monarchy', character: 'militarism', initGold: 380, initFood: 300, initArmy: { size: 320, morale: 55, training: 45, equipment: 40 } },
  // 美洲
  { id: 'n_am_inca', name: '印加帝国', tier: 'A', government: 'empire', character: 'authoritarian', initGold: 700, initFood: 400, initArmy: { size: 600, morale: 55, training: 40, equipment: 35 } },
  { id: 'n_am_aztec', name: '阿兹特克', tier: 'B', government: 'junta', character: 'militarism', initGold: 400, initFood: 300, initArmy: { size: 400, morale: 60, training: 45, equipment: 30 } },
  { id: 'n_am_maya', name: '玛雅', tier: 'B', government: 'theocracy', character: 'technocracy', initGold: 350, initFood: 280, initArmy: { size: 200, morale: 45, training: 40, equipment: 30 } },
  // 东欧
  { id: 'n_ee_kievan', name: '基辅罗斯', tier: 'B', government: 'monarchy', character: 'balanced', initGold: 400, initFood: 350, initArmy: { size: 350, morale: 50, training: 45, equipment: 40 } },
  // 中亚
  { id: 'n_ca_xiongnu', name: '匈奴汗国', tier: 'B', government: 'nomad_khanate', character: 'militarism', initGold: 300, initFood: 200, initArmy: { size: 500, morale: 65, training: 55, equipment: 35 } },
  // 西欧
  { id: 'n_we_frank', name: '法兰克', tier: 'A', government: 'monarchy', character: 'balanced', initGold: 800, initFood: 400, initArmy: { size: 600, morale: 50, training: 45, equipment: 45 } },
  // 大洋洲
  { id: 'n_oc_srivijaya', name: '室利佛逝', tier: 'B', government: 'merchant_republic', character: 'commerce', initGold: 450, initFood: 300, initArmy: { size: 250, morale: 45, training: 40, equipment: 35 } },
];

// 关键国必须按明确区域放置，不能只靠 id 前缀。
// 例如 n_sa_ 同时可能表示 South Asia，也可能被误认为 Southern Africa。
export const KEY_NATION_REGION: Record<string, RegionTemplate['continent']> = {
  n_med_rome: 'mediterranean',
  n_med_carthage: 'mediterranean',
  n_med_syracuse: 'mediterranean',
  n_me_persia: 'middle_east',
  n_me_parthia: 'middle_east',
  n_ea_qin: 'asia_east',
  n_ea_han: 'asia_east',
  n_sa_maurya: 'asia_south',
  n_na_egypt: 'africa_n',
  n_na_carthage: 'africa_n',
  n_am_inca: 'americas',
  n_am_aztec: 'americas',
  n_am_maya: 'americas',
  n_ee_kievan: 'europe_e',
  n_ca_xiongnu: 'asia_central',
  n_we_frank: 'europe_w',
  n_oc_srivijaya: 'oceania',
};

export function defaultAIWeights(tier: NationTier): NationDef['aiWeights'] {
  const base = { taxUp: 1.0, buildFarm: 1.0, suppress: 0.8, expandArmy: 0.8, alliance: 1.0, declareWar: 0.6, research: 1.0 };
  if (tier === 'S' || tier === 'A') return { ...base, expandArmy: 1.2, declareWar: 0.9, research: 1.2 };
  if (tier === 'D') return { ...base, taxUp: 0.6, buildFarm: 0.5, expandArmy: 0.4, declareWar: 0.3, alliance: 1.5 };
  return base;
}
