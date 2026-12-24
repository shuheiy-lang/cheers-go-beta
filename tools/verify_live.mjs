// 本番の動作確認（読むだけ・鍵なし）。公開中の Cheers GO! を Chrome で開いて、受講生と同じように触って確かめる。
// 手順書は .claude/skills/verify/SKILL.md。beta の ops 枝の tools/ に写しがあり、公開のたびに自動で流れる（deploy/beta/README.md）。
//
//   node tools/verify_live.mjs                               本番をひととおり（版・画面・中継）
//   node tools/verify_live.mjs --only relay                  中継だけ（Chrome を使わない）
//   node tools/verify_live.mjs --only site --look "us:名鑑"  変えた画面も開く（タブ:押すボタンの文字>その次に押す文字。カンマで何か所でも）
//   node tools/verify_live.mjs --only site --base http://localhost:8765/   手元で作った物を同じ目で見る（版は見ない）
//   --sha <cheers-go のコミット>  その直しが本番に出ているかも見る　--app・--data <beta の app 枝・data 枝のコミット>／--wait <分>  出るまで待つ
//   --out <置き場>  画面写真（既定 _out/verify）
//
// 開くのは見本（/try/・人も記録も架空）と、鍵なしの入口だけ。中継へは鍵なしの GET だけで、書き込み・送信・AI の利用はしない。
// 受講生本人の画面（ログインのあと）は見ていない。だめな所が1つでもあれば終了コード 1。
import { mkdirSync, appendFileSync, existsSync } from "node:fs"; import { join } from "node:path"; import { createRequire } from "node:module"; import { parseArgs } from "node:util";
const SITE = "https://shuheiy-lang.github.io/cheers-go-beta/", RELAY = "https://cheers-go-relay.cheersgo-b32ae6.workers.dev";
const APP_SOURCE = "https://raw.githubusercontent.com/shuheiy-lang/cheers-go-beta/";
const { values: o } = parseArgs({ options: { only: { type: "string", default: "site,relay" }, base: { type: "string", default: SITE }, relay: { type: "string", default: RELAY },
  look: { type: "string", default: "" }, sha: { type: "string", default: "" }, app: { type: "string", default: "" }, data: { type: "string", default: "" }, wait: { type: "string", default: "0" }, out: { type: "string", default: "_out/verify" } } });
const only = o.only.split(",").map(s => s.trim()), bad = only.filter(s => !["site", "relay"].includes(s));
if (bad.length || !(+o.wait >= 0)){ console.error("使い方がちがいます：--only は site・relay、--wait は分の数字"); process.exit(2); }
const looks = o.look.split(",").map(s => s.trim()).filter(Boolean).map(s => { const m = s.match(/^([a-z]{2}):(.*)$/s); if (!m){ console.error(`--look の形がちがいます：「${s}」（例 us:名鑑）`); process.exit(2); } return { tab: m[1], steps: m[2].split(">").map(x => x.trim()).filter(Boolean) }; });
const base = new URL(o.base.endsWith("/") ? o.base : o.base + "/"), root = base.href, live = root === SITE;
const sleep = ms => new Promise(r => setTimeout(r, ms)), lines = [];
let ok = 0, ng = 0;
const say = s => { console.log(s); lines.push(s); };
const check = (name, pass, info) => { pass ? ok++ : ng++; say(`${pass ? "✓" : "✗"} ${name}${pass || info === undefined ? "" : "：" + (typeof info === "string" ? info : JSON.stringify(info)).slice(0, 400)}`); return pass; };
const get = async (url, headers) => { try { const r = await fetch(url, { headers: { "cache-control": "no-cache", ...headers }, redirect: "manual", signal: AbortSignal.timeout(20000) }); return { s: r.status, h: r.headers, t: await r.text() }; } catch (e) { return { s: 0, h: new Headers(), t: String((e.cause && (e.cause.code || e.cause.message)) || e.message) }; } };
const json = t => { try { return JSON.parse(t); } catch (e) { return {}; } };

