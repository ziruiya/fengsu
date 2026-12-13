// Full-length screenshots of every prototype page, mobile and desktop.
// Usage: npm run build && npx vite preview --port 4301 & npm run shots -- <outDir>
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const OUT = process.argv[2] ?? "shots";
const BASE = process.env.BASE ?? "http://localhost:4301/";
import { readFileSync } from "node:fs";
// Page list is kept in src/Index.tsx (PAGES) so the index page and the screenshots never drift apart.
const src = readFileSync(new URL("../src/Index.tsx", import.meta.url), "utf8");
const PAGES = [...src.matchAll(/\["([^"]+)", "([^"]+)", "[^"]+"\]/g)].map((m) => [m[1], "#" + m[2]]);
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
    await page.addStyleTag({ content: ".g-bar,.ad-savebar{position:static!important}.ad-callfab{display:none!important}.ad-dock,.ad-side{height:auto!important}" });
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
