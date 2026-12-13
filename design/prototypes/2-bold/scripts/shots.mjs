// Full-length screenshots of every prototype page, mobile and desktop.
// Usage: npm run build && npx vite preview --port 4302 & npm run shots -- <outDir>
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const OUT = process.argv[2] ?? "shots";
const BASE = process.env.BASE ?? "http://localhost:4302/";
const PAGES = [
  ["g1-home", "#/g"],
  ["g2-shop-komaki", "#/g/shop/komaki"],
  ["g2b-shop-after-hours", "#/g/shop/komaki?state=after"],
  ["g2c-shop-full", "#/g/shop/gifu?state=full"],
  ["g2d-shop-zero", "#/g/shop/nagoya?state=zero"],
  ["g3-girl-hinata", "#/g/girl/hinata"],
  ["g3b-girl-aoi", "#/g/girl/aoi"],
  ["g4-reserve-all", "#/g/reserve?girl=rio&shop=komaki&t=1470&view=all"],
  ["g4b-reserve-taken", "#/g/reserve?girl=rio&shop=komaki&t=1470&state=taken"],
  ["g4c-reserve-done", "#/g/reserve?girl=rio&shop=komaki&t=1470&state=done"],
  ["a1-home", "#/admin"],
  ["a2-ledger-callpanel", "#/admin/ledger?open=1101"],
  ["a2b-ledger-staff-unclaimed", "#/admin/ledger?open=1102&stage=new&role=staff"],
  ["a2c-call-desk", "#/admin/call"],
  ["a2d-call-desk-blocked", "#/admin/call?c=c12"],
  ["a3-cast-pricing-options", "#/admin/cast/aoi"],
  ["a3b-cast-options-empty", "#/admin/cast/shizuku?empty=1"],
  ["a4-shifts", "#/admin/shifts"],
  ["a5-customers", "#/admin/customers?sel=c01"],
  ["a5b-customers-staff", "#/admin/customers?sel=c01&role=staff"],
  ["a6-dispatch", "#/admin/dispatch?open=1096"],
];
const VIEWS = [["m", { width: 390, height: 844 }], ["d", { width: 1280, height: 900 }]];

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const report = ["file\turl\tfullHeight\tscreens"];
for (const [vk, vp] of VIEWS) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, locale: "ja-JP" });
  const page = await ctx.newPage();
  for (const [name, hash] of PAGES) {
    await page.goto(BASE + hash, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    // step through the page so lazy content and fonts for every glyph load before the capture
    let h = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y < h; y += vp.height * 0.9) {
      await page.evaluate((yy) => window.scrollTo(0, yy), y);
      await page.waitForTimeout(80);
      h = await page.evaluate(() => document.documentElement.scrollHeight);
    }
    await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
    // fixed bars would land mid-image in a full-page capture; place them at the end of the page instead
    await page.addStyleTag({ content: ".g-tabbar,.actionbar,.totalbar,.savebar{position:static!important}.ad-callfab{display:none!important}.ad-dock,.ad-side{height:auto!important}" });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(150);
    h = await page.evaluate(() => document.documentElement.scrollHeight);
    const file = `${name}-${vk}.png`;
    await page.screenshot({ path: `${OUT}/${file}`, fullPage: true });
    report.push(`${file}\t${hash}\t${h}\t${(h / vp.height).toFixed(1)}`);
  }
  await ctx.close();
}
await browser.close();
writeFileSync(`${OUT}/_report.tsv`, report.join("\n") + "\n");
console.log(report.join("\n"));
