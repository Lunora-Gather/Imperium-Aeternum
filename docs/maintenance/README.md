# 维护手册

Hugging Face 推理的服务端密钥、使用边界和降级策略见 [`AI-INFERENCE.md`](AI-INFERENCE.md)。
目录职责、文件命名和新增模块规则见 [`PROJECT-STRUCTURE.md`](PROJECT-STRUCTURE.md)。
真人长局验收协议与记录模板见 [`../playtesting/20-TURN-PROTOCOL.md`](../playtesting/20-TURN-PROTOCOL.md)。
正式版后的当前优先级与验收边界见 [`CURRENT-ROADMAP.md`](CURRENT-ROADMAP.md)。

## 1. 当前架构基线

核心状态只有一个事实源：`GameState`。完整回合必须经过：

```text
GameStore.nextTurn
  → advanceTurnPipeline
    → processTurn（自身隔离输入）
    → applyNationalPurposeAfterTurn（使命奖励 / 危机升级与化解）
    → applyAmbitionsAfterTurn
    → applyPlayerFocus / applyAIStrategy
    → sanitizeState
  → 一次性写回 Zustand
```

禁止重新引入“启动时覆盖 store 方法”的安装器。回合顺序必须在 `src/gameplay/turnPipeline.ts` 中显式可见并可单测。

## 2. 核心文件职责

| 文件 | 职责 |
| --- | --- |
| `src/types/game.ts` | GameState、Nation、Province、AI 记忆和国运元数据类型 |
| `src/engine/turn.ts` | 唯一正式引擎回合入口、玩家年结和报告生成 |
| `src/engine/aiTurnPhase.ts` | AI 决策、AI 年结、AI 事件与性格刷新 |
| `src/engine/turnIntel.ts` | 世界动态、领土变化和叛军衰减阶段 |
| `src/engine/turnConsequences.ts` | 破产、崩溃、失都、法统失败与叛乱后果 |
| `src/engine/stateClone.ts` | GameState 深拷贝与瞬态缓存隔离 |
| `src/engine/turnIsolation.ts` | 旧调用方兼容入口；不得承载额外规则 |
| `src/utils/id.ts` | 存档内确定性实体 ID 分配与序列解析 |
| `src/gameplay/turnPipeline.ts` | 唯一完整回合编排入口 |
| `src/gameplay/nationalPurpose.ts` | 国家使命分流、阶段奖励、危机预警/升级/化解 |
| `src/gameplay/diplomaticMemory.ts` | 外交事件记忆、衰减与玩家可读解释 |
| `src/gameplay/actions/` | 玩家命令事务服务；失败零副作用，成功结构共享 |
| `src/gameplay/stateHygiene.ts` | 对旧档和运行时状态做可恢复净化 |
| `src/gameplay/stateInvariants.ts` | 只读审计，不静默修复 |
| `src/gameplay/stateOwnership.ts` | 国家与中立省份所有权合约 |
| `src/gameplay/pendingEventResolution.ts` | 待决事件原子化结算 |
| `src/gameplay/turnCausality.ts` | 年报财政、社会、国策、事件与 AI 变化因果链 |
| `src/store/gameStore.ts` | Zustand 薄适配层、场景切换、存读档和管线调用 |
| `src/data/scenarios.ts` | 剧本类型、地图、开局配置与可选国家 |
| `src/gameplay/createScenarioState.ts` | 根据配置创建新局，读档时跳过 |
| `src/gameplay/playerCommands.ts` | 单机与共享版图的命令名、类别、参数与执行函数 |
| `src/store/commandDispatch.ts` | 本地提交、共享操作排队、确认和失败恢复 |
| `src/store/persistence.ts` | 存档迁移、规范化和瘦身 |
| `src/i18n/index.ts` | 全局语言状态、基础词典、延迟词典注册和繁体字符回退 |
| `src/i18n/scoped.ts` | 懒页面精确／模式／片段翻译，不得被引擎层导入 |
| `src/i18n/catalogs/` | 按页面拆分的展示词典；治理词典只随治理页面加载 |

## 3. 永久不变量

