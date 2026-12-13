/**
 * SEO 抽查（计划书 §14.4 一期验收追加 + §14.1 技术项）：抽 5 类页面，只看服务端返回的原始 HTML（不执行 JS，等同爬虫首抓）。
 *
 *   npx tsx scripts/seo-check.ts [baseUrl] [--strict] [--json out.json]
 *
 * 5 类页面：首页、店铺页、女孩页、组合着陆页（エリア×業種／駅×業種）、日记页。
 * 后两类画面尚未实现：可用环境变量 SEO_LANDING_URL / SEO_DIARY_URL 指定，未指定则记为「待测」。
 * 默认只出报告、退出码 0；--strict 时有 FAIL 则退出码 1（上线前验收用）。
 * Search Console 所有权验证与 sitemap 提交需要人工在 Search Console 上确认，脚本只检查 sitemap.xml 可达。
 */

type Level = "PASS" | "WARN" | "FAIL" | "TODO";
type Finding = { page: string; check: string; level: Level; detail: string };

const args = process.argv.slice(2);
const base = (args.find((a) => /^https?:\/\//.test(a)) ?? process.env.SEO_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const strict = args.includes("--strict");
const jsonOut = args.includes("--json") ? args[args.indexOf("--json") + 1] : null;

const findings: Finding[] = [];
const add = (page: string, check: string, level: Level, detail = "") => findings.push({ page, check, level, detail });

async function get(path: string): Promise<{ status: number; html: string; url: string }> {
  const url = path.startsWith("http") ? path : `${base}${path}`;
  // 不带年龄确认 cookie、普通爬虫 UA：拿到的就是搜索引擎首抓看到的 HTML
  const res = await fetch(url, { redirect: "manual", headers: { "user-agent": "Mozilla/5.0 (compatible; fengsu-seo-check/1.0)" } });
  return { status: res.status, html: await res.text(), url };
}

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'");
const first = (re: RegExp, html: string) => {
  const m = re.exec(html);
  return m ? decode(m[1].trim()) : null;
};
/** 去掉 script/style 后的可见文本（近似） */
const visibleText = (html: string) =>
  decode(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  ).replace(/\s+/g, " ");

type Sample = { kind: string; path: string | null; mustContain: string[] };

async function discover(): Promise<Sample[]> {
  const home = await get("/");
  const shopPath = first(/href="(\/shop\/[a-z0-9-]+)"/, home.html);
  let shopName: string | null = null;
  let girlPath: string | null = null;
  if (shopPath) {
    const shop = await get(shopPath);
    shopName = first(/<h1[^>]*>([\s\S]*?)<\/h1>/, shop.html)?.replace(/<[^>]+>/g, "") ?? null;
    girlPath = first(/href="(\/girl\/[0-9a-f-]{36})"/, shop.html);
  }
  // 组合着陆页：駅×業種 优先，其次エリア×業種，再退到単独の駅/エリア页
  let landingPath = process.env.SEO_LANDING_URL ?? null;
  if (!landingPath) {
    const pool = home.html + (shopPath ? (await get(shopPath)).html : "");
    landingPath =
      first(/href="(\/station\/[a-z0-9-]+\/[a-z0-9-]+)"/, pool) ??
      first(/href="(\/area\/[a-z0-9-]+\/[a-z0-9-]+)"/, pool) ??
      first(/href="(\/(?:station|area)\/[a-z0-9-]+)"/, pool);
  }
  return [
    { kind: "首页", path: "/", mustContain: ["18歳未満"] },
    { kind: "店铺页", path: shopPath, mustContain: [shopName ?? "", "料金", "営業時間"].filter(Boolean) },
    { kind: "女孩页", path: girlPath, mustContain: ["プロフィール", "出勤"] },
    { kind: "组合着陆页", path: landingPath, mustContain: [] },
    { kind: "日记页", path: process.env.SEO_DIARY_URL ?? null, mustContain: [] },
  ];
}

async function checkPage(s: Sample, titles: Map<string, string[]>) {
  if (!s.path) {
    add(s.kind, "页面存在", "TODO", "画面未实现或未指定 URL（待测）");
    return;
  }
  const { status, html } = await get(s.path);
  const label = `${s.kind} ${s.path}`;
  add(label, "HTTP 200", status === 200 ? "PASS" : "FAIL", String(status));
  if (status !== 200) return;

  const text = visibleText(html);
  const missing = s.mustContain.filter((t) => !text.includes(t));
  add(label, "HTML 直接含正文（无需 JS）", missing.length ? "FAIL" : "PASS", missing.length ? `缺：${missing.join("、")}` : `${text.length} 字`);

  const title = first(/<title[^>]*>([\s\S]*?)<\/title>/i, html);
  add(label, "title", title ? "PASS" : "FAIL", title ?? "无");
  if (title) titles.set(title, [...(titles.get(title) ?? []), label]);

  const desc = first(/<meta[^>]+name="description"[^>]+content="([^"]*)"/i, html);
  add(label, "meta description", desc ? "PASS" : "FAIL", desc ?? "无");

  const canonical = first(/<link[^>]+rel="canonical"[^>]+href="([^"]*)"/i, html);
  add(label, "canonical", canonical ? "PASS" : "FAIL", canonical ?? "无（§14.1.8 要求）");

  const robots = first(/<meta[^>]+name="robots"[^>]+content="([^"]*)"/i, html);
  add(label, "robots meta 可收录", robots && /noindex/i.test(robots) ? "WARN" : "PASS", robots ?? "未设置（默认可收录）");

  const h1 = (html.match(/<h1[\s>]/gi) ?? []).length;
  add(label, "h1 恰好 1 个", h1 === 1 ? "PASS" : "WARN", `${h1} 个`);

  const imgs = html.match(/<img\b[^>]*>/gi) ?? [];
  const noAlt = imgs.filter((t) => !/\balt="[^"]+"/i.test(t)).length;
  add(label, "图片 alt", noAlt ? "FAIL" : "PASS", `${imgs.length} 张，缺 alt ${noAlt}`);

  if (s.kind === "店铺页") {
    const ld = [...html.matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
    const hasBiz = ld.some((j) => /"@type"\s*:\s*"(LocalBusiness|Store|[A-Za-z]*Business)"/.test(j));
    add(label, "JSON-LD LocalBusiness（§14.1.5）", hasBiz ? "PASS" : "FAIL", hasBiz ? "有" : "无");
  }
  if (s.kind === "女孩页" && title) {
    add(label, "title 含艺名＋店名（§14.1.3）", /店/.test(title) ? "PASS" : "WARN", title);
  }
}

