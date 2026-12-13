# 管理端 UI 规格（2026-12-13 定版）

用户裁定（2026-12-13 17:05/17:07）：管理端 UI「差的跟 excel 一样的既视感」，且明令不许施工方即兴发挥——设计基准从 Atlas 的 awesome-design-md 挑选、组件用 Atlas 盘点过的现成底座。本规格定版后才许写管理端 UI 代码；功能整改（台账重复入口、女孩价格/选项入口、派遣页、客人列表）不受本规格阻塞，可并行先行，最后统一按本规格换皮。

## 1. 设计基准：Linear（DESIGN.md）

- 来源：Atlas 条目 awesome-design-md（voltagent/awesome-design-md，MIT，139k 星）内的 `design-md/linear.app/DESIGN.md`
  - 仓库：https://github.com/voltagent/awesome-design-md
  - 条目原文：https://raw.githubusercontent.com/voltagent/awesome-design-md/main/design-md/linear.app/DESIGN.md
- 选它的理由：58 份品牌文档里，Linear 是唯一以「高密度产品工作台」为本体的设计系统——四级 surface 阶梯、hairline 发际线分隔、单一强调色、状态 pill、密集行高、组件级数值规格（button/input/badge/row 都有定值），整套可直接迁移到管理台。Airtable 太轻、Notion 是文档气质、Stripe 是营销面，都不对口。
- 采其「骨架」而非「皮」：Linear 原案是近黑暗色画布。管理端在明亮店铺环境里长时使用、且要与客人端夜刊式（暖纸/墨/朱砂）同属一个产品，定版为**浅色映射**：借 Linear 的 token 结构、间距/圆角阶梯、组件规格与密度，把色值映射到夜刊式色板（见 §3）。暗色画布不采，理由如上，记录在案。

## 2. 组件底座：KokonutUI（拷源进仓）

- 来源：Atlas 盘点「可直接用」条目 KokonutUI（kokonut-labs/kokonutui，MIT，shadcn/ui 体系）
  - 仓库：https://github.com/kokonut-labs/kokonutui
- 定版：**KokonutUI 为管理端组件底座**。拷源进仓的组件（源文件 → 本仓落点，逐件在文件头注释标源 URL 与改造点）：
  - `components/ui/button.tsx` → `src/components/admin/ui/Button.tsx`（去 cva/Radix 依赖，改 token 色值与本规格尺寸）
  - `components/ui/card.tsx` → `src/components/admin/ui/Card.tsx`（改 surface/hairline 口径）
  - `components/ui/textarea.tsx` → `src/components/admin/ui/Textarea.tsx`
- 同体系自研（KokonutUI 无对应件，按同一模式补齐，文件头标「同体系自研」）：Badge、Input、Table、StatTile、SideNav、SectionTitle。
- 不选 HeroUI 的理由：运行时组件库需引入其主题/插件体系，与本仓既有 Tailwind 4 `@theme` token 双轨冲突，且不可逐件审计源码；KokonutUI 拷源模式符合本仓「代码 100% 控制权」口径。
- 动效：Motion 只许用于侧栏展开/数字变化等功能性微动效，管理端不做装饰动效。

## 3. Token（映射到 globals.css 的 `.admin` 作用域）

| 类别 | 定版值 |
|---|---|
| canvas（内容区底） | `#F6F3EC`（暖纸去黄） |
| surface-1（卡面） | `#FFFCF6` |
| surface-2（斑马纹/悬停） | `#EFE9DD` |
| surface-3（侧栏选中底） | `#2A2522` |
| ink（正文） | `#181514` |
| ink-muted（次要字） | `#685A51` |
| ink-tertiary（辅助） | `#97897D` |
| hairline（分隔线） | `#DCCFC1` |
| hairline-strong | `#C9BBA6` |
| accent（唯一行动色） | `#A23227`（朱砂，与客人端同） |
| accent-strong（hover） | `#82261D` |
| sidebar（侧栏底） | `#181514`（墨），字 `#F7F2EA`，次要 `#A79B8E` |
| semantic | 成功 `#245844`／警告 `#9A6206`／危险 `#B3261E`／进行中 `#1E5AA8`／中立 `#685A51`（状态一律色+文字，不只变色） |
| 字阶 | 12（表头/辅助）/13（表格正文）/14（正文）/16（区块题）/20（页题）/24（KPI 标签值下限）/28（KPI 值）；金额/时刻/件数一律 tabular-nums |
| 字体 | 沿用全站 `--font-sans`（不新增第三方字体请求） |
| 间距 | 4 基准：4/8/12/16/24/32；内容区 padding 24；区块间距 24 |
| 圆角 | 输入/按钮 6、卡片 8、徽章 pill（唯一例外）、表格外框 8；禁止 >8 的圆角 |

## 4. 布局结构

