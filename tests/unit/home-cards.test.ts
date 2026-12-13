import { describe, expect, it } from "vitest";
import { selectHomeCards } from "@/lib/home-cards";

type C = { id: string; badge: { kind: string; nextDate?: string | null } };
const card = (id: string, kind: string, nextDate?: string | null): C => ({ id, badge: { kind, nextDate } });

describe("selectHomeCards（首页照片墙・零出勤兜底）", () => {
  it("本日出勤足够时只取前 N 名出勤者，保持原顺序", () => {
    const cards = [card("a", "next"), card("b", "working"), card("c", "next"), card("d", "off", "2026-12-14")];
    expect(selectHomeCards(cards, 3).map((c) => c.id)).toEqual(["a", "b", "c"]);
  });

  it("出勤不足时用休み女孩补齐，按下次出勤日近者优先、无计划最后", () => {
    const cards = [
      card("a", "next"),
      card("x", "off", "2026-12-20"),
      card("y", "off", null),
      card("z", "off", "2026-12-15"),
    ];
    expect(selectHomeCards(cards, 4).map((c) => c.id)).toEqual(["a", "z", "x", "y"]);
  });

  it("零出勤时整段为兜底卡（不会返回空数组），数量受在籍数封顶", () => {
    const cards = [card("x", "off", "2026-12-16"), card("y", "off", "2026-12-14")];
    const picked = selectHomeCards(cards, 8);
    expect(picked.map((c) => c.id)).toEqual(["y", "x"]);
    expect(picked.length).toBe(2);
  });

  it("空输入返回空数组", () => {
    expect(selectHomeCards([], 8)).toEqual([]);
  });
});