async function main() {
  console.log(`SEO 抽查：${base}\n`);
  const samples = await discover();
  const titles = new Map<string, string[]>();
  for (const s of samples) await checkPage(s, titles);
  for (const [t, pages] of titles) {
    if (pages.length > 1) add(pages.join(" / "), "title 全站唯一", "FAIL", `重复：「${t}」`);
  }
  if ([...titles.values()].every((p) => p.length === 1) && titles.size > 0) add("（全体）", "title 全站唯一", "PASS", `${titles.size} 个`);

  const sitemap = await get("/sitemap.xml");
  const urls = (sitemap.html.match(/<loc>/g) ?? []).length;
  add("/sitemap.xml", "sitemap 可达且含 URL", sitemap.status === 200 && urls > 0 ? "PASS" : "FAIL", `${sitemap.status}，${urls} 个 URL`);
  const robots = await get("/robots.txt");
  add("/robots.txt", "robots.txt 存在", robots.status === 200 ? "PASS" : "FAIL", robots.html.replace(/\s+/g, " ").slice(0, 120));
  add("/robots.txt", "公开页可抓取", /Disallow:\s*\/\s*$/m.test(robots.html) ? "WARN" : "PASS", "试点期全站禁止抓取时为 WARN");
  const pilotBlocked = /Disallow:\s*\/\s*$/m.test(robots.html);
  add(
    "/robots.txt",
    "声明 Sitemap",
    /^Sitemap:/im.test(robots.html) ? "PASS" : pilotBlocked ? "WARN" : "FAIL",
    pilotBlocked ? "试点期全站禁止抓取时不声明（SITE_INDEXABLE=true 后须 PASS）" : "",
  );
  add("Search Console", "所有权验证・sitemap 提交", "TODO", "需人工在 Search Console 确认（§14.1.4）");

  const pad = (s: string, n: number) => s + " ".repeat(Math.max(0, n - [...s].length));
  for (const f of findings) console.log(`${pad(f.level, 5)} ${pad(f.check, 26)} ${f.page}  ${f.detail}`);
  const count = (l: Level) => findings.filter((f) => f.level === l).length;
  console.log(`\nPASS ${count("PASS")} / WARN ${count("WARN")} / FAIL ${count("FAIL")} / TODO ${count("TODO")}`);
  if (jsonOut) {
    const { writeFileSync } = await import("node:fs");
    writeFileSync(jsonOut, JSON.stringify({ base, at: new Date().toISOString(), findings }, null, 2));
  }
  if (strict && count("FAIL") > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
