# 単店化 A 档（URL/路由层）审查包（2026-12-17）

- 范围：盘点报告 `~/workspace/fengsu-single-shop-inventory-20261217.md` §6 的 A 档のみ。B 档（SITE_SHOP_SLUG 过滤机制、管理端 URL、跨店代码）、C 档（数据模型）には一切触れていない。データ操作ゼロ、未部署（候補＋本書まで）。
- 分工：設計＝盤点 §6＋施工单口径／施工＝Claude／審查＝独立主審＋協调者地面真值验收（本書は施工側の自己申告であり審查結论ではない）。
- 追加項（ユーザー 2026-12-17 01:34 親点）：検索結果の表示三要素（favicon／WebSite 名／紹介文）を本批に併合済み（§5）。

## 1. 変更清单

### 1.1 路由搬迁（git mv、履歴保持）
| 旧 | 新 | 備考 |
|---|---|---|
| `(public)/[lang]/shop/[slug]/page.tsx`（店舗トップ） | 削除しホームへ統合 | §2 の対応表 |
| `(public)/[lang]/shop/[slug]/layout.tsx`（ShopHeader 帯＋操作バー） | 削除し `src/components/guest/shop/ShopChrome.tsx` へ移設 | 各根パスページとホームが取り込む |
| `shop/[slug]/girls/page.tsx` | `(public)/[lang]/girls/page.tsx` | |
| `shop/[slug]/schedule/page.tsx` | `(public)/[lang]/schedule/page.tsx` | |
| `shop/[slug]/price/page.tsx` | `(public)/[lang]/price/page.tsx` | |
| `shop/[slug]/info/page.tsx` | `(public)/[lang]/info/page.tsx` | |
| `shop/[slug]/available/page.tsx` | `(public)/[lang]/available/page.tsx` | canonical は `/schedule` のまま |
| `shop/[slug]/coupons/page.tsx`＋`actions.ts` | `(public)/[lang]/coupons/` | actions.ts は無変更（slug は内部引数として継続使用） |

- 各ページの店舗解決：URL の slug を廃し `siteShop(locale)`（`src/server/guest/pages.ts` に新設）で取得。口径＝SITE_SHOP_SLUG 設定時はその店舗、未設定時は公開店舗の先頭（slug 順、ホームの並びと同一）。SITE_SHOP_SLUG の过滤机制自体（site-shop.ts）は無変更（B 档範囲）。
- パンくず：旧「トップ › 店名 › 現在页」の店名項は、店舗トップ＝ホームとなったため各ページで削除（トップ › 現在页）。
- ShopTabs／ShopActionBar／CampaignStrip から slug 引数を撤去し、リンク先を根パスに変更（`src/components/guest/ui.tsx`）。ShopTimetable の slug 引数も撤去（available リンクは `/available`）。

### 1.2 proxy.ts
- 旧パス 301 を新設：`/shop` → `/`、`/shop/<slug>` → `/`、`/shop/<slug>/<tab>` → `/<tab>`（tab = girls/schedule/price/info/available/coupons の 7 件。クエリ引き継ぎ、`/ja` 前缀付きも一跳）。判定は純関数 `legacyShopRedirect()` として単体テスト対象化。未知の子パスは重定向せず自然 404。
- entityOf から shop 種別を削除（girl/area/station の存在性チェック＝真 404 の語義は不変）。

### 1.3 sitemap.ts
- 店舗ごとの 5 件（`/shop/<slug>` 系）を、公開店舗があれば 1 組だけ出す根パス 5 件（`/` daily 1、`/girls` hourly 0.8、`/schedule` hourly 0.8、`/price` weekly 0.7、`/info` weekly 0.6）に置換。既存の単独 `/` エントリは統合側に寄せて重複排除 → 総数不変（本番 1 店構成で 34 件）。

### 1.4 リンク・canonical・JSON-LD
- src 内の字面量 `/shop/` URL 92 件（22 ファイル）を全て新パスへ（店舗トップ→`/`、各タブ→根パス）。対象：各ページ、area/girl/diary 页、reserve/BookingWizard、Timetable、AreaShopList、HomeShopSection、KomakiLanding、StationPageView、ui.tsx、seo.ts、sitemap、i18n/routing（注释示例含む）。
- 残存 `/shop/` は `@/components/guest/shop/*` のモジュール import パス（既存ディレクトリ名、URL ではない）のみ。URL リテラルとしての `/shop/` は 0 件（単体テストのソース走査で担保）。
- 内部パラメータ `?shop=<slug>`（予約導線）と `/shops/<slug>/…` 静的アセットパスは URL 構造ではなく対象外（従来通り）。
- `shopJsonLd()`：`@id` = `https://1819nagoya.com/#shop`（APP_BASE_URL 基準）、`url` = ルート。市級 PostalAddress（県＋市、streetAddress/postalCode 無し）と areaServed は原樣保持。
- girl 页 JSON-LD（castJsonLd）：worksFor の `@id`/`url`、Event location の `url` をルートへ。
- 各页 generateMetadata の canonical 自指は新パス（available の canonical は `/schedule`）。

