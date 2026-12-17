import { readdirSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { isValidImageFilename } from "@/lib/image-filename";
import { makeDerivatives } from "@/server/media/image";
import { guestMessages } from "@/i18n/messages/guest";

describe("画像ファイル名規則（SEO A6）", () => {
  it("半角英数字＋ハイフンのみ許可", () => {
    expect(isValidImageFilename("komaki-delihel-hero.jpg")).toBe(true);
    expect(isValidImageFilename("campaign-banner.jpg")).toBe(true);
    expect(isValidImageFilename("小牧ヒーロー.jpg")).toBe(false);
    expect(isValidImageFilename("Hero Image.jpg")).toBe(false);
    expect(isValidImageFilename("hero_image.jpg")).toBe(false);
    expect(isValidImageFilename("hero.JPG")).toBe(false);
  });
  it("public/ 配下の存量静的画像は全て規則に適合（リネーム不要の確認）", () => {
    const dirs = ["public/common", "public/patterns", "public/shops/gifu", "public/shops/komaki", "public/shops/nagoya"];
    for (const dir of dirs) {
      for (const name of readdirSync(join(process.cwd(), dir))) {
        expect(isValidImageFilename(name), `${dir}/${name}`).toBe(true);
      }
    }
  });
});

describe("アップロード圧縮流水线（SEO A4）", () => {
  it("派生図は WebP・3サイズ・小サイズは 100KB 以下", async () => {
    const master = await sharp({
      create: { width: 1280, height: 960, channels: 3, background: { r: 180, g: 120, b: 140 } },
    }).jpeg().toBuffer();
    const derivatives = await makeDerivatives(master);
    expect(derivatives.map((d) => d.variant)).toEqual(["w320", "w640", "w1280"]);
    for (const d of derivatives) {
      const meta = await sharp(d.image.bytes).metadata();
      expect(meta.format).toBe("webp");
      expect(d.image.bytes.length).toBeLessThanOrEqual(100 * 1024);
    }
  });
});

describe("alt 文案（SEO A7）", () => {
  it("店名・地名を自然に含み、キーワードを詰め込まない", () => {
    const ja = guestMessages.ja;
    expect(ja.home.coverAlt("18歳19歳の美人専門店")).toBe("18歳19歳の美人専門店のトップ写真");
    expect(ja.shop.conceptAlt("18歳19歳の美人専門店", "小牧市")).toContain("小牧市");
    expect(ja.shop.heroAlt("18歳19歳の美人専門店", "小牧市", "デリヘル")).toContain("小牧市");
    for (const alt of [ja.home.coverAlt("店"), ja.shop.conceptAlt("店", "小牧市"), ja.shop.heroAlt("店", "小牧市", "デリヘル")]) {
      expect(alt.length).toBeLessThanOrEqual(40);
    }
  });
});
