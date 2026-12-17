import { describe, expect, it } from "vitest";
import {
  countMissingAlt,
  dedupeTitleEntries,
  findDuplicateTitles,
  imgAltCompliant,
  type TitleEntry,
} from "../../scripts/seo-check";

/**
 * seo-check 校准批单测（2026-12-17）：
 * 规则 1 图片 alt——装饰图（aria-hidden="true" + alt 属性存在，可为空）合规；
 *   alt 完全缺失、或空 alt 无 aria-hidden，仍不合规（不放水）。
 * 规则 2 title 全站唯一——先按 URL 去重，同 URL 只算一次；
 *   不同 URL 的 title 重复仍判重复。
 */
describe("图片 alt 校准（装饰图空 alt）", () => {
  it("正例：aria-hidden=true 且 alt=\"\" 的装饰图合规", () => {
    expect(imgAltCompliant('<img src="/avatar.jpg" alt="" aria-hidden="true" width="44" height="44">')).toBe(true);
    // 属性顺序/单引号写法不影响判定
    expect(imgAltCompliant("<img aria-hidden='true' alt='' src='/avatar.jpg'>")).toBe(true);
  });

  it("正例：非空 alt 合规（有无 aria-hidden 均可）", () => {
    expect(imgAltCompliant('<img src="/hero.jpg" alt="店舗トップ写真">')).toBe(true);
    expect(imgAltCompliant('<img src="/hero.jpg" alt="店舗トップ写真" aria-hidden="false">')).toBe(true);
  });

  it("反例：alt 属性完全缺失仍不合规（哪怕带 aria-hidden）", () => {
    expect(imgAltCompliant('<img src="/hero.jpg">')).toBe(false);
    expect(imgAltCompliant('<img src="/hero.jpg" aria-hidden="true">')).toBe(false);
  });

  it("反例：alt=\"\" 但无 aria-hidden 仍不合规", () => {
    expect(imgAltCompliant('<img src="/hero.jpg" alt="">')).toBe(false);
    expect(imgAltCompliant('<img src="/hero.jpg" alt="" aria-hidden="false">')).toBe(false);
  });

  it("countMissingAlt 按同一口径计数（混合页面）", () => {
    const imgs = [
      '<img src="/a.jpg" alt="写真">', // 合规
      '<img src="/b.jpg" alt="" aria-hidden="true">', // 装饰图，合规
      '<img src="/c.jpg">', // 缺 alt，不合规
      '<img src="/d.jpg" alt="">', // 空 alt 无 aria-hidden，不合规
    ];
    expect(countMissingAlt(imgs)).toBe(2);
    expect(countMissingAlt(imgs.slice(0, 2))).toBe(0);
  });
});

describe("title 全站唯一校准（按 URL 去重）", () => {
  const entry = (title: string, url: string, label: string): TitleEntry => ({ title, url, label });

  it("正例：同一 URL 被采两次（首页/店铺页同为 /）不算重复", () => {
    const entries = [
      entry("小牧デリヘル｜店名", "/", "首页 /"),
      entry("小牧デリヘル｜店名", "/", "店铺页 /"),
      entry("女孩页タイトル", "/girl/abc", "女孩页 /girl/abc"),
    ];
    expect(findDuplicateTitles(entries)).toEqual([]);
    expect(dedupeTitleEntries(entries)).toHaveLength(2);
  });

  it("正例：完整 URL 与路径同页也去重（末尾斜杠归一）", () => {
    const entries = [
      entry("タイトル", "https://1819nagoya.com/", "首页 https://1819nagoya.com/"),
      entry("タイトル", "/", "店铺页 /"),
    ];
    expect(findDuplicateTitles(entries)).toEqual([]);
  });

  it("反例：不同 URL 的 title 重复仍判重复", () => {
    const entries = [
      entry("同じタイトル", "/", "首页 /"),
      entry("同じタイトル", "/price", "料金页 /price"),
      entry("別のタイトル", "/girls", "女孩一覧 /girls"),
    ];
    const dups = findDuplicateTitles(entries);
    expect(dups).toHaveLength(1);
    expect(dups[0].title).toBe("同じタイトル");
    expect(dups[0].labels).toEqual(["首页 /", "料金页 /price"]);
  });

  it("反例：同 URL 去重后若还有第三个不同 URL 同 title，仍判重复且标签不含重复采样", () => {
    const entries = [
      entry("重複タイトル", "/", "首页 /"),
      entry("重複タイトル", "/", "店铺页 /"),
      entry("重複タイトル", "/info", "店舗情報 /info"),
    ];
    const dups = findDuplicateTitles(entries);
    expect(dups).toHaveLength(1);
    expect(dups[0].labels).toEqual(["首页 /", "店舗情報 /info"]);
  });
});