## 2. 店舗本体页 → ホーム統合の内容块对照表

ホーム現行構成（HomeCover の活動横幅主視覚はユーザー親令のため不動）を保持し、店舗トップのブロックを以下の通り振り分けた。重複は 1 つだけ残す原則。

| 店舗トップのブロック | 統合後の落点 | 判定理由 |
|---|---|---|
| Breadcrumbs（トップ›店名）＋BreadcrumbList | 落とす | ホーム自身へのパンくずは意味を持たない |
| LocalBusiness JSON-LD（shopJsonLd） | ホームに追加（ちょうど 1 件） | A 档要件 §5 |
| ShopHero（hero 写真＋H1 帯） | 落とす（HomeCover が H1・主視覚を担う） | 重複（主視覚は親令で横幅が正） |
| AvailabilityStrip（本日/待機/勤務中カウント→schedule） | ホームに追加（HomeCover 直下） | ホームに無い |
| ShopTabs（current=top） | ホームに追加（HomeCover 直下） | 盤点で明示された統合対象 |
| ConceptSection | ホームに追加（HomeIntro の後） | ホームに無い |
| PickupSection（店長おすすめ） | ホームに追加 | ホームに無い（HomeShopSection の本日出勤とは別枠） |
| 本日の出勤 CastGrid＋schedule リンク | 落とす（HomeShopSection が同役を担う） | 重複 |
| CampaignStrip | ホームに追加 | ホームに無い |
| DiaryList（店舗女孩の日記） | 落とす（ホームの最新日記一覧が同役） | 重複 |
| 料金抜粋（PriceBill）＋price リンク | ホームに追加 | ホームに無い（リンクのみだった） |
| クーポン最大割引セクション | ホームに追加（campaigns がある時のみ） | ホームに無い |
| ランキング（RankingList） | ホームに追加 | ホームに無い |
| 店舗情報セクション（営業時間/電話/住所・派遣エリア＋info リンク） | 落とす（HomeIntro の営業情報が同内容） | 重複。詳細は /info が正 |
| PublicReviews（店舗口コミ） | ホームに追加（`?reviews=` ページング継続） | ホームに無い |
| layout の ShopHeader 帯（店名・電話チップ・受付停止通知） | ShopChrome として各タブ页へ（ホームは HomeCover 帯と重複するため操作バーのみ） | 殻の移設（施工单口径） |
| layout の ShopActionBar（電話/出勤表） | ShopChrome 経由で全店舗页＋ホーム | 同上 |

- 上記ブロック群は単店サイト（SITE_SHOP_SLUG 設定かつ公開店舗 1 件）でのみホームに出力。多店モードのホーム構成は従来通り不変。

## 3. ファイル清单（変更）

- 移動/削除：§1.1 の表の通り（8 ファイル移動、2 ファイル削除）。
- 新規：`src/components/guest/shop/ShopChrome.tsx`、`src/app/icon.png`、`tests/unit/single-shop-routes.test.ts`、`e2e/single-shop.spec.ts`、本書。
- 変更：`src/proxy.ts`、`src/app/(public)/[lang]/page.tsx`、`src/app/sitemap.ts`、`src/server/guest/seo.ts`、`src/server/guest/pages.ts`（siteShop 追加）、`src/i18n/routing.ts`、`src/components/guest/ui.tsx`、`src/components/guest/Timetable.tsx`、`src/components/guest/AreaShopList.tsx`、`src/components/guest/StationPageView.tsx`、`src/components/guest/HomeShopSection.tsx`、`src/components/guest/KomakiLanding.tsx`、`src/app/(public)/[lang]/area/[area]/[genre]/page.tsx`、`src/app/(public)/[lang]/girl/[castId]/page.tsx`、`src/app/(public)/[lang]/girl/[castId]/diary/[diaryId]/page.tsx`、`src/app/(public)/[lang]/reserve/page.tsx`、`src/app/(public)/[lang]/reserve/BookingWizard.tsx`、`scripts/seo-check.ts`（店舗页＝ホームとして追随）、`src/app/favicon.ico`（差替）、`docs/guest-site.md`（ルート表更新）。
- テスト追随：`tests/unit/cast-jsonld.test.ts`、`tests/unit/seo-launch.test.ts`、`tests/unit/i18n.test.ts`、`tests/unit/request-meta.test.ts`、`e2e/three-ends.spec.ts`、`playwright.config.ts`。

## 4. テスト・CI 証拠（施工側実測）

