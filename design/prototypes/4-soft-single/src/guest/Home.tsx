// g1 Home = the shop's own top page (one shop, one site): welcome hero, stats or state notice,
// 今すぐ遊べる女の子, today's working girls, short price summary, coupon, shop info, reviews.
// ?state=offhours|full|zero|stopped switches the notice box and the bottom bar; ?sec=<key> scrolls to a section.
import { useEffect } from "react";
import { CalendarDays, Clock, Heart, MapPin, Sparkles } from "lucide-react";
import { href, type Route } from "../router";
import { CASTS, SHOP, yen, type Cast } from "../data";
import {
  BottomBar, CardGrid, CastCard, EmptyReviews, GuestShell, H2, isNowSoon, MoreLink, nextShifts, Notice,
  Portrait, PriceTable, scrollToSec, sortByState, stateLine, Stats, todayStats, Wrap, type BarCta, type Strip,
} from "./ui";

type State = "open" | "offhours" | "full" | "zero" | "stopped";

function Hero() {
  return (
    <div className="g-hero">
      <svg className="g-hero__deco" viewBox="0 0 400 300" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
        <circle cx="330" cy="60" r="90" className="g-hero__b1" />
        <circle cx="380" cy="250" r="70" className="g-hero__b2" />
        <circle cx="40" cy="270" r="60" className="g-hero__b3" />
      </svg>
      <div className="g-hero__in">
        <p className="g-hero__eyebrow"><Sparkles size={15} strokeWidth={2} aria-hidden="true" />{SHOP.group} {SHOP.name}</p>
        <h1 className="g-hero__h">ほっとひと息、<br />やさしい時間を。</h1>
        <p className="g-hero__p">会員登録なしで、24時間ネット予約できます。お店から確認のお電話が入った時点で予約確定です。</p>
        <ul className="g-hero__facts">
          <li><Clock size={15} strokeWidth={2} aria-hidden="true" />営業 {SHOP.hours}</li>
          <li><MapPin size={15} strokeWidth={2} aria-hidden="true" />{SHOP.areasShort}</li>
        </ul>
        <div className="g-hero__acts">
          <a className="g-btn g-btn--act g-btn--lg" href={href("/schedule")}><CalendarDays size={17} strokeWidth={2} />空き時間から予約</a>
          <a className="g-btn g-btn--line g-btn--lg" href={href("/?sec=casts")} onClick={(e) => { e.preventDefault(); scrollToSec("casts"); }}>女の子を見る</a>
        </div>
      </div>
    </div>
  );
}

/** 「今すぐ遊べる女の子」: girls free within 30 minutes, with the shop manager's one-liner. */
function NowList({ casts }: { casts: Cast[] }) {
  return (
    <div className="g-picks">
      {casts.map((c) => {
        const st = stateLine(c);
        return (
          <a key={c.id} className="g-pick" href={href(`/girl/${c.id}`)}>
            <Portrait cast={c} className="g-pick__pic" />
            <span className="g-pick__body">
              <span className="g-pick__name"><b>{c.name}</b> <span>{c.age}歳</span></span>
              <span className={`g-pick__st g-pick__st--${st.tone}`}>{st.text}</span>
              <span className="g-pick__q">{c.pick ?? c.comment}</span>
              <span className="g-pick__price">60分 {yen(c.price60)}円〜 <small>指名料別</small></span>
            </span>
          </a>
        );
      })}
    </div>
  );
}

function ShopInfo() {
  const areas = SHOP.areas.map((a) => `${a.label}（交通費 ${a.price === 0 ? "無料" : `${yen(a.price)}円`}）`).join("、");
  return (
    <dl className="g-info">
      <div><dt>業態</dt><dd>{SHOP.kind}<small>店舗はありません。ご指定のホテル・ご自宅へお伺いします。</small></dd></div>
      <div><dt>営業時間</dt><dd>{SHOP.hours}</dd></div>
      <div><dt>派遣エリア</dt><dd>{areas}</dd></div>
      <div><dt>電話</dt><dd><a href={`tel:${SHOP.tel}`}>{SHOP.tel}</a></dd></div>
    </dl>
  );
}

