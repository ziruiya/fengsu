// g6 Complete: 仮予約 accepted. Shows the booking number, the 3-step timeline, the number the shop
// will call from with a live countdown to the confirmation deadline, details and a soft member invite.
import { useEffect, useState } from "react";
import { Check, Copy, Heart, Phone } from "lucide-react";
import { href, type Route } from "../router";
import { castById, NOW, shopById, TODAY, yen } from "../data";
import { GuestShell, toHHMM, toMin, Wrap } from "./ui";

const BOOKING_NO = 1294;
const DEADLINE = "19:32"; // 確認のお電話の期限（デモ）
const LEFT_SEC = 19 * 60 + 39; // 19分39秒 at first render

export function Complete({ r }: { r: Route }) {
  const shop = shopById(r.q.get("shop"));
  const castId = r.q.get("cast");
  const cast = castId ? castById(castId) : undefined;
  const time = r.q.get("time") ?? "19:30";
  const course = shop.courses[Number(r.q.get("course")) || 0];
  const nomIdx = r.q.has("nom") ? Number(r.q.get("nom")) : -1;
  const nom = nomIdx >= 0 ? shop.nominations[nomIdx] : null;
  const area = shop.areas[Number(r.q.get("area")) || 0];
  const place = r.q.get("place") === "home" ? "ご自宅" : "ホテル";
  // Default = 60分・フリー・小牧市 + 入会金 (first visit).
  const total = r.q.has("total") ? Number(r.q.get("total")) : course.price + area.price + shop.admission;
  const mins = parseInt(course.label) || 60;

  const [left, setLeft] = useState(LEFT_SEC);
  useEffect(() => {
    const t = window.setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(t);
  }, []);
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(String(BOOKING_NO)).catch(() => undefined);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const who = nom && cast ? `${cast.name}（${nom.label}）` : cast ? `フリー（ご希望 ${cast.name}）` : "フリー";

  return (
    <GuestShell>
      <Wrap className="g-done">
        <h1 className="g-done__h">仮予約を受け付けました</h1>
        <p className="g-done__no">
          予約番号 <b className="tnum">{BOOKING_NO}</b>
          <button type="button" className="g-done__copy" onClick={copy}>
            {copied ? <Check size={14} /> : <Copy size={14} />}{copied ? "コピーしました" : "コピー"}
          </button>
        </p>

        <ol className="g-tl">
          <li className="is-done">
            <span className="g-tl__dot"><Check size={12} strokeWidth={3} /></span>
            <b>仮予約の受付</b>
            <small>済み・{NOW}</small>
          </li>
          <li className="is-now">
            <span className="g-tl__dot" />
            <b>お店から確認のお電話</b>
            <small>{DEADLINE} までにお電話します。出られるようにしてお待ちください。</small>
          </li>
          <li>
            <span className="g-tl__dot" />
            <b>予約確定</b>
            <small>お電話で内容を確認したら確定です。</small>
          </li>
        </ol>

        <div className="g-callbox">
          <p className="g-callbox__l">この番号からかかってきます</p>
          <p className="g-callbox__tel tnum">{shop.tel}</p>
          <p className="g-callbox__left">確認期限まで <b className="tnum">{Math.floor(left / 60)}分{String(left % 60).padStart(2, "0")}秒</b></p>
          <p className="g-callbox__n">出られなかったときは、この番号へ折り返してください。期限を過ぎると仮予約は取り消されます。</p>
        </div>

        <div className="g-total g-total--done">
          <div className="g-total__row"><span>本日 {TODAY} {time}〜{toHHMM(toMin(time) + mins)}</span><span>{shop.name}</span></div>
          <div className="g-total__row"><span>{who}・{course.label}</span></div>
          <div className="g-total__row"><span>派遣先</span><span>{area.label}・{place}</span></div>
          <div className="g-total__sum"><span>合計（税込）</span><span className="tnum">{yen(total)}円</span></div>
        </div>

        <div className="g-invite">
          <p className="g-invite__t"><Heart size={14} strokeWidth={2} />次からもっと早く予約するには</p>
          <p className="g-invite__b">無料会員になると、マイガールの出勤をまとめて確認できます。予約に会員登録は必要ありません。</p>
          <a className="g-invite__a" href={href("/")}>無料会員について見る</a>
        </div>

        <div className="g-done__acts">
          <a className="g-btn g-btn--line g-btn--lg" href={`tel:${shop.tel}`}><Phone size={16} strokeWidth={1.8} />お店に電話する</a>
          <a className="g-btn g-btn--line g-btn--lg" href={href("/")}>予約の確認・キャンセル</a>
        </div>
      </Wrap>
    </GuestShell>
  );
}
