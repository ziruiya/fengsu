import type { ReactNode } from "react";
import { formatHourLabel } from "@/lib/time/tokyo";
import type { MasterMessages } from "@/i18n/messages/master";
import type { ShopProfile, ShopSlugs } from "@/server/admin/master-shops";
import { PASSWORD_MIN, type UserRow } from "@/server/admin/master-staff";
import {
  createUserAction,
  grantRoleAction,
  resetPasswordAction,
  revokeRoleAction,
  saveUserAction,
  setUserActiveAction,
} from "@/app/admin/master-actions";

/** 主数据录入画面的表单零件（服务端组件）。中文栏一律紧挨日文栏，留空存 NULL。 */

export const inputCls = "w-full rounded border p-1.5 text-sm";
export const btnCls = "rounded bg-accent px-3 py-1.5 text-sm font-bold text-white";
export const subBtnCls = "rounded border px-2 py-1 text-xs";

export function Section({ id, title, help, children }: { id?: string; title: string; help?: string; children: ReactNode }) {
  return (
    <section id={id} className="space-y-3 rounded border bg-white p-4">
      <h2 className="font-bold">{title}</h2>
      {help && <p className="text-xs text-gray-600">{help}</p>}
      {children}
    </section>
  );
}

export function Field({ label, help, children }: { label: string; help?: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-0.5 block text-xs font-bold text-gray-700">{label}</span>
      {children}
      {help && <span className="mt-0.5 block text-xs text-gray-500">{help}</span>}
    </label>
  );
}

/** 日文栏 + 「中文（选填）」栏 */
export function JaZh({
  t,
  label,
  name,
  ja,
  zh,
  required,
  textarea,
  max = 200,
}: {
  t: MasterMessages;
  label: string;
  name: string;
  ja: string | null | undefined;
  zh: string | null | undefined;
  required?: boolean;
  textarea?: boolean;
  max?: number;
}) {
  const Tag = textarea ? "textarea" : "input";
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <Field label={label}>
        <Tag
          name={name}
          defaultValue={ja ?? ""}
          required={required}
          maxLength={max}
          rows={textarea ? 3 : undefined}
          className={inputCls}
        />
      </Field>
      <Field label={`${label}・${t.zh}`}>
        <Tag
          name={`${name}_zh`}
          defaultValue={zh ?? ""}
          maxLength={max}
          rows={textarea ? 3 : undefined}
          lang="zh-Hans"
          className={inputCls}
        />
      </Field>
    </div>
  );
}

export function Num({
  label,
  name,
  value,
  min,
  max,
  required,
  help,
}: {
  label: string;
  name: string;
  value: number | null | undefined;
  min?: number;
  max?: number;
  required?: boolean;
  help?: string;
}) {
  return (
    <Field label={label} help={help}>
      <input type="number" name={name} defaultValue={value ?? ""} min={min} max={max} required={required} className={inputCls} />
    </Field>
  );
}

export function Check({ label, name, checked }: { label: string; name: string; checked: boolean }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" name={name} defaultChecked={checked} />
      {label}
    </label>
  );
}