- typecheck：通過（next typegen 含む）。
- lint：0 errors / 2 warnings（いずれも既存の HomeCover `<img>` 警告。本批由来の警告は解消済み）。
- 単体＋DB 統合（`npm test`）：49 ファイル、466 passed / 7 skipped（S3 条件付きの既存 skip）。うち新規 `tests/unit/single-shop-routes.test.ts` 86 件（301 対応表・proxy 実挙動・JSON-LD ルート化・favicon 仕様・ソース走査での旧パス 0 件・sitemap 根パス・ホーム LocalBusiness 1 件）。
- build：成功（`/icon.png` ルート生成を確認）。
- e2e（`npm run e2e`、ローカル Mac）：42 passed / 0 failed。
  - 新規 `e2e/single-shop.spec.ts`（第 2 サーバ＝SITE_SHOP_SLUG=komaki）：301 ×7、ホーム三要素＋LocalBusiness/WebSite 各 1 件、favicon 200＋48 倍数サイズ、sitemap 旧パス無し、/girls・/schedule・/available 導線、/price・/info・/coupons 表示、業態開関（旧 three-ends 岐阜店ケースを /info で継続）。
  - three-ends の追随：旧店舗パス 301 の検証を追加、girls/schedule ケースは single-shop.spec へ移設、「店舗ページへ」導線の検証は根パスリンク検証に置換、岐阜店業態ケースは single-shop 側へ移設。
  - playwright.config：第 2 webServer（単店モード、PORT+1）を追加。主サーバは SITE_SHOP_SLUG="" で固定し、開発 .env の単店指定が多店 e2e に漏れないようにした（ローカル .env に SITE_SHOP_SLUG=komaki がある環境でのみ顕在化した問題。CI には .env が無いため従来も影響なし）。
- CI：main／shop/komaki 両ブランチの GitHub Actions run id と結果は施工報告に記載（本書はコミット前に書くため証拠は報告側）。

## 5. 表示三要素（2026-12-17 追加項）の查実結果

| 要素 | 查実 | 処置 |
|---|---|---|
| favicon | `src/app/favicon.ico` は存在したが中身は **Next.js 既定ロゴ**（黒地に N）でブランドと無関係＝実質未設定と判定 | 既存ブランド資産 `public/common/motif-bell-flower.png`（鈴ロゴ、HomeCover 帯で使用中）から再生成：ICO（48/32/16、PNG・RGBA。Next の ICO デコーダ要件に合わせ sharp で生成）＋ `src/app/icon.png`（192×192＝48×4）を追加。`<link rel="icon">` は Next のファイル規約で自動出力、/favicon.ico は 200（e2e で実測） |
| WebSite 名 | ホームに WebSite JSON-LD（name＝SITE_NAME）は既に有り。og:site_name も publicMetadata が SITE_NAME で出力済み | 無変更で要件充足を確認（単体＋e2e で各 1 件・値を検証）。単店本番では SITE_NAME＝正式店名（title の店名部分と同一口径） |
| 紹介文 | ホーム meta description は単店用 `home.seoDescription`（小牧デリヘル公式・キャンペーン・出勤/料金への言及あり）が設定済み。og:description は publicMetadata が同値を同期 | 文案は既存 SEO 方案の定版のため無変更。要件（meta と og の一致）は単体テストで担保 |

- 協调者验收口径への対応：ホーム源码の icon link／WebSite JSON-LD name／og:site_name／meta description／og:description の在位と、favicon 200＋尺寸は e2e（single-shop.spec）で機械検証済み。公网 curl 读回は部署後（本批は未部署）。

## 6. 既知のリスク・未決項

1. **多店モードでの根パスページの店舗解決**：SITE_SHOP_SLUG 未設定時、根パス店舗页は「公開店舗の先頭（slug 順）」を表示する。これは単店前提の A 档における開発/検証用の落点であり、多店サイトとして根パス页を公開する意味は無い（旧パスは全て 301 で潰れる）。本番（komaki 単店）では SITE_SHOP_SLUG=komaki で一意に定まる。口径の是非は主審・協调者の判定に委ねる。
2. **area/station 页などからの店舗リンク**：単店前提で全て根パス（`/`・`/girls` 等）に寄せた。多店モードでは「その店のページ」ではなく本站トップを指す（A 档の「92 件全改」口径通り）。
3. **ホームの H1**：店舗トップの ShopHero（SEO 見出し付き H1）は重複として落とし、HomeCover の H1 が唯一の H1。店舗トップ固有の title/description はホーム側 generateMetadata（単店用 seoTitle/seoDescription）が担うため meta は不変。
4. **sitemap の `/` 頻度**：旧店舗トップは hourly/0.9、ホームは daily/1。統合後は daily/1 を採用（総数 34 は維持）。
5. **CI で検出した要修正（修正済み）**：初回 CI（main run 49852358538／komaki run 49852412356）は build 失敗。原因＝siteShop のフォールバックが generateMetadata のプリレンダ中に new Date() を引いた（ローカルは .env の SITE_SHOP_SLUG で別経路となり再現しなかった）。フォールバックを日付に触れない slug 照会に変更し、.env 無しのクリーン環境で build 再現確認済み。修正コミットは施工報告に記載。
6. 部署・本番データには未着手。部署時の確認点：本番ホームで LocalBusiness が 1 件だけ出ること、旧 URL 7 件の 301、favicon 差替の反映（CDN キャッシュ）。