/* ---------- 版：出したつもりの直しが、本当に出ているか ---------- */
async function version(){
  say("■ 版");
  const until = Date.now() + +o.wait * 60e3; let src, page, sw, stamp, code, why;
  for (;;){
    const t = "?t=" + Date.now();
    [src, page, sw] = await Promise.all(["_src.json", "", "sw.js"].map(p => get(root + p + t)));
    const j = json(src.t); stamp = String(j.stamp || ""); why = "";
    if (src.s !== 200 || page.s !== 200 || sw.s !== 200) why = `開けない（_src.json ${src.s}・ページ ${page.s}・sw.js ${sw.s}）${src.s ? "" : " " + src.t}`;
    else if (!/^\d{12}$/.test(stamp) || !page.t.includes("?v=" + stamp) || !sw.t.includes("cheers-go-" + stamp)) why = `ページ・sw.js・_src.json の版がそろっていない（_src.json は ${stamp || "なし"}）`;
    else if (o.app && j.app !== o.app) why = `app 枝の ${String(j.app).slice(0, 7)} が出ている（待っているのは ${o.app.slice(0, 7)}）`;
    else if (o.data && j.data !== o.data) why = `data 枝の ${String(j.data).slice(0, 7)} が出ている（待っているのは ${o.data.slice(0, 7)}）`;
    else if (o.sha){
      const r = await get(APP_SOURCE + j.app + "/_ci/source.json"); code = String(json(r.t).source || "");
      if (!code) why = `どの直しから作ったか読めない（HTTP ${r.s}）`;
      else if (!code.startsWith(o.sha)) why = `いま出ているのは ${code.slice(0, 7)}（待っているのは ${o.sha.slice(0, 7)}）。あとの直しが出ているなら、そのコミットで見直す`;
    }
    if (!why || Date.now() >= until) break;
    await sleep(15000);
  }
  check(`出ている版 cheers-go-${stamp || "?"}${code ? "（" + code.slice(0, 7) + "）" : ""}`, !why, why);
}

