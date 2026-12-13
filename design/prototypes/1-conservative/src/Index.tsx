/** Page list for reviewers: every screen and state of this prototype. */
export const PAGES: [string, string, string][] = [
  ["g1-home", "/", "首页（按店铺铺开出勤写真卡）"],
  ["g1b-home-zero-gifu", "/?zero=gifu", "首页・岐阜店本日出勤0名（次回出勤补位）"],
  ["g2-shop-komaki", "/shop/komaki", "店铺页（小牧店）"],
  ["g2b-shop-offhours", "/shop/komaki?state=offhours", "店铺页・受付時間外"],
  ["g2c-shop-full", "/shop/komaki?state=full", "店铺页・本日満了"],
  ["g2d-shop-zero", "/shop/komaki?state=zero", "店铺页・本日出勤0名"],
  ["g2e-shop-stopped", "/shop/komaki?state=stopped", "店铺页・ネット予約一時停止"],
  ["g3-schedule", "/shop/komaki/schedule", "出勤・空き時間（时间格）"],
  ["g4-girl-mio", "/girl/mio", "女孩页（みお）"],
  ["g4b-girl-kirara-support", "/girl/kirara", "女孩页・他店应援"],
  ["g5-reserve-2-course", "/reserve?shop=komaki&cast=mio&time=19:30&step=1", "预约 2/6 コース・指名"],
  ["g5-reserve-3-option", "/reserve?shop=komaki&cast=mio&time=19:30&step=2", "预约 3/6 オプション"],
  ["g5-reserve-4-place", "/reserve?shop=komaki&cast=mio&time=19:30&step=3", "预约 4/6 派遣先"],
  ["g5-reserve-5-customer", "/reserve?shop=komaki&cast=mio&time=19:30&step=4", "预约 5/6 お客様情報"],
  ["g5-reserve-6-confirm", "/reserve?shop=komaki&cast=mio&time=19:30&step=5", "预约 6/6 確認"],
  ["g6-complete", "/reserve/complete?shop=komaki&cast=mio", "仮予約完成"],
  ["a1-home", "/admin", "管理端首页"],
  ["a2-ledger-staff", "/admin/ledger", "予約台帳（店員・号码打码）"],
  ["a2b-ledger-manager", "/admin/ledger?role=manager", "予約台帳（店長・全号）"],
  ["a2c-booking-call", "/admin/booking/1291", "预约详情＋确认电话面板"],
  ["a2d-booking-blacklist", "/admin/booking/1293", "预约详情・要注意客"],
  ["a3-cast-pricing", "/admin/casts/aoi?tab=pricing", "女孩设定・料金・指名料"],
  ["a3b-cast-options", "/admin/casts/aoi?tab=options", "女孩设定・プレイ項目"],
  ["a3c-cast-options-empty", "/admin/casts/aoi?tab=options&empty=1", "同・店舗オプション未登録"],
  ["a4-shifts", "/admin/shifts", "出勤・班表"],
  ["a5-customers-staff", "/admin/customers", "お客様（店員）"],
  ["a5b-customers-manager", "/admin/customers?role=manager", "お客様（店長）"],
  ["a6-dispatch", "/admin/dispatch", "派遣ボード"],
];

export function Index() {
  return (
    <main className="ix">
      <h1>方向 1：保守升級 — 試作</h1>
      <p>沿用现有结构，只把信息层级、状态和裁决落点做对。全部数据虚构，演示时钟固定在 12/13(日) 19:12。不连接生产数据库。</p>
      <ul>
        {PAGES.map(([key, to, label]) => (
          <li key={key}><a href={`#${to}`}><span>{label}</span><code>{key}</code></a></li>
        ))}
      </ul>
    </main>
  );
}