export function Hidden({ values }: { values: Record<string, string> }) {
  return (
    <>
      {Object.entries(values).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
    </>
  );
}

const hhmm = (m: number | null | undefined) => (m === null || m === undefined ? "" : formatHourLabel(m));

/** 店铺资料・业态・营业时间（店舗設定与本部新开店共用） */
export function ShopProfileFields({
  t,
  p,
  slugs,
  showSlugs,
}: {
  t: MasterMessages;
  p?: ShopProfile;
  slugs?: ShopSlugs;
  showSlugs: boolean;
}) {
  const s = t.shop;
  return (
    <div className="space-y-3">
      <JaZh t={t} label={s.name} name="name" ja={p?.name} zh={p?.name_zh} required max={60} />
      <JaZh t={t} label={s.genre} name="genre" ja={p?.genre} zh={p?.genre_zh} required max={60} />
      <JaZh t={t} label={s.prefecture} name="prefecture" ja={p?.prefecture} zh={p?.prefecture_zh} required max={60} />
      <JaZh t={t} label={s.city} name="city" ja={p?.city} zh={p?.city_zh} required max={60} />
      <JaZh t={t} label={s.areaLabel} name="area_label" ja={p?.area_label} zh={p?.area_label_zh} required max={60} />
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label={s.phone}>
          <input name="phone" defaultValue={p?.phone ?? ""} required maxLength={20} inputMode="tel" className={inputCls} />
        </Field>
      </div>
      <fieldset className="space-y-1 rounded border p-2">
        <legend className="px-1 text-xs font-bold text-gray-700">{s.businessType}</legend>
        <div className="flex gap-4 text-sm">
          {(["store", "dispatch"] as const).map((bt) => (
            <label key={bt} className="flex items-center gap-1">
              <input type="radio" name="business_type" value={bt} defaultChecked={(p?.business_type ?? "store") === bt} />
              {s[bt]}
            </label>
          ))}
        </div>
        <p className="text-xs text-gray-600">{s.businessTypeHelp}</p>
      </fieldset>
      <JaZh t={t} label={s.address} name="public_address" ja={p?.public_address} zh={p?.public_address_zh} max={200} />
      <JaZh t={t} label={s.concept} name="concept" ja={p?.concept} zh={p?.concept_zh} max={1000} textarea />
      <div className="grid gap-2 sm:grid-cols-4">
        <Field label={s.open} help={t.hhmmHelp}>
          <input name="open" defaultValue={hhmm(p?.open_minute ?? 600)} required pattern="\d{1,2}:\d{2}" className={inputCls} />
        </Field>
        <Field label={s.close}>
          <input
            name="close"
            defaultValue={hhmm(p?.close_minute ?? 1680)}
            required
            pattern="\d{1,2}:\d{2}"
            className={inputCls}
          />
        </Field>
        <Num label={s.cutoff} name="day_cutoff_hour" value={p?.day_cutoff_hour ?? 6} min={0} max={12} required />
        <Field label={s.slot}>
          <select name="slot_minutes" defaultValue={String(p?.slot_minutes ?? 30)} className={inputCls}>
            <option value="15">15</option>
            <option value="30">30</option>
          </select>
        </Field>
      </div>
      <p className="text-xs text-gray-600">{s.cutoffHelp}</p>
      <div className="flex flex-wrap gap-4">
        <Check label={s.accepting} name="accepting_reservations" checked={p?.accepting_reservations ?? true} />
        {p && <Check label={s.isPublic} name="is_public" checked={p.is_public} />}
        <Check label={s.ouenBadge} name="show_ouen_badge" checked={p?.show_ouen_badge ?? true} />
      </div>
      {showSlugs && (
        <fieldset className="space-y-2 rounded border p-2">
          <legend className="px-1 text-xs font-bold text-gray-700">{s.slugs}</legend>
          <input type="hidden" name="editSlugs" value="1" />
          <div className="grid gap-2 sm:grid-cols-3">
            <Field label={s.slug}>
              <input name="slug" defaultValue={slugs?.slug ?? ""} required pattern="[a-z0-9\-]+" className={inputCls} />
            </Field>
            <Field label={s.areaSlug}>
              <input name="area_slug" defaultValue={slugs?.area_slug ?? ""} pattern="[a-z0-9\-]+" className={inputCls} />
            </Field>
            <Field label={s.genreSlug}>
              <input name="genre_slug" defaultValue={slugs?.genre_slug ?? ""} pattern="[a-z0-9\-]+" className={inputCls} />
            </Field>
          </div>
          <p className="text-xs text-gray-600">{s.slugHelp}</p>
        </fieldset>
      )}
    </div>
  );
}

export type ShopOption = { id: string; label: string };

/** 账号一览（店員画面与本部画面共用）。manageable=false 的行只读。 */
export function UserTable({
  t,
  users,
  back,
  shops,
  grantRoles,
  selfId,
}: {
  t: MasterMessages;
  users: UserRow[];
  back: string;
  /** 授权时可选的店（店长画面只有本店） */
  shops: ShopOption[];
  /** 这个查看者能授予的角色 */
  grantRoles: string[];
  selfId: string;
}) {
  const u = t.users;
  const shopName = new Map(shops.map((s) => [s.id, s.label]));
  if (users.length === 0) return <p className="text-sm text-gray-600">{u.empty}</p>;
  return (
    <div className="space-y-3">
      {users.map((x) => (
        <div key={x.id} className={`rounded border p-3 text-sm ${x.active ? "" : "bg-gray-50 text-gray-500"}`}>
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono">{x.login_id}</span>
            <span className="font-bold">
              {x.display_name}
              {x.id === selfId && u.self}
            </span>
            <span className="text-xs">{x.active ? u.active : u.inactive}</span>
            <span className="flex flex-wrap gap-1">
              {x.grants.map((g) => (
                <span key={g.id} className="inline-flex items-center gap-1 rounded bg-gray-100 px-1.5 py-0.5 text-xs">
                  {u.roleNames[g.role] ?? g.role}
                  {g.shop_id && `（${shopName.get(g.shop_id) ?? "—"}）`}
                  {x.manageable && grantRoles.includes(g.role) && (!g.shop_id || shopName.has(g.shop_id)) && (
                    <form action={revokeRoleAction} className="inline">
                      <Hidden values={{ back, userId: x.id, grantId: g.id }} />
                      <button className="text-red-700 underline">{u.revoke}</button>
                    </form>
                  )}
                </span>
              ))}
            </span>
          </div>
          {x.manageable && (
            <div className="mt-2 grid gap-2 md:grid-cols-4">
              <form action={saveUserAction} className="flex gap-1">
                <Hidden values={{ back, userId: x.id }} />
                <input
                  name="displayName"
                  defaultValue={x.display_name}
                  required
                  maxLength={40}
                  aria-label={u.displayName}
                  className={inputCls}
                />
                <button className={subBtnCls}>{t.save}</button>
              </form>
              <form action={resetPasswordAction} className="flex gap-1">
                <Hidden values={{ back, userId: x.id }} />
                <input
                  type="password"
                  name="password"
                  minLength={PASSWORD_MIN}
                  required
                  autoComplete="new-password"
                  placeholder={u.newPassword}
                  aria-label={u.newPassword}
                  className={inputCls}
                />
                <button className={subBtnCls}>{u.resetPassword}</button>
              </form>
              <form action={grantRoleAction} className="flex gap-1">
                <Hidden values={{ back, userId: x.id }} />
                <RoleShopSelect t={t} roles={grantRoles} shops={shops} />
                <button className={subBtnCls}>{u.grant}</button>
              </form>
              <form action={setUserActiveAction}>
                <Hidden values={{ back, userId: x.id, active: x.active ? "0" : "1" }} />
                <button className={`${subBtnCls} ${x.active ? "text-red-700" : ""}`}>
                  {x.active ? u.deactivate : u.activate}
                </button>
              </form>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/** 角色 + 店铺选择。店员/店长要选店；本部/经理不带店（选了也忽略）。 */
export function RoleShopSelect({ t, roles, shops }: { t: MasterMessages; roles: string[]; shops: ShopOption[] }) {
  const needsShop = roles.some((r) => r === "staff" || r === "manager");
  return (
    <>
      <select name="role" aria-label={t.users.role} className="rounded border p-1 text-xs">
        {roles.map((r) => (
          <option key={r} value={r}>
            {t.users.roleNames[r]}
          </option>
        ))}
      </select>
      {needsShop && (
        <select name="grantShopId" aria-label={t.users.shop} className="rounded border p-1 text-xs">
          {shops.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      )}
    </>
  );
}

export function NewUserForm({
  t,
  back,
  roles,
  shops,
}: {
  t: MasterMessages;
  back: string;
  roles: string[];
  shops: ShopOption[];
}) {
  const u = t.users;
  return (
    <form action={createUserAction} className="grid gap-2 rounded border border-dashed p-3 md:grid-cols-5">
      <Hidden values={{ back }} />
      <Field label={u.loginId} help={u.loginIdHelp}>
        <input name="loginId" required pattern="[a-z0-9._\-]{3,40}" autoComplete="off" className={inputCls} />
      </Field>
      <Field label={u.displayName}>
        <input name="displayName" required maxLength={40} className={inputCls} />
      </Field>
      <Field label={u.password} help={u.passwordHelp(PASSWORD_MIN)}>
        <input
          type="password"
          name="password"
          required
          minLength={PASSWORD_MIN}
          autoComplete="new-password"
          className={inputCls}
        />
      </Field>
      <Field label={u.role}>
        <span className="flex gap-1">
          <RoleShopSelect t={t} roles={roles} shops={shops} />
        </span>
      </Field>
      <div className="flex items-end">
        <button className={btnCls}>{u.add}</button>
      </div>
    </form>
  );
}
