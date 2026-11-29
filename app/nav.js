// ============================================
// app/nav.js — 会員アプリの下のタブを、早見表などほかのページにも出す
// <script src="../app/nav.js" data-tab="search"></script> のように、いまのタブを渡す。
// 未読の数はアプリが保存したもの(5分以内)を使い、古ければ1回だけ取りに行く。
// ============================================
(function () {
  "use strict";
  // 文字を大きく(会員アプリのマイページで切り替え)
  try { if (localStorage.getItem("btex5-big-text") === "1") document.documentElement.classList.add("big-text"); } catch { /* noop */ }
  const script = document.currentScript;
  const currentTab = (script && script.dataset.tab) || "";
  const base = new URL("../app/", script ? script.src : location.href);
  const TABS = [
    { id: "search", label: "早見表", href: new URL("../referral/", base).pathname, icon: "M10.5 4a6.5 6.5 0 1 0 4.03 11.6l4.43 4.43 1.41-1.41-4.43-4.43A6.5 6.5 0 0 0 10.5 4Zm0 2a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9Z" },
    { id: "log", label: "記録", href: `${base.pathname}#log`, icon: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm1 4v4h4v2h-4v4h-2v-4H7v-2h4V7z" },
    { id: "events", label: "予定", href: `${base.pathname}#events`, icon: "M7 2v2H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2V2h-2v2H9V2zm-2 8h14v9H5z" },
    { id: "present", label: "プレゼン", href: `${base.pathname}#present`, icon: "M3 3h18v2h-1v10a1 1 0 0 1-1 1h-6v2.3l3.6 2.4-1.1 1.6L12 20.1l-3.5 2.2-1.1-1.6L11 18.3V16H5a1 1 0 0 1-1-1V5H3zm3 2v9h12V5zm2 6h3v2H8zm0-3h8v2H8z" },
    // 資料(ポスターづくりなど。全員が使える)
    { id: "materials", label: "資料", href: `${base.pathname}#materials`, icon: "M6 2h8l6 6v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm7 1.5V9h5.5ZM8 12v2h8v-2Zm0 4v2h5v-2Z" },
    { id: "board", label: "掲示板", href: `${base.pathname}#board`, icon: "M4 3h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H8l-4 4V4a1 1 0 0 1 1-1Zm3 4v2h10V7Zm0 4v2h7v-2Z" },
    { id: "ops", label: "運営", href: `${base.pathname}#ops`, icon: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM1 20c0-3.3 3.6-6 8-6s8 2.7 8 6v1H1zm16.5-5.9c2.9.4 5.5 2.4 5.5 4.9v1h-4.2c0-2.3-.5-4.3-1.3-5.9Z" },
  ];
  const NS = "http://www.w3.org/2000/svg";
  // 地球の絵(公開ページへのリンク)
  const SITE_ICON = "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm6.93 6h-2.95a15.6 15.6 0 0 0-1.38-3.56A8.03 8.03 0 0 1 18.93 8ZM12 4.04c.83 1.2 1.48 2.53 1.91 3.96h-3.82c.43-1.43 1.08-2.76 1.91-3.96ZM4.26 14a8.2 8.2 0 0 1 0-4h3.38a16.5 16.5 0 0 0 0 4Zm.82 2h2.95c.32 1.25.78 2.45 1.38 3.56A7.99 7.99 0 0 1 5.08 16Zm2.95-8H5.08a7.99 7.99 0 0 1 4.33-3.56A15.6 15.6 0 0 0 8.03 8ZM12 19.96A14.1 14.1 0 0 1 10.09 16h3.82A14.1 14.1 0 0 1 12 19.96ZM14.34 14H9.66a14.7 14.7 0 0 1 0-4h4.68a14.7 14.7 0 0 1 0 4Zm.25 5.56c.6-1.11 1.06-2.31 1.38-3.56h2.95a8.03 8.03 0 0 1-4.33 3.56ZM16.36 14a16.5 16.5 0 0 0 0-4h3.38a8.2 8.2 0 0 1 0 4Z";
  const TAB_GLYPH = { search: "search", log: "log", events: "calendar", present: "present", materials: "doc", board: "board", news: "news", ops: "one" };
  // 線のアイコン(assets/icons.js)があれば、ヘッダーの検索・ベルもそれにする
  const lineIcon = (name) => (typeof BtexIcons !== "undefined" && BtexIcons.has(name) ? BtexIcons.svg(name) : null);

  function render(badges) {
    let nav = document.getElementById("appTabs");
    if (!nav) {
      nav = document.createElement("nav");
      nav.id = "appTabs";
      nav.className = "app-tabs";
      nav.setAttribute("aria-label", "メインメニュー");
      document.body.append(nav);
      document.body.classList.add("has-app-tabs");
    }
    // プレゼンのタブは、アプリで使える人だと分かっているときだけ出す
    let presentOk = false;
    // タブの控えがない(早見表などをすぐ開いた)ときは、この端末に覚えたものを使う
    try { presentOk = (sessionStorage.getItem("btex5-present") || localStorage.getItem("btex5-present")) === "1"; } catch { /* noop */ }
    const tabs = TABS.filter((t) => (t.id !== "present" && t.id !== "ops") || presentOk);
    nav.style.setProperty("--tab-n", String(tabs.length));
    // 記録は、使える人だけ(ほかの方は黒くなって押せない)。分からないときも押せない側にする
    // 予定も同じ
    const flag = (k) => { try { return (sessionStorage.getItem(k) || localStorage.getItem(k)) === "1"; } catch { return false; } };
    const lockedTab = (id) => (id === "log" && !flag("btex5-log")) || (id === "events" && !flag("btex5-events")) || (id === "materials" && !flag("btex5-materials"));
    nav.replaceChildren(...tabs.map((t) => {
      const a = document.createElement("a");
      if (lockedTab(t.id)) {
        a.className = "app-tab is-locked"; a.setAttribute("aria-disabled", "true"); a.tabIndex = -1; a.title = `${t.label}は準備中です`;
        a.addEventListener("click", (e) => e.preventDefault());
      }
      a.className = `app-tab${t.id === currentTab ? " is-on" : ""}${a.getAttribute("aria-disabled") ? " is-locked" : ""}`;
      a.draggable = false;
      if (!a.classList.contains("is-locked")) a.href = t.href;
      if (t.id === currentTab) a.setAttribute("aria-current", "page");
      let svg;
      if (typeof BtexIcons !== "undefined" && BtexIcons.has(TAB_GLYPH[t.id])) svg = BtexIcons.svg(TAB_GLYPH[t.id]);
      else {
        svg = document.createElementNS(NS, "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("aria-hidden", "true");
        const p = document.createElementNS(NS, "path");
        p.setAttribute("d", t.icon);
        svg.append(p);
      }
      // 絵は丸い下地(選んでいるタブ)の中に
      const ind = document.createElement("span");
      ind.className = "app-tab-ind";
      ind.append(svg);
      const label = document.createElement("span");
      label.textContent = t.label;
      a.append(ind, label);
      const n = t.id === "news" ? badges.announcements || 0 : t.id === "board" ? badges.board || 0
        : t.id === "log" ? badges.inbox || 0 : t.id === "events" ? badges.rsvp || 0 : 0;
      if (n && !a.classList.contains("is-locked")) {
        const b = document.createElement("span");
        b.className = "app-badge";
        b.textContent = n > 99 ? "99+" : String(n);
        b.setAttribute("aria-label", `${n}件`);
        a.append(b);
      }
      return a;
    }));
    if (typeof TabDock !== "undefined") TabDock.attach(nav);
  }

  // 早見表・プロフィールなどの上の帯にも、アプリと同じ「お知らせ(ベル)」と「マイページ(名前の丸)」を出す。
  // ロゴはどのページでもアプリのホームへ
  function header(badges, name) {
    const nav = document.querySelector(".ref-header .ref-header-nav");
    if (!nav) return;
    const logo = document.querySelector(".ref-header .ref-logo");
    // ムービーのボタンの絵も、ほかと同じ線のアイコンに
    const mv = document.querySelector(".ref-header .op-movie-btn svg");
    if (mv && lineIcon("play")) mv.replaceWith(lineIcon("play"));
    let evOk = false;
    try { evOk = (sessionStorage.getItem("btex5-events") || localStorage.getItem("btex5-events")) === "1"; } catch { /* noop */ }
    if (logo) { logo.href = `${base.pathname}#${evOk ? "events" : "board"}`; logo.setAttribute("aria-label", evOk ? "予定" : "掲示板"); }
    // アプリと同じ「検索」(押すとアプリの検索を開く)。ムービーの左に置く
    if (!nav.querySelector(".nav-search")) {
      const sr = document.createElement("a");
      sr.className = "nav-search";
      sr.href = `${base.pathname}#events?search=1`;
      sr.setAttribute("aria-label", "アプリ内を検索");
      sr.title = "アプリ内を検索";
      const ss = document.createElementNS(NS, "svg");
      ss.setAttribute("viewBox", "0 0 24 24");
      ss.setAttribute("aria-hidden", "true");
      const sp = document.createElementNS(NS, "path");
      sp.setAttribute("d", "M10.5 4a6.5 6.5 0 1 0 4.03 11.6l4.43 4.43 1.41-1.41-4.43-4.43A6.5 6.5 0 0 0 10.5 4Zm0 2a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9Z");
      ss.append(sp);
      sr.append(lineIcon("search") || ss);
      nav.insertBefore(sr, nav.firstChild);
    }
    // 公開ページ(ログイン前に見られる BT-EX5 のご紹介)へ。ムービーの左に置く
    if (!nav.querySelector(".hd-site-btn")) {
      const site = document.createElement("a");
      site.className = "hd-site-btn";
      site.href = new URL("../about/", base).pathname;
      site.setAttribute("aria-label", "公開ページ(ログイン前に見られる BT-EX5 のご紹介)を見る");
      site.title = "公開ページ(ログイン前に見られる BT-EX5 のご紹介)";
      const gs = document.createElementNS(NS, "svg");
      gs.setAttribute("viewBox", "0 0 24 24");
      gs.setAttribute("aria-hidden", "true");
      const gp = document.createElementNS(NS, "path");
      gp.setAttribute("d", SITE_ICON);
      gs.append(gp);
      const gl = document.createElement("span");
      gl.textContent = "公開ページ";
      site.append(gs, gl);
      const movie = nav.querySelector(".op-movie-btn");
      nav.insertBefore(site, movie || nav.querySelector(".nav-search + *") || null);
    }
    let bell = nav.querySelector(".nav-bell");
    if (!bell) {
      bell = document.createElement("a");
      bell.className = "nav-bell";
      bell.href = `${base.pathname}#feed`;
      bell.setAttribute("aria-label", "お知らせ");
      const svg = document.createElementNS(NS, "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("aria-hidden", "true");
      const p = document.createElementNS(NS, "path");
      p.setAttribute("d", "M12 22a2.5 2.5 0 0 0 2.45-2h-4.9A2.5 2.5 0 0 0 12 22Zm7-6V11a7 7 0 0 0-5.5-6.84V3.5a1.5 1.5 0 0 0-3 0v.66A7 7 0 0 0 5 11v5l-2 2v1h18v-1z");
      svg.append(p);
      bell.append(lineIcon("bell") || svg);
      nav.append(bell);
    }
    let count = bell.querySelector(".app-badge");
    const n = badges.feed || 0;
    if (n && !count) { count = document.createElement("span"); count.className = "app-badge"; bell.append(count); }
    if (count) { count.hidden = !n; count.textContent = n > 99 ? "99+" : String(n); }
    if (!name) return;
    let me = nav.querySelector(".nav-me");
    if (!me) {
      me = document.createElement("a");
      me.className = "nav-me";
      me.href = `${base.pathname}#me`;
      nav.append(me);
    }
    me.setAttribute("aria-label", `${name}さんのマイページ`);
    me.textContent = String(name).replace(/\s/g, "").slice(0, 1);
    // 顔写真があれば丸く出す(本人が入れた写真 → 運営が用意した写真)。読み込めなければ頭文字のまま
    const ph = myPhoto();
    if (ph) {
      const img = document.createElement("img");
      img.alt = ""; img.decoding = "async"; img.src = ph.src;
      img.onerror = () => { if (img.getAttribute("src") !== ph.full) img.src = ph.full; else { img.remove(); me.classList.remove("has-photo"); } };
      me.classList.add("has-photo");
      me.append(img);
    }
  }

  function cached() {
    try {
      const c = JSON.parse(sessionStorage.getItem("btex5-badges") || "null");
      return c && Date.now() - c.at < 5 * 60 * 1000 ? c.badges : null;
    } catch { return null; }
  }

  function myPhoto() {
    let id = "";
    try { id = sessionStorage.getItem("btex5-my-id") || ""; } catch { return null; }
    if (!id) return null;
    try { const c = JSON.parse(localStorage.getItem(`btex5-photo-${id}`) || "null"); if (c && c.data) return { src: c.data, full: c.data }; } catch { /* noop */ }
    const file = typeof REF_MEMBER_PHOTOS !== "undefined" ? REF_MEMBER_PHOTOS[id] : "";
    if (!file) return null;
    return { src: `../${String(file).replace(/assets\/members\/([^/?#]+\.jpg)/, "assets/members/thumbs/$1")}`, full: `../${file}` };
  }
  function myName() { try { return sessionStorage.getItem("btex5-my-name") || ""; } catch { return ""; } }
  function start() {
    const c = cached();
    render(c || {});
    header(c || {}, myName());
    if ((c && myName()) || typeof AuthApi === "undefined" || typeof AuthSession === "undefined" || !AuthSession.getToken()) return;
    AuthApi.call("getHome", {}).then((res) => {
      if (!res.success) return;
      try {
        sessionStorage.setItem("btex5-badges", JSON.stringify({ at: Date.now(), badges: res.data.badges }));
        if (res.data.me && res.data.me.name) sessionStorage.setItem("btex5-my-name", res.data.me.name);
      } catch { /* noop */ }
      render(res.data.badges);
      header(res.data.badges, res.data.me && res.data.me.name);
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
