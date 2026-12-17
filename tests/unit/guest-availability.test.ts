import { describe, expect, it } from "vitest";
import { markFor, shopMark, webAccepts, type SlotInput, type WebWindow } from "@/lib/availability";
import { formatBookingRef, formatSlotLabel, guestCancelDecision, maskPhone, normalizePhone, parseBookingRef, parseLast4 } from "@/lib/guest-booking";

const T = (hm: string) => new Date(`2030-01-10T${hm}:00+09:00`);
const web = (over: Partial<WebWindow> = {}): WebWindow => ({
  now: T("10:00"),
  minPrepMinutes: 30,
  holdMinutes: 20,
  minCallbackWindowMinutes: 10,
  staffedTo: T("23:00"),
  ...over,
});
const input = (over: Partial<SlotInput> = {}): SlotInput => ({
  free: [{ from: T("12:00"), to: T("18:00") }],
  busy: [],
  preBufferMinutes: 15,
  postBufferMinutes: 15,
  web: web(),
  ...over,
});

describe("时间表格子判定", () => {
  it("服务时段完整落在空档内才是 ○；超出班次为 -", () => {
    expect(markFor(T("12:00"), 60, input())).toBe("open");
    expect(markFor(T("17:00"), 60, input())).toBe("open");
    expect(markFor(T("17:30"), 60, input())).toBe("none");
    expect(markFor(T("11:30"), 60, input())).toBe("none");
  });

  it("前后缓冲压到别的单（含她在别店的单）就不可约，缓冲可伸出班次", () => {
    const busy = [{ from: T("13:45"), to: T("15:15") }]; // 14:00–15:00 的单＋缓冲
    expect(markFor(T("12:30"), 60, input({ busy }))).toBe("open"); // 13:30 + 整理 15 = 13:45，与占用相接不重叠
    expect(markFor(T("12:45"), 60, input({ busy }))).toBe("none");
    expect(markFor(T("15:30"), 60, input({ busy }))).toBe("open");
    expect(markFor(T("15:15"), 60, input({ busy }))).toBe("none");
  });

  it("开始前不足最小准备时间：所有渠道都不可（-）；只差网页条件：TEL", () => {
    const w = web({ now: T("11:45") });
    expect(markFor(T("12:00"), 60, input({ web: w }))).toBe("none");
    expect(markFor(T("12:30"), 60, input({ web: w }))).toBe("open");
    expect(markFor(T("12:30"), 60, input({ web: web({ now: T("11:45"), staffedTo: null }) }))).toBe("tel");
    // 硬截止 = min(现在+20, 开始−30, 值班结束)；距现在不足 10 分钟留不出回拨窗口 → TEL
    expect(webAccepts(T("12:30"), web({ now: T("11:55") }))).toBe(false);
    expect(webAccepts(T("12:30"), web({ now: T("11:50") }))).toBe(true);
    expect(webAccepts(T("14:00"), web({ now: T("12:00"), staffedTo: T("12:05") }))).toBe(false);
  });

  it("店铺级符号：◎ 4 人以上／○ 2–3／△ 1／TEL／-", () => {
    expect(shopMark(["open", "open", "open", "open"])).toBe("many");
    expect(shopMark(["open", "open", "none"])).toBe("some");
    expect(shopMark(["open", "tel"])).toBe("few");
    expect(shopMark(["tel", "none"])).toBe("tel");
    expect(shopMark([])).toBe("none");
  });
});

describe("客人端预约的输入与凭证", () => {
  it("电话：全角/连字符都接受，只认日本号码", () => {
    expect(normalizePhone("０９０－１２３４－５６７８")).toBe("09012345678");
    expect(normalizePhone("03 1234 5678")).toBe("0312345678");
    expect(normalizePhone("12345")).toBeNull();
    expect(normalizePhone("+819012345678")).toBeNull();
    expect(maskPhone("09012345678")).toBe("*******5678");
  });

  it("予約番号 = 连号＋4 位確認番号", () => {
    expect(formatBookingRef(1024, "0042")).toBe("1024-0042");
    expect(parseBookingRef("１０２４－００４２")).toEqual({ bookingNo: 1024, pin: "0042" });
    expect(parseBookingRef("10240042")).toEqual({ bookingNo: 1024, pin: "0042" });
    expect(parseBookingRef("1024")).toBeNull();
    expect(parseLast4("５６７８")).toBe("5678");
    expect(parseLast4("567")).toBeNull();
  });

  it("网页取消规则：仮予約期限内可取消；確定单开始前 N 分钟截止；其余不可", () => {
    const now = T("10:00");
    const hold = { status: "hold_awaiting_call" as const, startsAt: T("14:00"), holdExpiresAt: T("10:15") };
    expect(guestCancelDecision(hold, 60, now)).toEqual({ ok: true });
    expect(guestCancelDecision({ ...hold, holdExpiresAt: T("09:59") }, 60, now)).toEqual({ ok: false, reason: "expired" });
    const confirmed = { status: "confirmed" as const, startsAt: T("11:00"), holdExpiresAt: null };
    expect(guestCancelDecision(confirmed, 60, now)).toEqual({ ok: true });
    expect(guestCancelDecision({ ...confirmed, startsAt: T("10:59") }, 60, now)).toEqual({ ok: false, reason: "too_late" });
    expect(guestCancelDecision({ ...confirmed, status: "dispatched" }, 60, now)).toEqual({ ok: false, reason: "not_cancellable" });
  });
});

describe("客人端时刻表记（翌表記）", () => {
  it("formatSlotLabel：24時以降は「翌H:MM」、24時未満はそのまま", () => {
    // 2030-01-11 01:30 JST は营业日 2030-01-10 の翌1:30（cutoff 6）
    expect(formatSlotLabel(new Date("2030-01-11T01:30:00+09:00"), 6)).toContain("翌1:30");
    expect(formatSlotLabel(new Date("2030-01-11T01:30:00+09:00"), 6)).not.toContain("25:30");
    expect(formatSlotLabel(new Date("2030-01-10T12:00:00+09:00"), 6)).toContain("12:00");
  });
});
