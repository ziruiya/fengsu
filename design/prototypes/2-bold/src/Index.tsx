const GUEST = [
  ["#/g", "首页（今すぐボード）", "客人端"],
  ["#/g/shop/komaki", "店铺页（小牧店）", "客人端"],
  ["#/g/shop/komaki?state=after", "店铺页・受付時間外", "状态"],
  ["#/g/shop/gifu?state=full", "店铺页・本日満了", "状态"],
  ["#/g/shop/nagoya?state=zero", "店铺页・出勤0名", "状态"],
  ["#/g/girl/hinata", "女孩页（跨店応援の例）", "客人端"],
  ["#/g/girl/aoi", "女孩页（あおい）", "客人端"],
  ["#/g/reserve?girl=rio&shop=komaki&t=1470&view=all", "预约（单页手风琴）", "客人端"],
  ["#/g/reserve?girl=rio&shop=komaki&t=1470&state=taken", "预约・提交时被抢", "状态"],
  ["#/g/reserve?girl=rio&shop=komaki&t=1470&state=done", "预约完成・下一步时间线", "状态"],
];
const ADMIN = [
  ["#/admin", "首页（今やること）", "管理端"],
  ["#/admin/ledger?open=1101", "台账＋通话面板", "管理端"],
  ["#/admin/call", "电话受付（号码优先）", "管理端"],
  ["#/admin/call?c=c12", "电话受付・受付不可客", "状态"],
  ["#/admin/cast/aoi", "女孩料金・オプション設定", "管理端"],
  ["#/admin/cast/shizuku?empty=1", "同・店舗オプション未設定", "状态"],
  ["#/admin/shifts", "班表（甘特）", "管理端"],
  ["#/admin/customers?sel=c01", "客人", "管理端"],
  ["#/admin/dispatch?open=1096", "派遣ボード", "管理端"],
];

export function Index() {
  return (
    <main className="ix">
      <h1>方向 2：大胆重構 —「今夜の発車標」</h1>
      <p>试作原型。全部数据虚构，演示时钟固定在 12/13（日）21:10。不连接生产数据库。</p>
      <div className="ix-grid">
        {[["客人端", GUEST], ["管理端（小牧店・店長視点）", ADMIN]].map(([t, list]) => (
          <section key={t as string}>
            <h2>{t as string}</h2>
            <ul>
              {(list as string[][]).map(([href, label, kind]) => (
                <li key={href}><a href={href}><span>{label}</span><span>{kind}</span></a></li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </main>
  );
}
