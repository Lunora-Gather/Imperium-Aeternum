# Changelog

All notable player-facing changes are recorded here. Version numbers follow semantic versioning.

## [1.3.0] - 2026-12-16

- Introduce a three-year public pledge for solo campaigns, with tax and trade commitments, progress reports and consequences.
- Give AI nations distinct diplomatic priorities, bilateral memories, paid envoys and summit proposals. Let distant, trusting nations gradually ease tensions.
- Apply both parties’ relationship requirements to trade, alliances and royal marriages. Track lost territory on transfer and clear claims on recovery.
- Preserve old rulers’ reports and unique choices, isolate each ruler’s event history and prevent duplicate choices when AI takes over.
- Share player command definitions, AI settlement and world clock rules across the browser and gateway. Keep save format V7.

## [1.2.3] - 2026-12-03

- Settle contested provinces once for their opening owner and base population growth on national food demand.
- Exclude fallen partners from trade income, diplomatic victory, missions and war assessments. Match diplomatic advice to available resources and treaty eligibility.
- Apply government and character modifiers to trade, market construction, recruitment and battle. Charge total mobilization exhaustion once and show actual recruits in the order receipt.
- Allow garrison detachments from multiple capital armies, move captured capitals to remaining land and resolve defeat when the last land province falls.
- Recheck grain offers and irrigation prices at acceptance and retire expired or malformed grain contracts on recovery.

## [1.2.2] - 2026-12-02

- Softened scrollbars, progress meters and card accents across all four palettes. Aligned page gutters and panel spacing on wide and narrow screens.
- Added keyboard focus handling and a close button to first-game help. Page navigation and language controls expose the current selection to assistive technology.
- Fixed tax controls at the minimum and maximum rates after repeated adjustments.

## [1.2.1] - 2026-12-02

- Recalculate the projected operating balance after player orders, including tax changes during civil war. The annual report retains the settled figures.
- Preserve an existing campaign’s autosave when a different campaign reaches a periodic save, victory, or legacy play.

## [1.2.0] - 2026-11-27

- Connected generated campaigns to local and foreign markets. Trade missions now require operating routes, and annual reports show actual shipments and first-harvest gains.
- Added distinct eastern openings, a surplus-grain decision, and border pact renewal terms shaped by deliveries, trust and espionage.
- Aligned provincial population, food budgets and trade settlement across solo saves and the authoritative shared world. Older saves retain their progress.

## [1.1.2] - 2026-11-27

- Refined all four themes, including text contrast, buttons, status colors, map labels, and mobile layout.
- Added background save inspection, lossless local compression, and safer cloud slot conflict and reconnect handling.
- Improved shared-world readiness, command retry, lease recovery, and settlement synchronization.
- Corrected turn accounting and strengthened full-world performance checks without raising the turn budgets.
- Preserved chat drafts and composition input across pending sends and network errors.
- Added browser coverage for theme contrast, cloud save recovery, and two-player reconnect.

## [1.1.1] - 2026-07-26

### Fixed

- Added context-aware Traditional Chinese correction after the compact character fallback.
- Corrected diplomacy and event wording such as `關係`, `簽訂`, `乾旱`, `復甦`, and `動盪`.
- Preserved historic and transliterated names such as `亞得里亞海`, `里昂`, and `亞拉里克`.
- Protected unrelated words such as `系統`, `發掘`, and `家裡` from overcorrection.

### Validation

- Added focused context, proper-name, and overcorrection regression tests.
- 499 automated tests across 95 test files.
- Kept every initial-route bundle limit unchanged; the bounded locale data raises only the total inventory cap from 1169 KiB to 1171 KiB.

## [1.1.0] - 2026-07-26

### Added

- Nine campaign presets ranging from the guided Mediterranean opening to regional, world, random, and survival campaigns.
- National missions, escalating crisis chains, diplomatic memory, summit briefings, post-victory legacy play, and a richer event library.
- Appwrite-backed verified accounts, private cloud saves, authoritative shared worlds, player discovery, friend requests, profile cards, world chat, direct chat, and image messages.
- Complete Simplified Chinese, Traditional Chinese, and English interface coverage with an in-game first-campaign journey.

### Improved

- Rebuilt the launch hub, Dashboard command center, annual review, event choices, player cards, chat surfaces, mobile navigation, and responsive shell.
- Added next-turn forecasting, release/readiness diagnostics, save recovery, war previews, clear action rationale, and safe campaign-exit choices.
- Centralized navigation metadata so desktop navigation, mobile navigation, shortcuts, and help targets cannot drift apart.
- Expanded Traditional Chinese generation to cover event and campaign data, then compressed the mapping to keep the existing bundle budget.
- Turned the previously orphaned release-readiness module into a compact, expandable system-health panel on the Dashboard.

### Fixed

- Prevented duplicate event resolution and hardened long-run event invariants.
- Restored shared-world snapshot loading and hardened cloud-save, realtime chat, inbox recovery, logout, and offline behavior.
- Preserved navigation context through annual reports and prevented accidental campaign replacement.
- Kept operation feedback working after the bounded log rolls over, including repeated identical messages.

### Validation

- 496 automated tests across 95 test files.
- Classic, regional, and full-world stability simulations.
- Shared-world engine parity, data validation, strict TypeScript, Pages production build, and bundle budgets.
- Desktop and 390 px browser verification of the long-session feedback path.

## [1.0.0-preview] - 2026-06-27

- First public preview of the playable governance, war, diplomacy, event, report, and save/load loop.

[1.1.2]: https://github.com/Lunora-Gather/Imperium-Aeternum/compare/v1.1.1...v1.1.2
[1.1.1]: https://github.com/Lunora-Gather/Imperium-Aeternum/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/Lunora-Gather/Imperium-Aeternum/compare/v1.0.0-preview...v1.1.0
[1.0.0-preview]: https://github.com/Lunora-Gather/Imperium-Aeternum/releases/tag/v1.0.0-preview