- 左侧栏 232px 固定（墨底）：顶部＝店名＋店铺切换（回 /admin）；导航分组——
  - 日次運用：ホーム／予約台帳／電話直接受付／派遣ボード／出勤・班表
  - 店舗管理：女の子／料金／お客様／クーポン／掲載審査／日次レポート
  - 店舗設定：店舗設定／スタッフ
- 选中项：surface-3 底＋左侧 3px 朱砂条＋白字；未选中：次要字、hover 提亮。
- <1024px 时侧栏收为顶部横条（导航横滚），不隐藏任何入口。
- 顶栏（内容区上方）：页题（20px）＋营业日＋关键提醒（漏拨/超时件数徽章，有才显示）。
- 内容区不再套 `max-w-6xl` 居中：工作台流式宽度，两侧 padding 24。
- 页内结构三面貌分工：KPI 瓦（数字面貌）／列表・表格（行面貌）／表单（字段面貌），不许全页同一种卡片脸。

## 5. 组件规格（数值定版，源：Linear 组件规格映射）

- **Button**：高 36（主）/30（小）；padding 8×14；radius 6；字 14/500。主＝朱砂底白字；次＝surface-1 底＋hairline 边＋ink 字；幽灵＝无底无边、hover surface-2；危险＝危险色底白字。禁用浏览器默认按钮外观。
- **Input/Select/Textarea**：高 36；padding 8×12；radius 6；surface-1 底＋hairline 边；focus＝accent 2px 环。标签 13px/500，字段间距 12。
- **Table**：表头 12px 大写风（字距 0.04em）ink-muted、底 surface-2；行高 40（密集面 36）；斑马纹 surface-2 隔行；hover 再深一阶；行间 hairline；数字右对齐 tabular；外框 radius 8＋hairline。禁止裸 `border` 默认灰表。
- **Badge**：pill；padding 2×8；12px；semantic 五色各备浅底深字一对；状态文字与客人端/台账状态名一致。
- **StatTile（KPI）**：surface-1 卡；标签 12 muted；值 28/600 tabular；alert 时左侧 3px 危险/警告条＋值变色；整瓦可点进对应页。
- **Card/Section**：surface-1＋hairline＋radius 8；区块题 16/600＋右侧可放次级操作；区块间以间距区分，不层层嵌套卡片。
- **Flash**：成功/错误条沿用现有语义色，改 radius 6＋左色条。

## 6. 适用页面清单（本批换皮范围）

店舗ホーム／予約台帳／電話直接受付／派遣ボード／出勤・班表／女の子一覧・档案／料金／お客様／クーポン／掲載審査／日次レポート／店舗設定／スタッフ／管理トップ（/admin 店舗選択）。HQ 各页只跟随 token（不重构布局），不在本批范围。

## 7. 反 AI 味自查（Taste 清单，逐项打勾，验收时复核）

- ☑ 渐变：管理端全域 0 处渐变（背景、按钮、标题都不用）
- ☑ 圆角：≤8px，pill 仅限徽章；无大圆角胶囊卡海
- ☑ 重复卡片脸：KPI/列表/表单三面貌分工（§4），同页不复制同一种卡
- ☑ 裸表格感：斑马纹＋悬停＋发际线＋表头处理（§5 Table），无默认灰框表
- ☑ 默认按钮：全部走 Button 组件三级层级，无裸 `<button>` 默认样式
- ☑ 链接海：正文不滥用下划线蓝链；行内操作用小按钮/幽灵按钮
- ☑ 对齐：金额・时刻・件数 tabular 右对齐；标题左对齐，不居中堆叠
- ☑ 装饰克制：无玻璃拟态、无发光、无阴影堆叠（阴影只许侧栏与内容区之间一道发际线）
- ☑ 图标：如需图标只用 lucide-react 16px 同尺寸，不用 emoji 充图标

## 8. ui-ux-pro-max 约束对照

- 配色：单一 accent＋五 semantic，禁止页面自创色值（全部走 token）。
- 排版：字阶七档封顶，同页不出现表外字号；行高正文 1.5、表格 1.4。
- 组件选型：同类控件全站同组件（Button/Input/Table/Badge），不一页一写法。
- 密度：管理台以 13px 表格正文＋40px 行高为基准密度，不为「好看」放大留白。
- 可达性：正文对比 ≥4.5:1（ink on canvas 实测达标）；focus 环全控件可见；点击热区 ≥36px（主按钮）/≥28px（行内小按钮，配 padding 补偿）。
- 状态完整：空/载入/错误三态每页都要有面貌（沿用 Loading/Flash/空文案，换皮不丢）。

## 9. 施工顺序与验收

1. 本规格提交（单独 commit）→ 2. 功能整改四条（独立提交）→ 3. UI 换皮（token+侧栏+组件 → 逐页应用）→ 4. 全套验证＋公网截图逐页自查（桌面视口）：首页/台账/班表/女孩/客人/派遣/报表各一张，对照 §7 逐项复核。
