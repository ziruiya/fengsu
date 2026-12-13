// g1 Home: hero, shop tabs, each shop's working girls as photo cards, area/station chips.
import type { MouseEvent } from "react";
import type { Route } from "../router";
import { href } from "../router";
import { AREA_CHIPS, castsOf, SHOPS, type Shop, type ShopId } from "../data";
import { CardGrid, CastCard, GuestShell, MoreLink, nextShiftsOf, Notice, sortByState, Stats, Wrap } from "./ui";

/** Rough chip → shop mapping (fictional; shops are 無店舗型 so chips only pick a shop). */
function shopForChip(label: string): ShopId {
  if (/岐阜|各務原|大垣/.test(label)) return "gifu";
  if (/名古屋|栄|金山|中区|中村|千種/.test(label)) return "nagoya";
  return "komaki";
}

function ShopSection({ shop, index, zero }: { shop: Shop; index: number; zero: boolean }) {
  const list = sortByState(castsOf(shop.id));
  const closed = list.filter((c) => c.state.kind === "closed").length;
  return (
    <section className="g-hshop" id={`g-shop-${shop.id}`}>
      <div className="g-hshop__head">
        <h2 className="g-hshop__title">
          <span className={`g-hshop__no g-hshop__no--${shop.id}`}>{String(index + 1).padStart(2, "0")}</span>
          {shop.name}
        </h2>
        <MoreLink to={`/shop/${shop.id}`}>店舗ページ</MoreLink>
      </div>
      <p className="g-hshop__meta">{shop.kind}・{shop.pref}・{shop.hours}</p>
      {zero ? (
        <>
          <Stats now={0} free={0} working={0} />
          <Notice title="本日の出勤はありません" link={["7日間の出勤を見る", `/shop/${shop.id}/schedule`]}>
            {shop.name}は本日の出勤がありません。次回の出勤予定をご案内します。
          </Notice>
          <h3 className="g-h3">次回出勤</h3>
          <CardGrid>
            {nextShiftsOf(shop.id).map(({ cast, when }) => (
              <CastCard key={cast.id} cast={cast} strip={{ tone: "dark", left: `次回 ${when}` }} />
            ))}
          </CardGrid>
        </>
      ) : (
        <>
          <Stats {...shop.stats} />
          <CardGrid>
            {list.map((c) => <CastCard key={c.id} cast={c} />)}
          </CardGrid>
          {closed > 0 && <p className="g-closednote">本日の受付を終了した{closed}名は末尾に表示しています。</p>}
        </>
      )}
    </section>
  );
}

export function GuestHome({ r }: { r: Route }) {
  const zero = r.q.get("zero");
  const jump = (id: ShopId) => (e: MouseEvent) => {
    e.preventDefault();
    document.getElementById(`g-shop-${id}`)?.scrollIntoView({ behavior: "smooth" });
  };
  const chipGroups: [string, string[]][] = [
    ["派遣エリア", AREA_CHIPS.area],
    ["愛知県の駅", AREA_CHIPS.aichi],
    ["岐阜県の駅", AREA_CHIPS.gifu],
  ];
  return (
    <GuestShell>
      <div className="g-hero">
        <picture className="g-hero__img">
          <source media="(max-width: 600px)" srcSet="img/komaki-hero-480.webp" />
          <img src="img/komaki-hero.webp" alt="" />
        </picture>
        <div className="g-hero__txt">
          <h1 className="g-hero__h">今日の出勤を、<br />エリアから。</h1>
          <p className="g-hero__p">小牧・岐阜・名古屋の 3 店舗。お店から確認のお電話が入った時点で予約確定です。</p>
        </div>
      </div>
      <nav className="g-htabs" aria-label="店舗">
        {SHOPS.map((s, i) => (
          <a key={s.id} href={href(`/shop/${s.id}`)} className={i === 0 ? "is-on" : ""} onClick={jump(s.id)}>{s.name}</a>
        ))}
      </nav>
      <Wrap className="g-home">
        {SHOPS.map((s, i) => <ShopSection key={s.id} shop={s} index={i} zero={zero === s.id} />)}

        <section className="g-chips">
          <h2 className="g-h2">エリア・駅から探す</h2>
          {chipGroups.map(([label, chips]) => (
            <div key={label} className="g-chips__grp">
              <h3>{label}</h3>
              <div className="g-chips__list">
                {chips.map((c) => <a key={c} className="g-chip" href={href(`/shop/${shopForChip(c)}`)}>{c}</a>)}
              </div>
            </div>
          ))}
        </section>
      </Wrap>
    </GuestShell>
  );
}