export function GuestHome({ r }: { r: Route }) {
  const raw = r.q.get("state");
  const state: State = raw === "offhours" || raw === "full" || raw === "zero" || raw === "stopped" ? raw : "open";
  const sec = r.q.get("sec");
  useEffect(() => { if (sec) scrollToSec(sec); }, [sec]);

  const casts = sortByState(CASTS);
  const nowCasts = casts.filter(isNowSoon);
  const closed = casts.filter((c) => c.state.kind === "closed").length;
  const sched = "/schedule";

  // In the "full" state nobody can take a new booking today.
  const fullStrip = (c: Cast): Strip | undefined =>
    state !== "full" ? undefined : c.state.kind === "closed" ? undefined : { tone: "closed", left: "本日の予約は満了" };

  let notice = null;
  let cta: BarCta = { label: "空き時間から予約", to: sched };
  let note: string | undefined;
  let telButton = true;
  switch (state) {
    case "offhours":
      notice = (
        <Notice title="ただいま受付時間外です" link={["明日の空き時間を見る", `${sched}?day=1`]}>
          ネット予約は明日 {SHOP.opensTomorrow} から受付を再開します。出勤予定は下の一覧からご覧いただけます。
        </Notice>
      );
      note = `ネット予約は ${SHOP.opensTomorrow} から受付再開`;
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
          お電話でご予約ください（受付 {SHOP.hours}）。出勤予定は下の一覧からご覧いただけます。
        </Notice>
      );
      note = "ネット予約は一時停止中です";
      cta = { label: "電話で予約", tel: SHOP.tel };
      telButton = false;
      break;
  }

  return (
    <GuestShell active="top" bar={<BottomBar cta={cta} note={note} telButton={telButton} />}>
      <Hero />
      <Wrap className="g-home">
        <div className="g-home__status">
          {notice ?? <Stats {...todayStats()} />}
        </div>

        {state === "open" && nowCasts.length > 0 && (
          <section className="g-sec" id="g-sec-now">
            <H2 sub="30分以内にご案内できる女の子です" aside={<MoreLink to={sched}>空き時間を見る</MoreLink>}>今すぐ遊べる女の子</H2>
            <NowList casts={nowCasts} />
          </section>
        )}

        <section className="g-sec" id="g-sec-casts">
          {state === "zero" ? (
            <>
              <H2 aside={<MoreLink to={sched}>7日間の出勤</MoreLink>}>次回出勤</H2>
              <CardGrid>
                {nextShifts().map(({ cast, when }) => (
                  <CastCard key={cast.id} cast={cast} strip={{ tone: "next", left: `次回 ${when}` }} />
                ))}
              </CardGrid>
            </>
          ) : (
            <>
              <H2 aside={<MoreLink to={sched}>7日間の出勤</MoreLink>}>本日の出勤 {casts.length}名</H2>
              <CardGrid>
                {casts.map((c) => <CastCard key={c.id} cast={c} strip={fullStrip(c)} />)}
              </CardGrid>
              {closed > 0 && <p className="g-closednote">本日の受付を終了した{closed}名は末尾に表示しています。</p>}
            </>
          )}
        </section>

        <section className="g-sec" id="g-sec-price">
          <H2 aside={<span className="g-faint">2026年12月版</span>}>料金</H2>
          <PriceTable />
        </section>

        <section className="g-sec" id="g-sec-coupon">
          <H2>クーポン</H2>
          <div className="g-coupon">
            <div className="g-coupon__body">
              <p className="g-coupon__t">{SHOP.coupon.title}</p>
              <p className="g-coupon__c">{SHOP.coupon.cond}</p>
              <p className="g-coupon__u">有効期限 {SHOP.coupon.until}</p>
            </div>
            <div className="g-coupon__amt"><b>-{yen(SHOP.coupon.amount)}</b><small>円</small></div>
          </div>
        </section>

        <section className="g-sec" id="g-sec-info">
          <H2>店舗情報</H2>
          <p className="g-concept"><Heart size={15} strokeWidth={2} aria-hidden="true" />{SHOP.concept}</p>
          <ShopInfo />
        </section>

        <section className="g-sec">
          <H2>口コミ</H2>
          <EmptyReviews title="口コミはまだありません" />
        </section>
      </Wrap>
    </GuestShell>
  );
}
