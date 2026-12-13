/**
 * 首页店铺区块的女孩卡片选择（纯函数，单测対象）。
 *
 * 口径（2026-12-13 用户亲令）：首页每家店都要有照片墙，冷场不许出现。
 * - 先放本日出勤的女孩（调用方已按 可约>接客中>TEL>受付終了 排序），
 * - 不足定数时用「本日休み」的在籍女孩补齐，按下次出勤日近者优先（无计划者最后），
 * - 本日出勤 0 名时整段都是兜底卡（徽章显示次回出勤日），区块永远不会空。
 */
export type HomeCardBadgeLike = { kind: string; nextDate?: string | null };

export function selectHomeCards<T extends { badge: HomeCardBadgeLike }>(cards: readonly T[], count: number): T[] {
  const working = cards.filter((c) => c.badge.kind !== "off");
  const off = cards
    .filter((c) => c.badge.kind === "off")
    .sort((a, b) => {
      const da = a.badge.nextDate ?? "9999-99-99";
      const db = b.badge.nextDate ?? "9999-99-99";
      return da < db ? -1 : da > db ? 1 : 0;
    });
  return [...working, ...off].slice(0, Math.max(0, count));
}
