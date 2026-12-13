// 用法：先 `npm run build && npm run preview`，再 `npm run shots [输出目录]`。
// 每页分段滚动到底后截整页长图；手机 390×844、桌面 1280×900（管理端桌面 1440×900）。
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { mkdirSync, writeFileSync } from "node:fs";

const BASE = process.env.BASE ?? "http://localhost:4173/";
const OUT = process.argv[2] ?? "shots";
mkdirSync(OUT, { recursive: true });

const pages = [
  ["g1-home", "#/", "md"],
  ["g1b-home-zero", "#/?state=zero", "m"],
  ["g2-shop-komaki", "#/shop/komaki", "md"],
  ["g2b-shop-list", "#/shop/komaki?view=list", "md"],
  ["g2b-shop-timeview", "#/shop/komaki?view=time", "md"],
  ["g2c-shop-offhours", "#/shop/komaki?state=offhours", "m"],
  ["g2d-shop-full", "#/shop/komaki?state=full&view=time", "m"],
  ["g2e-shop-zero", "#/shop/gifu?state=zero", "m"],
  ["g3-girl-kotone", "#/girl/kotone", "md"],
  ["g4-reserve-1", "#/reserve?shop=komaki&cast=kotone&t=1290&step=1", "md"],
  ["g4-reserve-2", "#/reserve?shop=komaki&cast=kotone&t=1290&step=2", "m"],
  ["g4-reserve-3", "#/reserve?shop=komaki&cast=kotone&t=1290&step=3", "m"],
  ["g4-reserve-4", "#/reserve?shop=komaki&cast=kotone&t=1290&step=4", "md"],
  ["g4-reserve-4-taken", "#/reserve?shop=komaki&cast=kotone&t=1290&step=4&err=taken", "m"],
  ["g4-reserve-5-done", "#/reserve?shop=komaki&cast=kotone&t=1290&step=5", "md"],
  ["a1-home", "#/admin", "md"],
  ["a2-ledger", "#/admin/ledger", "md"],
  ["a2b-ledger-staff-unclaimed", "#/admin/ledger?role=staff&claimed=0", "d"],
  ["a3-cast-pricing-options", "#/admin/cast", "md"],
  ["a3b-cast-options-empty", "#/admin/cast?state=empty", "d"],
  ["a4-shifts", "#/admin/shifts", "md"],
  ["a5-customers", "#/admin/customers", "md"],
  ["a5b-customers-staff", "#/admin/customers?role=staff", "d"],
  ["a6-dispatch", "#/admin/dispatch", "md"],
];

const browser = await chromium.launch();
const report = [];
for (const [name, hash, modes] of pages) {
  for (const m of modes) {
    const admin = name.startsWith("a");
    const vp = m === "m" ? { width: 390, height: 844 } : { width: admin ? 1440 : 1280, height: 900 };
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, locale: "ja-JP", timezoneId: "Asia/Tokyo" });
    const p = await ctx.newPage();
    await p.goto(BASE + hash, { waitUntil: "networkidle" });
    await p.evaluate(() => document.fonts.ready);
    let screens = 0;
    for (let y = 0; y < (await p.evaluate(() => document.body.scrollHeight)); y += vp.height * 0.9) {
      await p.evaluate((yy) => window.scrollTo(0, yy), y);
      await p.waitForTimeout(80);
      screens++;
    }
    await p.evaluate(() => window.scrollTo(0, 0));
    await p.waitForTimeout(150);
    const h = await p.evaluate(() => document.body.scrollHeight);
    const file = `${OUT}/${name}-${m}.png`;
    await p.screenshot({ path: file, fullPage: true });
    report.push(`${name}-${m}\t${hash}\t${vp.width}x${h}\tscreens=${screens}`);
    await ctx.close();
  }
}
await browser.close();
writeFileSync(`${OUT}/_report.tsv`, report.join("\n") + "\n");
console.log(report.join("\n"));
