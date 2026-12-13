# 設計基準（2026-12-13 装修批）

## 選定：awesome-design-md「Bugatti」を本站の設計基準とする

- 出典：voltagent/awesome-design-md（MIT）`design-md/bugatti/DESIGN.md`。
- 選定理由：収録 74 ブランド中「夜の高級感」に最も近い——near-pure black のキャンバス、白の大文字 letterspaced ディスプレイ、装飾は写真とタイポグラフィのみ、アクセントカラーを持たない austere luxury。素材線の「夜色＋暖金＋深炭」とも一致する。

## Bugatti 原文の要点（対照自查用）
- canvas は黒（#000）、面は #0d0d0d／#141414／#1f1f1f、罫は hairline #262626。
- display は 400 ウェイト＋広いトラッキング（64px で 4px）。太字で叫ばない。
- 電圧は full-bleed 写真だけ。装飾要素・chrome・グラデーション装飾を持たない。
- wordmark は letterspacing 6px の小サイズで静かに置く。

## 本站への適応（差分と理由）
1. **キャンバス**：全面黒は既存の読み物ページ（料金・規約・予約フォーム）の可読性を損なうため、全面黒にはしない。代わりに「暗色バンド」（.g-band-dark：墨 #1d1620＋麻の葉纹样の極薄重ね）と「明セクション」を交互に置くリズムで夜の質感を作る（標杆 CityHeaven の写真→情報→写真のリズムとも一致）。
2. **アクセント**：Bugatti は無アクセントだが、本站は既定の金（--gold #b98a3e）を唯一のアクセントとして残す（罫・ディバイダ・小バッジのみ、面では使わない）。行動色は既定の臙脂（--accent）のまま。
3. **タイポ**：特大見出し＝Zen Old Mincho（--font-zen、.g-hero-title、tracking 0.14em、400）。通常見出し＝Shippori Mincho。正文は従来どおり。
4. **写真**：ヒーローは full-bleed（コンテナ幅いっぱい、角丸なし）。カード写真は既定の 3:4 を維持。
5. **素材**：public/shops/<slug>/hero.jpg・concept.jpg（素材線生成、全虚構）、public/common/campaign-*.jpg、public/patterns/*.svg（麻の葉/青海波/市松/菱形ディバイダ）、public/common/motif-bell-flower.png（鈴＋花モチーフ）。

## 反面清单（Taste 口径、禁止事項）
- グラデーションの濫用禁止（既存の金ヘアライン 1 本のみ例外）。
- 過度な角丸禁止（ヒーロー・バンドは角丸なし、カードは既定 0.75rem 上限）。
- 同じ顔のカードの機械的反復禁止（セクション毎に写真/情報/帯の役割を変える）。
- 絵文字見出し・装飾バッジの乱発禁止（標杆の👑見出しは SEO 装飾であり本站では採らない）。
- 影（box-shadow）で浮かせる表現は最小限。区切りは hairline と余白で作る。

## 動效・コンポーネント方針
- 動效：Motion（出現フェード/スライド、控えめ）＋Lenis（客人端、タッチ/reduced-motion では無効）＋GSAP は大型演出が必要な場合のみ。
- スライダー：Embla Carousel。アイコン：lucide-react。
- Animata／React Bits はパターン（marquee 等）の参考のみで、コードの複写はしていない（React Bits の Commons Clause はコンポーネント自体の転売制限であり、本件は自前実装のため該当なし）。
- 画廊：AnimatedGallery パターンを参考に自前実装（マソンリー＋blur プレースホルダ＋ライトボックス、React 19 適配）。

## ライセンス記録
- awesome-design-md：MIT（voltagent）。Bugatti DESIGN.md は分析ドキュメントであり、商標・ロゴは使用しない。
- 追加依存：motion／lenis／gsap／embla-carousel-react／lucide-react（いずれも MIT 系、package.json 参照）。
