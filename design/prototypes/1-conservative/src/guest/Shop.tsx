// g2 Shop page: hero, sub nav, stats or state notice, おすすめ, today's cards, price, coupon, info, reviews.
// ?state=offhours|full|zero|stopped switches the notice box and the bottom bar.
import { href, type Route } from "../router";
import { castsOf, shopById, yen, type Cast, type Shop } from "../data";
import {
  BottomBar, CardGrid, CastCard, Crumbs, EmptyReviews, GuestShell, H2, MoreLink, nextShiftsOf, Notice,
  Portrait, PriceTable, ShopHero, ShopNav, sortByState, stateLine, Stats, Wrap, type BarCta, type Strip,
} from "./ui";

type State = "open" | "offhours" | "full" | "zero" | "stopped";

function Picks({ casts }: { casts: Cast[] }) {
  return (
    <div className="g-picks">
      {casts.map((c) => {
        const st = stateLine(c);
        return (
          <a key={c.id} className="g-pick" href={href(`/girl/${c.id}`)}>
            <Portrait cast={c} className="g-pick__pic" />
            <span className="g-pick__body">
              <span className="g-pick__name"><b className="min">{c.name}</b> <span className="min">{c.age}歳</span></span>
              <span className="g-pick__q">{c.pick}</span>
              <span className={`g-pick__st${st.hot ? " is-hot" : ""}`}>{st.text}</span>
            </span>
          </a>
        );
      })}
    </div>
  );
}

function ShopInfo({ shop }: { shop: Shop }) {
  const areas = shop.areas.map((a) => `${a.label}（交通費 ${a.price === 0 ? "無料" : `${yen(a.price)}円`}）`).join("、");
  return (
    <dl className="g-info">
      <div><dt>業態</dt><dd>{shop.kind}<small>店舗はありません。ご指定のホテル・ご自宅へお伺いします。</small></dd></div>
      <div><dt>営業時間</dt><dd>{shop.hours}</dd></div>
      <div><dt>派遣エリア</dt><dd>{areas}</dd></div>
      <div><dt>電話</dt><dd><a href={`tel:${shop.tel}`}>{shop.tel}</a></dd></div>
    </dl>
  );
}

export function ShopPage({ r, id }: { r: Route; id: string }) {
  const shop = shopById(id);
  const raw = r.q.get("state");
  const state: State = raw === "offhours" || raw === "full" || raw === "zero" || raw === "stopped" ? raw : "open";
  const casts = sortByState(castsOf(shop.id));
  const picks = casts.filter((c) => c.pick).slice(0, 3);
  const sched = `/shop/${shop.id}/schedule`;

  // In the "full" state nobody can take a new booking today.
  const fullStrip = (c: Cast): Strip | undefined =>
    state !== "full" ? undefined : c.state.kind === "closed" ? undefined : { tone: "dark", left: "本日の予約は満了" };

  let notice = null;
  let cta: BarCta = { label: "空き時間から予約", to: sched };
  let note: string | undefined;
  let telButton = true;
  switch (state) {
    case "offhours":
      notice = (
        <Notice title="ただいま受付時間外です" link={["明日の空き時間を見る", `${sched}?day=1`]}>
          ネット予約は明日 {shop.opensTomorrow} から受付を再開します。出勤予定は下の一覧からご覧いただけます。
        </Notice>
      );
      note = `ネット予約は ${shop.opensTomorrow} から受付再開`;
      cta = { label: "明日の空き時間を見る", to: `${sched}?day=1` };
      break;
    case "full":
      notice = (
        <Notice title="本日の空きはすべて埋まりました" link={["7日間の出勤を見る", sched]}>
          キャンセル待ちはお電話で承ります。明日以降の空き時間は 7日間の出勤 からご覧いただけます。
        </Notice>
      );
      note = "キャンセル待ちは電話で承ります";
      cta = { label: "7日間の出勤を見る", to: sched };
      break;
    case "zero":
      notice = (
        <Notice title="本日の出勤はありません" link={["明日の空き時間を見る", `${sched}?day=1`]}>
          本日は出勤の女の子がいません。次回の出勤予定を下に表示しています。
        </Notice>
      );
      note = "本日の出勤はありません";
      cta = { label: "明日の空き時間を見る", to: `${sched}?day=1` };
      break;
    case "stopped":
      notice = (
        <Notice title="ただいまネット予約を一時停止しています">
          お電話でご予約ください（受付 {shop.hours}）。出勤予定は下の一覧からご覧いただけます。
        </Notice>
      );
      note = "ネット予約は一時停止中です";
      cta = { label: "電話で予約", tel: shop.tel };
      telButton = false;
      break;
  }

  return (
    <GuestShell bar={<BottomBar tel={shop.tel} cta={cta} note={note} telButton={telButton} />}>
      <ShopHero shop={shop} />
      <ShopNav shop={shop} active="top" />
      <Wrap className="g-shop">
        <Crumbs items={[["店舗一覧", "/"], [shop.name]]} />
        {notice ?? <Stats {...shop.stats} />}

        <section className="g-sec" id="g-sec-concept">
          <H2>コンセプト</H2>
          <p className="g-concept">{shop.concept}</p>
        </section>

        {state !== "zero" && picks.length > 0 && (
          <section className="g-sec">
            <H2>店長のおすすめ</H2>
            <Picks casts={picks} />
          </section>
        )}

        <section className="g-sec" id="g-sec-casts">
          {state === "zero" ? (
            <>
              <H2 aside={<MoreLink to={sched}>7日間の出勤</MoreLink>}>次回出勤</H2>
              <CardGrid>
                {nextShiftsOf(shop.id).map(({ cast, when }) => (
                  <CastCard key={cast.id} cast={cast} strip={{ tone: "dark", left: `次回 ${when}` }} />
                ))}
              </CardGrid>
            </>
          ) : (
            <>
              <H2 aside={<MoreLink to={sched}>7日間の出勤</MoreLink>}>本日の出勤 {casts.length}名</H2>
              <CardGrid>
                {casts.map((c) => <CastCard key={c.id} cast={c} strip={fullStrip(c)} />)}
              </CardGrid>
            </>
          )}
        </section>

        <section className="g-sec" id="g-sec-price">
          <H2 aside={<span className="g-faint">2026年12月版</span>}>料金</H2>
          <PriceTable shop={shop} />
        </section>

        <section className="g-sec" id="g-sec-coupon">
          <H2>クーポン</H2>
          <div className="g-coupon">
            <div className="g-coupon__body">
              <p className="g-coupon__t min">{shop.coupon.title}</p>
              <p className="g-coupon__c">{shop.coupon.cond}</p>
              <p className="g-coupon__u">有効期限 {shop.coupon.until}</p>
            </div>
            <div className="g-coupon__amt"><b>-{yen(shop.coupon.amount)}</b><small>円</small></div>
          </div>
        </section>

        <section className="g-sec" id="g-sec-info">
          <H2>派遣範囲・店舗情報</H2>
          <ShopInfo shop={shop} />
        </section>

        <section className="g-sec">
          <H2>口コミ</H2>
          <EmptyReviews title="口コミはまだありません" />
        </section>
      </Wrap>
    </GuestShell>
  );
}
