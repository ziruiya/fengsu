# SEO 着地批 部署清单（2026-12-16、小牧単店站）

対象：小牧単店站（1819nagoya.com）。目標キーワード「小牧風俗」「小牧デリヘル」。
コードは main / shop/komaki 両分支に同一内容で反映済み（CI 緑確認後にデプロイすること）。
本批はコード＋推送のみで、デプロイは Mac（部署機）復帰後に本清单で実施する。

## 1. Mac .env の変更（3 項）

小牧站の .env（shop/komaki 構築用 env）に以下を設定する。

| 変数 | 値 | 備考 |
|---|---|---|
| `SITE_INDEXABLE` | `true` | robots.txt が公開ルールになり、公開页が index 可になる |
| `APP_BASE_URL` | `https://1819nagoya.com` | canonical / sitemap / JSON-LD の正本。www なし・https で統一 |
| `SITE_NAME` | `18歳19歳の美人専門店` | 既に設定済みのはずだが値を目視確認すること（店名そのもの） |

あわせて従来どおり `SITE_SHOP_SLUG=komaki` が入っていることを確認する。

注意：robots.txt はリクエストホストで出し分ける route handler に変わった。
正本ホスト（APP_BASE_URL のホスト）以外（demo.balouliangzhimao.xyz 等）は
SITE_INDEXABLE=true でも全 Disallow になる。

## 2. 再構築・再デプロイ手順

1. Mac で `shop/komaki` 分支の最新を取得する。
2. 上記 .env を反映する。
3. 従来の小牧站デプロイ手順どおり再構築・再デプロイする（docker compose の再ビルド＋再起動）。
4. 下記 §3 の検証をすべて通してから §4 の GSC 手順へ進む。

## 3. デプロイ後検証コマンド

```bash
# robots.txt：正本ホストでは公開ルール＋Sitemap 行、別ホストでは全 Disallow
curl -s https://1819nagoya.com/robots.txt
curl -s -H 'Host: demo.balouliangzhimao.xyz' https://1819nagoya.com/robots.txt

# sitemap.xml が 200 で URL を含む
curl -s https://1819nagoya.com/sitemap.xml | head -30

# 主要ページの title（小牧キーワード入りか）
for p in / /shop/komaki /shop/komaki/girls /shop/komaki/schedule /shop/komaki/price /shop/komaki/info /area/komaki/delihel; do
  echo "== $p"; curl -s "https://1819nagoya.com$p" | grep -o '<title>[^<]*</title>' | head -1
done

# 小牧着地页の専用節と FAQ JSON-LD
curl -s https://1819nagoya.com/area/komaki/delihel | grep -o '派遣エリア案内\|よくあるご質問\|FAQPage' | sort | uniq -c

# SEO 抽查スクリプト（任意・推奨）
SEO_BASE_URL=https://1819nagoya.com npm run seo:check
```

期待値：

- `/` の title = `小牧デリヘル・小牧風俗｜18歳19歳の美人専門店【公式】`、H1 = `小牧・名古屋対応のデリヘル｜18歳19歳の美人専門店`（既存キャッチコピーは H1 直下に表示）。
- `/shop/komaki` の title = `小牧市デリヘル店舗情報｜18歳19歳の美人専門店（小牧・名古屋）`。
- `/area/komaki/delihel` の H1 = `小牧市でデリヘル・風俗をお探しなら「18歳19歳の美人専門店」`、title は現行模板 `小牧市の風俗・デリヘル｜18歳19歳の美人専門店`。

## 4. Google Search Console 手順

1. プロパティ追加：ドメインプロパティ `1819nagoya.com` を作成。
2. 所有権確認：GSC が提示する DNS TXT レコードを 1819nagoya.com の DNS に追加し、反映後に「確認」を押す。
3. サイトマップ提出：`https://1819nagoya.com/sitemap.xml` を「サイトマップ」から送信し、ステータス「成功」を確認。
4. 収録リクエスト：URL 検査でトップ（`/`）と店舗页（`/shop/komaki`）を検査し、「インデックス登録をリクエスト」を実施。あわせて `/area/komaki/delihel` もリクエストしてよい。
5. 数日後、カバレッジで対象 URL が「有効」になっていることを確認する。
