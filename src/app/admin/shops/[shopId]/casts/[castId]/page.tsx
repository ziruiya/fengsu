import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireShopAccess } from "@/lib/auth/session";
import { businessDateOf, formatTokyo } from "@/lib/time/tokyo";
import { AdminShell, Flash, Loading, StatusBadge } from "@/components/admin/AdminShell";
import { CastProfileFields } from "@/components/admin/CastProfileFields";
import { Field, Hidden, Section, btnCls, inputCls, subBtnCls } from "@/components/admin/MasterForm";
import { LINE_KINDS, MAX_CAST_PRICE_YEN, canTransferTo, getCastMaster, getCastPlayItemEditor, getCastPriceEditor } from "@/server/admin/master-casts";
import { PASSWORD_MIN } from "@/server/admin/master-staff";
import { listAccessibleShops } from "@/server/users";
import {
  addContractAction,
  createCastLoginAction,
  resetPasswordAction,
  saveCastAction,
  saveCastPricesAction,
  saveCastPlayItemsAction,
  setUserActiveAction,
  transferCastAction,
} from "@/app/admin/master-actions";
import { l10n } from "@/i18n/content";
import { getLocale } from "@/i18n/server";
import { adminMessages } from "@/i18n/messages/admin";
import { masterFlashText, masterMessages } from "@/i18n/messages/master";
import { playItemMessages } from "@/i18n/messages/play-items";
import { castPriceMessages } from "@/i18n/messages/cast-prices";
import { commonMessages } from "@/i18n/messages/common";
import { NOMINATION_LABELS, NOMINATION_LABELS_ZH } from "@/server/pricing/engine";
import { readFlash } from "../../flash";

export async function generateMetadata(): Promise<Metadata> {
  return { title: masterMessages[await getLocale()].titles.cast };
}

export default function CastPage(props: PageProps<"/admin/shops/[shopId]/casts/[castId]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Content {...props} />
    </Suspense>
  );
}

/**
 * 女孩档案：资料（含实名）、所属店变更、合同（バック，只追加）、登录账号。
 * 只在所属店的画面里出现；应援先的店长看不到。女孩账号不出现在员工一览，改密/停用也在这里做。
 */
