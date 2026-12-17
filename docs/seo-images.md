# 画像・CWV 規約（SEO A2–A7、2026-12-17）

## A2 フォント・スクリプト

- フォントは `next/font/google` でビルド時自托管（`theme.ts`、`preload: false`、`display: swap`）。
  実行時に Google Fonts 等の第三者へリクエストしない。店舗分支のフォントも同じ方式。
- 第三者スクリプト（解析タグ等）は客人端に入れていない。入れる場合は必ず遅延読み込み
  （`next/script` の `lazyOnload` 相当）とし、LCP をブロックしないこと。
- 非クリティカルな自前スクリプト（Lenis スムーズスクロール）はアイドル時に動的 import する。

## A3/A4 next/image と圧縮

- 静的画像（`public/` 配下：hero / concept / campaign-banner / motif 等）は `next/image` 経由。
  `next.config.ts` の `images` 設定で WebP・品質 80・レスポンシブサイズに変換される
  （単图 ≤100KB が目安。原图は有損再圧縮しない——最適化器の出力で賄う）。
- `width` / `height` は必ず明示し、CLS を防ぐ。`sizes` は表示幅に合わせる。
- **女孩写真（`/media/p/<token>/w640.webp` 等）は next/image を使わない。**
  理由：承認時に生成済みの多サイズ WebP（w320/w640/w1280、品質 80、`src/server/media/image.ts`）
  を `srcSet` で直接配信しており、最適化は済んでいる。next/image の最適化キャッシュを
  経由すると、写真を下架（taken_down）してもキャッシュ側に画像が残り即時失効できない。
  日記画像も同じ理由（受众校验と即時失効が必要）。
- アップロード流水线（A4）：母版は EXIF 除去後に再编码、派生図は WebP 品質 80 の
  3 サイズ。存量原图の有損重圧はしない。

## A5 LCP

- 首页主视觉（店舗分支では campaign-banner、それ以外は hero）と女孩页主写真・日記画像は
  `loading="eager"` ＋ `fetchPriority="high"`。それ以外の画像は `loading="lazy"`。

## A6 ファイル名

- 新規静的画像は半角英数字＋ハイフンのみ（`src/lib/image-filename.ts` の
  `IMAGE_FILENAME_RE`）。例：`komaki-delihel-hero.jpg`。日本語名・空白・大文字禁止。
- 存量ファイル名は一括変更しない：外部リンク・検索エンジンの画像索引が切れるため。
  変更が必要な場合は旧 URL からのリダイレクトとセットで個別に行う。

## A7 alt テキスト

- 客人端の画像には内容を正確に描写する alt を付ける。地名・店名・芸名は自然な範囲で
  含めてよいが、キーワードの詰め込み（例：「小牧 デリヘル 風俗 18歳 19歳 …」の羅列）は禁止。
- 装飾画像（モチーフ等）は `alt=""` ＋ `aria-hidden` で明示的に装飾と分かるようにする。
- 女孩写真は caption 優先、無ければ「<芸名>の写真 <番号>」または「<芸名>（<店名>）」。
