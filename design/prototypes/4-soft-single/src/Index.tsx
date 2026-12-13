/** Page list for reviewers: every screen and state of this prototype. */
export const PAGES: [string, string, string][] = [
  ["g1-home", "/", "店铺首页（小牧店）"],
  ["g1b-home-offhours", "/?state=offhours", "首页・受付時間外"],
  ["g1c-home-full", "/?state=full", "首页・本日満了"],
  ["g1d-home-zero", "/?state=zero", "首页・本日出勤0名（次回出勤补位）"],
  ["g1e-home-stopped", "/?state=stopped", "首页・ネット予約一時停止"],
  ["g2-schedule", "/schedule", "出勤・空き時間（时间格）"],
  ["g2b-schedule-tomorrow", "/schedule?day=1", "出勤・空き時間（明日）"],
  ["g3-girl-mio", "/girl/mio", "女孩页（みお・今すぐ）"],
  ["g3b-girl-shizuku-busy", "/girl/shizuku", "女孩页（しずく・接客中）"],
  ["g3c-girl-tsumugi-nophoto", "/girl/tsumugi", "女孩页（つむぎ・写真準備中）"],
  ["g3d-girl-hinata-closed", "/girl/hinata", "女孩页（ひなた・本日受付終了）"],
  ["g4-reserve-2-course", "/reserve?cast=mio&time=19:30&step=1", "预约 2/6 コース・指名"],
  ["g4-reserve-3-option", "/reserve?cast=mio&time=19:30&step=2", "预约 3/6 オプション"],
  ["g4-reserve-4-place", "/reserve?cast=mio&time=19:30&step=3", "预约 4/6 派遣先"],
  ["g4-reserve-5-customer", "/reserve?cast=mio&time=19:30&step=4", "预约 5/6 お客様情報"],
  ["g4-reserve-6-confirm", "/reserve?cast=mio&time=19:30&step=5", "预约 6/6 確認"],
  ["g4b-reserve-free", "/reserve?time=20:00&step=1", "预约 2/6（从时间格选フリー）"],
  ["g5-complete", "/reserve/complete?cast=mio", "仮予約完成"],
];

export function Index() {
  return (
    <main className="ix">
      <h1>方向 4：やさしい単店 — 試作</h1>
      <p>一个店铺一个网站（只做小牧店），柔和粉色系。全部数据虚构，演示时钟固定在 12/13(日) 19:12。不连接生产数据库。</p>
      <ul>
        {PAGES.map(([key, to, label]) => (
          <li key={key}><a href={`#${to}`}><span>{label}</span><code>{key}</code></a></li>
        ))}
      </ul>
    </main>
  );
}
