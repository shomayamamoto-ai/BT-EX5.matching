// ============================================
// 自分の情報を編集(会員本人)
// 保存はサーバー層の updateMyProfile が本人の行だけを書き換える
// (名前・所属チームは変えられない)
// ============================================

(function () {
  "use strict";

  const $ = (sel) => document.querySelector(sel);
  const form = $("#profileForm");
  // 1on1シートの項目
  const SHEET_FIELDS = ["strengths", "pitch", "ng", "goals", "personal"];
  let me = null;

  function escapeHtml(s) {
    // 入っていない値(null など)は「null」と出さず空にする
    return String(s === undefined || s === null ? "" : s).replace(/(?:null|undefined){2,}/g, "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  let toastTimer = null;
  function toast(msg) {
    const el = $("#refToast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2800);
  }

  function checkboxes(container, name, options) {
    const one = (o) => `<label><input type="checkbox" name="${name}" value="${escapeHtml(o.id)}"> ${escapeHtml(o.label)}</label>`;
    // ジャンル(話題)は数が多いので、まとまりごとに見出しをつける
    $(container).innerHTML = options === TOPICS && typeof TOPIC_GROUPS !== "undefined"
      ? TOPIC_GROUPS.map((g) => `<p class="adm-check-group">${escapeHtml(g.label)}</p>${options.filter((o) => o.group === g.id).map(one).join("")}`).join("")
      : options.map(one).join("");
  }

  function setupForm() {
    // 業種はまとまりごとに選べるようにする(どのまとまりにも入らない業種は最後に)
    const opt = (c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`;
    const grouped = REF_CATEGORY_GROUPS.flatMap((g) => g.categories);
    $("#fCategory").innerHTML = REF_CATEGORY_GROUPS.map((g) => `<optgroup label="${escapeHtml(g.label)}">${g.categories.map(opt).join("")}</optgroup>`).join("")
      + REF_CATEGORIES.filter((c) => !grouped.includes(c)).map(opt).join("");
    $("#fBase").innerHTML = REF_BASES.map((b) => `<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`).join("");
    checkboxes("#fTopics", "topics", TOPICS);
    checkboxes("#fTargets", "targets", [{ id: "any", label: "業種を問わない" }, ...INDUSTRIES]);
    checkboxes("#fProspects", "prospects", PROSPECTS);
  }

  function fill(m) {
    ["kana", "company", "category", "base", "business", "customers", "offer", "selfIntro", "note", "wants", "face", "online", ...SHEET_FIELDS].forEach((k) => {
      form.elements[k].value = m[k] || "";
    });
    if (!form.elements.online.value) form.elements.online.value = "unknown";
    form.elements.triggers.value = (m.triggers || []).join("\n");
    for (let i = 1; i <= 5; i++) form.elements[`wantsRank${i}`].value = (m.wantsRank || [])[i - 1] || "";
    LinksEditor.mount($("#fLinks"), m.links || []);
    ["faceAreas", "topics", "targets", "prospects"].forEach((k) => {
      form.querySelectorAll(`input[name="${k}"]`).forEach((cb) => { cb.checked = (m[k] || []).includes(cb.value); });
    });
    Rich.refresh();
  }

  function readForm() {
    const v = (k) => form.elements[k].value.trim();
    const checked = (k) => [...form.querySelectorAll(`input[name="${k}"]:checked`)].map((cb) => cb.value);
    return {
      kana: v("kana"),
      company: v("company"),
      category: v("category"),
      base: v("base"),
      business: v("business"),
      customers: v("customers"),
      offer: v("offer"),
      selfIntro: v("selfIntro"),
      note: v("note"),
      wants: v("wants"),
      wantsRank: [1, 2, 3, 4, 5].map((i) => v(`wantsRank${i}`)).filter(Boolean),
      triggers: form.elements.triggers.value.split(/\r?\n/).map((t) => t.replace(/^[「『]|[」』]$/g, "").trim()).filter(Boolean),
      face: v("face"),
      faceAreas: checked("faceAreas"),
      online: v("online"),
      // ジャンルは登録してあった順(主な仕事が先)を保ち、新しく選んだものを後ろに足す
      topics: ((picked, before) => [...before.filter((t) => picked.includes(t)), ...picked.filter((t) => !before.includes(t))])(checked("topics"), (me && me.topics) || []),
      targets: checked("targets"),
      prospects: checked("prospects"),
      links: LinksEditor.read($("#fLinks")).links,
      ...Object.fromEntries(SHEET_FIELDS.map((k) => [k, v(k)])),
    };
  }

  // 紹介に効く項目の記入状況(referral/data.js の PROFILE_ITEMS と、診断用の話題)
  // jump: まだの項目を押したときに移動する入力欄
  const JUMP = { range: "#pfRange", wants: 'textarea[name="wants"]', business: 'textarea[name="business"]', triggers: 'textarea[name="triggers"]', customers: 'textarea[name="customers"]', offer: 'textarea[name="offer"]' };
  const CHECKS = [
    ...PROFILE_ITEMS.map((it) => ({ label: it.key === "triggers" ? `${it.label}(3つ以上)` : it.label, ok: it.ok, jump: JUMP[it.key] })),
    { label: "できること(ジャンル)", ok: (p) => p.topics.length > 0, jump: "#pfDiag" },
  ];

  function renderProgress() {
    const p = readForm();
    const done = CHECKS.filter((c) => c.ok(p)).length;
    const pct = Math.round((done / CHECKS.length) * 100);
    $("#profPercent").textContent = `${pct}%`;
    $("#profBar").style.width = `${pct}%`;
    $("#profTodo").innerHTML = CHECKS
      .map((c, i) => `<li class="${c.ok(p) ? "is-done" : ""}">${c.ok(p) ? escapeHtml(c.label) : `<button type="button" data-jump="${i}">${escapeHtml(c.label)}</button>`}</li>`)
      .join("");
    $("#topicCount").textContent = `(${p.topics.length}個選択中)`;
    // 「こんな話が出たら」は 40個・1つ40文字まで(こえているときは保存の前に知らせる)
    const trig = form.querySelector('textarea[name="triggers"]');
    const lines = trig.value.split("\n").map((x) => x.trim()).filter(Boolean);
    const long = lines.filter((x) => x.length > 40).length;
    const cnt = $("#trigCount");
    cnt.textContent = `いま ${lines.length}個 / 40個まで・1つ40文字まで${lines.length > 40 ? "(40個までにしてください)" : ""}${long ? `(40文字をこえるものが ${long}個あります)` : ""}`;
    cnt.classList.toggle("is-over", lines.length > 24 || long > 0);
    renderDirty();
  }

  // 未保存の変更: 保存ボタンの横に出し、ページを離れるときは確認する
  let saved = "";
  const snapshot = () => JSON.stringify(readForm());
  const isDirty = () => !!saved && snapshot() !== saved;
  function renderDirty() { $("#profDirty").hidden = !isDirty(); }
  window.addEventListener("beforeunload", (e) => {
    if (isDirty()) { e.preventDefault(); e.returnValue = ""; }
  });

  // まだの項目を押すと、その入力欄へ移動する
  $("#profTodo").addEventListener("click", (e) => {
    const b = e.target.closest("[data-jump]");
    if (!b) return;
    const target = document.querySelector(CHECKS[Number(b.dataset.jump)].jump);
    if (!target) return;
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    const field = target.matches("textarea, input, select") ? target : target.querySelector("input, textarea, select");
    if (field) setTimeout(() => field.focus({ preventScroll: true }), 350);
  });

  form.addEventListener("input", renderProgress);
  form.addEventListener("change", renderProgress);

  // 保存できない理由は、下の保存ボタンのそばに出し、直す欄まで動かす(長いフォームの下に出しても気づけないため)
  function stop(message, field) {
    $("#profileError").textContent = message;
    toast(message);
    if (field) {
      field.scrollIntoView({ behavior: "smooth", block: "center" });
      const f = field.matches("input, textarea, select") ? field : field.querySelector("input, textarea, select");
      if (f) setTimeout(() => f.focus({ preventScroll: true }), 350);
    }
  }
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    $("#profileError").textContent = "";
    if (LinksEditor.read($("#fLinks")).error) {
      stop("資料・リンクの URL を確かめてください(https:// から始まる URL)。", $("#fLinks"));
      return;
    }
    const trig = form.querySelector('textarea[name="triggers"]');
    const tl = trig.value.split("\n").map((x) => x.trim()).filter(Boolean);
    if (tl.length > 40 || tl.some((x) => x.length > 40)) {
      stop("「こんな話が出たら」は 40個まで・1つ40文字までにしてください(このまま保存すると、こえた分が消えます)。", trig);
      return;
    }
    $("#profileSave").disabled = true;
    const res = await AuthApi.updateMyProfile(AuthSession.getToken(), readForm());
    $("#profileSave").disabled = false;
    if (!res.success) {
      stop(res.error.userMessage);
      return;
    }
    me = res.data.member;
    try {
      const cache = JSON.parse(localStorage.getItem("btex5-members-cache") || "null");
      if (Array.isArray(cache)) {
        const i = cache.findIndex((x) => x && x.id === me.id);
        if (i >= 0) { cache[i] = me; localStorage.setItem("btex5-members-cache", JSON.stringify(cache)); }
      }
    } catch { /* 控えがなければ何もしない */ }
    fill(me);
    saved = snapshot();
    renderProgress();
    toast("保存しました。紹介先早見表に反映されています");
  });

  // ============================================
  // 文字の飾り(《強調(赤)》【見出し】・箇条書き)
  // 保存するのはふつうの文字。《 》で囲んだところは赤い太字、【 】で囲んだところは太字の見出しとして
  // 早見表・プロフィールに出る(referral/data.js の refRichHtml)。入力欄の下に、どこが飾りかの色の帯を敷く
  // ============================================
  const Rich = (function () {
    const MARK = { em: ["《", "》", 300], h: ["【", "】", 80] };
    const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const eds = [];
    // 帯の写しは、入力欄と1文字もずれないように、そのままの文字で作る(null などを消すエスケープは使わない)
    const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    function backHtml(text) {
      return esc(text)
        .replace(/《([^《》\n]{1,300})》/g, '<mark class="is-em">《$1》</mark>')
        .replace(/【([^【】\n]{1,80})】/g, '<mark class="is-h">【$1】</mark>') + "\n";
    }
    const COPY = ["fontFamily", "fontSize", "fontWeight", "fontStyle", "fontStretch", "fontKerning", "fontFeatureSettings", "fontVariantLigatures", "fontVariantEastAsian",
      "letterSpacing", "wordSpacing", "lineHeight", "textTransform", "textIndent", "tabSize", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft"];
    function fit(ed) {
      const cs = getComputedStyle(ed.ta);
      COPY.forEach((k) => { ed.back.style[k] = cs[k]; });
      // iPhone の入力欄は、左右に消せない 3px の余白がある
      if (isIOS) {
        ed.back.style.paddingLeft = `${parseFloat(cs.paddingLeft) + 3}px`;
        ed.back.style.paddingRight = `${parseFloat(cs.paddingRight) + 3}px`;
      }
      // スクロールバーの分だけ狭くする(文字の折り返しの位置をそろえる)
      ed.back.style.width = `${ed.ta.clientWidth}px`;
      ed.back.style.height = `${ed.ta.clientHeight}px`;
      ed.back.scrollTop = ed.ta.scrollTop;
    }
    function draw(ed) {
      ed.back.innerHTML = backHtml(ed.ta.value);
      ed.back.scrollTop = ed.ta.scrollTop;
      const n = ed.ta.value.length, max = ed.ta.maxLength > 0 ? ed.ta.maxLength : 0;
      ed.count.textContent = max ? `${n} / ${max}文字` : `${n}文字`;
      ed.count.classList.toggle("is-over", max > 0 && n >= max);
      if (!ed.view.hidden) ed.view.innerHTML = view(ed.ta.value);
    }
    const view = (t) => (typeof refRichHtml === "function" ? refRichHtml(t) : esc(t));
    // 文字を置きかえる(元に戻す〔Ctrl+Z〕が効くように、できるだけ「入力」として入れる)
    function put(ed, start, end, text, selA, selB) {
      const ta = ed.ta;
      const max = ta.maxLength > 0 ? ta.maxLength : Infinity;
      if (ta.value.length - (end - start) + text.length > max) { toast(`${max}文字をこえるため、飾りをつけられません。文を少し短くしてください`); return false; }
      ta.focus({ preventScroll: true });
      ta.setSelectionRange(start, end);
      let done = false;
      try { done = text ? document.execCommand("insertText", false, text) : document.execCommand("delete"); } catch { done = false; }
      if (!done) {
        ta.setRangeText(text, start, end, "end");
        ta.dispatchEvent(new Event("input", { bubbles: true }));
      }
      ta.setSelectionRange(selA, selB);
      return true;
    }
    // 選んだ行(選んでいなければカーソルのある行)の始まりと終わり
    function lineRange(v, s, e) {
      const a = v.lastIndexOf("\n", s - 1) + 1;
      let b = v.indexOf("\n", e > s && v[e - 1] === "\n" ? e - 1 : e);
      if (b < 0) b = v.length;
      return [a, b];
    }
    function wrap(ed, kind) {
      const [L, R, lim] = MARK[kind];
      const ta = ed.ta, v = ta.value;
      let s = ta.selectionStart, e = ta.selectionEnd;
      if (s === e) {
        // 選んでいないとき: 見出しはその行を、強調はカーソルの位置に《》を入れる
        if (kind === "h" && v.slice(...lineRange(v, s, e)).trim()) { [s, e] = lineRange(v, s, e); }
        else { put(ed, s, e, L + R, s + 1, s + 1); return; }
      }
      // 選んだ文字の前後の空白・改行は飾りの外に出す
      while (s < e && /\s/.test(v[s])) s++;
      while (e > s && /\s/.test(v[e - 1])) e--;
      if (s === e) return;
      const sel = v.slice(s, e);
      // すでに飾ってあるところを選んだときは、飾りを外す
      if (sel.length >= 2 && sel[0] === L && sel[sel.length - 1] === R) { const inner = sel.slice(1, -1); put(ed, s, e, inner, s, s + inner.length); return; }
      if (v[s - 1] === L && v[e] === R) { put(ed, s - 1, e + 1, sel, s - 1, s - 1 + sel.length); return; }
      // 何行かにまたがるときは、行ごとに飾る(飾りは1行の中だけで効く)
      const clean = sel.split(L).join("").split(R).join("");
      let long = false;
      const out = clean.split("\n").map((ln) => {
        const m = ln.match(/^(\s*)(.*?)(\s*)$/);
        if (!m[2]) return ln;
        if (m[2].length > lim) long = true;
        return `${m[1]}${L}${m[2]}${R}${m[3]}`;
      }).join("\n");
      if (put(ed, s, e, out, s, s + out.length) && long) toast(kind === "h" ? "見出しは1行80文字までです。長い行は見出しになりません" : "強調は1か所300文字までです。長いところは強調されません");
    }
    function bullets(ed) {
      const ta = ed.ta, v = ta.value;
      const [a, b] = lineRange(v, ta.selectionStart, ta.selectionEnd);
      const lines = v.slice(a, b).split("\n");
      if (!lines.some((l) => l.trim())) { put(ed, ta.selectionStart, ta.selectionEnd, "・", ta.selectionStart + 1, ta.selectionStart + 1); return; }
      const all = lines.filter((l) => l.trim()).every((l) => /^\s*[・•●]/.test(l));
      const out = lines.map((l) => (!l.trim() ? l : all ? l.replace(/^(\s*)[・•●]\s*/, "$1") : `・${l.replace(/^\s+/, "")}`)).join("\n");
      put(ed, a, b, out, a, a + out.length);
    }
    function plain(ed) {
      const ta = ed.ta, v = ta.value;
      let s = ta.selectionStart, e = ta.selectionEnd;
      if (s === e) [s, e] = lineRange(v, s, e);
      const seg = v.slice(s, e);
      const out = seg.replace(/[《》【】]/g, "");
      if (out === seg) { toast(s === ta.selectionStart && e === ta.selectionEnd ? "選んだところに飾りはありません" : "この行に飾りはありません"); return; }
      put(ed, s, e, out, s, s + out.length);
    }
    function toggleView(ed, on) {
      ed.view.hidden = !on;
      ed.box.hidden = on;
      ed.viewBtn.setAttribute("aria-pressed", on ? "true" : "false");
      ed.viewBtn.textContent = on ? "編集にもどる" : "見え方を確認";
      ed.bar.querySelectorAll("[data-rt]:not([data-rt='view'])").forEach((b) => { b.disabled = on; });
      if (on) ed.view.innerHTML = view(ed.ta.value);
      else ed.ta.focus({ preventScroll: true });
    }
    function mount(ta) {
      const wrapEl = document.createElement("div");
      wrapEl.className = "rt-wrap";
      wrapEl.innerHTML = `
        <div class="rt-bar" role="toolbar" aria-label="文字の飾り">
          <button type="button" class="rt-btn" data-rt="h" title="選んだ行を太字の見出しにします(【 】で囲みます)"><b>【見出し】</b></button>
          <button type="button" class="rt-btn" data-rt="em" title="選んだ文字を赤い太字にします(《 》で囲みます)。Ctrl+B でも"><span class="rt-em">強調(赤)</span></button>
          <button type="button" class="rt-btn" data-rt="li" title="選んだ行の頭に「・」をつけます">・箇条書き</button>
          <span class="rt-sep" aria-hidden="true"></span>
          <button type="button" class="rt-btn" data-rt="plain" title="選んだところ(選んでいなければその行)の飾りを外します">飾りを外す</button>
          <button type="button" class="rt-btn is-view" data-rt="view" aria-pressed="false">見え方を確認</button>
        </div>
        <div class="rt-box"><div class="rt-back" aria-hidden="true"></div></div>
        <div class="rt-view" hidden></div>
        <div class="rt-foot"><span>文字を選んでからボタンを押します。<b>《 》</b>赤い太字・<b>【 】</b>見出し</span><span class="rt-count" aria-live="off"></span></div>`;
      ta.before(wrapEl);
      wrapEl.querySelector(".rt-box").append(ta);
      const ed = {
        ta, wrap: wrapEl, box: wrapEl.querySelector(".rt-box"), back: wrapEl.querySelector(".rt-back"),
        view: wrapEl.querySelector(".rt-view"), bar: wrapEl.querySelector(".rt-bar"), count: wrapEl.querySelector(".rt-count"),
        viewBtn: wrapEl.querySelector("[data-rt='view']"),
      };
      // ボタンを押しても入力欄から離れない(選んだ文字がそのまま残る)
      ed.bar.addEventListener("mousedown", (e) => { if (e.target.closest(".rt-btn")) e.preventDefault(); });
      ed.bar.addEventListener("click", (e) => {
        const b = e.target.closest("[data-rt]");
        if (!b || b.disabled) return;
        const k = b.dataset.rt;
        if (k === "view") { toggleView(ed, ed.view.hidden); return; }
        if (k === "h" || k === "em") wrap(ed, k);
        else if (k === "li") bullets(ed);
        else if (k === "plain") plain(ed);
      });
      ta.addEventListener("input", () => draw(ed));
      ta.addEventListener("scroll", () => { ed.back.scrollTop = ta.scrollTop; });
      ta.addEventListener("keydown", (e) => {
        if (e.isComposing) return;
        if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === "b" || e.key === "B")) { e.preventDefault(); wrap(ed, "em"); }
      });
      if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => fit(ed)).observe(ta);
      eds.push(ed);
      fit(ed);
      draw(ed);
      return ed;
    }
    function refresh() { eds.forEach((ed) => { fit(ed); draw(ed); }); }
    window.addEventListener("resize", () => eds.forEach(fit));
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(refresh).catch(() => {});
    return { mount, refresh };
  })();

  // ============================================
  // 顔写真(押すとすぐに入れかわる。保存ボタンはいらない)
  // ============================================
  const PHOTO_W = 300, PHOTO_H = 400, PHOTO_MAX = 46000;
  const photoKey = (id) => `btex5-photo-${id}`;
  const cachedPhoto = (id) => { try { return JSON.parse(localStorage.getItem(photoKey(id)) || "null"); } catch { return null; } };
  const keepPhoto = (id, rev, data) => { try { localStorage.setItem(photoKey(id), JSON.stringify({ rev, data })); } catch { /* 端末の容量がいっぱいなら覚えない */ } };
  const forgetPhoto = (id) => { try { localStorage.removeItem(photoKey(id)); } catch { /* noop */ } };
  const stockPhoto = (id) => (typeof REF_MEMBER_PHOTOS !== "undefined" && REF_MEMBER_PHOTOS[id] ? `../${REF_MEMBER_PHOTOS[id]}` : "");
  function showAvatar(src) {
    const el = $("#pfAvatar");
    el.textContent = me ? String(me.name || "?").replace(/\s/g, "").charAt(0) : "";
    if (!src) return;
    const img = new Image();
    img.alt = "";
    img.decoding = "async";
    img.onerror = () => img.remove();
    img.src = src;
    el.append(img);
  }
  async function loadPhoto() {
    const c = cachedPhoto(me.id);
    showAvatar((c && c.data) || stockPhoto(me.id));
    const r = await AuthApi.call("getPhotoRevs", {});
    if (!r.success) return;
    const rev = (r.data.revs || {})[me.id];
    $("#pfPhotoRemove").hidden = !rev;
    if (!rev) { if (c) forgetPhoto(me.id); showAvatar(stockPhoto(me.id)); return; }
    if (c && c.rev === rev) return;
    const p = await AuthApi.call("getPhotos", { ids: [me.id] });
    const got = p.success && p.data.photos && p.data.photos[me.id];
    if (got) { keepPhoto(me.id, got.rev, got.data); showAvatar(got.data); }
  }
  // 縦長(3:4)に切り抜き、小さな JPEG にする(顔は上のほうにあることが多いので、少し上寄りに切る)
  async function shrinkPhoto(file) {
    const img = await decodeImage(file);
    const r = PHOTO_W / PHOTO_H;
    let sw = img.width, sh = img.height, sx = 0, sy = 0;
    if (sw / sh > r) { const w = sh * r; sx = (sw - w) / 2; sw = w; } else { const hh = sw / r; sy = (sh - hh) * 0.3; sh = hh; }
    const cv = document.createElement("canvas");
    cv.width = PHOTO_W; cv.height = PHOTO_H;
    const g = cv.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, PHOTO_W, PHOTO_H);
    g.drawImage(img.src, sx, sy, sw, sh, 0, 0, PHOTO_W, PHOTO_H);
    img.done();
    for (let q = 0.86; q >= 0.4; q -= 0.08) {
      const data = cv.toDataURL("image/jpeg", q);
      if (data.length <= PHOTO_MAX) return data;
    }
    return null;
  }
  // 画像のファイルを読む(スマホの写真の向きもそのまま)
  async function decodeImage(file) {
    if (typeof createImageBitmap === "function") {
      try {
        const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
        return { src: bmp, width: bmp.width, height: bmp.height, done: () => { try { bmp.close(); } catch { /* noop */ } } };
      } catch { /* 下の読み方で */ }
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    try { await img.decode(); } catch (e) { URL.revokeObjectURL(url); throw e; }
    return { src: img, width: img.naturalWidth, height: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
  }
  function pickFile(multiple, onPick) {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.multiple = !!multiple;
    input.style.display = "none";
    input.addEventListener("change", () => { const files = [...(input.files || [])]; input.remove(); if (files.length) onPick(files); });
    document.body.append(input);
    input.click();
  }
  let photoBusy = false;
  $("#pfPhotoPick").addEventListener("click", () => {
    if (!me || photoBusy) return;
    pickFile(false, async ([file]) => {
      photoBusy = true;
      $("#pfAvatar").classList.add("is-busy");
      try {
        let data = null;
        try { data = await shrinkPhoto(file); } catch { data = null; }
        if (!data) { toast("この画像は読みこめませんでした。JPEG・PNG の写真でお試しください"); return; }
        const r = await AuthApi.call("setMyPhoto", { photo: data });
        if (!r.success) { toast(r.error.userMessage); return; }
        keepPhoto(me.id, r.data.rev, data);
        showAvatar(data);
        $("#pfPhotoRemove").hidden = false;
        toast("顔写真を変更しました");
      } finally { photoBusy = false; $("#pfAvatar").classList.remove("is-busy"); }
    });
  });
  $("#pfPhotoRemove").addEventListener("click", async () => {
    if (!me || photoBusy) return;
    if (!window.confirm(stockPhoto(me.id) ? "入れた顔写真を外しますか?(運営が用意した写真に戻ります)" : "顔写真を外しますか?")) return;
    photoBusy = true;
    const r = await AuthApi.call("setMyPhoto", { photo: "" });
    photoBusy = false;
    if (!r.success) { toast(r.error.userMessage); return; }
    forgetPhoto(me.id);
    showAvatar(stockPhoto(me.id));
    $("#pfPhotoRemove").hidden = true;
    toast("顔写真を外しました");
  });

  // ============================================
  // 画像(チラシ・作品・資料など。追加・削除・並べかえはすぐに保存)
  // ============================================
  const IMG_SIDE = 1600, IMG_CHARS = 420000, THUMB_SIDE = 320, THUMB_CHARS = 36000;
  let images = [], imgMax = 12, imgReady = false, imgBusy = false;
  const imgData = {};
  function imgState(msg, isError) {
    const el = $("#pfImgState");
    el.textContent = msg || "";
    el.classList.toggle("is-error", !!isError);
  }
  function renderImages() {
    const g = $("#pfGallery");
    g.innerHTML = images.map((im, i) => `
      <figure class="pe-img" data-id="${escapeHtml(im.id)}">
        <button type="button" class="pe-img-view" data-img-view="${i}" aria-label="${i + 1}枚目の画像を大きく見る">${im.thumb ? `<img src="${escapeHtml(im.thumb)}" alt="" loading="lazy" decoding="async">` : ""}</button>
        <figcaption class="pe-img-label">${escapeHtml(im.label || "")}</figcaption>
        <div class="pe-img-bar">
          <button type="button" data-img-move="-1" aria-label="${i + 1}枚目を前へ" title="前へ"${i === 0 ? " disabled" : ""}>←</button>
          <button type="button" data-img-move="1" aria-label="${i + 1}枚目を後ろへ" title="後ろへ"${i === images.length - 1 ? " disabled" : ""}>→</button>
          <button type="button" class="is-del" data-img-del aria-label="${i + 1}枚目を削除">削除</button>
        </div>
      </figure>`).join("");
    $("#pfImgCount").textContent = imgReady ? `いま ${images.length}枚 / ${imgMax}枚まで` : "";
    $("#pfImgAdd").disabled = !imgReady || imgBusy || images.length >= imgMax;
    // 小さな版がない画像(古い形)は、元の画像を読んで並べる
    images.forEach((im, i) => { if (!im.thumb) fullImage(im.id).then((d) => { const b = g.querySelector(`[data-img-view="${i}"]`); if (d && b && !b.querySelector("img")) b.innerHTML = `<img src="${escapeHtml(d)}" alt="">`; }); });
  }
  async function loadImages() {
    const r = await AuthApi.call("getMemberImages", { memberId: me.id });
    if (!r.success) {
      imgReady = false;
      renderImages();
      imgState(r.error && r.error.code === "INVALID_ACTION"
        ? "画像は、運営が共有サーバーを新しくしたあとで使えるようになります。"
        : r.error.userMessage, true);
      return;
    }
    images = r.data.images || [];
    imgMax = r.data.max || 12;
    imgReady = true;
    imgState("");
    renderImages();
  }
  // 元の大きさの画像(同じ画像を何度も取りに行かないよう、取りに行っている途中のものも覚える)
  function fullImage(id) {
    if (!imgData[id]) {
      imgData[id] = AuthApi.call("getMemberImage", { memberId: me.id, id })
        .then((r) => (r.success && r.data && r.data.data) || "")
        .catch(() => "")
        .then((d) => { if (!d) delete imgData[id]; return d; });
    }
    return imgData[id];
  }
  // 長い辺を IMG_SIDE までに縮め、JPEG にする(文字の多いチラシも読めるくらいの大きさ)
  async function shrinkImage(file) {
    const img = await decodeImage(file);
    try {
      const make = (side, limit, qs) => {
        const k = Math.min(1, side / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k));
        const cv = document.createElement("canvas");
        cv.width = w; cv.height = h;
        const g = cv.getContext("2d");
        g.fillStyle = "#fff"; g.fillRect(0, 0, w, h);
        g.drawImage(img.src, 0, 0, w, h);
        for (const q of qs) { const d = cv.toDataURL("image/jpeg", q); if (d.length <= limit) return { data: d, w, h }; }
        return null;
      };
      // 一覧に並べる小さな版: 正方形に切り抜く(縦長のチラシは題名のある上のほうを残す)
      const makeThumb = () => {
        const side = Math.min(img.width, img.height);
        const sx = (img.width - side) / 2, sy = (img.height - side) * 0.15;
        const t = Math.max(1, Math.round(Math.min(THUMB_SIDE, side)));
        const cv = document.createElement("canvas");
        cv.width = t; cv.height = t;
        const g = cv.getContext("2d");
        g.fillStyle = "#fff"; g.fillRect(0, 0, t, t);
        g.drawImage(img.src, sx, sy, side, side, 0, 0, t, t);
        for (const q of [0.8, 0.7, 0.6, 0.5]) { const d = cv.toDataURL("image/jpeg", q); if (d.length <= THUMB_CHARS) return d; }
        return "";
      };
      let full = null;
      for (let side = IMG_SIDE; side >= 800 && !full; side = Math.round(side * 0.8)) full = make(side, IMG_CHARS, [0.86, 0.8, 0.72, 0.64]);
      return full ? { ...full, thumb: makeThumb() } : null;
    } finally { img.done(); }
  }
  $("#pfImgAdd").addEventListener("click", () => {
    if (!me || !imgReady || imgBusy) return;
    pickFile(true, async (files) => {
      imgBusy = true;
      renderImages();
      let added = 0;
      try {
        for (let i = 0; i < files.length; i++) {
          if (images.length >= imgMax) { toast(`画像は${imgMax}枚までです。いらない画像を消してから足してください`); break; }
          imgState(`画像を入れています…(${i + 1} / ${files.length})`);
          let img = null;
          try { img = await shrinkImage(files[i]); } catch { img = null; }
          if (!img) { toast(`「${files[i].name}」は読みこめませんでした。JPEG・PNG の画像でお試しください`); continue; }
          const r = await AuthApi.call("addMyImage", { data: img.data, thumb: img.thumb, w: img.w, h: img.h, label: "" });
          if (!r.success) { toast(r.error.userMessage); break; }
          imgData[r.data.id] = Promise.resolve(img.data);
          images = r.data.images || images;
          added++;
          renderImages();
        }
      } finally {
        imgBusy = false;
        imgState(added ? `${added}枚の画像を入れました。早見表の詳細に出ています。` : "");
        renderImages();
      }
    });
  });
  $("#pfGallery").addEventListener("click", async (e) => {
    const fig = e.target.closest(".pe-img");
    if (!fig || imgBusy) return;
    const id = fig.dataset.id;
    const i = images.findIndex((x) => x.id === id);
    if (i < 0) return;
    if (e.target.closest("[data-img-view]")) { openLightbox(i); return; }
    const mv = e.target.closest("[data-img-move]");
    if (mv) {
      imgBusy = true;
      const r = await AuthApi.call("moveMyImage", { id, dir: Number(mv.dataset.imgMove) });
      imgBusy = false;
      if (!r.success) { toast(r.error.userMessage); return; }
      images = r.data.images || images;
      renderImages();
      const again = $("#pfGallery").querySelector(`[data-id="${CSS.escape(id)}"] [data-img-move="${mv.dataset.imgMove}"]`);
      if (again && !again.disabled) again.focus(); else { const v = $("#pfGallery").querySelector(`[data-id="${CSS.escape(id)}"] [data-img-view]`); if (v) v.focus(); }
      return;
    }
    if (e.target.closest("[data-img-del]")) {
      if (!window.confirm(`${i + 1}枚目の画像を削除しますか?(元に戻せません)`)) return;
      imgBusy = true;
      const r = await AuthApi.call("deleteMyImage", { id });
      imgBusy = false;
      if (!r.success) { toast(r.error.userMessage); return; }
      delete imgData[id];
      images = r.data.images || [];
      renderImages();
      imgState("画像を削除しました。");
    }
  });
  // 画像を大きく見る
  let lightbox = null;
  function openLightbox(i) {
    if (!lightbox) {
      lightbox = document.createElement("div");
      lightbox.className = "pe-lightbox";
      lightbox.setAttribute("role", "dialog");
      lightbox.setAttribute("aria-modal", "true");
      lightbox.setAttribute("aria-label", "画像");
      lightbox.innerHTML = `<div class="pe-lightbox-bar"><span class="pe-lightbox-count"></span><button type="button" class="pe-lightbox-close">とじる ✕</button></div><div class="pe-lightbox-body"></div>`;
      lightbox.addEventListener("click", (e) => { if (e.target.closest(".pe-lightbox-close") || e.target.classList.contains("pe-lightbox-body")) closeLightbox(); });
      document.addEventListener("keydown", (e) => {
        if (!lightbox || lightbox.hidden) return;
        if (e.key === "Escape") { e.preventDefault(); closeLightbox(); }
        else if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); showLightbox(lightbox.at + (e.key === "ArrowRight" ? 1 : -1)); }
      });
      document.body.append(lightbox);
    }
    lightbox.back = document.activeElement;
    lightbox.hidden = false;
    document.documentElement.style.overflow = "hidden";
    showLightbox(i);
    lightbox.querySelector(".pe-lightbox-close").focus({ preventScroll: true });
  }
  async function showLightbox(i) {
    if (!images.length) { closeLightbox(); return; }
    const at = (i + images.length) % images.length;
    lightbox.at = at;
    const im = images[at];
    lightbox.querySelector(".pe-lightbox-count").textContent = `${at + 1} / ${images.length}${im.label ? ` ・ ${im.label}` : ""}`;
    const body = lightbox.querySelector(".pe-lightbox-body");
    body.innerHTML = `<p class="pe-lightbox-wait">画像を読みこんでいます…</p>`;
    const d = await fullImage(im.id);
    if (lightbox.at !== at || lightbox.hidden) return;
    body.innerHTML = d ? `<img src="${escapeHtml(d)}" alt="">` : `<p class="pe-lightbox-wait">画像を読みこめませんでした。時間をおいて、もう一度お試しください。</p>`;
  }
  function closeLightbox() {
    if (!lightbox) return;
    lightbox.hidden = true;
    document.documentElement.style.overflow = "";
    if (lightbox.back && lightbox.back.focus) lightbox.back.focus({ preventScroll: true });
  }

  // ============================================
  // 基本情報: プロフィールページの URL・所属
  // ============================================
  function profileUrl() { return new URL(`../referral/#member=${encodeURIComponent(me.id)}`, location.href).href; }
  $("#pfUrlCopy").addEventListener("click", async () => {
    const url = $("#pfUrl").value;
    if (!url) return;
    try { await navigator.clipboard.writeText(url); toast("URL をコピーしました"); }
    catch { $("#pfUrl").select(); try { document.execCommand("copy"); toast("URL をコピーしました"); } catch { toast("URL を長押ししてコピーしてください"); } }
  });
  function fillBasics() {
    $("#pfName").value = me.name || "";
    $("#pfUrl").value = profileUrl();
    $("#pfUrlOpen").href = `../referral/#member=${encodeURIComponent(me.id)}`;
    const unit = typeof REF_UNIT_LABEL !== "undefined" ? REF_UNIT_LABEL : "BT-EX5";
    const team = me.team ? (/^(チーム|team)/i.test(String(me.team).trim()) ? me.team : `チーム ${me.team}`) : "";
    $("#pfUnit").innerHTML = [unit, team].filter(Boolean).map((t) => `<span class="pe-chip">${escapeHtml(t)}</span>`).join("");
  }

  // ============================================
  // アカウント: ログアウト
  // ============================================
  $("#pfLogout").addEventListener("click", async () => {
    if (isDirty() && !window.confirm("保存していない変更があります。保存せずにログアウトしますか?")) return;
    saved = ""; // ページを離れるときの確認を出さない
    try { if (typeof BtexPush !== "undefined" && BtexPush.disable) await BtexPush.disable(); } catch { /* noop */ }
    try { await AuthApi.logout(AuthSession.getToken()); } catch { /* noop */ }
    AuthSession.clearToken();
    location.replace("../login/");
  });

  // 文字の飾りの入力欄(事業内容・主なお客様・求める紹介・自己紹介文)
  form.querySelectorAll("textarea[data-rich]").forEach((ta) => Rich.mount(ta));

  (async function init() {
    const session = await AuthSession.guardPage({ next: "profile", loginPath: "../login/" });
    if (!session) return;
    const res = await AuthApi.listReferralMembers(AuthSession.getToken());
    me = res.success ? res.data.members.find((m) => m.id === session.memberId) : null;
    // 本人の依頼の書きかえ(共有サーバーに届く前でも、新しい書き方で編集・保存できるように)
    if (me && typeof refFixTexts === "function") refFixTexts([me]);
    setupForm();
    if (me) {
      $("#profName").textContent = me.name;
      fill(me);
      fillBasics();
      $("#profView").href = `../referral/#member=${encodeURIComponent(me.id)}`;
      loadPhoto().catch(() => {});
      loadImages().catch(() => imgState("画像の一覧を読みこめませんでした。時間をおいて開き直してください。", true));
    } else {
      $("#profileError").textContent = "名簿にあなたの情報が見つかりませんでした。運営者にご連絡ください。";
      $("#profileSave").disabled = true;
      ["#pfPhotoPick", "#pfImgAdd", "#pfUrlCopy"].forEach((sel) => { $(sel).disabled = true; });
    }
    saved = snapshot();
    renderProgress();
    document.documentElement.classList.remove("guard-pending");
    // 「ホームページ・SNS を追加・変更」(#pfLinks)などから来たときは、その欄へ
    if (/^#pf\w+$/.test(location.hash)) { const t = document.querySelector(location.hash); if (t) requestAnimationFrame(() => t.scrollIntoView({ block: "start" })); }
    if (me && typeof ProfileTransfer !== "undefined") {
      // お試し版: この端末で保存した内容を運営に送れるようにする
      $("#profSend").hidden = AuthApi.isShared();
      $("#profSendNote").hidden = AuthApi.isShared();
      // 共有サーバー: この端末に残っているお試し版の内容を送るか聞く
      ProfileTransfer.offerUpload(session, me);
    }
  })();

  // 運営に送る(LINE などで共有。共有できなければコピー)
  $("#profSendBtn").addEventListener("click", async () => {
    if (isDirty()) { toast("先に「保存する」を押してください"); return; }
    if (!me) return;
    const text = ProfileTransfer.message(me);
    if (navigator.share) {
      try { await navigator.share({ text, title: "BT-EX5 プロフィール" }); return; } catch (e) { if (e && e.name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(text); toast("コピーしました。LINE などで運営に送ってください"); }
    catch { window.prompt("この文をコピーして運営に送ってください", text); }
  });
})();
