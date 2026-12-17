import { describe, expect, it } from "vitest";
import { cheapestCourse } from "@/lib/cheapest-course";

const course = (courseId: string, minutes: number, amountYen: number) => ({ courseId, minutes, amountYen });

describe("cheapestCourse（最安表记・三处同源）", () => {
  it("最低金額が一意ならそのコースを返す", () => {
    const courses = [course("c60", 60, 12000), course("c90", 90, 15000)];
    expect(cheapestCourse(courses)?.courseId).toBe("c60");
  });

  it("同額タイの場合は分鐘数が最長のコースを返す（60分/70分 ともに 10,000円 → 70分）", () => {
    const courses = [course("c60", 60, 10000), course("c70", 70, 10000), course("c90", 90, 14000)];
    const best = cheapestCourse(courses);
    expect(best?.courseId).toBe("c70");
    expect(best?.minutes).toBe(70);
    expect(best?.amountYen).toBe(10000);
  });

  it("同額タイが入力順の後ろにあっても最長分鐘を選ぶ", () => {
    const courses = [course("c70", 70, 10000), course("c60", 60, 10000)];
    expect(cheapestCourse(courses)?.courseId).toBe("c70");
  });

  it("金額が安い方が分鐘数より優先される", () => {
    const courses = [course("c120", 120, 11000), course("c60", 60, 10000)];
    expect(cheapestCourse(courses)?.courseId).toBe("c60");
  });

  it("空配列は null", () => {
    expect(cheapestCourse([])).toBeNull();
  });
});
