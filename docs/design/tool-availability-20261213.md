# 设计工具可用性核实（2026-12-13，UI 设计专项第一步）

基线：ziruiya/fengsu main `a691631`。核实环境：本项目的 Claude Code 云端线程（claude.ai 账号登录，非交互）。
证据等级：**实测**＝本会话里真调用过、看到了返回；**官方**＝读到 Anthropic 官方页面原文；**推断**＝没有直接证据，按上下文推出。
费用口径：本表所有「可用」项都在现有订阅内，没有新增付费，也没有开通任何按量计费。

## 1. 结论（先看这段）

- **Claude Design 独立站（claude.ai/design）明天 2026-12-14 关闭**，已经并入 Claude 成为一种 Artifact 类型。不要在独立站上开任何新工作。
- 本线程里**能直接用的**：Design 画布类型、Design System 类型（都显示 `creatable: true`）、官方 Frontend Design Skill（已启用，无需安装）、`design:*` 插件技能组。
- **用不了的**：`/design-sync`（需要交互式 `/design-login`，本线程跑不了；而且它同步的对象就是明天关闭的独立站项目，价值很低）。`/design` 斜杠命令在本线程没有，但它的功能由 Design 画布类型覆盖。
- 三套原型要求「独立目录、独立构建」，Design 画布是 artboard 文件（`.dc.html`），不是可构建的工程。**建议原型用代码做（独立目录、独立 Next/Vite 构建），Design 画布只当方案对比展示面**，二者不冲突。

## 2. 逐项可用性表

