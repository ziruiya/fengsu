import { describe, expect, it } from "vitest";
import { describeError, pathOnly, redact, redactString } from "@/server/ops/log";
import { checkEnv } from "@/server/ops/env";

describe("日志脱敏（个人信息不进普通日志）", () => {
  it("电话号码样的数字串一律替换；短数字（金额、预约号）保留", () => {
    expect(redactString("call 090-1234-5678 now")).toBe("call [redacted-number] now");
    expect(redactString("tel +819012345678")).toBe("tel [redacted-number]");
    expect(redactString("booking 1024 total 13000")).toBe("booking 1024 total 13000");
  });
  it("凭证类、客人信息类键名整段替换，嵌套也处理", () => {
    expect(
      redact({ phone: "09012345678", customerName: "テスト", note: "x", nested: { token: "abc", count: 3 }, list: ["08011112222"] }),
    ).toEqual({ phone: "[pii]", customerName: "[pii]", note: "[pii]", nested: { token: "[secret]", count: 3 }, list: ["[redacted-number]"] });
  });
  it("错误摘要：带 SQLSTATE，消息与堆栈脱敏", () => {
    const err = Object.assign(new Error("duplicate 09012345678"), { code: "FS050" });
    const d = describeError(err);
    expect(d.code).toBe("FS050");
    expect(d.message).toBe("duplicate [redacted-number]");
    expect(d.stack).not.toMatch(/09012345678/);
  });
  it("只记路径", () => {
    expect(pathOnly("/reservation?no=1024-1234&last4=5678")).toBe("/reservation");
  });
});

describe("环境变量校验", () => {
  const prod = {
    APP_ENV: "production",
    DATABASE_URL: "postgres://app:s3cret@db.example.internal:5432/fengsu?sslmode=verify-full",
    APP_BASE_URL: "https://www.example.invalid",
    MEDIA_ROOT: "/var/lib/fengsu/media",
    SITE_SHOP_SLUG: "komaki",
  };
  it("开发环境默认值即可", () => {
    expect(checkEnv({ DATABASE_URL: "postgres://fengsu:fengsu@localhost:5432/fengsu_dev" })).toEqual({ appEnv: "development", issues: [] });
  });
  it("生产配置齐全时无问题", () => {
    expect(checkEnv(prod).issues).toEqual([]);
  });
  it("生产：本地库、无 TLS、http 地址、没有照片存储、残留测试库变量都报出来", () => {
    const keys = checkEnv({
      APP_ENV: "production",
      DATABASE_URL: "postgres://fengsu:fengsu@localhost:5432/fengsu",
      APP_BASE_URL: "http://x",
      TEST_DATABASE_URL: "postgres://x/fengsu_test",
    }).issues.map((i) => i.key);
    expect(keys).toEqual(expect.arrayContaining(["APP_BASE_URL", "DATABASE_URL", "STORAGE_BUCKET", "TEST_DATABASE_URL"]));
  });
  it("S3：只设 STORAGE_BUCKET 即可（任务角色）；AWS 上不许放静态访问密钥", () => {
    const noVolume = { ...prod, MEDIA_ROOT: undefined };
    expect(checkEnv({ ...noVolume, STORAGE_BUCKET: "fengsu-prod-media-private" }).issues).toEqual([]);
    expect(
      checkEnv({ ...noVolume, STORAGE_BUCKET: "b", STORAGE_ACCESS_KEY: "AKIA..." }).issues.map((i) => i.key),
    ).toContain("STORAGE_ACCESS_KEY");
  });
  it("一店一站：部署环境必须设 SITE_SHOP_SLUG，值只许小写英数字和连字符", () => {
    expect(checkEnv({ ...prod, SITE_SHOP_SLUG: undefined }).issues.map((i) => i.key)).toContain("SITE_SHOP_SLUG");
    expect(checkEnv({ ...prod, SITE_SHOP_SLUG: "Komaki'" }).issues.map((i) => i.key)).toContain("SITE_SHOP_SLUG");
    expect(checkEnv({ DATABASE_URL: "postgres://fengsu:fengsu@localhost:5432/fengsu_dev" }).issues).toEqual([]);
  });
  it("预发不许开放收录；测试环境库名必须含 test；错误 webhook 必须 https", () => {
    expect(checkEnv({ ...prod, APP_ENV: "staging", SITE_INDEXABLE: "true" }).issues.map((i) => i.key)).toContain("SITE_INDEXABLE");
    expect(checkEnv({ APP_ENV: "test", DATABASE_URL: "postgres://x@h/fengsu_dev" }).issues.map((i) => i.key)).toContain("DATABASE_URL");
    expect(checkEnv({ ...prod, ERROR_WEBHOOK_URL: "http://hook" }).issues.map((i) => i.key)).toContain("ERROR_WEBHOOK_URL");
  });
});