/* ---------- 画面 ---------- */
const PHONE = { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, PC = { width: 1280, height: 850, deviceScaleFactor: 1 };
async function site(){
  mkdirSync(o.out, { recursive: true });
  const require = createRequire(import.meta.url), puppeteer = require("puppeteer-core");
  const chrome = process.env.CHROME || ["/opt/pw-browsers/chromium", "/usr/bin/google-chrome"].find(existsSync) || require("./chrome_bin.cjs").CHROME_BIN;   // クラウドのスレッド・GitHub・Mac の順
  const proxy = live && process.env.HTTPS_PROXY ? ["--proxy-server=" + process.env.HTTPS_PROXY] : [];
  const b = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox", "--mute-audio", ...proxy] });
  try {
    await Promise.all([["スマホ・明るい", PHONE, "light"], ["スマホ・暗い", PHONE, "dark"], ["PC・明るい", PC, "light"], ["PC・暗い", PC, "dark"]].map(([n, v, th]) => tour(b, n, v, th)));
    await entrance(b);
  } finally { await b.close(); }
}
async function open(b, view, path, theme){
  const c = await b.createBrowserContext(), p = await c.newPage(); p.errs = []; p.miss = []; p.sent = []; p.ext = [];
  await p.setViewport(view);
  if (theme) await p.evaluateOnNewDocument(t => { try { localStorage.setItem("try:cg-theme", t); } catch (e) {} }, theme);
  p.on("pageerror", e => p.errs.push(e.message)); p.on("dialog", d => { p.errs.push("ダイアログ " + d.message()); d.dismiss().catch(() => {}); });
  await p.setRequestInterception(true);                                         // 中継への通信と、GET 以外（書き込み・送信）は、出る前に止めて ✗ にする
  p.on("request", r => { const u = r.url(); if (/^https?:/.test(u) && (u.startsWith(o.relay) || !/^(GET|HEAD|OPTIONS)$/.test(r.method()))){ p.sent.push(r.method() + " " + new URL(u).host + new URL(u).pathname); return r.abort("blockedbyclient"); } r.continue(); });
  p.on("response", r => { if (r.url().startsWith(root) && r.status() >= 400) p.miss.push(r.status() + " " + r.url().slice(root.length)); });
  p.on("requestfailed", r => { const f = (r.failure() || {}).errorText; if (r.url().startsWith(root) && f !== "net::ERR_ABORTED") p.miss.push(f + " " + r.url().slice(root.length)); });
  p.on("requestfailed", r => { const u = new URL(r.url()); if (/cdnjs|jsdelivr/.test(u.host)) p.ext.push(u.host); });
  await p.goto(root + path, { waitUntil: "load", timeout: 45000 }); return p;
}
const closeAll = p => p.evaluate(() => { document.querySelectorAll("dialog[open]").forEach(d => d.close()); document.querySelectorAll(".ct-x").forEach(x => x.click()); });
// 横にはみ出した幅。ページは overflow-x を切っていて scrollWidth に出ないので、画面の右へ出た部品を測る（横にすべらせる列と、わざと切っている飾りは数えない）
const wide = p => p.evaluate(() => {
  let max = document.documentElement.scrollWidth - innerWidth;
  const top = document.querySelector(".pane:not([hidden])"); if (!top) return 0;
  for (const e of [top, ...top.querySelectorAll("*")]){
    if (!e.offsetParent || !e.innerText || !e.innerText.trim()) continue; const over = e.getBoundingClientRect().right - innerWidth; if (over <= max) continue;
    let cut = false; for (let a = e; a !== top && (a = a.parentElement) && a !== top;) if (/auto|scroll|hidden|clip/.test(getComputedStyle(a).overflowX)){ cut = a.getBoundingClientRect().right <= innerWidth + 1; if (cut) break; }
    if (!cut) max = over;
  }
  return Math.round(max);
});
async function press(p, tab){                                                  // タブを押して、中身が出るまで待つ
  await closeAll(p); await p.evaluate(t => document.getElementById("tab-" + t).click(), tab);
  const shown = await p.waitForFunction(t => { const e = document.getElementById("pane-" + t); return e && !e.hidden && e.innerText.trim().length > 30 && ![...e.querySelectorAll(".loading")].some(x => x.offsetParent); }, { timeout: 15000 }, tab).then(() => true, () => false);
  await sleep(700); await closeAll(p); return shown;
}
async function tour(b, name, view, theme){
  const res = [], rec = (...a) => res.push(a), file = s => join(o.out, `${view === PC ? "pc" : "phone"}_${theme}_${s}.png`);
  try {
    const p = await open(b, view, "try/", theme);
    const up = await p.waitForFunction(() => location.hash === "#demo" && document.querySelector("#me section, #me .ds-card, #me .hi"), { timeout: 30000 }).then(() => true, () => false);
    rec("見本（/try/）が開く", up, p.url());
    if (up){
      rec(`${theme === "dark" ? "暗い" : "明るい"}表示になる`, await p.evaluate(() => document.documentElement.dataset.theme) === theme);
      const tabs = await p.evaluate(() => [...document.querySelectorAll("#tabs [role=tab]")].filter(x => !x.hidden).map(x => [x.id.slice(4), (x.querySelector("span") || x).textContent.trim()]));
      rec("下のタブが5つ以上ある", tabs.length >= 5, tabs.map(t => t[1]).join("・"));
      const ng = [];
      for (const [t, label] of tabs){
        if (!await press(p, t)) ng.push(label + "：中身が出ない"); const w = await wide(p); if (w > 1) ng.push(`${label}：横に${w}pxはみ出す`);
        await p.evaluate(() => scrollTo(0, 0)); await p.screenshot({ path: file(t) });
      }
      rec(`タブ${tabs.length}つ（${tabs.map(t => t[1]).join("・")}）を押すと中身が出る・横にはみ出さない`, tabs.length && !ng.length, ng.join("／"));
      for (const [i, l] of looks.entries()){
        const at = [l.tab, ...l.steps].join(" > "); let stop = tabs.some(t => t[0] === l.tab) && await press(p, l.tab) ? "" : "タブが開かない";
        for (const s of l.steps){ if (stop) break; const t = await tap(p, s); if (t !== true) stop = `「${s}」という見えるボタンがない。あるのは：${t}`; await sleep(1200); }
        const w = await wide(p); rec(`変えた画面 ${at}`, !stop && w <= 1, stop || `横に${w}pxはみ出す`); await p.screenshot({ path: file("look" + (i + 1)) });
      }
    }
    rec("画面のエラーがない", !p.errs.length, p.errs); rec("読めないファイルがない", !p.miss.length, [...new Set(p.miss)]);
    if (p.ext.length) res.push(null, `地図の部品（${[...new Set(p.ext)].join("・")}）を読めなかったので、地図は見ていない`);
    rec("見本から中継へ送らない・外へ書き込まない（出る前に止めている）", !p.sent.length, [...new Set(p.sent)]);
  } catch (e) { rec("最後まで動く", false, e.message); }
  say("■ " + name); res.forEach(a => Array.isArray(a) ? check(...a) : a && say("－ " + a));
}
// 見えているボタン・リンクのうち、文字がぴったりの物、なければその文字を含むいちばん短い物を押す
const tap = (p, text) => p.evaluate(text => {
  const top = [...document.querySelectorAll("dialog[open]")].pop() || document;
  const all = [...top.querySelectorAll("button, a[href], [role=button], [role=tab], summary, label")].filter(e => e.offsetParent && !e.disabled).map(e => [e, (e.innerText || e.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim()]), c = all.filter(x => x[1].includes(text));
  c.sort((a, b) => a[1].length - b[1].length); if (!c.length) return [...new Set(all.map(x => x[1].slice(0, 16)).filter(Boolean))].slice(0, 25).join("・"); c[0][0].scrollIntoView({ block: "center" }); c[0][0].click(); return true;
}, text);
async function entrance(b){                                                    // 鍵なしで開いた人（リンクを開きそこねた受講生もここに来る）
  say("■ 鍵なしの入口（スマホ）");
  try {
    const p = await open(b, PHONE, ""); const shown = await p.waitForFunction(() => { const e = document.getElementById("pane-us"); return e && !e.hidden && e.innerText.trim().length > 30; }, { timeout: 20000 }).then(() => true, () => false);
    await sleep(1000); check("「みんな」が出る", shown); await p.screenshot({ path: join(o.out, "phone_entrance.png") });
    check("画面のエラーがない", !p.errs.length, p.errs); check("読めないファイルがない", !p.miss.length, [...new Set(p.miss)]);
  } catch (e) { check("最後まで動く", false, e.message); }
}

/* ---------- 中継（鍵なしの GET だけ） ---------- */
async function relay(){
  say("■ 中継");
  const origin = new URL(SITE).origin, [ping, dir, admin] = await Promise.all(["/api/ping", "/api/dir", "/api/admin/summary"].map(p => get(o.relay.replace(/\/$/, "") + p, { origin })));
  check("動いている・鍵のない人は断る（/api/ping が 401）", ping.s === 401, `HTTP ${ping.s} ${ping.s ? "" : ping.t}`);
  check("アプリのページから呼べる（CORS）", ping.h.get("access-control-allow-origin") === origin, ping.h.get("access-control-allow-origin") || "なし");
  check("名鑑も、鍵のない人は断る（/api/dir が 401）", dir.s === 401, `HTTP ${dir.s}`);
  // 401 は、運営の口を外す前（Cheers GO!-025 段3 より前）の中継が動いている印。鍵のない人は断れているので、中継を出した直後（--only relay）だけ ✗ にする
  if (admin.s === 401 && only.includes("site")) say("－ 中継はまだ前の版（/api/admin/summary が 401）。新しい中継の要る機能は、まだ本番で動かない");
  else check("運営の口は中継に無い（/api/admin/summary が 404）", admin.s === 404, `HTTP ${admin.s}`);
}

say(`Cheers GO! の動作確認：${only.includes("site") ? root : o.relay}`);
if (only.includes("site")){ if (live) await version(); else if (o.sha || o.app || o.data) check("版（--sha・--app・--data）は本番だけで見られる", false); await site(); }
if (only.includes("relay")) await relay();
say(`\n${ng ? "✗ だめな所あり" : "✓ 全部OK"}：${ok} OK / ${ng} NG${only.includes("site") ? "（画面写真 " + o.out + "）" : ""}\n見ていない所：受講生本人の画面（ログインのあと）・鍵の要る中継の機能・声とマイク・AIの返事・iPhone の Safari だけの動き`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, "```\n" + lines.join("\n") + "\n```\n");
process.exit(ng ? 1 : 0);