| 工具 | 当前账号/本线程能否用 | 使用限制 | 证据等级与证据 |
|---|---|---|---|
| **Claude Design（独立站 claude.ai/design）** | 只剩 1 天，不建议用 | 2026-12-14 关闭；项目要保留须由所有者点「Move to Claude」或下载 ZIP，聊天与评论不随迁；迁移不可撤销，原件变只读 | **官方**：[Claude Design has moved into Claude（2026-12-01 更新日志）](https://claude.com/changelog/claude-design-has-moved-into-claude)原文「The standalone site at claude.ai/design closes on December 14, 2026」；本会话 DesignSync 工具说明也写明同一日期（**实测**读到） |
| **Claude Design（并入 Claude 后＝Design 画布 Artifact）** | ✅ 能用 | 每个计划都有（含 Free）；产物计入套餐用量限制，大设计消耗更多；无额外收费条款；画布单次 ≤16 MB、≤512 文件/256 MB；默认私有；ZDR 不覆盖 Artifact | **实测**：`list_types` 列出 Design 类型（slug `bcd2878f…`），`describe_type` 返回 `creatable: true`，内容存 `project/*.dc.html`。**官方**：[claude.com/design](https://claude.com/design) FAQ「Claude Design, Claude Slides, and Claude Docs come with every plan, Free included」「Artifacts… count toward your plan's usage limits」 |
| **Design System** | ✅ 能用（账号下目前 0 个） | 新版在 Settings > Design Systems 管理；可从 GitHub 仓库/本地代码/设计文件导入；从 Claude Code 建适合已有 React 组件库；管理员可锁定团队只用一个 | **实测**：Design System 类型（slug `23336be2…`）在 `list_types` 中；`list_artifacts type="Design System"` 返回空。**官方**：同上 FAQ「revamped Design Systems feature… Settings > Design Systems」「Each design system becomes an artifact Claude can use in any conversation, including in Claude Code」 |
| **官方 Frontend Design Skill** | ✅ 已启用，无需安装 | 只是设计指导（审美方向、字体、反模板化），不带工具、不产出文件；免费 | **实测**：本会话技能清单里有 `frontend-design:frontend-design`（从 claude.ai 账号同步的插件），本机另有 `/mnt/skills/public/frontend-design/SKILL.md`，已读到正文。**官方**：[Frontend Design 插件页](https://claude.com/marketplace/plugins/frontend-design)（anthropics/claude-plugins-official） |
| **/design** | ⚠️ 本线程没有这个命令；能力等价物可用 | 官方说法是在 Claude Code 桌面版或终端里用 `/design` 创建、编辑、同步设计项目 | **官方**：claude.com/design FAQ「use /design to create, edit, and sync design projects」。**实测**：本线程技能/命令清单没有 `design` 项。**推断**：它是交互式 Claude Code 的内建命令，云端无人值守线程不提供；这里用 Design 画布类型（上行）做同样的事 |
| **/design-sync** | ❌ 本线程用不了 | 需先在交互式 Claude Code 里跑一次 `/design-login` 授权；同步对象是 claude.ai/design 的设计系统项目，独立站明天关闭，已迁移项目会拒绝上传 | **实测**：调用 `DesignSync list_projects` 返回「needs design-system authorization, and /design-login cannot run in this non-interactive session」。**官方**：claude.com/design「Pull in your design system from Claude Code using /design-sync」 |
| design:* 插件技能（accessibility-review / design-critique / design-system / design-handoff / ux-copy 等） | ✅ 已启用 | 指导类技能，免费 | **实测**：技能清单列出 |

### 需要主人出手的事
没有。上面「用不了」的两项都有等价路线，不建议为 `/design-sync` 去做 `/design-login`（同步目标明天就关）。

## 3. Atlas 已收录设计工具的对照（不重复引进）

主人说的 Atlas 先按 `ziruiya/suzu-github-atlas-data` 查（main `c7f7269`，`inbox/discovery/2026/12/07–13.json` 七个批次全文关键词扫描）：

| 工具 | Atlas 数据仓里有没有 | 本仓现状 | 本专项用法 |
|---|---|---|---|
| Taste Skill（Leonxlnx/taste-skill，MIT） | ✅ 2026-12-08 批次收录（candidate） | 只作为「反面清单」口径写进 docs/design-basis.md、admin-ui-spec §7，未装成技能 | 继续当审查清单用；原型线程可读其 SKILL.md 作参考，不进生产依赖 |
| awesome-design-md（voltagent，MIT） | ❌ 数据仓未检出 | 已用：客人端 Bugatti、管理端 Linear 两份 DESIGN.md 作基准（design-basis.md、admin-ui-spec §1） | 沿用，不另引同类「品牌设计文档集」 |
| ui-ux-pro-max-skill | ❌ 数据仓未检出 | 只在 admin-ui-spec §8 作约束对照，未安装 | 作约束清单，不另引 |
| KokonutUI（MIT，shadcn 体系） | ❌ 数据仓未检出 | admin-ui-spec §2 定为管理端组件底座，**但仓里还没有** `src/components/admin/ui/`（规格未施工） | 原型 B 线直接按规格拷源，不再选其他组件库 |
| Motion / GSAP / Lenis | ❌ 数据仓未检出 | 已在 package.json（motion ^15、gsap ^3.15、lenis ^1.3），另有 embla-carousel-react、lucide-react | 原型沿用，不另引动效库 |

说明：awesome-design-md、ui-ux-pro-max、KokonutUI、Motion/GSAP/Lenis 在 admin-ui-spec 里被称为「Atlas 条目／Atlas 盘点」，但在 suzu-github-atlas-data 数据仓的 discovery 批次里查不到。**推断**：Atlas 的「可直接用」盘点清单存在调研机或其他档里，不在这个数据仓。结论不受影响：这几样本仓已经引进或已定为基准，不需要也不应再引同类。

## 4. 对后续 A/B/C 线和三套原型的建议

1. 原型做成代码工程（每套一个独立目录、独立 `package.json`、虚构数据、不连生产库），这样才满足「独立构建、可交互、可截长图」。
2. 每套原型完成后，另把关键画面放进一个 Design 画布做三套并排对比（私有，主人选定前不分享）。
3. 选定方向后，用 Design System 类型把选中那套的 token、组件、规则沉淀为一个设计系统 Artifact，后续施工方按它对齐，避免再出现「规格写了没施工」的情况（见现状问题清单 X-01）。
