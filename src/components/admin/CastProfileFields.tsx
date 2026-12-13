import type { MasterMessages } from "@/i18n/messages/master";
import type { CastProfile } from "@/server/admin/master-casts";
import { Check, Field, JaZh, Num, inputCls } from "./MasterForm";

/** 女孩档案的输入栏（新登记与编辑共用）。源氏名・本名不翻译；宣传语・点评有「中文（选填）」栏。 */
export function CastProfileFields({ t, p }: { t: MasterMessages; p?: CastProfile }) {
  const c = t.casts;
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-4">
        <Field label={c.stageName}>
          <input name="stage_name" defaultValue={p?.stage_name ?? ""} required maxLength={30} className={inputCls} />
        </Field>
        <Field label={c.legalName}>
          <input
            name="legal_name"
            defaultValue={p?.legal_name ?? ""}
            required
            maxLength={60}
            autoComplete="off"
            className={inputCls}
          />
        </Field>
        <Num label={c.age} name="age" value={p?.age} min={18} max={99} required />
        <Num label={c.sort} name="sort" value={p?.sort ?? 0} />
      </div>
      <div className="grid gap-2 sm:grid-cols-5">
        <Num label={c.height} name="height_cm" value={p?.height_cm} min={120} max={200} />
        <Num label={c.bust} name="bust_cm" value={p?.bust_cm} min={60} max={130} />
        <Field label={c.cup}>
          <select name="cup" defaultValue={p?.cup ?? ""} className={inputCls}>
            <option value="">—</option>
            {"ABCDEFGHIJK".split("").map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        </Field>
        <Num label={c.waist} name="waist_cm" value={p?.waist_cm} min={40} max={100} />
        <Num label={c.hip} name="hip_cm" value={p?.hip_cm} min={60} max={130} />
      </div>
      <JaZh t={t} label={c.catchCopy} name="catch_copy" ja={p?.catch_copy} zh={p?.catch_copy_zh} max={100} />
      <JaZh t={t} label={c.shopComment} name="shop_comment" ja={p?.shop_comment} zh={p?.shop_comment_zh} textarea max={2000} />
      <JaZh
        t={t}
        label={c.appealComment}
        name="appeal_comment"
        ja={p?.appeal_comment}
        zh={p?.appeal_comment_zh}
        textarea
        max={2000}
      />
      <div className="flex flex-wrap items-center gap-4">
        <Check label={c.profilePublic} name="profile_public" checked={p?.profile_public ?? false} />
        <Check label={c.pickup} name="is_pickup" checked={p?.is_pickup ?? false} />
        <Num label={c.pickupSort} name="pickup_sort" value={p?.pickup_sort ?? 0} />
        {p && (
          <label className="flex items-center gap-2 text-sm">
            {c.status}
            <select name="status" defaultValue={p.status} className="rounded border p-1 text-sm">
              <option value="active">{c.active}</option>
              <option value="retired">{c.retired}</option>
            </select>
          </label>
        )}
      </div>
    </div>
  );
}
