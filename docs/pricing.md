# 版本化计价引擎

对应施工计划书 §0-3（价格单一数据源）、§7.2（计价维度）、§11 一期验收⑨（展示价与计价同源同版本）。

## 数据结构（db/migrations/0003_pricing.sql）

- `price_books`：一店一串版本（`version` 递增）。`draft` 可改；`published` 后整本冻结（触发器拒绝改/删明细和版本头）。
- **生效版本**＝该店已发布且 `effective_from <= 当前时刻` 中最新者（`findEffectiveBookId`，唯一一处定义）。
  改价流程：`createDraftFrom(旧版, 生效时刻)` → 修改草稿明细 → `publishPriceBook`（写 audit_logs）。可预约「明天生效」的新价。
- 明细表（全部带 `shop_id`，并用复合外键锁死在本店目录上，A 店价格簿无法给 B 店コース/女孩/エリア定价）：

| 表 | 维度 | 规则 |
|---|---|---|
| `price_book_courses` | コース料金 | 税込円 |
| `price_book_nominations` | 指名料 | 默认四分类 free/photo/net/main；free 可为负数＝フリー割引 |
| `price_book_options` | オプション | 单项价；`included_from_course_minutes` 以上的コース 0 円（コース込み） |
| `price_book_extensions` | 延長 | 按分钟档（15/30 等），未定价的档拒绝 |
| `price_book_time_surcharges` | 时间带加价 | 按**开始时刻**所在营业日的 30 小时制分钟判定 `[from, to)`；`all/weekday/weekend_holiday`；多条命中全部加算 |
| `price_book_area_fees` | 交通費 | 按派遣エリア阶梯；店舗型到店不选エリア＝不加算 |
| `public_holidays` | 祝日 | 管理侧维护，营业日日期命中视为「祝」 |
| `price_books.admission_fee_yen` | 入会金 | 客人申报初回时加算 |
| `price_books.extra_cost_note` | ホテル代等 | 只做「别途」明示，不计入总额 |

- **特別指名料跟人走**（计划书 §15.4）：不在店铺价格簿里，而在人级表 `cast_special_fees`（`cast_id`、`amount_yen`、`effective_from`，只追加）。她在哪家店出勤都是同一个价；指名时在指名料之上加算，フリー不加。改价＝`addCastSpecialFee` 追加一行。0006 已把旧的 `price_book_cast_fees` 迁过来并删除。
- **其余价格跟勤務店走**：応援日用勤務店的价格簿（快照的 `shop_id` 必须等于预约的 `shop_id`）。
- `price_quotes`：下单时写入的不可变价格快照（版本 id + 版本号 + 引擎版本 + 输入 + 行明细 + 总额；指名女孩记 `cast_id`，所用特別指名料记 `cast_special_fee_id`），只能引用已发布版本，禁止 UPDATE/DELETE。

## 计算（src/server/pricing）

- `engine.ts`：纯函数。`baseLines`（コース＋指名料＋特別指名料）是展示价与计价共用的那一段；`quote` 在其上加时间带/オプション/延長/交通費/入会金。全部整数円加法，无舍入；总额为负报错。未定价的项目一律报错，不静默按 0 円。
- `display.ts`：店铺页料金表与女孩页「コース×指名」表，金额全部来自 `basePrice`。
- `repo.ts`：读价格簿（同时按同一时刻装入人级特別指名料）、`createPriceQuote(client, shopId, input)`、`addCastSpecialFee`。

## 给预约内核的接口

建单事务里调用 `createPriceQuote(client, shopId, input, { createdBy })`，把返回的 `id` 写进 `bookings.price_quote_id`、`totalYen` 作为订单价。客人端传来的金额一律不用。改コース/女孩/选项时重新调用生成新快照（旧快照保留）。

## 待客户拍板（按默认施工）

- §12-4 指名料分类与特別指名料定价权：当前按默认四分类＋逐女孩特別指名料（人级，跟人走，§15.4 默认口径）。定版后改数据或扩 `code` 的 CHECK，不改计价逻辑。
- 版本取「下单时刻」生效的版本（客人看到的价＝快照里的价）；时间带按预约开始时刻判定。若客户要求「按服务日的价格版本」需另议。
- 税：现按税込整数円表示与计算；如需税抜表示/端数规则，待定。

## 管理端「料金管理」画面（/admin/shops/[shopId]/prices）

- 版本历史：版本号、状态（草稿／已发布／已撤回）、生效中／预约生效标记、生效时刻、发布人、已被多少报价使用。
- 草稿：「以最新版本新建草稿」复制全部明细；**每店同时只有一份草稿**（`0012_price_admin.sql` 唯一索引）。编辑项：コース、指名料、オプション（含コース连动包含）、延長、时间带加价、エリア交通費、入会金、别途说明。保存时整体替换明细，别店的 id 被外键拒绝、整笔回滚。
- 发布：可填生效时刻（空＝立即；过去时刻按立即处理，不倒填）。发布前检查：在售コース全部有价、フリー有价。
  **生效时刻单调**：不得早于已发布版本的生效时刻（触发器兜底）。
- 撤回：已发布但尚未生效、且没有报价引用的版本可撤回（`status = 'withdrawn'`，保留历史），用于纠正排错的预约发布。生效中的版本不可撤回。
- 预览：选最多 3 名女孩（本店所属＋30 天内来本店应援的），用与客人端女孩页完全相同的 `toCastPriceTable` 显示该版本价格（验收⑨的人工核对入口；测试保证预览＝发布后客人端显示）。
- 特別指名料（跟人走）：本店相关女孩的当前价与预约中的新价。只有**所属店店长或总部**能改（追加一行带生效时刻）；应援受入店店长只读。
- 权限：店长（本店）、总部可改；店员、财务只读。所有写操作留 `audit_logs`（`price_book.draft_create/draft_save/draft_delete/publish/withdraw`、`cast_special_fee.add`）。
- 文案：`src/i18n/messages/prices.ts`（中日双语）；Server Action 只回传结果码，画面按当前语言翻译。
