# CHANGELOG · dsh-boolean

> 版本口径：patch 修 bug/补测试｜minor 新增用户可见功能｜major 破坏性变更。安装：`dsh plugin --profile web add github:TYEclipse/dsh-boolean`

## [0.5.0] — 2026-12-03
### Minor · R118
- [自主进化] 新增第八个工具 **`logic_cover`**：把最小化藏起来的那张**素蕴含项覆盖表**摊开——每个必须为 1 的最小项一行、每个素蕴含项一列，逐行给出「哪几列能覆盖它」。某一最小项只有一列能覆盖，那一列就是必要素蕴含项；必要素蕴含项盖完之后仍剩下的行（`uncoveredByEssentials`）正是需要取舍的地方，`essentialsCoverAll` 直接给结论。
- 三条诚实契约：① 只覆盖无关项的列（`dcOnly`）仍是素蕴含项，`note` 点名「没有任何最小覆盖会用到它」，不悄悄丢掉；② 矛盾式的表是空的（没有行要覆盖），重言式只有一列 `1`；③ 表本身**不依赖搜索预算**——素蕴含项是穷尽枚举，`exact: false` 只说报告的最小覆盖是「已找到的最好」，行与必要列仍是事实。
- 上限 **64 列**，超出直接拒绝而不是截断：少几列的表会把「有两列能盖」读成「只有一列能盖」，错得看不出来；更宽的函数用 `logic_minimize`（它本来就给全部素蕴含项）。
- 测试 188 → 211（新增 `test/cover.test.ts` 23 条），行覆盖率 97.12% → 97.38%（基线棘轮上调）；oracle 新增 F 区（独立的穷尽立方体走法推导每一行，`--check` 断言必要列恰是唯一覆盖列、与它自己的最小化器算出的必要项一致、每个渲染出的列在真值表上恰好覆盖它声称的立方体）。
- 顺带修正 `package.json` 描述：自 v0.4.0 起描述里一直只有和之积（漏了积之和），现补上积之和与覆盖表；keywords 加 `prime-implicants` / `coverage-table` / `essential-prime-implicants`。

## [0.4.0] — 2026-11-13
### Minor · R98
- [自主进化] R98 新增 logic_minimize_pos（最小积之和：反函数最小化 + 德摩根，素子句/falseOn/逐行回代真值表）

## [0.3.0] — 2026-10-24
### Minor · R78
- [自主进化] R78 新增 logic_kmap（卡诺图布局 + 覆盖项圈格反查 + 边折返标注）与 logic_minimize 的 coverTerms

## [0.2.0] — 2026-10-06
### Minor · R61
- 新增第五个工具 **`logic_minimize`**：Quine–McCluskey 最小化到和之积，输出素蕴含项、必要素蕴含项与**项数最少**的覆盖（并列按文字数、再按字典序定序，并如实报告 `unique`）。可选 `dontCare`（无关项最小项下标）——等价于卡诺图那一招：例如 `a & !b & c | a & !b & !c` 配 `dontCare: [6, 7]` 直接化简为 `a`。搜索穷尽（带节点预算），预算耗尽时标 `exact: false` 并返回「必要素蕴含项 + 贪心」，绝不谎称已最小。
- 期望值出处迁移到**仓内** oracle `test/oracle/anchors.py`：真值表用 `itertools` 暴力枚举、最小化用对 `{0,1,-}^n` 全部立方体的**穷尽集合覆盖搜索**（与插件不共享任何 QMC 代码），并新增 `--check` 自检与 `--write-fixture` 重建 fixture（重建结果与原 fixture 逐字节一致）。
- 测试 97 → **144**（新增 46 条最小化用例：并列、无关项、矛盾/重言、预算降级、工具校验与渲染），覆盖率 94.57% → **96.32%**。

### Added (EN)
- New fifth tool **`logic_minimize`**: Quine–McCluskey minimum sum of products with prime implicants, essential implicants and a cover of minimum term count (ties broken by fewest literals, then reading order, with an honest `unique` flag). The optional `dontCare` minterm list is the Karnaugh-map move — `a & !b & c | a & !b & !c` with `dontCare: [6, 7]` collapses to `a`. The search is exhaustive under a node budget; if the budget is ever hit the result is flagged `exact: false` and falls back to essentials + greedy instead of claiming minimality.
- Test anchors moved to an **in-repo** oracle (`test/oracle/anchors.py`): `itertools` enumeration for the fixture and an exhaustive set-cover search over `{0,1,-}^n` for minimization — no Quine–McCluskey code is shared with the plugin. `--check` re-verifies the anchors; `--write-fixture` regenerates the fixture byte-identically.
- Tests 97 → **144**, coverage 94.57% → **96.32%**.

## [0.1.3] — 2026-09-11
### Patch · R31
- [自主进化] 接入版本与覆盖率门禁（工具链）

## [0.1.2] — 2026-09-11
### Patch · R31
- [自主进化] 接入版本与覆盖率门禁（工具链）

## [0.1.1] — 2026-09-11
### Patch · R31
- [自主进化] 接入版本与覆盖率门禁（工具链）

