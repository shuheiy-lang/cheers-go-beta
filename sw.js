/* チアーズGO! のオフライン用（ホーム画面から開いたとき、電波が弱くても前回の画面が出るように） */
const V = "cheers-go-202612261311";
const SHELL = ["./", "index.html", "base.css?v=202612261311", "go.css?v=202612261311", "ds.css?v=202612261311", "app.js?v=202612261311", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png", "icons/logo-c.png", "icons/logo-w.png"];
SHELL.push("icons/logo-go-c.webp", "icons/logo-go-w.webp");      // アプリのロゴ（Cheers GO !・2026-11-26。logo-c/w は会社 Cheers mate のロゴで、設定・みんな・共有画像に残す）
SHELL.push("nav.css?v=202612261311");                                     // 共通の戻る帯・貿易のトップ（docs/back-nav.md）
SHELL.push("english.css?v=202612261311");
SHELL.push("settings.css?v=202612261311");                                // 設定の全画面（docs/settings-1106.md）                                 // 英語タブのトップ（docs/english-1106.md）
SHELL.push("go-motion.js?v=202612261311");                                // GO!シリーズ共通の小さな動き（docs/go-motion-1202.md）
SHELL.push("desk.css?v=202612261311");                                    // PC・タブレット横の画面（docs/pc-layout-1108.md）
SHELL.push("vendor/cormorant-garamond-latin.woff2", "vendor/inter-latin.woff2");   // 価格表メーカーの画像の書体（電波がなくても同じ形で描く・docs/price-sheet.md）
self.addEventListener("install", e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("cheers-go-") && k !== V && k !== "cheers-go-tiles").map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (u.pathname.includes("/teacher_voice/")) return;                  // 先生の声（m4a）は <audio> が範囲指定で読むので、ここを通さない（ブラウザのキャッシュは効く・docs/praise-voice-1125.md）
  if (u.pathname.includes("/api/")) return;                            // 中継の API（タイムライン・記録・同期など）は端末に残さない（前は試作サーバーで同じ場所の GET が古いまま返っていた）
  if (u.pathname.includes("/guide/")) return;                          // 機能ガイド（iframe の guide/）は端末に残さない。iframe の読み込みも navigate なので、下の「ページそのもの」に入るとアプリ本体（./）の控えがガイドで上書きされる（docs/guide-inapp-1127.md）
  if (/\/try\/(index\.html)?$/.test(u.pathname)) return;                // だれでも触れる見本の入口（すぐ ../?try=1#demo へ移るページ）。下の「ページそのもの」に入ると、アプリ本体（./）の控えがこのページに置きかわる
  // 地図のタイル：一度見たところは端末に残す
  if (/(^|\.)tile\.openstreetmap\.org$/.test(u.hostname)){
    e.respondWith(caches.open("cheers-go-tiles").then(async c => (await c.match(e.request)) || fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; })));
    return;
  }
  // データ（public.json・暗号化された本人のファイル）：まず通信、だめなら前回の分
  if (u.origin === location.origin && (u.pathname.includes("/data/") || u.pathname.includes("/u/") || u.pathname.includes("/demo/"))){
    e.respondWith(fetch(e.request).then(r => { const cp = r.clone(); caches.open(V).then(c => c.put(e.request, cp)); return r; }).catch(() => caches.match(e.request)));
    return;
  }
  // ページそのもの：まず通信して最新の版を取る（電波がないときだけ前回の分）
  if (e.request.mode === "navigate"){
    e.respondWith(fetch(e.request).then(r => { const cp = r.clone(); caches.open(V).then(c => c.put("./", cp)); return r; }).catch(() => caches.match("./").then(r => r || caches.match("index.html"))));
    return;
  }
  // 画面のもと・ライブラリ：端末にあればそれを使う
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(res => {
    if (res.ok && (u.origin === location.origin || /cdnjs|jsdelivr|fonts\.(googleapis|gstatic)/.test(u.hostname))){ const cp = res.clone(); caches.open(V).then(c => c.put(e.request, cp)); }
    return res;
  })));
});
// 通知（Web Push）。中継の雛形は本文なし（暗号化した本文を送らない）で届くので、文面はここで決める。本文つき（JSON）なら title/body/url/badge を使う
// iPhone/iPad は iOS 16.4+ の「ホーム画面に追加」したアプリだけ届く。届いたら必ず通知を出す（userVisibleOnly。出さないと端末に止められる）
self.addEventListener("push", e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = {body: e.data ? e.data.text() : ""}; }
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.title || "Cheers GO ! リマインド", {body: d.body || "今日の英語の練習がまだです。1回だけでも、連続記録をのばしましょう。",
      icon: "icons/icon-192.png", badge: "icons/icon-192.png", tag: "cg-remind", data: {url: d.url || "./?tab=me"}}),
    self.navigator && self.navigator.setAppBadge ? self.navigator.setAppBadge(d.badge || 1).catch(() => {}) : null
  ]));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = new URL((e.notification.data || {}).url || "./", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({type: "window", includeUncontrolled: true}).then(ws => {
    const w = ws.find(x => x.url.startsWith(self.registration.scope));
    if (w){ w.postMessage({type: "cg-open", url}); return w.focus(); }   // 開いていれば postMessage でそのチャンネル／スレッドへ
    return self.clients.openWindow(url);                               // 開いていなければ新しく（本人の鍵は端末に残っているので ./ で開ける）
  }));
});
