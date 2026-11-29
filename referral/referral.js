// ============================================
// 紹介先早見表 - ロジック
// ・業種/エリア/キーワードでの絞り込み
// ・紹介診断:困りごと → 方法 → 相手の種類(3つの質問)の回答からメンバーごとの一致度(0〜100%)を計算
// ・紹介文のコピー
// ============================================

(function () {
  "use strict";

  const $ = (sel) => document.querySelector(sel);

  function escapeHtml(s) {
    // 入っていない値(null など)は「null」と出さず空にする
    return String(s === undefined || s === null ? "" : s).replace(/(?:null|undefined){2,}/g, "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  const labelOf = (list, id) => (list.find((x) => x.id === id) || {}).label || "";
  // 長い文の「かざり」(《強調》・【見出し】)を目立たせる(referral/data.js の refRichHtml。無ければ文字のまま)
  const rich = (t) => (typeof refRichHtml === "function" ? refRichHtml(t) : escapeHtml(t));

  // ---------- 状態 ----------
  const filter = { category: "all", area: "all", search: "", topic: "all", offer: false, fav: false };
  // need: 困りごと(REF_NEEDS の id) / methods: 選んだ方法の番号 / anyTopic: 「まだ分からない」
  // topics・topicGroups は選んだ方法から作る(「その他」のときはジャンルを直接選ぶ)
  const answers = { need: null, methods: new Set(), anyTopic: false, topics: new Set(), topicGroups: [], keyword: "", who: null, industry: "unknown", area: "any", meeting: "any" };
  let step = 0;
  let scores = null;       // { [memberId]: { score, reasons, topicHits, keywordHits } }
  let sortByScore = false;
  let members = [];        // サーバーから取得した名簿
  let myMemberId = "";     // ログイン中の本人(名簿のID)


  const { keywordTokens, haystack, scoreMember } = RefScoring;

  function computeScores() {
    scores = {};
    members.forEach((m) => { scores[m.id] = scoreMember(m, answers); });
  }

  // ---------- 紹介文 ----------
  // 診断で選んだ困りごと・方法(紹介文・打診文に入れる)
  function diagContext() {
    if (scores && answers.consult) return { need: answers.consult.groups.map((g) => g.label).join("、"), methods: [] };
    const need = needOf();
    if (!scores || !need) return null;
    if (need.id === "say") return { need: need.label, methods: [] };
    const methods = need.methods
      ? (answers.anyTopic ? [] : [...answers.methods].sort((a, b) => a - b).map((i) => need.methods[i].label))
      : [...answers.topics].map((t) => labelOf(TOPICS, t));
    return { need: need.methods ? need.label : "", methods };
  }
  const shortText = (t, n) => (t.length > n ? t.slice(0, n) + "…" : t);
  // 会員アプリの「紹介を記録」へ。相談アシスタント・紹介診断の内容をメモに入れて渡す(入れ直さなくてよい)
  function recordHref(id) {
    const p = new URLSearchParams({ to: id });
    let memo = "";
    if (scores && answers.consult) memo = $("#csText").value.trim();
    else {
      const ctx = diagContext();
      if (ctx) memo = `${ctx.need || "相談"}${ctx.methods.length ? `(${ctx.methods.join("・")})` : ""}の相談`;
    }
    if (memo) p.set("memo", memo.slice(0, 300));
    return `../app/#log/ref?new&${p}`;
  }
  // できること(相談に合ったジャンルを先に)
  const mainTags = (m, n, hits) => [...new Set([...(hits || []).filter((t) => m.topics.includes(t)), ...m.topics])].slice(0, n).map(topicTag).filter(Boolean);

  function introText(m) {
    const sc = scores && scores[m.id];
    const lines = [`【ご紹介】${m.name}さん${m.company ? `(${m.company})` : ""}`];
    // 本人の自己紹介文があれば、それをそのまま入れる(事業内容などの自動の文は重なるので入れない)
    if (m.selfIntro) {
      if (sc && sc.topicHits.length) {
        lines.push(`「${sc.topicHits.map((t) => labelOf(TOPICS, t)).join("・")}」のお話をされていたので、ぴったりだと思いご紹介します。`);
      }
      if (m.offer) lines.push(`BT-EX5のメンバーからの紹介特典:${m.offer}`);
      lines.push("", "以下、ご本人の自己紹介です。", "", refPlain(m.selfIntro), "", "ぜひ一度お話ししてみてください。");
      return lines.join("\n");
    }
    if (m.business) lines.push(refPlain(m.business));
    lines.push("");
    if (sc && sc.topicHits.length) {
      const talk = sc.topicHits.map((t) => labelOf(TOPICS, t)).join("・");
      lines.push(`「${talk}」のお話をされていたので、ぴったりだと思いご紹介します。`);
    }
    if (m.wants) lines.push(`${m.name}さんは「${refPlain(m.wants)}」とのつながりを求めています。`);
    else if ((m.wantsRank || []).length) lines.push(`${m.name}さんは「${m.wantsRank[0]}」とのつながりを求めています。`);
    if (m.offer) lines.push(`BT-EX5のメンバーからの紹介特典:${m.offer}`);
    const range = [];
    if (m.face) range.push(`対面:${m.face}`);
    if (m.online !== "unknown") range.push(`オンライン:${ONLINE_LABELS[m.online]}`);
    if (range.length) lines.push(range.join("/"));
    lines.push("ぜひ一度お話ししてみてください。");
    return lines.join("\n");
  }

  // 診断の上位をまとめた紹介文(困っている相手に、候補を一度に送る)
  function topIntroText(list) {
    const ctx = diagContext();
    const head = ctx && ctx.need ? `「${ctx.need}」のご相談に合いそうな、BT-EX5のメンバーをご紹介します。` : "ご相談に合いそうな、BT-EX5のメンバーをご紹介します。";
    const lines = ["【ご紹介】", head];
    if (ctx && ctx.methods.length) lines.push(`(${ctx.methods.join("・")})`);
    list.forEach(({ m, sc }, i) => {
      lines.push("", `${i + 1}. ${m.name}さん${m.company ? `(${m.company})` : ""}`);
      const tags = mainTags(m, 4, sc && sc.topicHits);
      if (tags.length) lines.push(`   できること:${tags.join("・")}`);
      if (m.business) lines.push(`   ${shortText(refPlain(m.business), 70)}`);
      if (m.offer) lines.push(`   紹介特典:${m.offer}`);
    });
    lines.push("", "気になる方がいれば、おつなぎします。");
    return lines.join("\n");
  }

  // メンバーへの打診文(紹介してよいかを先に聞く)
  function askText(m) {
    const me = members.find((x) => x.id === myMemberId);
    const ctx = diagContext();
    const sc = scores && scores[m.id];
    const lines = [`${m.name}さん`, `BT-EX5の${me ? me.name : ""}です。`];
    if (ctx && (ctx.need || ctx.methods.length)) {
      const what = [ctx.need ? `「${ctx.need}」` : "", ctx.methods.length ? `(${ctx.methods.join("・")})` : ""].join("");
      lines.push(`${what}でお困りの方がいて、${m.name}さんをご紹介できそうです。`);
    } else {
      const tags = (sc && sc.topicHits.length ? sc.topicHits : m.topics.slice(0, 2)).map(topicTag).filter(Boolean);
      lines.push(`${tags.length ? `「${tags.join("・")}」のお仕事に` : ""}合いそうな方がいて、${m.name}さんをご紹介できそうです。`);
    }
    lines.push("ご紹介してもよろしいでしょうか?", "", "【相手の方について】", "・お名前/会社:", "・ご相談の内容:");
    return lines.join("\n");
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand("copy"); } catch { ok = false; }
      ta.remove();
      return ok;
    }
  }

  let toastTimer = null;
  function toast(msg) {
    const el = $("#refToast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2800);
  }

  // ---------- 一覧 ----------
  // キーワードに当たるジャンル(ジャンル名・タグ・言いかえ)。「人が辞める」→ 離職防止 など
  function genresForWord(word) {
    const w = String(word || "").trim().toLowerCase();
    if (w.length < 2) return [];
    return TOPICS.filter((t) =>
      `${t.label} ${t.tag || ""}`.toLowerCase().includes(w) ||
      (TOPIC_KEYWORDS[t.id] || []).some((k) => { const kk = k.toLowerCase(); return w.includes(kk) || kk.includes(w); })
    ).map((t) => t.id);
  }

  // ---------- お気に入り(この端末に保存。ログインした人ごと) ----------
  let favs = new Set();
  const favKey = () => `btex5-favorites-${myMemberId || "guest"}`;
  function loadFavs() {
    try { favs = new Set(JSON.parse(localStorage.getItem(favKey()) || "[]")); } catch { favs = new Set(); }
  }
  function saveFavs() {
    try { localStorage.setItem(favKey(), JSON.stringify([...favs])); } catch { /* 保存できなくても画面は動かす */ }
  }

  let memoTimer = null;
  // ---------- 自分だけのメモ(この端末に、ログインした人ごとに保存。本人や他の会員には見えない) ----------
  let memos = {};
  const memoKey = () => `btex5-memos-${myMemberId || "guest"}`;
  function loadMemos() {
    try { memos = JSON.parse(localStorage.getItem(memoKey()) || "{}") || {}; } catch { memos = {}; }
  }
  function saveMemo(id, text) {
    if (text.trim()) memos[id] = text; else delete memos[id];
    try { localStorage.setItem(memoKey(), JSON.stringify(memos)); } catch { /* 保存できなくても画面は動かす */ }
  }

  function matchesFilter(m) {
    if (filter.fav && !favs.has(m.id)) return false;
    if (filter.topic !== "all" && !m.topics.includes(filter.topic)) return false;
    if (filter.offer && !m.offer) return false;
    if (filter.category !== "all" && !refInCategory(m, filter.category)) return false;
    if (filter.area === "niigata" && !m.faceAreas.includes("niigata")) return false;
    if (filter.area === "tokyo" && !m.faceAreas.includes("tokyo")) return false;
    if (filter.area === "online" && m.online === "none") return false;
    if (filter.search) {
      const tokens = keywordTokens(filter.search).length ? keywordTokens(filter.search) : [filter.search.trim()];
      const hay = `${haystack(m)} ${memos[m.id] || ""}`.toLowerCase();
      // 本人の説明にその言葉があるか、その言葉に当たるジャンルを持っていれば一致
      if (!tokens.every((t) => hay.includes(t.toLowerCase()) || genresForWord(t).some((g) => m.topics.includes(g)))) return false;
    }
    return true;
  }

  // カードに出す一致度: 診断の一致度順のときは診断、ジャンルで探すときはそのジャンルの一致度。
  // 一致度は、その順に並んでいるときだけ出す(並び順と%が食い違って見えないように。
  // 代表・役職・役割の基礎ポイントは一致度の中に足してあり、別に上へ上げることはしない)
  let topicScores = null;
  let lastLoggedTopic = "";
  function shownScores() {
    if (sortByScore && scores) return scores;
    if (topicScores) return topicScores;
    return null;
  }

  function cardHtml(m) {
    const all = shownScores();
    const sc = all && all[m.id];
    const hitWords = [
      ...(sc ? sc.keywordHits : []),
      ...keywordTokens(filter.search),
    ];
    // 「こんな話が出たら」はカードでは4つまで(検索に当たった言葉を先に)。全部は詳細で見られる
    const TRIGGER_MAX = 4;
    const triggers = m.triggers
      .map((t) => ({ t, hit: hitWords.some((w) => t.includes(w)) }))
      .sort((a, b) => b.hit - a.hit);
    // スマホの一覧は短く(話題3つ・ジャンル4つまで。残りは詳細で)
    const narrow = window.matchMedia("(max-width: 700px)").matches;
    const tMax = narrow ? Math.min(3, TRIGGER_MAX) : TRIGGER_MAX;
    const triggerHtml = triggers
      .slice(0, tMax)
      .map(({ t, hit }) => `<span class="ref-trigger${hit ? " hit" : ""}">「${escapeHtml(t)}」</span>`)
      .join("") + (triggers.length > tMax
      ? `<button type="button" class="ref-trigger-more" data-detail="${m.id}">ほか${triggers.length - tMax}件</button>` : "");
    const onlineClass = m.online === "all" ? "online-all" : m.online === "none" || m.online === "unknown" ? "online-none" : "";
    // 長い説明は数行で切り、続きは詳細で読む(キーワード検索中は切らない)
    const clamp = filter.search ? "" : " is-clamped";

    return `
      <article class="ref-card${m.id === "yamamoto" ? " is-real" : ""}" id="member-${m.id}">
        <div class="ref-col ref-col-member">
          <div class="ref-card-head">
            ${faceHtml(m, "ref-face")}
            <div class="ref-card-who">
              <h3 class="ref-name"><button type="button" class="ref-name-btn" data-detail="${m.id}">${nameHtml(m.name)}</button></h3>${m.kana ? `<p class="ref-kana">${escapeHtml(m.kana)}</p>` : ""}
              ${roleMark(m.id)}
              <p class="ref-company">${escapeHtml(m.company)}</p>
            </div>
            <div class="ref-card-side">
              ${sc ? `<div class="ref-match" title="一致度 ${sc.score}%"><strong>${sc.score}%</strong><small>${bandOf(sc.score)}</small></div>` : ""}
              <button type="button" class="ref-fav" data-fav="${m.id}" aria-pressed="${favs.has(m.id)}" aria-label="${escapeHtml(m.name)}さんをお気に入りに${favs.has(m.id) ? "登録済み" : "追加"}" title="お気に入り">${favs.has(m.id) ? "★" : "☆"}</button>
            </div>
          </div>
          <div class="ref-tags">
            ${m.id === myMemberId ? '<span class="ref-tag me">あなた</span>' : ""}
            <span class="ref-tag">${escapeHtml(m.category)}</span>
            ${m.base && m.base !== "未設定" ? `<span class="ref-tag ${m.base === "新潟" ? "base-niigata" : "base-tokyo"}">${escapeHtml(m.base)}拠点</span>` : ""}
            ${m.team ? `<span class="ref-tag team" title="チーム">${/team|チーム/i.test(m.team) ? "" : "チーム "}${escapeHtml(m.team)}</span>` : ""}
            ${memos[m.id] ? `<button type="button" class="ref-tag memo" data-detail="${m.id}" title="${escapeHtml(memos[m.id])}">メモあり</button>` : ""}
          </div>
          ${genreTags(m, sc, narrow ? 4 : 8)}
          ${linkBadges(m)}
        </div>
        <div class="ref-col ref-col-business">
          <p class="ref-label">事業内容</p>
          <p class="ref-business${m.business ? clamp : " ref-muted"}">${m.business ? rich(m.business) : blank(m)}</p>
          ${m.customers ? `<p class="ref-customers${clamp}"><span>主なお客様</span>${rich(m.customers)}</p>` : ""}
          ${m.offer ? `<p class="ref-offer"><span>紹介特典</span>${escapeHtml(m.offer)}</p>` : ""}
          ${m.note ? `<p class="ref-note">${escapeHtml(m.note)}</p>` : ""}
        </div>
        <div class="ref-col ref-col-wants">
          <p class="ref-label">求める紹介</p>
          ${rankHtml(m)}
          ${m.wants || !(m.wantsRank || []).length ? `<p class="ref-wants${m.wants ? clamp : " ref-muted"}">${m.wants ? rich(m.wants) : blank(m)}</p>` : ""}
          <div class="ref-triggers">${triggerHtml}</div>
        </div>
        <div class="ref-col ref-col-range${!m.face && (!m.online || m.online === "unknown") && m.id !== myMemberId ? " is-empty" : ""}">
          <p class="ref-label">活動範囲</p>
          ${!m.face && (!m.online || m.online === "unknown")
            ? `<p class="ref-range-none ref-muted">${m.id === myMemberId ? "未入力" : "—"}</p>`
            : `<dl class="ref-range">
            <dt>対面</dt><dd class="${m.face ? "" : "ref-muted"}">${m.face ? escapeHtml(m.face) : m.id === myMemberId ? "未入力" : "—"}</dd>
            <dt>オンライン</dt><dd class="${onlineClass}">${escapeHtml(ONLINE_LABELS[m.online])}</dd>
          </dl>`}
          <div class="ref-actions">
            <button type="button" class="ref-btn" data-copy="${m.id}">紹介文をコピー</button>
            <button type="button" class="ref-btn ghost" data-detail="${m.id}">詳細・資料を見る</button>
          </div>
        </div>
      </article>`;
  }

  // ---------- 資料・リンク ----------
  const linkType = (id) => (typeof LINK_TYPES !== "undefined" && LINK_TYPES.find((t) => t.id === id)) || { label: "リンク", kind: "web" };
  // サイト内の資料(materials/…)はこのページから見た相対パスにする
  const linkHref = (url) => (/^https:\/\//i.test(url) ? url : "../" + url);

  function linkBadges(m) {
    const links = m.links || [];
    if (!links.length) return "";
    const kinds = [...new Set(links.map((l) => linkType(l.type).kind))];
    const names = { material: "資料あり", web: "HPあり", contact: "SNS・連絡先" };
    return `<button type="button" class="ref-link-badges" data-detail="${m.id}" aria-label="${escapeHtml(m.name)}さんの資料・リンクを見る">${kinds.map((k) => `<span class="ref-link-badge ${k}">${names[k]}</span>`).join("")}</button>`;
  }

  // ホームページ・SNS は、丸い絵と名前の札(押すとそのページが開く)
  const SNS_ICON = {
    website: ["#6b7280", '<circle cx="12" cy="12" r="8.2" fill="none" stroke="#fff" stroke-width="1.7"/><path d="M3.8 12h16.4M12 3.8c2.4 2.3 3.6 5 3.6 8.2s-1.2 5.9-3.6 8.2c-2.4-2.3-3.6-5-3.6-8.2s1.2-5.9 3.6-8.2Z" fill="none" stroke="#fff" stroke-width="1.5"/>'],
    instagram: ["#e1306c", '<rect x="5" y="5" width="14" height="14" rx="4.2" fill="none" stroke="#fff" stroke-width="1.8"/><circle cx="12" cy="12" r="3.3" fill="none" stroke="#fff" stroke-width="1.8"/><circle cx="16.2" cy="7.9" r="1.1" fill="#fff"/>'],
    facebook: ["#1877f2", '<path d="M13.3 20v-6.6h2.2l.4-2.6h-2.6V9.2c0-.8.3-1.3 1.4-1.3h1.3V5.6a17 17 0 0 0-2-.1c-2 0-3.3 1.2-3.3 3.4v1.9H8.5v2.6h2.2V20Z" fill="#fff"/>'],
    line: ["#06c755", '<path d="M12 5.2c-4.4 0-7.9 2.8-7.9 6.3 0 3.1 2.8 5.7 6.6 6.2.3.1.6.3.5.8l-.2 1c0 .3.2.6.6.4 2.6-1.2 6.9-4 8.1-6.6.5-.9.7-1.7.7-2.6 0-3.5-3.5-6.3-7.9-6.3Z" fill="#fff"/><path d="M7.3 10v3.1h1.8M10.2 10v3.1M11.9 13.1V10l2.1 3.1V10M17.1 10h-1.8v3.1h1.8M15.3 11.5h1.6" fill="none" stroke="#06c755" stroke-width=".9" stroke-linecap="round" stroke-linejoin="round"/>'],
    x: ["#111", '<path d="M6 5.5h3.6l3 4.2 3.5-4.2H18l-4.6 5.5 5.1 7.5h-3.6l-3.3-4.7-3.9 4.7H5.8l5-6Z" fill="#fff"/>'],
    youtube: ["#ff0000", '<path d="M10 9v6l5.2-3Z" fill="#fff"/>'],
    tiktok: ["#111", '<path d="M13.4 5h2.3c.2 1.6 1.4 2.9 3 3v2.3a5.4 5.4 0 0 1-3-.9v4.6a4.3 4.3 0 1 1-4.3-4.3h.3v2.4a1.9 1.9 0 1 0 1.7 1.9Z" fill="#fff"/>'],
    linkedin: ["#0a66c2", '<path d="M7 10h2.3v7H7Zm1.2-3.6a1.3 1.3 0 1 1 0 2.6 1.3 1.3 0 0 1 0-2.6ZM10.8 10H13v1c.4-.7 1.2-1.2 2.4-1.2 2.3 0 2.7 1.5 2.7 3.5V17h-2.3v-3.3c0-.9 0-1.9-1.2-1.9s-1.4.9-1.4 1.9V17h-2.3Z" fill="#fff"/>'],
    sasaeai: ["#eef0f3", '<path d="M8.5 10.5 12 7l3.5 3.5" fill="none" stroke="#2fa36b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M8.5 13.5 12 17l3.5-3.5" fill="none" stroke="#e0566b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'],
    other: ["#6b7280", '<path d="M10.6 13.4a3 3 0 0 0 4.2 0l2.4-2.4a3 3 0 0 0-4.2-4.2l-.9.9M13.4 10.6a3 3 0 0 0-4.2 0L6.8 13a3 3 0 0 0 4.2 4.2l.9-.9" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>'],
  };
  const SNS_LABEL = { website: "Webサイト", x: "X", blog: "ブログ", other: "リンク" };
  function snsPill(l) {
    const [bg, art] = SNS_ICON[l.type] || SNS_ICON.other;
    const name = SNS_LABEL[l.type] && !(l.type === "other" && l.label) ? SNS_LABEL[l.type] : l.type === "other" || l.type === "blog" ? l.label || linkType(l.type).label : linkType(l.type).label;
    return `<a class="md-sns is-${escapeHtml(l.type)}" href="${escapeHtml(linkHref(l.url))}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(l.label || linkType(l.type).label)}"><svg viewBox="0 0 24 24" aria-hidden="true" class="md-sns-ic"><circle cx="12" cy="12" r="12" fill="${bg}"/>${art}</svg><span>${escapeHtml(name)}</span></a>`;
  }

  // 運営が用意した顔写真(サイトの一番上からの場所)。早見表のページからは ../ をつける
  function memberPhoto(id) {
    return typeof REF_MEMBER_PHOTOS !== "undefined" && REF_MEMBER_PHOTOS[id] ? `../${REF_MEMBER_PHOTOS[id]}` : "";
  }
  // 一覧のカードの顔写真(小さい版)。本人がアプリで入れた写真(この端末に覚えた分)→ 運営が用意した写真 の順。なければ頭文字の丸
  function faceHtml(m, cls) {
    let src = "", full = "";
    try { const c = JSON.parse(localStorage.getItem(`btex5-photo-${m.id}`) || "null"); if (c && c.data) src = full = c.data; } catch { /* noop */ }
    if (!src && memberPhoto(m.id)) { full = memberPhoto(m.id); src = full.replace("assets/members/", "assets/members/thumbs/"); }
    const initial = escapeHtml(String(m.name || "?").trim().charAt(0));
    return src
      ? `<span class="${cls} has-photo" aria-hidden="true"><img src="${escapeHtml(src)}" alt="" loading="lazy" decoding="async" onerror="if(this.src.indexOf('/thumbs/')>0){this.src='${escapeHtml(full)}'}else{this.parentNode.classList.remove('has-photo');this.remove()}"><i>${initial}</i></span>`
      : `<span class="${cls}" aria-hidden="true"><i>${initial}</i></span>`;
  }
  function detailHtml(m) {
    const links = m.links || [];
    const materials = links.filter((l) => linkType(l.type).kind === "material");
    const webs = links.filter((l) => linkType(l.type).kind === "web");
    const contacts = links.filter((l) => linkType(l.type).kind === "contact");
    const section = (title, body) => `<section class="md-sec"><h3>${title}</h3>${body}</section>`;
    const text = (v, empty = "まだ入力されていません") => (v ? `<p>${rich(v)}</p>` : `<p class="ref-muted">${empty}</p>`);
    const range = [m.face ? `対面:${m.face}` : "", m.online && m.online !== "unknown" ? `オンライン:${ONLINE_LABELS[m.online]}` : ""].filter(Boolean).join(" / ");
    return `
      <header class="md-head${memberPhoto(m.id) ? " has-photo" : ""}">
        ${memberPhoto(m.id) ? `<img class="md-photo" src="${escapeHtml(memberPhoto(m.id).replace("assets/members/", "assets/members/thumbs/"))}" alt="" width="96" height="128" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='${escapeHtml(memberPhoto(m.id))}'">` : ""}
        <h2 class="md-name" id="detailTitle">${escapeHtml(m.name)}</h2>
        ${m.kana ? `<p class="md-kana">${escapeHtml(m.kana)}</p>` : ""}
        ${roleMark(m.id)}
        <p class="md-company">${escapeHtml(m.company || "")}</p>
        <div class="ref-tags">
          ${m.base && m.base !== "未設定" ? `<span class="ref-tag ${m.base === "新潟" ? "base-niigata" : "base-tokyo"}">${escapeHtml(m.base)}拠点</span>` : ""}
          <span class="ref-tag">${escapeHtml(m.category)}</span>
          ${m.team ? `<span class="ref-tag team">${escapeHtml(m.team)}</span>` : ""}
        </div>
        ${genreTags(m, scores && scores[m.id], 0)}
      </header>
      ${materials.length ? section("資料", materials.map((l, i) => `
        <a class="md-material" href="${escapeHtml(linkHref(l.url))}" target="_blank" rel="noopener noreferrer"${viewKind(l.url) ? ` data-view="${escapeHtml(m.id)}" data-view-at="${i}"` : ""}>
          ${l.cover ? `<img src="${escapeHtml(linkHref(l.cover))}" alt="" loading="lazy" width="960" height="540">` : ""}
          <span class="md-material-bar"><span>${escapeHtml(l.label || linkType(l.type).label)}</span><span class="md-material-open">${viewKind(l.url) ? "大きく見る ⤢" : "開く ↗"}</span></span>
        </a>`).join("")) : ""}
      <section class="md-sec md-gallery" data-gallery="${escapeHtml(m.id)}" hidden><h3>画像</h3><div class="md-gal"></div></section>
      ${webs.length || contacts.length ? section("SNS・リンク", `<div class="md-sns-row">${[...webs.filter((l) => l.type === "website"), ...contacts, ...webs.filter((l) => l.type !== "website")].map(snsPill).join("")}</div>`) : ""}
      ${m.id === myMemberId ? `<p class="md-self-edit"><a class="ref-btn is-main" href="../profile/">自分の情報を編集する</a><a class="ref-btn ghost" href="../profile/#pfLinks">ホームページ・SNS を追加・変更</a>${links.length ? "" : `<small>資料・リンクはまだ登録されていません。</small>`}</p>` : ""}
      ${m.offer ? `<section class="md-sec md-offer"><h3>BT-EX5 メンバーからの紹介特典</h3><p>${escapeHtml(m.offer)}</p></section>` : ""}
      ${section("事業内容", text(m.business))}
      ${m.selfIntro ? `<details class="md-sec md-intro"><summary>自己紹介(紹介文に入る文章)</summary><p class="md-intro-text">${rich(m.selfIntro)}</p></details>` : ""}
      ${m.customers ? section("主なお客様", text(m.customers)) : ""}
      ${(m.wantsRank || []).length ? section("欲しい紹介 ランキング", rankHtml(m)) : ""}
      ${section("求める紹介", text(m.wants))}
      ${m.triggers.length ? section("こんな話が出たら", `<div class="ref-triggers">${m.triggers.map((t) => `<span class="ref-trigger">「${escapeHtml(t)}」</span>`).join("")}</div>`) : ""}
      ${m.note ? section("補足", text(m.note)) : ""}
      ${section("活動範囲", text(range, "未入力"))}
      ${sheetSection(m)}
      <section class="md-sec md-memo">
        <h3>あなたのメモ<small>この端末だけに保存。本人や他の会員には見えません</small></h3>
        <textarea id="memoText" data-memo="${m.id}" rows="3" maxlength="1000" placeholder="例:10/9 の交流会で話した。来月に飲食店の開業予定。名刺交換済み">${escapeHtml(memos[m.id] || "")}</textarea>
        <p class="md-memo-state" id="memoState" aria-live="polite"></p>
      </section>
      ${partnersSection(m)}
      ${m.id !== myMemberId ? `<nav class="md-app-actions" aria-label="この人との記録">
        <a class="md-app-btn is-main" href="${escapeHtml(recordHref(m.id))}">紹介を記録</a>
        <a class="md-app-btn" href="../app/#log/1on1?new&amp;with=${encodeURIComponent(m.id)}">1on1を記録</a>
      </nav>` : ""}
      <div class="md-actions">
        <button type="button" class="ref-btn is-main" data-copy="${m.id}">紹介文をコピー</button>
        <button type="button" class="ref-btn ghost" data-ask="${m.id}">打診文をコピー</button>
        <button type="button" class="ref-btn ghost" data-share-member="${escapeHtml(m.id)}">この人を共有</button>
      </div>`;
  }

  // 1on1シート(強み・紹介のひとこと・注意点・目標・人柄)
  function sheetSection(m) {
    const rows = [["強み・選ばれる理由", m.strengths], ["紹介するときのひとこと", m.pitch], ["紹介の注意点・NG", m.ng], ["いまの目標", m.goals], ["人柄", m.personal]].filter((r) => r[1]);
    if (!rows.length) return "";
    return `<section class="md-sec md-sheet"><h3>1on1シート</h3><dl>${rows.map((r) => `<dt>${r[0]}</dt><dd>${rich(r[1])}</dd>`).join("")}</dl></section>`;
  }

  // この人と紹介し合えそうな人(詳細画面)
  function partnersSection(m) {
    const ps = RefPartners.findPartners(members, m, 3);
    if (!ps.length) return "";
    return `<section class="md-sec"><h3>この人と紹介し合えそうな人</h3><ul class="md-partners">${ps
      .map((p) => `<li>${faceHtml(p.m, "pt-face")}<button type="button" class="md-partner-name" data-detail="${p.m.id}">${escapeHtml(p.m.name)}</button><span>${escapeHtml(p.reasons[0])}</span></li>`)
      .join("")}</ul></section>`;
  }

  // あなたと紹介し合えそうな人(一覧の上)
  function renderPartners() {
    const me = members.find((m) => m.id === myMemberId);
    const ps = RefPartners.findPartners(members, me, 3);
    const box = $("#myPartners");
    box.hidden = !ps.length;
    if (!ps.length) return;
    // 理由は「相手から紹介してもらえそう/あなたから紹介できそう/共通のお客様」の短い言葉で見せる
    const line = (label, words) => (words.length
      ? `<span class="pt-why"><b>${label}</b>${words.slice(0, 3).map((w) => `<span class="pt-word">${escapeHtml(w)}</span>`).join("")}</span>` : "");
    $("#myPartnersList").innerHTML = ps
      .map((p) => `
        <li class="pt-item">
          <span class="pt-who">${faceHtml(p.m, "pt-face")}<button type="button" class="pt-name" data-detail="${p.m.id}">${escapeHtml(p.m.name)}</button></span>
          ${roleMark(p.m.id, true)}
          <span class="pt-company">${escapeHtml(p.m.company || p.m.category)}</span>
          ${line("あなたへ紹介してもらえそう", p.get)}${line("あなたから紹介できそう", p.give)}${line("共通のお客様", p.shared)}
          ${!p.get.length && !p.give.length && !p.shared.length ? `<span class="pt-why">${escapeHtml(p.reasons[0] || "")}</span>` : ""}
        </li>`)
      .join("");
  }

  // できること(ジャンル)のタグ。押すとそのジャンルで探す。選んでいるジャンル・診断で合ったジャンルは色を変える
  const topicTag = (id) => { const t = TOPICS.find((x) => x.id === id); return t ? t.tag || t.label : ""; };
  function genreTags(m, sc, max) {
    const ids = m.topics.filter((id) => TOPICS.some((t) => t.id === id));
    if (!ids.length) return "";
    const hit = (id) => filter.topic === id || (sc && sc.topicHits.includes(id));
    // 並び: 探しているジャンル → 本業に近いジャンル → 本人が登録した順(先に書いたものほど主な仕事)
    const main = (typeof REF_CATEGORY_TOPICS !== "undefined" && REF_CATEGORY_TOPICS[m.category]) || [];
    const order = (id) => m.topics.indexOf(id);
    const ordered = ids.slice().sort((a, b) => hit(b) - hit(a) || main.includes(b) - main.includes(a) || order(a) - order(b));
    const shown = max ? ordered.slice(0, max) : ordered;
    return `<div class="ref-genres" aria-label="できること">${shown
      .map((id) => `<button type="button" class="ref-genre${hit(id) ? " hit" : ""}" data-genre="${id}" title="「${escapeHtml(labelOf(TOPICS, id))}」で探す">${escapeHtml(topicTag(id))}</button>`)
      .join("")}${ordered.length > shown.length ? `<button type="button" class="ref-genre more" data-detail="${m.id}">+${ordered.length - shown.length}</button>` : ""}</div>`;
  }

  // 代表・役職・役割のマーク(data.js の REF_BASE_POINTS)
  const ROLE_ICONS = {
    team: '<path d="M2 11.5h12L15 4.5l-3.6 2.7L8 2 4.6 7.2 1 4.5z"/>',
    rank: '<path d="M4 1.5h8L15 5.5 8 14.5 1 5.5z"/>',
    post: '<path d="M8 1.2 14 3.6v4.1c0 3.5-2.6 6.1-6 7.1-3.4-1-6-3.6-6-7.1V3.6z"/>',
    role: '<path d="m8 1.4 1.9 4.1 4.5.5-3.4 3 1 4.4L8 11.2l-4 2.2 1-4.4-3.4-3 4.5-.5z"/>',
  };
  // 入っていない項目: 自分のカードには「まだ入力されていません」(入れるきっかけに)、ほかの人のカードは「—」だけ
  // 一致度の%は細かく見えすぎるため、言葉の目安もそえる(85%〜 とても合う / 70%〜 合う / それより下 参考)
  // 呼び名が付いた名前は2行に(例: 小林 末季 / こばねぇ)
  function nameHtml(name) {
    const p = refNameParts(name);
    return p.nick ? `<span class="nm-main">${escapeHtml(p.main)}</span><br><span class="nm-nick">${escapeHtml(p.nick)}</span>` : escapeHtml(name);
  }
    function bandOf(score) { return score >= 85 ? "とても合う" : score >= 70 ? "合う" : "参考に"; }
  function blank(m) { return m.id === myMemberId ? "まだ入力されていません" : "—"; }
  // 欲しい紹介 ランキング(1位〜5位)
  function rankHtml(m) {
    const r = m.wantsRank || [];
    return r.length ? `<ol class="ref-rank">${r.slice(0, 5).map((t, i) => `<li class="is-r${i + 1}"><b>${i + 1}位</b><span>${escapeHtml(t)}</span></li>`).join("")}</ol>` : "";
  }

  function roleMark(id, compact) {
    const rs = refRolesOf(id);
    if (!rs.length) return "";
    // 区分の言葉(チーム代表・役職など)は出さず、マーク(色・形)と肩書きだけを出す。区分は押さえたときの説明に
    const one = (r) => `<span class="ref-role ref-role-${r.kind}${compact ? " compact" : ""}" title="${escapeHtml(`${REF_ROLE_KINDS[r.kind] || ""}:${r.role}`)}">`
      + `<svg viewBox="0 0 16 16" aria-hidden="true">${ROLE_ICONS[r.kind] || ROLE_ICONS.role}</svg>`
      + `<span class="ref-role-text">${escapeHtml(r.role).replace(/ ?\/ ?/g, " /<wbr>")}</span></span>`;
    return rs.length === 1 ? one(rs[0]) : `<span class="ref-roles">${rs.map(one).join("")}</span>`;
  }


  // 一覧の並び順は日替わり(だれもが上に表示される日があるように)。同じ日は同じ順
  function dailyOrder(list) {
    const d = new Date();
    let seed = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
    const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  // 検索・診断の前の並び: 1番目は利用者本人。そのあとは役職・役割の基礎ポイント
  // (data.js の REF_BASE_POINTS)の高い順、ほかは日替わり
  function viewerOrder(list) {
    const me = list.filter((m) => m.id === myMemberId);
    const rest = list.filter((m) => m.id !== myMemberId);
    const ranked = rest.filter((m) => refBasePoints(m.id)).sort((a, b) => refBasePoints(b.id) - refBasePoints(a.id));
    return [...me, ...ranked, ...rest.filter((m) => !refBasePoints(m.id))];
  }

  let detailReturnFocus = null;
  // 会員アプリから開いたときの戻り先(#member=…&back=log/1on1 など)。詳細の上に「← ◯◯に戻る」を出す
  let detailBack = "";
  const BACK_LABELS = [
    [/^log\/1on1/, "1on1 に戻る"], [/^log\/stats/, "分析に戻る"], [/^log\/rank/, "ランキングに戻る"], [/^log/, "記録に戻る"],
    [/^board/, "掲示板に戻る"], [/^news/, "運営連絡に戻る"], [/^events/, "予定に戻る"], [/^admin/, "管理者メニューに戻る"],
    [/^me/, "マイページに戻る"], [/^home/, "予定に戻る"],
  ];
  function backLink() {
    if (!detailBack) return "";
    const label = (BACK_LABELS.find(([re]) => re.test(detailBack)) || [null, "前の画面に戻る"])[1];
    return `<a class="md-back" href="../app/#${escapeHtml(detailBack)}">← ${escapeHtml(label)}</a>`;
  }
  // ---------- 資料を大きく見る(画面いっぱい・全画面) ----------
  // 写真の資料(jpg・png・webp)と、サイトの中の PDF は、この画面の上に大きく出す(全画面・前後の資料へ・押すと拡大)。
  // PDF は pdf.js で1ページずつ画像にして、上から順に並べる(スマホでも全部のページが見られる。読みこめないときはパソコンではブラウザの表示で、
  // スマホでは「新しいタブで開く」で)。ホームページなど、ほかのリンクは今までどおり新しいタブで開く
  const IMG_RE = /\.(jpe?g|png|webp|gif)(\?|#|$)/i, PDF_RE = /\.pdf(\?|#|$)/i;
  const canHover = () => window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  function viewKind(url) {
    const u = String(url || "");
    if (IMG_RE.test(u)) return "img";
    if (PDF_RE.test(u) && !/^https?:/i.test(u)) return "pdf"; // サイトの中の PDF だけ(ほかのサイトの PDF は読みこめないことがある)
    return "";
  }
  const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement || null;
  function fsCan(el) {
    if (!(el.requestFullscreen || el.webkitRequestFullscreen)) return false;
    const en = document.fullscreenEnabled !== undefined ? document.fullscreenEnabled : document.webkitFullscreenEnabled;
    return en !== false;
  }
  // pdf.js(エデュケーションの資料の取りこみと同じもの)
  const PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";
  let pdfjsP = null;
  function loadPdfjs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (!pdfjsP) {
      pdfjsP = new Promise((ok, ng) => {
        const el = document.createElement("script");
        el.src = PDFJS + "pdf.min.js";
        el.onload = () => { if (window.pdfjsLib) { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.js"; ok(window.pdfjsLib); } else ng(new Error("pdfjs")); };
        el.onerror = () => { pdfjsP = null; ng(new Error("pdfjs")); };
        document.head.append(el);
      });
    }
    return pdfjsP;
  }
  // PDF を1ページずつ描く。job.stop が true になったら(ほかの資料に移った・とじた)途中でやめる
  async function renderPdf(href, box, job, onInfo) {
    const lib = await loadPdfjs();
    const doc = await lib.getDocument({ url: href }).promise;
    job.doc = doc;
    onInfo(doc.numPages);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssW = Math.max(280, Math.min(1100, box.clientWidth - 8));
    for (let n = 1; n <= doc.numPages && !job.stop; n++) {
      const page = await doc.getPage(n);
      if (job.stop) return;
      const v1 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: (cssW * dpr) / v1.width });
      const cv = document.createElement("canvas");
      cv.className = "mv-page";
      cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      cv.style.aspectRatio = `${vp.width} / ${vp.height}`;
      cv.setAttribute("role", "img");
      cv.setAttribute("aria-label", `${n}ページ目`);
      box.append(cv);
      await page.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise;
    }
  }
  let viewer = null;
  function openViewer(memberId, at) {
    const m = members.find((x) => x.id === memberId);
    if (!m) return false;
    const list = (m.links || []).filter((l) => linkType(l.type).kind === "material");
    const items = list.map((l, i) => ({ i, kind: viewKind(l.url), label: l.label || linkType(l.type).label, href: linkHref(l.url) })).filter((x) => x.kind);
    return showViewer(`${m.name}さんの資料`, items, Math.max(0, items.findIndex((x) => x.i === at)), "資料");
  }
  // プロフィールの画像(本人が入れたチラシ・作品など)を大きく見る
  function openGallery(memberId, at) {
    const m = members.find((x) => x.id === memberId);
    const g = galCache[memberId];
    if (!g || !g.images.length) return false;
    const items = g.images.map((im, i) => ({ i, kind: "img", label: im.label || "画像", thumb: im.thumb || "", load: () => galImage(memberId, im.id) }));
    return showViewer(`${m ? m.name : ""}さんの画像`, items, Math.max(0, Math.min(items.length - 1, at)), "画像");
  }
  function showViewer(title, items, start, noun) {
    let cur = start;
    let job = { stop: true };
    if (!items.length) return false;
    closeViewer();
    const wrap = document.createElement("div");
    wrap.className = "mv";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.setAttribute("aria-label", title);
    wrap.innerHTML = `
      <div class="mv-bar">
        <p class="mv-title"><b></b><span class="mv-count"></span></p>
        <div class="mv-tools">
          <a class="mv-btn mv-open" target="_blank" rel="noopener noreferrer">新しいタブで開く ↗</a>
          ${fsCan(document.documentElement) ? `<button type="button" class="mv-btn mv-fs" aria-pressed="false">全画面</button>` : ""}
          <button type="button" class="mv-btn mv-close" aria-label="とじる">✕</button>
        </div>
      </div>
      <div class="mv-stage"></div>
      ${items.length > 1 ? `<button type="button" class="mv-nav is-prev" aria-label="前の${noun}">‹</button><button type="button" class="mv-nav is-next" aria-label="次の${noun}">›</button>` : ""}
      <p class="mv-hint"></p>`;
    const stage = wrap.querySelector(".mv-stage");
    const show = (k) => {
      job.stop = true; if (job.doc) { try { job.doc.destroy(); } catch { /* noop */ } }
      cur = (k + items.length) % items.length;
      const it = items[cur], href = it.href || "";
      wrap.querySelector(".mv-title b").textContent = it.label;
      wrap.querySelector(".mv-count").textContent = items.length > 1 ? `${cur + 1} / ${items.length}` : "";
      // 新しいタブで開けるのは、URL のある資料だけ(プロフィールの画像は、この画面で見る)
      const openA = wrap.querySelector(".mv-open");
      openA.hidden = !href;
      if (href) openA.href = href; else openA.removeAttribute("href");
      wrap.classList.remove("is-zoom");
      stage.scrollTop = 0; stage.scrollLeft = 0;
      if (it.kind === "img") {
        const img = document.createElement("img");
        img.className = "mv-img";
        img.alt = it.label || "";
        img.decoding = "async";
        if (it.load) {
          // プロフィールの画像は、届くまで「読みこんでいます」を出す
          const state = document.createElement("p");
          state.className = "mv-state";
          state.textContent = "画像を読みこんでいます…";
          stage.replaceChildren(state);
          const my = job = { stop: false };
          it.load().then((d) => {
            if (my.stop) return;
            if (d) { img.src = d; stage.replaceChildren(img); } else state.textContent = "画像を読みこめませんでした。時間をおいて、もう一度お試しください。";
          });
        } else { img.src = href; stage.replaceChildren(img); }
        wrap.querySelector(".mv-hint").textContent = canHover() ? `画像を押すと拡大・もう一度押すと元に戻ります。← → で前後の${noun}、Esc でとじる` : `画像を押すと拡大します。左右になぞると前後の${noun}へ`;
      } else {
        const pages = document.createElement("div");
        pages.className = "mv-pages";
        const state = document.createElement("p");
        state.className = "mv-state";
        state.textContent = "資料を読みこんでいます…";
        stage.replaceChildren(state, pages);
        const hint = wrap.querySelector(".mv-hint");
        hint.textContent = "上下にスクロールしてページを送れます。ページを押すと拡大します";
        const my = job = { stop: false };
        renderPdf(href, pages, my, (n) => {
          if (my.stop) return;
          state.remove();
          wrap.querySelector(".mv-count").textContent = `${items.length > 1 ? `${cur + 1} / ${items.length} ・ ` : ""}${n}ページ`;
        }).catch(() => {
          if (my.stop) return;
          // pdf.js が読みこめないとき: パソコンはブラウザの PDF の表示で、スマホは新しいタブで開いてもらう
          if (canHover()) {
            const fr = document.createElement("iframe");
            fr.className = "mv-pdf";
            fr.title = it.label || "資料";
            fr.src = href;
            stage.replaceChildren(fr);
            hint.textContent = "PDF のページは、資料の中でスクロールして送れます。Esc でとじる";
          } else {
            state.textContent = "この画面では資料を表示できませんでした。右上の「新しいタブで開く」から開いてください";
            wrap.querySelector(".mv-open").style.display = "inline-flex";
          }
        });
      }
    };
    // 画像を押すと拡大(押したところを中心に)・もう一度で元に戻る
    stage.addEventListener("click", (e) => {
      const img = e.target.closest(".mv-img, .mv-page");
      if (!img) { if (e.target === stage) closeViewer(); return; }
      const r = img.getBoundingClientRect();
      const fx = (e.clientX - r.left) / Math.max(1, r.width), fy = (e.clientY - r.top) / Math.max(1, r.height);
      const on = !wrap.classList.contains("is-zoom");
      wrap.classList.toggle("is-zoom", on);
      if (on) requestAnimationFrame(() => {
        stage.scrollLeft = Math.max(0, fx * stage.scrollWidth - stage.clientWidth / 2);
        stage.scrollTop = Math.max(0, fy * stage.scrollHeight - stage.clientHeight / 2);
      });
    });
    // 指で左右になぞると前後の資料へ(拡大していないときだけ)
    let sx = null, sy = 0;
    stage.addEventListener("touchstart", (e) => { if (e.touches.length === 1 && !wrap.classList.contains("is-zoom")) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; } else sx = null; }, { passive: true });
    stage.addEventListener("touchend", (e) => {
      if (sx === null || items.length < 2) return;
      const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
      sx = null;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) show(cur + (dx < 0 ? 1 : -1));
    });
    wrap.querySelector(".mv-close").addEventListener("click", closeViewer);
    const prev = wrap.querySelector(".mv-nav.is-prev"), next = wrap.querySelector(".mv-nav.is-next");
    if (prev) prev.addEventListener("click", () => show(cur - 1));
    if (next) next.addEventListener("click", () => show(cur + 1));
    const fsBtn = wrap.querySelector(".mv-fs");
    const drawFs = () => {
      if (!fsBtn) return;
      const on = fsEl() === wrap;
      fsBtn.textContent = on ? "全画面をやめる" : "全画面";
      fsBtn.setAttribute("aria-pressed", on ? "true" : "false");
      wrap.classList.toggle("is-fs", on);
    };
    if (fsBtn) fsBtn.addEventListener("click", () => {
      try {
        if (fsEl()) { const ex = document.exitFullscreen || document.webkitExitFullscreen; const pr = ex && ex.call(document); if (pr && pr.catch) pr.catch(() => {}); }
        else { const req = wrap.requestFullscreen || wrap.webkitRequestFullscreen; const pr = req.call(wrap); if (pr && pr.catch) pr.catch(() => toast("この端末・ブラウザでは全画面にできませんでした")); }
      } catch { /* 全画面にできない端末では何もしない */ }
    });
    let fsLeftAt = 0;
    const onFs = () => { if (fsEl() !== wrap) fsLeftAt = Date.now(); drawFs(); };
    const onKey = (e) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        e.stopPropagation(); e.preventDefault();
        // 全画面のときの Esc は、全画面をやめるだけ(資料はとじない)
        if (fsEl() === wrap || Date.now() - fsLeftAt < 600) return;
        closeViewer();
      } else if (e.key === "ArrowRight" && items.length > 1) { e.preventDefault(); show(cur + 1); }
      else if (e.key === "ArrowLeft" && items.length > 1) { e.preventDefault(); show(cur - 1); }
      else if ((e.key === "f" || e.key === "F") && fsBtn && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); fsBtn.click(); }
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("fullscreenchange", onFs); document.addEventListener("webkitfullscreenchange", onFs);
    document.body.append(wrap);
    const back = document.activeElement;
    viewer = {
      el: wrap,
      close() {
        document.removeEventListener("keydown", onKey, true);
        document.removeEventListener("fullscreenchange", onFs); document.removeEventListener("webkitfullscreenchange", onFs);
        job.stop = true; if (job.doc) { try { job.doc.destroy(); } catch { /* noop */ } }
        if (fsEl() === wrap) { try { const ex = document.exitFullscreen || document.webkitExitFullscreen; const pr = ex && ex.call(document); if (pr && pr.catch) pr.catch(() => {}); } catch { /* noop */ } }
        wrap.remove();
        if (back && back.focus) back.focus({ preventScroll: true });
      },
    };
    show(cur);
    wrap.querySelector(".mv-close").focus({ preventScroll: true });
    return true;
  }
  function closeViewer() { if (viewer) { const v = viewer; viewer = null; v.close(); } }

  // ---------- プロフィールの画像(本人が「プロフィールを編集」で入れたチラシ・作品など) ----------
  // 詳細を開いたときに一覧(小さな版つき)を読み、押すと元の大きさの画像を取りに行く
  const galCache = {}, galFull = {};
  async function loadGallery(memberId) {
    if (typeof AuthApi === "undefined" || !AuthApi.call) return;
    let g = galCache[memberId];
    if (!g || Date.now() - g.at > 60 * 1000) {
      let r = null;
      try { r = await AuthApi.call("getMemberImages", { memberId }); } catch { r = null; }
      if (!r || !r.success) return; // 共有サーバーが古いときなどは、画像の欄を出さない
      g = galCache[memberId] = { at: Date.now(), images: r.data.images || [] };
    }
    const sec = document.querySelector(`#detailBody [data-gallery="${CSS.escape(memberId)}"]`);
    if (!sec || !g.images.length) return;
    sec.querySelector(".md-gal").innerHTML = g.images.map((im, i) => `
      <button type="button" class="md-gal-item" data-gal="${escapeHtml(memberId)}" data-gal-at="${i}" aria-label="${i + 1}枚目の画像を大きく見る${im.label ? `(${escapeHtml(im.label)})` : ""}">
        ${im.thumb ? `<img src="${escapeHtml(im.thumb)}" alt="" loading="lazy" decoding="async">` : `<span>画像 ${i + 1}</span>`}
      </button>`).join("");
    sec.hidden = false;
  }
  function galImage(memberId, id) {
    const key = `${memberId}:${id}`;
    if (!galFull[key]) {
      galFull[key] = AuthApi.call("getMemberImage", { memberId, id })
        .then((r) => (r.success && r.data && r.data.data) || "")
        .catch(() => "")
        .then((d) => { if (!d) delete galFull[key]; return d; });
    }
    return galFull[key];
  }

  function openDetail(id) {
    const m = members.find((x) => x.id === id);
    if (!m) return;
    detailReturnFocus = document.activeElement;
    $("#detailBody").innerHTML = backLink() + detailHtml(m);
    loadGallery(m.id);
    $("#detailOverlay").hidden = false;
    $("#detailOverlay").scrollTop = 0;
    document.body.style.overflow = "hidden";
    $("#detailClose").focus();
  }
  function closeDetail() {
    // 入力途中のメモを保存し、「メモあり」を一覧に反映する
    const ta = $("#memoText");
    let changed = false;
    if (ta) {
      clearTimeout(memoTimer);
      const before = memos[ta.dataset.memo] || "";
      saveMemo(ta.dataset.memo, ta.value);
      changed = (memos[ta.dataset.memo] || "") !== before || Boolean(before) !== Boolean(ta.value.trim());
      changed = changed || Boolean(memos[ta.dataset.memo]) !== Boolean(document.querySelector(`#member-${ta.dataset.memo} .ref-tag.memo`));
    }
    // 会員アプリ(ホームなど)から開いたときは、×・Esc・外側を押しても元の画面へ戻る
    if (detailBack) {
      location.href = `../app/#${detailBack}`;
      return;
    }
    $("#detailOverlay").hidden = true;
    document.body.style.overflow = "";
    detailBack = "";
    if (changed && ta) {
      renderList();
      const btn = document.querySelector(`#member-${ta.dataset.memo} .ref-name-btn`);
      if (btn) { btn.focus(); return; }
    }
    if (detailReturnFocus && detailReturnFocus.isConnected && detailReturnFocus.focus) detailReturnFocus.focus();
  }

  function renderList() {
    let list = members.filter(matchesFilter);
    topicScores = null;
    if (sortByScore && scores) {
      list = list.slice().sort((a, b) => scores[b.id].raw - scores[a.id].raw);
    } else if (filter.topic !== "all") {
      // 話題で探すときは、その話題の一致度順(専門の人ほど高く、役職・役割の基礎ポイントも入る)。
      // 同点なら扱う話題が少ない人、そのあとは今の並び(本人・役職・日替わり)
      const answers = RefScoring.topicAnswers(filter.topic, filter.search);
      topicScores = {};
      list.forEach((m) => { topicScores[m.id] = scoreMember(m, answers); });
      // 一致度(%)が同じ人どうしは日替わりの順(毎日同じ人ばかりが上に出ないように)
      const day = RefScoring.todayKey();
      list = list.slice().sort((a, b) => topicScores[b.id].score - topicScores[a.id].score
        || RefScoring.dayHash(a.id + day) - RefScoring.dayHash(b.id + day));
      if (lastLoggedTopic !== filter.topic) { lastLoggedTopic = filter.topic; logSearch("genre", list.slice(0, 5).map((m) => m.id)); }
    } else {
      lastLoggedTopic = "";
    }
    $("#refList").innerHTML = list.length
      ? list.map(cardHtml).join("")
      : `<div class="ref-empty"><p>条件に合うメンバーが見つかりませんでした。<br>キーワードや絞り込みを変えてみてください。</p>
        <div class="ref-empty-actions">
          <button type="button" class="ref-btn" data-empty-consult>相談の文章で探す</button>
          <button type="button" class="ref-btn ghost" data-open-diag-fresh>紹介診断をはじめる</button>
          <a class="ref-btn ghost" href="../teams/">BT-EX5 にいない業種を見る</a>
        </div></div>`;
    // 見つからなかった言葉も記録する(運営が、迎えたい業種を考える材料)。打っている途中は送らず、手が止まってから
    clearTimeout(missTimer);
    if (!list.length && filter.search && filter.search.trim().length >= 2) {
      const text = filter.search.trim();
      missTimer = setTimeout(() => { try { AuthApi.call("logSearch", { kind: "consult", miss: true, text }).catch(() => {}); } catch { /* noop */ } }, 1500);
    }
    $("#countShown").textContent = list.length;
    $("#countTotal").textContent = members.length;
    renderFilterState();
    const diagSorted = !!(sortByScore && scores);
    $("#sortedBanner").hidden = !diagSorted && !topicScores;
    $("#sortedText").textContent = diagSorted
      ? "診断結果の一致度順に表示しています"
      : topicScores ? `「${labelOf(TOPICS, filter.topic)}」に強い順に表示しています` : "";
    $("#orderNote").hidden = diagSorted || !!topicScores;
  }

  // 選んでいる条件: 閉じた「業種・エリアで絞り込む」にも出し、「条件をすべてクリア」を出す
  function renderFilterState() {
    const areaLabels = { niigata: "新潟で対面可", tokyo: "東京・関東で対面可", online: "オンライン可" };
    const more = [
      filter.category !== "all" ? filter.category : "",
      filter.area !== "all" ? areaLabels[filter.area] : "",
      filter.offer ? "紹介特典あり" : "",
    ].filter(Boolean);
    $("#moreFiltersActive").textContent = more.length ? `選択中:${more.join("・")}` : "";
    $("#clearFilters").hidden = !(more.length || filter.search || filter.topic !== "all" || filter.fav);
    // お気に入りの絞り込み(登録した人がいるときだけ出す)
    const favChip = $("#favFilter");
    favChip.hidden = !favs.size && !filter.fav;
    favChip.setAttribute("aria-pressed", String(filter.fav));
    favChip.textContent = `★ お気に入り(${favs.size})`;
    // キーワードに当たるジャンルを候補として出す(押すとそのジャンルで探す)
    const words = keywordTokens(filter.search).length ? keywordTokens(filter.search) : [filter.search.trim()];
    const genres = filter.search ? [...new Set(words.flatMap(genresForWord))].filter((id) => id !== filter.topic).slice(0, 5) : [];
    $("#searchSuggest").hidden = !genres.length;
    $("#searchSuggest").innerHTML = genres.length
      ? `<span>関連するジャンル:</span>${genres.map((id) => `<button type="button" class="ref-genre" data-genre="${id}">${escapeHtml(topicTag(id))}(${members.filter((m) => m.topics.includes(id)).length})</button>`).join("")}`
      : "";
  }

  function clearFilters() {
    Object.assign(filter, { category: "all", area: "all", search: "", topic: "all", offer: false, fav: false });
    $("#refSearch").value = "";
    renderTopicSelect();
    renderChips();
    renderList();
  }

  function chipHtml(group, value, label, active) {
    return `<button type="button" class="ref-chip" data-${group}="${escapeHtml(value)}" aria-pressed="${active}">${escapeHtml(label)}</button>`;
  }

  function renderTopicSelect() {
    $("#topicSelect").innerHTML = '<option value="all">すべてのジャンル</option>' + TOPIC_GROUPS
      .map((g) => `<optgroup label="${escapeHtml(g.label)}">${TOPICS.filter((t) => t.group === g.id)
        .map((t) => { const n = members.filter((m) => m.topics.includes(t.id)).length; return `<option value="${t.id}"${filter.topic === t.id ? " selected" : ""}${n ? "" : " disabled"}>${escapeHtml(t.label)}(${n ? `${n}名` : "まだいません"})</option>`; })
        .join("")}</optgroup>`)
      .join("");
  }

  function renderChips() {
    // 業種はまとまりごとに並べる。IT・Web・クリエイティブは細かく分け、その仕事を扱う人も数える
    const count = (c) => members.filter((m) => refInCategory(m, c)).length;
    const grouped = REF_CATEGORY_GROUPS.flatMap((g) => g.categories);
    const rest = REF_CATEGORIES.filter((c) => !grouped.includes(c));
    $("#categoryChips").innerHTML = [
      `<div class="ref-chip-row">${chipHtml("category", "all", "すべて", filter.category === "all")}</div>`,
      ...REF_CATEGORY_GROUPS.map((g, i) => `
        <div class="ref-chip-group">
          <p class="ref-chip-group-label">${escapeHtml(g.label)}</p>
          <div class="ref-chip-row">${(i === REF_CATEGORY_GROUPS.length - 1 ? g.categories.concat(rest) : g.categories)
            .map((c) => chipHtml("category", c, `${c}(${count(c)})`, filter.category === c)).join("")}</div>
        </div>`),
    ].join("");
    const areaOptions = [
      ["all", "すべて"],
      ["niigata", "新潟で対面可"],
      ["tokyo", "東京・関東で対面可"],
      ["online", "オンライン可"],
    ];
    $("#areaChips").innerHTML = areaOptions
      .map(([v, l]) => chipHtml("area", v, l, filter.area === v))
      .join("");
    const offerCount = members.filter((m) => m.offer).length;
    // 特典を登録している人がいないうちは、絞り込みを出さない
    $("#offerFilter").hidden = offerCount === 0;
    $("#offerChip").innerHTML = `<button type="button" class="ref-chip" data-offer aria-pressed="${filter.offer}">紹介特典あり(${offerCount}名)</button>`;
  }

  // ---------- 紹介診断 ----------
  const UNKNOWN = { id: "unknown", label: "わからない" };
  const STEPS = [
    { key: "need", q: "紹介したい相手は、何に困っていますか?", hint: "相手が言っていた言葉か、いちばん近い困りごとを1つ選んで「次へ」を押してください(「何をしたいか」で選んでもOKです)", options: REF_NEEDS },
    { key: "topics", q: "どんな方法がよさそうですか?", hint: "当てはまるものをすべて選んで「次へ」を押してください。分からなければ「まだ分からない」でOKです", options: TOPICS, multi: true },
    { key: "who", q: "相手はどんな方ですか?", hint: "青い丸を左右に動かして選び、「結果を見る」を押してください。わからなければ「わからない」でOKです", options: [...REF_WHO_SCALE, UNKNOWN] },
  ];
  // 業種・エリア・会い方の質問はなくした(運営の依頼)。点数では「わからない・どこでも」として扱う
  const SKIPPED = { industry: "unknown", area: "any", meeting: "any" };

  // 「相手がこう言っていたら」の言葉(REF_SAY_PHRASES)。key は「まとまりの番号-言葉の番号」
  const sayOf = (key) => {
    const [g, i] = String(key || "").split("-").map(Number);
    const grp = REF_SAY_PHRASES[g];
    return grp && grp.items[i] ? grp.items[i] : null;
  };
  // 言葉を選んだときは、その言葉だけを方法にした困りごととして扱う(「方法」の質問はとばす)
  const needOf = () => {
    if (answers.need === "say") {
      const p = sayOf(answers.say);
      return p ? { id: "say", label: `「${p.label}」`, methods: [{ label: p.label, topics: p.topics }] } : null;
    }
    return REF_NEEDS.find((n) => n.id === answers.need) || null;
  };
  const whoLabel = (id) => labelOf(REF_WHO_SCALE, id) || labelOf(PROSPECTS, id);
  // 前後の質問へ。言葉を選んだときは「方法」の質問をとばす
  const stepAfter = (n, dir) => (STEPS[n + dir] && STEPS[n + dir].key === "topics" && answers.need === "say" ? n + dir * 2 : n + dir);
  const byGenreList = () => { const n = needOf(); return !n || !n.methods; };

  function isAnswered(st) {
    if (st.multi) return byGenreList() ? answers.topics.size > 0 : answers.methods.size > 0 || answers.anyTopic;
    return answers[st.key] !== null;
  }

  // 選んだ方法から、点数に使うジャンルを作る
  function syncTopics() {
    const n = needOf();
    if (!n || !n.methods) { answers.topicGroups = []; return; }
    const chosen = answers.anyTopic ? n.methods : [...answers.methods].sort((a, b) => a - b).map((i) => n.methods[i]);
    answers.topicGroups = chosen.map((x) => x.topics);
    answers.topicGroupWeights = chosen.map((x) => x.match || 1);
    answers.topics = new Set(chosen.flatMap((x) => x.topics));
  }

  const memberCount = (topics) => members.filter((m) => topics.some((t) => m.topics.includes(t))).length;

  function renderStep() {
    const st = STEPS[step];
    $("#diagProgressBar").style.width = `${((step + 1) / STEPS.length) * 100}%`;
    $("#diagStepLabel").textContent = `質問 ${step + 1} / ${STEPS.length}`;
    const need = needOf();
    const genreList = st.key === "topics" && byGenreList();
    $("#diagQuestion").textContent = st.key === "topics" && !genreList ? `「${need.label}」には、どんな方法がよさそうですか?` : genreList ? "どんな話が出ましたか?" : st.q;
    $("#diagHint").textContent = genreList ? "当てはまるジャンルをすべて選んで「次へ」を押してください(複数選択可)" : st.hint;
    const optionHtml = (o) => {
      const on = st.multi ? answers.topics.has(o.id) : answers[st.key] === o.id;
      return `<button type="button" class="diag-option" data-opt="${o.id}" aria-pressed="${on}">${escapeHtml(o.label)}</button>`;
    };
    if (st.key === "need") {
      // 相手が口にしそうな言葉(そのまま選べる)と、困りごとの種類(説明つきのカード)
      const say = REF_SAY_PHRASES.map((g, gi) => `<p class="diag-group-label">${escapeHtml(g.group)}</p>
        <div class="diag-say-list">${g.items.map((p, i) => {
          const n = memberCount(p.topics);
          return `<button type="button" class="diag-option diag-say-opt${n ? "" : " is-empty"}" data-opt="say:${gi}-${i}" aria-pressed="${answers.need === "say" && answers.say === `${gi}-${i}`}">「${escapeHtml(p.label)}」<span class="diag-method-count">${n}名</span></button>`;
        }).join("")}</div>`).join("");
      $("#diagOptions").innerHTML = `<div class="diag-say"><p class="diag-say-title">相手がこう言っていたら</p>${say}</div>
        <p class="diag-say-or">または、困りごとの種類から選ぶ</p>
        <div class="diag-needs">${REF_NEEDS.map((n) => `
        <button type="button" class="diag-option diag-need" data-opt="${n.id}" aria-pressed="${answers.need === n.id}">
          <b>${escapeHtml(n.label)}</b><small>${escapeHtml(n.desc)}</small>
        </button>`).join("")}</div>`;
    } else if (st.key === "topics" && !genreList) {
      // 方法: その困りごとに合う仕事。何人いるかも出す。「まだ分からない」はその課題の方法すべてで探す
      $("#diagOptions").innerHTML = `<div class="diag-methods">${need.methods.map((x, i) => {
        const n = memberCount(x.topics);
        return `<button type="button" class="diag-option diag-method${n ? "" : " is-empty"}" data-opt="m${i}" aria-pressed="${answers.methods.has(i)}">
          <b>${escapeHtml(x.label)}</b>${x.desc ? `<small>${escapeHtml(x.desc)}</small>` : ""}<span class="diag-method-count">${n}名</span>
        </button>`;
      }).join("")}
        <button type="button" class="diag-option diag-method diag-any" data-opt="any" aria-pressed="${answers.anyTopic}">
          <b>まだ分からない(おまかせ)</b><small>上のどれでも対応できる人を探します</small>
        </button></div>`;
    } else if (st.key === "who") {
      // 相手のタイプ: 青い丸を左右に動かして選ぶ目盛り。目盛りの言葉を押しても選べる
      const idx = REF_WHO_SCALE.findIndex((x) => x.id === answers.who);
      $("#diagOptions").innerHTML = `<div class="diag-scale${idx < 0 ? " is-unset" : ""}" style="--n:${REF_WHO_SCALE.length}">
          <input type="range" id="diagWho" class="diag-scale-range" min="0" max="${REF_WHO_SCALE.length - 1}" step="1" value="${idx < 0 ? Math.floor(REF_WHO_SCALE.length / 2) : idx}" aria-label="相手のタイプ" aria-valuetext="${escapeHtml(idx < 0 ? "未選択" : REF_WHO_SCALE[idx].label)}">
          <div class="diag-scale-labels">${REF_WHO_SCALE.map((x, i) => `<button type="button" class="diag-scale-label" data-who="${i}" aria-pressed="${i === idx}">${(x.wrap || x.label).split("/").map((t) => `<span>${escapeHtml(t)}</span>`).join("")}</button>`).join("")}</div>
        </div>
        <p class="diag-scale-now" aria-live="polite">${idx >= 0 ? `いま:<b>${escapeHtml(REF_WHO_SCALE[idx].label)}</b>` : answers.who === "unknown" ? "「わからない」を選んでいます" : "丸を左右に動かして選んでください"}</p>
        <button type="button" class="diag-option diag-scale-unknown" data-opt="unknown" aria-pressed="${answers.who === "unknown"}">わからない</button>`;
    } else if (genreList) {
      // ジャンルはまとまりごとに見出しをつけて並べる
      $("#diagOptions").innerHTML = TOPIC_GROUPS
        .map((g) => `<div class="diag-group"><p class="diag-group-label">${escapeHtml(g.label)}</p><div class="diag-group-options">${st.options.filter((o) => o.group === g.id).map(optionHtml).join("")}</div></div>`)
        .join("");
    } else {
      $("#diagOptions").innerHTML = st.options.map(optionHtml).join("");
    }
    $("#diagKeywordWrap").hidden = !st.multi;
    $("#diagBack").hidden = step === 0;
    $("#diagNext").textContent = step === STEPS.length - 1 ? "結果を見る" : "次へ";
    $("#diagNext").disabled = !isAnswered(st);
  }

  function goStep(n) {
    step = n;
    renderStep();
    // 質問が変わったら上に戻す(選択肢が少ない質問で、下の空いたところを触らないように)
    scrollDiagTop();
    $("#diagQuestion").focus({ preventScroll: true });
  }

  // fresh: 「紹介診断をはじめる」から開いたときは、前の相談・診断の結果ではなく、はじめから
  function openDiag(fresh) {
    $("#diagOverlay").hidden = false;
    document.body.style.overflow = "hidden";
    if (scores && fresh !== true) {
      $("#diagIntro").hidden = true;
      $("#diagWizard").hidden = true;
      $("#diagResults").hidden = false;
      $("#diagResults .diag-title").focus({ preventScroll: true });
    } else {
      startDiagnosis();
    }
  }

  function closeDiag() {
    $("#diagOverlay").hidden = true;
    document.body.style.overflow = "";
  }

  function scrollDiagTop() {
    $("#diagOverlay").scrollTop = 0;
  }

  function startDiagnosis() {
    answers.topics = new Set();
    answers.need = null;
    answers.say = null;
    answers.methods = new Set();
    answers.anyTopic = false;
    answers.topicGroups = [];
    answers.consult = null;
    answers.keyword = "";
    answers.who = null;
    Object.assign(answers, SKIPPED);
    $("#diagKeyword").value = "";
    $("#diagIntro").hidden = true;
    $("#diagResults").hidden = true;
    $("#diagWizard").hidden = false;
    goStep(0);
    scrollDiagTop();
  }

  // 検索の結果に出た人を記録する(管理者のダッシュボードと、本人の「数字」に出る)。失敗しても画面は止めない
  let missTimer = null;
  function logSearch(kind, ids) {
    try { AuthApi.call("logSearch", { kind, shown: ids.slice(0, 10) }).catch(() => {}); } catch { /* noop */ }
  }

  function showResults(fromRestore) {
    answers.keyword = $("#diagKeyword").value.trim();
    computeScores();

    const need = needOf();
    const summary = answers.consult ? [
      ...answers.consult.groups.map((g) => g.label),
      answers.who === "unknown" ? null : whoLabel(answers.who),
      answers.industry === "unknown" ? null : labelOf(INDUSTRIES, answers.industry),
      labelOf(AREAS, answers.area),
    ].filter(Boolean) : [
      need && need.methods ? need.label : null,
      ...(need && need.id === "say" ? [] : need && need.methods
        ? (answers.anyTopic ? ["方法はおまかせ"] : [...answers.methods].sort((a, b) => a - b).map((i) => need.methods[i].label))
        : [...answers.topics].map((t) => labelOf(TOPICS, t))),
      answers.who === "unknown" ? null : whoLabel(answers.who),
      answers.industry === "unknown" ? null : labelOf(INDUSTRIES, answers.industry),
      answers.area === "any" ? null : labelOf(AREAS, answers.area),
      answers.meeting === "any" ? null : labelOf(MEETINGS, answers.meeting),
      answers.keyword ? `「${answers.keyword}」` : null,
    ].filter(Boolean);
    $("#diagSummary").innerHTML = summary.map((s) => `<span>${escapeHtml(s)}</span>`).join("");

    // 自分も候補に出す(自分の仕事に合う相談だとわかるように。「あなた」の印を付け、紹介の記録は出さない)
    const ranked = RefScoring.rankMembers(members, answers);
    lastRanked = ranked;
    if (!fromRestore) logSearch(answers.consult ? "consult" : "diag", ranked.map((x) => x.m.id));
    renderTeam();
    $("#diagCopyTop").hidden = ranked.length < 2;
    $("#diagCopyTop").textContent = `上位${Math.min(3, ranked.length)}名をまとめてコピー`;
    saveDiagnosis();

    $("#diagRanking").innerHTML = ranked.length
      ? ranked
          .map(({ m, sc }, i) => `
        <li class="rank-item">
          <span class="rank-no">${i + 1}</span>
          <span class="rank-name">${escapeHtml(m.name)}${m.id === myMemberId ? ' <span class="ref-tag me">あなた</span>' : ""}</span>
          <span class="rank-score" title="一致度 ${sc.score}%"><strong>${sc.score}%</strong><small>${bandOf(sc.score)}</small></span>
          <span class="rank-company">${roleMark(m.id, true)}${escapeHtml(m.company)}・${escapeHtml(m.category)}</span>
          <span class="rank-bar"><span style="width:${sc.score}%"></span></span>
          <span class="rank-reasons">${sc.reasons.slice(0, 4).map((r) => `<span>${escapeHtml(r)}</span>`).join("")}</span>
          <span class="rank-actions">
            <button type="button" class="ref-btn is-main" data-copy="${m.id}">紹介文をコピー</button>
            <button type="button" class="ref-btn ghost" data-ask="${m.id}">打診文をコピー</button>
            ${m.id !== myMemberId ? `<a class="ref-btn ghost" href="${escapeHtml(recordHref(m.id))}">紹介を記録</a>` : ""}
            <button type="button" class="ref-btn ghost" data-goto="${m.id}">詳細・資料を見る</button>
          </span>
        </li>`)
          .join("")
      : '<p class="diag-empty">一致度の高いメンバーが見つかりませんでした。方法を「まだ分からない」にするか、会い方を「どちらでもよい」にして再診断してみてください。</p>';

    // 見つからなかったときは「一致度順に表示」を出さない。相談から来たときは「紹介診断で探す」と書く
    $("#diagSortList").hidden = !ranked.length;
    $("#diagRetry").textContent = answers.consult ? "質問に答えて探す(紹介診断)" : "もう一度診断する";
    if (!ranked.length && answers.consult) {
      $("#diagRanking").innerHTML = '<p class="diag-empty">この相談に合うメンバーが見つかりませんでした。別の言い方(たとえば「ホームページ」「採用」「税金」など)で探すか、質問に答えて探してみてください。BT-EX5 にいない仕事なら、知り合いの方をビジターとして招待すると喜ばれます。</p>';
    }

    $("#diagWizard").hidden = true;
    $("#diagResults").hidden = false;
    $("#diagResults .diag-title").setAttribute("tabindex", "-1");
    $("#diagResults .diag-title").focus({ preventScroll: true });
    scrollDiagTop();
    renderList();
  }

  // ---------- 相談アシスタント(文章・音声で入れた相談から探す) ----------
  let lastTeam = [];
  function renderTeam() {
    const box = $("#diagTeam");
    lastTeam = answers.consult ? RefConsult.team(members, answers.consult, answers) : [];
    box.hidden = lastTeam.length < 2;
    if (box.hidden) { box.innerHTML = ""; return; }
    box.innerHTML = `
      <h3 class="diag-team-title">この組み合わせで、まとめて解決できます</h3>
      <ul class="diag-team-list">${lastTeam.map((x) => `
        <li><span class="diag-team-need">${escapeHtml(x.group.label)}</span>
          <button type="button" class="diag-team-name" data-goto="${x.m.id}">${escapeHtml(x.m.name)}</button>
          <span class="diag-team-sub">${escapeHtml(mainTags(x.m, 3, x.group.topics).join("・"))}</span></li>`).join("")}
      </ul>
      <button type="button" class="diag-sort" id="diagCopyTeam">チームの紹介文をコピー</button>`;
  }
  function teamText() {
    const lines = ["【ご紹介】", `ご相談の内容(${answers.consult.groups.map((g) => g.label).join("、")})に合わせて、BT-EX5のメンバーをご紹介します。`];
    lastTeam.forEach((x) => {
      lines.push("", `■ ${x.group.label}:${x.m.name}さん${x.m.company ? `(${x.m.company})` : ""}`);
      if (x.m.business) lines.push(`   ${shortText(refPlain(x.m.business), 70)}`);
      if (x.m.offer) lines.push(`   紹介特典:${x.m.offer}`);
    });
    lines.push("", "それぞれおつなぎできますので、気になる方を教えてください。");
    return lines.join("\n");
  }

  function runConsult() {
    const text = $("#csText").value.trim();
    const note = $("#csNote");
    if (!text) { note.textContent = "相談の内容を入れてください。"; $("#csText").focus(); return; }
    const a = RefConsult.analyze(text);
    if (!a.groups.length) {
      // 読み取れなかった相談は運営に届ける(言葉の辞書を足すため)
      try { AuthApi.call("logSearch", { kind: "consult", miss: true, text }).catch(() => {}); } catch { /* noop */ }
      note.textContent = "困りごとを読み取れませんでした。「集客に困っている」「税理士を探している」のように、したいこと・困っていることを入れてください。";
      return;
    }
    note.textContent = "";
    Object.assign(answers, RefConsult.toAnswers(a), { consult: a });
    $("#diagKeyword").value = answers.keyword;
    $("#diagOverlay").hidden = false;
    document.body.style.overflow = "hidden";
    $("#diagIntro").hidden = true;
    showResults();
    // 合う人がいないジャンルは、迎えたい業種として案内する
    if (!lastRanked.length) {
      $("#diagRanking").innerHTML = `<p class="diag-empty">この相談(${escapeHtml(a.groups.map((g) => g.label).join("、"))})に対応できるメンバーは、まだいません。<br><a href="../teams/">全体分析の「BT-EX5 に必要な業種」</a>から、知り合いを誘う文を送れます。</p>`;
    }
  }

  // 音声入力(対応しているブラウザだけ)
  function setupMic() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const btn = $("#csMic");
    if (!SR) return;
    btn.hidden = false;
    // ブラウザは、しばらく黙ると聞き取りを自動で終える。ボタンでこちらが止めるまで、
    // 終わるたびに聞き取りをつなぎ直して続ける(聞き取った文はつなげて残す)
    let rec = null;
    let listening = false;
    let base = "";      // つなぎ直す前までに確定した文
    let session = "";   // いまの聞き取りで聞こえている文
    let quickEnds = 0;  // すぐ終わってしまう(マイクが使えないなど)ときに、つなぎ直しを止めるため
    let startedAt = 0;
    let heard = "";     // いまの聞き取りのうち、手で直す前に聞こえていた分(二重に入れない)
    const setText = () => { $("#csText").value = [base, session].filter(Boolean).join(" "); };
    // 聞いている間に手で直したら、その文を土台にして続ける
    $("#csText").addEventListener("input", () => {
      if (!listening) return;
      base = $("#csText").value.trim();
      heard += session;
      session = "";
    });
    const stopUi = (note) => {
      listening = false;
      rec = null;
      btn.setAttribute("aria-pressed", "false");
      btn.querySelector("span").textContent = "話して入力";
      $("#csNote").textContent = note || "";
    };
    const startSession = () => {
      rec = new SR();
      rec.lang = "ja-JP";
      rec.interimResults = true;
      rec.continuous = true;
      session = "";
      heard = "";
      rec.onresult = (e) => {
        const all = [...e.results].map((r) => r[0].transcript).join("");
        session = heard && all.startsWith(heard) ? all.slice(heard.length).trim() : all;
        setText();
      };
      rec.onerror = (e) => {
        // 黙っていた・通信が切れたなどは、つなぎ直して続ける。マイクが使えないときだけ止める
        if (["not-allowed", "service-not-allowed", "audio-capture"].includes(e.error)) {
          listening = false;
          $("#csNote").dataset.error = e.error === "audio-capture" ? "マイクが見つかりません。マイクをつないでから、もう一度押してください。" : "マイクの使用が許可されていません。ブラウザの設定で許可してください。";
        }
      };
      rec.onend = () => {
        if (session) base = [base, session].filter(Boolean).join(" ");
        session = "";
        quickEnds = Date.now() - startedAt < 1500 ? quickEnds + 1 : 0;
        if (listening && quickEnds < 5) {
          startedAt = Date.now();
          try { startSession(); return; } catch { /* 下で止める */ }
        }
        const note = $("#csNote").dataset.error || (listening ? "聞き取りが止まりました。もう一度押すと続けられます。" : "");
        delete $("#csNote").dataset.error;
        stopUi(note);
      };
      rec.start();
    };
    btn.addEventListener("click", () => {
      if (listening) {
        // こちらが止めたときだけ終わる
        listening = false;
        if (rec) rec.stop();
        else stopUi();
        return;
      }
      listening = true;
      quickEnds = 0;
      startedAt = Date.now();
      base = $("#csText").value.trim();
      btn.setAttribute("aria-pressed", "true");
      btn.querySelector("span").textContent = "聞いています…(押すと止める)";
      $("#csNote").textContent = "相談の内容を話してください。止めるまで聞き取りを続けます。";
      try { startSession(); } catch { stopUi("音声入力を始められませんでした。もう一度お試しください。"); }
    });
  }

  // 診断の結果はこのタブを閉じるまで残す(再読み込みしても「紹介診断」を開くと前回の結果が出る)
  let lastRanked = [];
  const DIAG_KEY = "btex5-last-diagnosis";
  function saveDiagnosis() {
    try {
      sessionStorage.setItem(DIAG_KEY, JSON.stringify({ ...answers, methods: [...answers.methods], topics: [...answers.topics] }));
    } catch { /* 保存できなくても動かす */ }
  }
  function restoreDiagnosis() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(DIAG_KEY) || "null");
      if (!saved || (!saved.need && !saved.consult)) return false;
      Object.assign(answers, saved, { methods: new Set(saved.methods || []), topics: new Set(saved.topics || []) });
      if (answers.consult) return true; // 相談アシスタントの結果
      Object.assign(answers, SKIPPED); // なくした質問(業種・エリア・会い方)の前の答えは使わない
      if (answers.need === "say" ? !sayOf(answers.say) : !REF_NEEDS.some((n) => n.id === answers.need)) return false;
      syncTopics();
      return true;
    } catch { return false; }
  }

  function openFromHash() {
    let hash = location.hash;
    try {
      if (!hash) hash = sessionStorage.getItem("btex5-pending-hash") || "";
      sessionStorage.removeItem("btex5-pending-hash");
    } catch { /* noop */ }
    // #diag はマイページなどから「紹介診断をはじめる」で来たとき
    if (hash === "#diag") {
      history.replaceState(null, "", location.pathname);
      openDiag(true);
      return;
    }
    // #ask=… は会員アプリのホームの「紹介先を探す」から来たとき(入れた相談でそのまま探す)
    const am = /^#ask=(.*)$/.exec(hash);
    if (am) {
      history.replaceState(null, "", location.pathname);
      let q = "";
      try { q = decodeURIComponent(am[1]).trim().slice(0, 600); } catch { q = ""; }
      if (q) { $("#csText").value = q; runConsult(); }
      return;
    }
    const mm = /^#member=([\w-]+)(?:&back=([^&#]*))?$/.exec(hash);
    if (mm && members.some((m) => m.id === mm[1])) {
      // 戻り先は会員アプリの中の画面だけ(文字の種類と長さを限る)
      let back = "";
      try { back = mm[2] ? decodeURIComponent(mm[2]) : ""; } catch { back = ""; }
      detailBack = /^[a-z][\w\/?=&.%-]{0,199}$/.test(back) ? back : "";
      gotoCard(mm[1]);
      openDetail(mm[1]);
    }
  }

  function onOptionClick(id) {
    const st = STEPS[step];
    if (st.multi && !byGenreList()) {
      // 方法: 「まだ分からない」とほかの方法は同時に選ばない
      if (id === "any") {
        answers.anyTopic = !answers.anyTopic;
        if (answers.anyTopic) answers.methods.clear();
      } else {
        const i = Number(id.slice(1));
        if (answers.methods.has(i)) answers.methods.delete(i);
        else answers.methods.add(i);
        answers.anyTopic = false;
      }
      syncTopics();
      renderStep();
      return;
    }
    if (st.multi) {
      if (answers.topics.has(id)) answers.topics.delete(id);
      else answers.topics.add(id);
      renderStep();
      return;
    }
    if (st.key === "need" && id.startsWith("say:")) {
      // 相手の言葉: その言葉のジャンルとキーワードで探す(「方法」の質問はとばす)
      const p = sayOf(id.slice(4));
      if (!p) return;
      answers.need = "say";
      answers.say = id.slice(4);
      answers.methods = new Set([0]);
      answers.anyTopic = false;
      syncTopics();
      $("#diagKeyword").value = p.keyword || "";
      renderStep();
      return;
    }
    if (st.key === "need" && answers.need !== id) {
      // 困りごとを変えたら、選んでいた方法はリセット(言葉で入ったキーワードも消す)
      if (answers.need === "say") $("#diagKeyword").value = "";
      answers.say = null;
      answers.need = id;
      answers.methods = new Set();
      answers.anyTopic = false;
      answers.topics = new Set();
      answers.topicGroups = [];
    }
    // どの質問も、選んだあとに「次へ」で進む(勝手に次へ進まない)
    answers[st.key] = id;
    renderStep();
  }

  function gotoCard(id) {
    closeDiag();
    filter.category = "all";
    filter.area = "all";
    filter.search = "";
    filter.topic = "all";
    $("#refSearch").value = "";
    $("#topicSelect").value = "all";
    renderChips();
    renderList();
    const card = document.getElementById(`member-${id}`);
    if (!card) return;
    card.scrollIntoView({ behavior: "smooth", block: "start" });
    card.classList.add("is-highlight");
    setTimeout(() => card.classList.remove("is-highlight"), 2200);
  }

  // ---------- 自分の情報の記入状況 ----------
  function renderNudge() {
    const me = members.find((m) => m.id === myMemberId);
    const missing = me ? missingProfileItems(me).filter((it) => it.key !== "customers" && it.key !== "offer").map((it) => it.label) : [];
    $("#profileNudge").hidden = !missing.length;
    $("#profileNudgeItems").textContent = `未入力:${missing.join("・")}。入力すると紹介されやすくなります。`;
  }

  // ---------- イベント ----------
  document.addEventListener("click", async (e) => {
    const t = e.target;

    const cat = t.closest("[data-category]");
    if (cat) { filter.category = cat.dataset.category; renderChips(); renderList(); return; }

    if (t.closest("[data-offer]")) { filter.offer = !filter.offer; renderChips(); renderList(); return; }

    const area = t.closest("[data-area]");
    if (area) { filter.area = area.dataset.area; renderChips(); renderList(); return; }

    const opt = t.closest("[data-opt]");
    if (opt) { onOptionClick(opt.dataset.opt); return; }

    const copyBtn = t.closest("[data-copy]");
    if (copyBtn) {
      const m = members.find((x) => x.id === copyBtn.dataset.copy);
      const ok = await copyText(introText(m));
      toast(ok ? "紹介文をコピーしました" : "コピーできませんでした");
      return;
    }
    // メンバーのリンクを共有(開いた人はログインのあと、その人の詳細が開く。メンバーだけが見られる)
    const shareBtn = t.closest("[data-share-member]");
    if (shareBtn) {
      const m = members.find((x) => x.id === shareBtn.dataset.shareMember);
      const url = new URL(`./#member=${encodeURIComponent(m.id)}`, location.href).href;
      const text = `BT-EX5 の ${m.name}さん(${m.company || m.category || ""})\n${url}`;
      if (navigator.share) {
        try { await navigator.share({ title: `${m.name}さん`, text, url }); return; }
        catch (err) { if (err && err.name === "AbortError") return; /* 共有できなければコピーにする */ }
      }
      const ok = await copyText(text);
      toast(ok ? `${m.name}さんのリンクをコピーしました(メンバーだけが開けます)` : "コピーできませんでした");
      return;
    }
    const askBtn = t.closest("[data-ask]");
    if (askBtn) {
      const m = members.find((x) => x.id === askBtn.dataset.ask);
      const ok = await copyText(askText(m));
      toast(ok ? `${m.name}さんへの打診文をコピーしました` : "コピーできませんでした");
      return;
    }

    // ジャンルのタグ: そのジャンルで探す(詳細から押したときは詳細を閉じる)
    const genreBtn = t.closest("[data-genre]");
    if (genreBtn) {
      if (!$("#detailOverlay").hidden) closeDetail();
      sortByScore = false;
      filter.topic = genreBtn.dataset.genre;
      // ジャンル全体を見せる(キーワードとの掛け合わせで0人にならないように)
      filter.search = "";
      $("#refSearch").value = "";
      renderTopicSelect();
      renderList();
      $("#refList").scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }

    const favBtn = t.closest("[data-fav]");
    if (favBtn) {
      const id = favBtn.dataset.fav;
      if (favs.has(id)) favs.delete(id); else favs.add(id);
      saveFavs();
      if (filter.fav && !favs.size) filter.fav = false;
      renderList();
      toast(favs.has(id) ? "お気に入りに追加しました" : "お気に入りから外しました");
      return;
    }

    // 資料を大きく見る(写真・PDF)。ほかの資料・リンクは今までどおり新しいタブで開く
    const galBtn = t.closest("[data-gal]");
    if (galBtn) { openGallery(galBtn.dataset.gal, Number(galBtn.dataset.galAt)); return; }
    const viewLink = t.closest("[data-view]");
    if (viewLink && !(e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1)) {
      if (openViewer(viewLink.dataset.view, Number(viewLink.dataset.viewAt))) { e.preventDefault(); return; }
    }

    const detailBtn = t.closest("[data-detail]");
    if (detailBtn) { openDetail(detailBtn.dataset.detail); return; }
    if (t.closest("[data-close-detail]")) { closeDetail(); return; }

    const gotoBtn = t.closest("[data-goto]");
    if (gotoBtn) { gotoCard(gotoBtn.dataset.goto); return; }
  });

  document.querySelectorAll("[data-open-diag]").forEach((b) => b.addEventListener("click", () => openDiag(true)));
  // 見つからなかったときの次の一手
  $("#refList").addEventListener("click", (e) => {
    if (e.target.closest("[data-open-diag-fresh]")) { openDiag(true); return; }
    if (e.target.closest("[data-empty-consult]")) {
      const box = $("#csText");
      if (box) { if (!box.value.trim() && filter.search) box.value = filter.search; box.scrollIntoView({ behavior: "smooth", block: "center" }); setTimeout(() => box.focus({ preventScroll: true }), 300); }
    }
  });
  $("#diagClose").addEventListener("click", closeDiag);
  $("#detailClose").addEventListener("click", closeDetail);
  $("#detailOverlay").addEventListener("click", (e) => { if (e.target.id === "detailOverlay") closeDetail(); });
  // 回答中は枠の外を触っても閉じない(閉じるのは × だけ)。結果の画面では枠の外で閉じる
  $("#diagOverlay").addEventListener("click", (e) => {
    if (e.target.id === "diagOverlay" && $("#diagWizard").hidden) closeDiag();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!$("#detailOverlay").hidden) closeDetail();
    else if (!$("#diagOverlay").hidden && $("#diagWizard").hidden) closeDiag();
  });
  $("#diagStart").addEventListener("click", startDiagnosis);
  $("#diagRetry").addEventListener("click", startDiagnosis);
  $("#csGo").addEventListener("click", runConsult);
  $("#csText").addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) runConsult(); });
  document.addEventListener("click", async (e) => {
    if (!e.target.closest("#diagCopyTeam")) return;
    const ok = await copyText(teamText());
    toast(ok ? "チームの紹介文をコピーしました" : "コピーできませんでした");
  });
  setupMic();
  $("#diagCopyTop").addEventListener("click", async () => {
    const ok = await copyText(topIntroText(lastRanked.slice(0, 3)));
    toast(ok ? "上位の候補をまとめてコピーしました" : "コピーできませんでした");
  });
  $("#diagBack").addEventListener("click", () => { if (step > 0) goStep(stepAfter(step, -1)); });
  $("#diagNext").addEventListener("click", () => {
    if (!isAnswered(STEPS[step])) return;
    if (step === STEPS.length - 1) showResults();
    else goStep(stepAfter(step, 1));
  });
  // 相手のタイプの目盛り: 動かしている間は画面を作り直さずに、選んだものだけ書きかえる(つまみが離れないように)
  function setWho(i) {
    const x = REF_WHO_SCALE[i];
    if (!x) return;
    answers.who = x.id;
    const range = $("#diagWho");
    if (range) { range.value = String(i); range.setAttribute("aria-valuetext", x.label); }
    const box = range && range.closest(".diag-scale");
    if (box) box.classList.remove("is-unset");
    document.querySelectorAll(".diag-scale-label").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.who) === i)));
    const unknownBtn = document.querySelector(".diag-scale-unknown");
    if (unknownBtn) unknownBtn.setAttribute("aria-pressed", "false");
    const now = document.querySelector(".diag-scale-now");
    if (now) now.innerHTML = `いま:<b>${escapeHtml(x.label)}</b>`;
    $("#diagNext").disabled = false;
  }
  ["input", "change", "click"].forEach((type) => document.addEventListener(type, (e) => {
    if (e.target && e.target.id === "diagWho") setWho(Number(e.target.value));
  }));
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-who]");
    if (b) setWho(Number(b.dataset.who));
  });
  $("#diagSortList").addEventListener("click", () => {
    closeDiag();
    sortByScore = true;
    filter.category = "all";
    filter.area = "all";
    filter.topic = "all";
    $("#topicSelect").value = "all";
    renderChips();
    renderList();
    $("#sortedBanner").scrollIntoView({ behavior: "smooth", block: "start" });
  });
  $("#clearSort").addEventListener("click", () => {
    if (sortByScore && scores) sortByScore = false;
    else { filter.topic = "all"; renderTopicSelect(); }
    renderList();
  });

  $("#clearFilters").addEventListener("click", clearFilters);
  $("#favFilter").addEventListener("click", () => { filter.fav = !filter.fav; renderList(); });
  // メモは入力するたびに保存(memoTimer は closeDetail でも使う)
  document.addEventListener("input", (e) => {
    const ta = e.target.closest("[data-memo]");
    if (!ta) return;
    clearTimeout(memoTimer);
    memoTimer = setTimeout(() => {
      saveMemo(ta.dataset.memo, ta.value);
      const st = $("#memoState");
      if (st) st.textContent = "保存しました";
    }, 400);
  });

  // パソコン: 「/」でキーワード検索へ
  document.addEventListener("keydown", (e) => {
    if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest("input, textarea, select, [contenteditable]")) return;
    if (!$("#detailOverlay").hidden || !$("#diagOverlay").hidden) return;
    e.preventDefault();
    $("#refSearch").focus();
    $("#refSearch").scrollIntoView({ behavior: "smooth", block: "center" });
  });

  // 長い一覧で上に戻るボタン
  const toTop = $("#toTop");
  window.addEventListener("scroll", () => { toTop.hidden = window.scrollY < 1200; }, { passive: true });
  toTop.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
  $("#topicSelect").addEventListener("change", (e) => {
    filter.topic = e.target.value;
    renderList();
  });

  $("#refSearch").addEventListener("input", (e) => {
    filter.search = e.target.value;
    renderList();
  });

  // ---------- 初期化(会員限定) ----------
  (async function init() {
    // ログイン前にメンバーのリンクを開いたときは、ログイン後に開けるように覚えておく
    try { if (/^#(member|ask)=/.test(location.hash)) sessionStorage.setItem("btex5-pending-hash", location.hash); } catch { /* noop */ }
    // 名簿は、ログインの確認と同時に取りに行く(順番に待たない)
    const MEMBERS_CACHE = "btex5-members-cache";
    const fresh = AuthApi.listReferralMembers(AuthSession.getToken());
    const session = await AuthSession.guardPage({ next: "referral", loginPath: "../login/" });
    if (!session) return;
    myMemberId = session.memberId || "";
    loadFavs();
    loadMemos();
    // 前回の名簿(この端末の控え)があれば、それですぐに表示し、最新の名簿は届きしだい入れかえる
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem(MEMBERS_CACHE) || "null"); } catch { /* noop */ }
    const useCache = Array.isArray(cached) && cached.length > 0;
    const keep = (res) => { if (res.success) { try { localStorage.setItem(MEMBERS_CACHE, JSON.stringify(res.data.members)); } catch { /* noop */ } } };
    if (useCache) {
      members = viewerOrder(dailyOrder(refAliasPhotos(refMergeNewMembers(cached))));
      fresh.then((res) => {
        keep(res);
        if (!res.success || JSON.stringify(res.data.members) === JSON.stringify(cached)) return;
        members = viewerOrder(dailyOrder(refAliasPhotos(refMergeNewMembers(res.data.members))));
        renderNudge();
        renderPartners();
        renderChips();
        renderList();
        // 開いている詳細も、新しい内容で描き直す(プロフィールを直した直後に開いたときなど)。メモを書いている途中なら、そのまま
        const memoTa = $("#memoText");
        const openM = memoTa && !$("#detailOverlay").hidden && !viewer && document.activeElement !== memoTa ? members.find((x) => x.id === memoTa.dataset.memo) : null;
        if (openM) {
          const memoVal = memoTa.value, top = $("#detailOverlay").scrollTop;
          $("#detailBody").innerHTML = backLink() + detailHtml(openM);
          const again = $("#memoText");
          if (again) again.value = memoVal;
          loadGallery(openM.id);
          $("#detailOverlay").scrollTop = top;
        }
      });
    } else {
      const res = await fresh;
      keep(res);
      members = viewerOrder(dailyOrder(refAliasPhotos(refMergeNewMembers(res.success ? res.data.members : []))));
    }
    $("#communityLabel").textContent = COMMUNITY.label;
    // 業種・エリアの絞り込みは、広い画面では最初から開いておく
    $("#moreFilters").open = window.matchMedia("(min-width: 720px)").matches;
    $("#demoNote").hidden = AuthApi.isShared();
    renderNudge();
    renderPartners();
    renderTopicSelect();
    renderChips();
    renderList();
    // 前回の診断(このタブ)を戻す
    if (restoreDiagnosis()) { $("#diagKeyword").value = answers.keyword || ""; showResults(true); }
    document.documentElement.classList.remove("guard-pending");
    openFromHash();
    window.addEventListener("hashchange", openFromHash);
  })();
})();