async function Content({ params, searchParams }: PageProps<"/admin/shops/[shopId]/casts/[castId]">) {
  const { shopId, castId } = await params;
  const { user, shop } = await requireShopAccess(shopId, ["manager", "hq"]);
  const locale = await getLocale();
  const t = masterMessages[locale];
  const c = t.casts;
  const kindLabel = adminMessages[locale].lineKind;
  const m = await getCastMaster(user, shop.id, castId);
  if (!m) notFound();
  const { ok, err } = await readFlash(searchParams);
  const flash = masterFlashText(t, ok, err);
  const back = `/admin/shops/${shop.id}/casts/${m.id}`;
  const base = { back, shopId: shop.id, castId: m.id };
  const shops = await listAccessibleShops(user);
  const shopName = new Map(shops.map((s) => [s.id, l10n(s.name, s.name_zh, locale)]));
  const transferTargets = shops.filter((s) => s.id !== m.homeShopId && canTransferTo(user, s.id));
  const now = new Date();
  const today = businessDateOf(now, 0);
  const [prices, playItems] = await Promise.all([
    getCastPriceEditor(shop.id, m.id, now),
    getCastPlayItemEditor(user, shop.id, m.id),
  ]);
  const playText = playItemMessages[locale];
  const priceText = castPriceMessages[locale];
  const nominations = locale === "zh" ? NOMINATION_LABELS_ZH : NOMINATION_LABELS;
  const money = (yen: number | undefined) => yen === undefined ? priceText.unpriced : commonMessages[locale].yen(yen);
  const priceRows = [
    { title: priceText.course, rows: prices.courses.map((course) => ({
      ...course, key: `course_${course.id}`, label: l10n(course.name, course.name_zh, locale), min: 0,
    })) },
    { title: priceText.nomination, rows: prices.nominations.map((fee) => ({
      ...fee, key: `nomination_${fee.code}`, label: nominations[fee.code], min: fee.code === "free" ? -MAX_CAST_PRICE_YEN : 0,
    })) },
  ];

  return (
    <AdminShell user={user} shop={shop} active="casts" locale={locale}>
      <div className="flex items-center gap-3">
        <Link href={`/admin/shops/${shop.id}/casts`} className="text-xs text-gray-500 underline">
          {c.back}
        </Link>
        <h1 className="text-xl font-bold">
          {m.profile.stage_name}
          <span className="ml-2 align-middle">
            <StatusBadge label={c[m.profile.status]} tone={m.profile.status === "active" ? "green" : "gray"} />
          </span>
        </h1>
      </div>
      <div>
        <Link href="#pricing-options" className={subBtnCls}>
          {c.pricingOptions}
        </Link>
      </div>
      <Flash ok={flash.ok} err={flash.err} />

      <Section id="profile" title={c.profile} help={c.profileHelp}>
        <form action={saveCastAction} className="space-y-3">
          <Hidden values={{ ...base, anchor: "profile" }} />
          <CastProfileFields t={t} p={m.profile} />
          <button className={btnCls}>{t.save}</button>
        </form>
      </Section>

      <Section id="pricing-options" title={c.pricingOptions}>
        <div id="individual-prices" className="space-y-3">
          <h3 className="text-sm font-bold">{priceText.title}</h3>
          <p className="text-xs text-gray-600">{priceText.help}</p>
          <form action={saveCastPricesAction} className="space-y-3">
            <Hidden values={{ ...base, anchor: "individual-prices" }} />
            {priceRows.map(({ title, rows }) => (
              <table key={title} className="w-full max-w-xl text-sm">
                <thead className="border-b text-left text-xs text-gray-600">
                  <tr>
                    <th scope="col" className="p-1">{title}</th>
                    <th scope="col" className="p-1">{priceText.shopPrice}</th>
                    <th scope="col" className="p-1">{priceText.castPrice}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.key}>
                      <th scope="row" className="p-1 text-left font-normal">{row.label}</th>
                      <td className="p-1">{money(row.shopYen)}</td>
                      <td className="p-1">
                        <input
                          type="number"
                          name={row.key}
                          defaultValue={row.castYen}
                          min={row.min}
                          max={MAX_CAST_PRICE_YEN}
                          aria-label={`${row.label} ${priceText.castPrice}`}
                          className="w-28 rounded border p-1"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
            <p className="text-sm">{priceText.specialCurrent}：{money(prices.specialYen)}</p>
            <Field label={priceText.specialNew} help={priceText.specialHelp}>
              <input type="number" name="special_fee" min={0} max={MAX_CAST_PRICE_YEN} className={inputCls} />
            </Field>
            <button className={btnCls}>{t.save}</button>
          </form>
        </div>

        <div id="play-items" className="space-y-3 border-t pt-3">
          <h3 className="text-sm font-bold">{playText.editorTitle}</h3>
          <p className="text-xs text-gray-600">{playText.help}</p>
          <form action={saveCastPlayItemsAction} className="space-y-3">
            <Hidden values={{ ...base, anchor: "play-items" }} />
            <table className="w-full max-w-xl text-sm">
              <thead className="border-b text-left text-xs text-gray-600">
                <tr>
                  <th scope="col" className="p-1">{playText.name}</th>
                  <th scope="col" className="p-1">{playText.available}</th>
                  <th scope="col" className="p-1">{playText.price}</th>
                </tr>
              </thead>
              <tbody>
                {playItems.map((item) => {
                  const name = l10n(item.name, item.name_zh, locale);
                  return (
                    <tr key={item.id}>
                      <th scope="row" className="p-1 text-left font-normal">
                        {name} {!item.active && <StatusBadge label={playText.inactive} tone="gray" />}
                      </th>
                      <td className="p-1">
                        <input type="checkbox" name={`available_${item.id}`} defaultChecked={item.available}
                          aria-label={`${name} ${playText.available}`} />
                      </td>
                      <td className="p-1">
                        <input type="number" name={`price_${item.id}`} defaultValue={item.price_yen ?? ""}
                          min={0} max={MAX_CAST_PRICE_YEN} aria-label={`${name} ${playText.price}`}
                          className="w-28 rounded border p-1" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <button className={btnCls}>{t.save}</button>
          </form>
        </div>
      </Section>

      <Section id="contracts" title={c.contracts} help={c.contractsHelp}>
        {m.contracts.length === 0 && <p className="text-sm text-red-700">{c.noContract}</p>}
        {m.contracts.map((k) => (
          <div key={k.id} className="rounded border p-2 text-sm">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-bold">
                {c.version} {k.version}
              </span>
              <span>
                {c.effectiveFrom}：{formatTokyo(new Date(k.effective_from))}
              </span>
              {k.current && <StatusBadge label={c.current} tone="green" />}
              {new Date(k.effective_from) > now && <StatusBadge label={c.scheduled} tone="amber" />}
              {k.created_by_name && (
                <span className="text-xs text-gray-500">
                  {c.createdBy}：{k.created_by_name}
                </span>
              )}
              {k.note && <span className="text-xs text-gray-600">{k.note}</span>}
            </div>
            <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs">
              {[...k.rules]
                .sort((a, b) => LINE_KINDS.indexOf(a.line_kind) - LINE_KINDS.indexOf(b.line_kind))
                .map((r) => (
                  <li key={r.line_kind}>
                    {kindLabel[r.line_kind]}：{r.rate_bp > 0 && `${r.rate_bp / 100}%`}
                    {r.rate_bp > 0 && r.fixed_yen > 0 && " ＋ "}
                    {r.fixed_yen > 0 && `${r.fixed_yen.toLocaleString("ja-JP")}${locale === "zh" ? "日元" : "円"}`}
                  </li>
                ))}
            </ul>
          </div>
        ))}
        <form action={addContractAction} className="space-y-2 rounded border border-dashed p-3">
          <Hidden values={{ ...base, anchor: "contracts" }} />
          <h3 className="text-sm font-bold">{c.addContract}</h3>
          <div className="grid gap-2 sm:grid-cols-3">
            <Field label={c.effectiveDate}>
              <input type="date" name="effective_date" defaultValue={today} required className={inputCls} />
            </Field>
            <Field label={c.effectiveTime}>
              <input
                type="time"
                name="effective_time"
                defaultValue={formatTokyo(new Date(now.getTime() + 10 * 60_000)).slice(11)}
                className={inputCls}
              />
            </Field>
            <Field label={c.note}>
              <input name="note" maxLength={500} className={inputCls} />
            </Field>
          </div>
          <table className="text-sm">
            <thead className="text-left text-xs text-gray-600">
              <tr>
                <th className="p-1">{c.kind}</th>
                <th className="p-1">{c.ratePct}</th>
                <th className="p-1">{c.fixedYen}</th>
              </tr>
            </thead>
            <tbody>
              {LINE_KINDS.map((kind) => {
                const prev = m.contracts[0]?.rules.find((r) => r.line_kind === kind);
                return (
                  <tr key={kind}>
                    <td className="p-1">{kindLabel[kind]}</td>
                    <td className="p-1">
                      <input
                        name={`rate_${kind}`}
                        defaultValue={prev ? String(prev.rate_bp / 100) : "0"}
                        inputMode="decimal"
                        pattern="\d{1,3}(\.\d{1,2})?"
                        aria-label={`${kindLabel[kind]} ${c.ratePct}`}
                        className="w-24 rounded border p-1"
                      />
                    </td>
                    <td className="p-1">
                      <input
                        type="number"
                        name={`fixed_${kind}`}
                        defaultValue={prev?.fixed_yen ?? 0}
                        min={0}
                        max={1000000}
                        aria-label={`${kindLabel[kind]} ${c.fixedYen}`}
                        className="w-28 rounded border p-1"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <button className={btnCls}>{c.addContract}</button>
        </form>
      </Section>

      <Section id="account" title={c.account} help={c.accountHelp}>
        {m.login ? (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span>
              <span className="font-mono">{m.login.loginId}</span>（{m.login.active ? t.users.active : t.users.inactive}）
            </span>
            <form action={resetPasswordAction} className="flex gap-1">
              <Hidden values={{ ...base, anchor: "account", userId: m.login.userId }} />
              <input
                type="password"
                name="password"
                required
                minLength={PASSWORD_MIN}
                autoComplete="new-password"
                placeholder={t.users.newPassword}
                aria-label={t.users.newPassword}
                className={inputCls}
              />
              <button className={subBtnCls}>{t.users.resetPassword}</button>
            </form>
            <form action={setUserActiveAction}>
              <Hidden values={{ ...base, anchor: "account", userId: m.login.userId, active: m.login.active ? "0" : "1" }} />
              <button className={`${subBtnCls} ${m.login.active ? "text-red-700" : ""}`}>
                {m.login.active ? t.users.deactivate : t.users.activate}
              </button>
            </form>
          </div>
        ) : (
          <form action={createCastLoginAction} className="flex flex-wrap items-end gap-2">
            <Hidden values={{ ...base, anchor: "account" }} />
            <Field label={t.users.loginId} help={t.users.loginIdHelp}>
              <input name="loginId" required pattern="[a-z0-9._\-]{3,40}" autoComplete="off" className={inputCls} />
            </Field>
            <Field label={t.users.password} help={t.users.passwordHelp(PASSWORD_MIN)}>
              <input
                type="password"
                name="password"
                required
                minLength={PASSWORD_MIN}
                autoComplete="new-password"
                className={inputCls}
              />
            </Field>
            <button className={btnCls}>{c.createAccount}</button>
          </form>
        )}
      </Section>

      <Section id="transfer" title={c.transfer} help={c.transferHelp}>
        {transferTargets.length > 0 ? (
          <form action={transferCastAction} className="flex flex-wrap items-end gap-2">
            <Hidden values={{ ...base, anchor: "transfer" }} />
            <Field label={c.transferTo}>
              <select name="toShopId" className={inputCls}>
                {transferTargets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {shopName.get(s.id)}
                  </option>
                ))}
              </select>
            </Field>
            <button className={btnCls}>{c.transferBtn}</button>
          </form>
        ) : (
          <p className="text-xs text-gray-600">{t.readOnly}</p>
        )}
        {m.homeHistory.length > 0 && (
          <div>
            <h3 className="text-sm font-bold">{c.history}</h3>
            <ul className="text-xs">
              {m.homeHistory.map((h, i) => (
                <li key={i}>
                  {formatTokyo(new Date(h.changed_at))}　{shopName.get(h.from_shop_id) ?? "—"} →{" "}
                  {shopName.get(h.to_shop_id) ?? "—"}
                  {h.changed_by_name && `（${h.changed_by_name}）`}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Section>
    </AdminShell>
  );
}