- `playerNationId` 必须指向存在的国家，并且只能有一个匹配的 `isPlayer`。
- 省份所有者必须是存在的国家或登记过的中立势力；`barbarian` 不是损坏引用。
- 资源、治理、省份、军队数值不得出现 `NaN` 或 `Infinity`。
- 军队必须属于其容器国家，并位于存在的省份。
- 国家必须有有效本国首都；建筑与军队 ID 不得重复。
- `entityIdCounter` 必须不小于所有已持久化实体 ID 的序列号。
- 战争不得存在无效引用或同一国家对的重复记录，`atWar` 和双向战争条约必须同步。
- 外交关系不得重复，条约与停战期必须双向一致。
- `_relMap` 是运行时缓存，不能进入存档和跨层状态。
- 事件唯一性与冷却按国家隔离；旧档无作用域历史归属玩家，损坏或重复的待决事件在净化阶段移除。
- 待决事件只能结算一次，事件链不得在同回合形成无限循环，UI 必须以调用时的最新 store 状态为准。
- 存档载荷不得包含 `__proto__`、`prototype` 或 `constructor` 对象键，不得超过 5 MB 或当前支持的存档版本。

这些规则由 `stateInvariants.test.ts` 和 `turnPipeline.test.ts` 锁定。

## 4. 常用验证

```bash
npm run typecheck
npm run test:invariants
npm run simulate:stability
npm run simulate:benchmark
npm run simulate:profile
npm run check:bundle
npm test
npm run validate
npm run rc:check
```

`rc:check` 是合并与发布前的最终门禁，包含完整测试而非测试子集。
`test:e2e` 使用后台无窗口 WebKit 执行开局、首回合、存读档和窄屏布局检查。发布流程在远程 Mac 上运行 `npm run test:e2e:safari -- --preview`，通过 Pages 项目路径用原生 Safari 验证本次构建产物。
`simulate:benchmark` 将同一规模下 5 局的逐回合耗时合并，输出 min、p50、p95、max、avg 和最慢回合的位置。计时包含回合结算和待决事件处理。每局单独保留结局与体检结果。
`simulate:profile` 在每种规模运行 50 回合。用 `npm run simulate:stability -- 60 --samples=2 --profile` 可指定样本数和回合数。`choices` 包含玩家事件链，`events` 只包含回合内的事件准备与抽取。各阶段 P95 可能来自不同回合，判断预算应使用 `perTurnMs.p95`。

`simulate:long` 对经典、区域和完整世界分别执行 60 回合、2 样本的长局体检，并输出赤字、缺粮、压力密度和厌战指标；它不能替代真人体验记录。
`check:bundle` 对入口块、App 块、最大 JS、JS 总量和 CSS 总量设置预算；`rc:check` 会在生产构建后自动执行。
`verify:production` 检查公开站点的入口、版本和布局。部署工作流还会把上传前逐文件计算的 SHA-256 摘要传给此检查，核对线上首页、404 页面和所有静态资源，包括按需加载的游戏页面。

## 5. 国际化与部署边界

- 模拟、规则和存档仍以简体中文规范文案作为稳定数据源；翻译只发生在 React 展示层，禁止把已翻译文本送回规则判断。
- 简体中文、繁体中文、英文共享一个 `Locale` 状态。繁体优先使用人工术语，缺项由构建期生成的字符表回退；英文动态顾问文案使用页面级精确、正则和片段组合翻译。
- `npm run generate:i18n` 使用开发依赖 OpenCC 生成约 6 KiB 的字符表；OpenCC 的完整 6 MB 词库不会进入浏览器产物。
- 当前部署保持 GitHub Pages 静态前端 + Appwrite 认证、数据、实时和 Functions。只有需要 SSR、边缘路由或服务端保密接口时才迁入 Vercel；只有接入模型推理时才使用 Hugging Face。业务层不得绑定任一静态托管商。
- 这是网页项目，但 JS/CSS 预算仍约束首屏下载和弱网体验。三语增加的原始 JS 预算为 64 KiB（压缩后约 12 KiB），入口、App 与 CSS 上限不放宽。

## 6. 改动规则

1. 引擎规则保持纯数据输入输出，不导入 React、DOM 或 Zustand。
2. 新增长期状态字段时，同步更新 `GameState`、存档迁移/规范化、净化和不变量测试。
3. 新增中立势力时，只修改 `stateOwnership.ts` 的合法所有者合约，不在各模块复制字符串判断。
4. 修复回合问题时优先在 `turnPipeline` 或 engine 修复，不在组件中补偿错误状态。
5. UI 事件不得直接修改当前 store 对象；所有玩家命令进入 `gameplay/actions` 事务边界。
6. 每个生产崩溃至少补一个不依赖浏览器的回归测试。
7. 存档压缩、预览和保存不得修改当前运行中的 GameState。
8. 不得重新增加第二套完整回合实现；迁移验证使用契约、不变量和确定性重放。
9. 不得在 `processTurn` 后叠加规则补丁；应修复对应子系统并增加边界测试。
10. 建筑产出只能通过共享的 `computeBuildingYields` 公式结算，等级与地形修正不得在 UI 或 AI 中复制。
