// ============================================
// app/events.js — 予定(時計・カレンダー・定例会・出欠・出席コード・ビジター招待)
// 管理者は定例会の作成・受付(出席コード)・出欠一覧もここで行う
// ============================================

(function () {
  "use strict";
  const { h } = App;

  App.views.events = {
    title: "予定",
    autoRefresh: (parts) => parts[0] !== "manage" && parts[0] !== "detail",
    async render(el, parts, params) {
      if (parts[0] === "manage" && parts[1]) return renderManage(el, parts[1]);
      if (parts[0] === "detail" && parts[1]) return renderDetail(el, parts[1]);
      // 会場の QR コードで開いたとき(#events?checkin=1234): そのまま出席にする
      const qrCode = (params.get("checkin") || "").replace(/\D/g, "");
      if (qrCode.length === 4) {
        history.replaceState(null, "", "#events");
        const r = await App.api("checkIn", { code: qrCode });
        if (r) App.toast(`${r.event.title} に出席しました`);
      }
      // いちばん上: はじめての方へ・あなたのやること・おすすめの設定(以前のホームから)
      const todoTop = h("div", { class: "ev-todo" });
      el.append(todoTop);
      const todoP = App.renderHome ? App.renderHome(todoTop, [], new Set(["todo"])) : null;
      const d = await App.api("listEvents");
      if (!d) return;
      // ほかの運営が予定を足した・変えた、出欠が変わったときに、開いたままでも自動で出す
      App.liveWatch(el, () => App.api("listEvents", {}, { quiet: true }),
        (x) => x.events.map((e) => [e.id, e.date, e.start, e.end, e.title, e.kind, e.place, e.yesCount, e.myRsvp].join(",")).join("|"),
        "予定を更新しました");
      if (todoP) await todoP;
      eventMeta = { calendar: d.calendar };
      const upcoming = d.events.filter((e) => !e.past);
      const past = d.events.filter((e) => e.past).reverse();

      // 出席コード(今日の受付が開いているときは目立たせる)
      const open = upcoming.some((e) => e.checkInOpen && !e.attended);
      const venueSoon = upcoming.some((e) => !e.online && App.daysUntil(e.date, d.today) <= 1);
      const attendedN = past.filter((e) => e.attended).length;
      const lateN = past.filter((e) => e.late).length;
      const rate = past.length ? h("p", { class: "checkin-rate" }, `あなたの出席:${past.length}回中 ${attendedN}回(出席率 ${Math.round((attendedN / past.length) * 100)}%${lateN ? `・うち遅刻早退 ${lateN}回` : ""})`) : null;
      const checkBox = open || venueSoon
        ? h("section", { class: `checkin-box${open ? " is-open" : ""}` },
          h("h2", null, open ? "受付中:出席コードを入れてください" : "会場の出席コード"),
          h("p", null, "会場の QR コードをスマホのカメラで読み取るか、案内される4桁の数字を入れると、出席が記録されます。"),
          App.checkInForm(), rate)
        : h("section", { class: "checkin-box" },
          h("h2", null, "出欠のつけ方"),
          h("p", null, "オンラインの定例会は、Google Meet に参加した時間で自動で出欠がつきます(100分以上で出席、60分以上100分未満は遅刻早退)。出席コードは要りません。"),
          rate);
      // 受付中・会場の日は出席コードをいちばん上に。
      // ふだんは「これからの定例会」(出欠のボタン)を先に出し、時計とカレンダーはそのあと(いちばんよく使う出欠をすぐ押せるように)
      if (open || venueSoon) el.append(checkBox);
      const cal = App.calendarPanel(d.events, d.today);
      const calPanel = h("section", { class: "cal-panel", "aria-label": "カレンダー" },
        App.clockCard(upcoming[0], d.today), cal.main, cal.day);

      if (canPlan()) el.append(h("div", { class: "app-cta-row" }, App.btn("＋ 定例会の日程を追加", () => newEvent(d.events), "primary wide ev-add-btn")));

      el.append(App.section("これからの定例会",
        upcoming.length
          ? h("div", { class: "ev-list" }, upcoming.map((ev) => {
            const card = App.eventCard(ev, d.today);
            card.extra = (e) => h("div", { class: "ev-extra" },
              e.yesNames.length ? h("p", { class: "ev-names" }, `出席予定:${e.yesNames.join("、")}`) : null,
              absentLine(e),
              h("div", { class: "ev-actions" },
                App.btn("ビジターを招待", () => App.go(`invite?event=${e.id}`), "small"),
                canPlan() ? App.btn("編集", () => editEvent(e.id), "ghost small") : null,
                canPlan() ? App.btn("削除", () => deleteEvent(e), "ghost small danger") : null,
                App.isAdmin() ? App.btn("管理", () => App.go(`events/manage/${e.id}`), "ghost small") : null));
            card.redraw();
            return card;
          }))
          : App.empty("予定されている定例会はまだありません。")));

      // 新しく入ったメンバー(2026年11月15日): 顔と事業がわかるように。プロフィールへ・1on1 の予定へ(記録が使える方だけ)
      const newBox = newMembersSection();
      if (newBox) el.append(newBox);

      el.append(calPanel);
      if (!(open || venueSoon)) el.append(checkBox);

      await renderVisitors(el);

      if (past.length) {
        el.append(App.section("これまでの定例会",
          h("ul", { class: "app-list" }, past.map((e) => h("li", null,
            h("div", { class: "app-row" },
              h("a", { class: "app-row-main", href: `#events/detail/${e.id}` }, h("b", null, e.title), h("small", null, `${App.fmtDate(e.date)} ・ 出席 ${e.yesCount}名`)),
              e.hasMinutes ? App.chip("議事録", "info") : null,
              e.attended ? App.chip(e.late ? "遅刻早退" : "出席", e.late ? "warn" : "good") : e.myRsvp === "no" ? App.chip("欠席", "mute") : null,
              canPlan() ? App.btn("編集", () => editEvent(e.id), "ghost small") : null,
              canPlan() ? App.btn("削除", () => deleteEvent(e), "ghost small danger") : null,
              App.isAdmin() ? App.btn("管理", () => App.go(`events/manage/${e.id}`), "ghost small") : null))))));
      }

      if (params.has("invite")) App.go("invite");
    },
  };

  // 新しく入ったメンバー(REF_NEW_MEMBERS。名簿の最新の情報で出す。自分は出さない)
  function newMembersSection() {
    if (typeof REF_NEW_MEMBERS === "undefined" || !Array.isArray(REF_NEW_MEMBERS)) return null;
    const me = App.session && App.session.memberId;
    const flat = (t) => String(t || "").replace(/\s+/g, "");
    const list = REF_NEW_MEMBERS.slice().reverse()
      .map((x) => App.memberById(x.id) || (App.members || []).find((m) => flat(m.name) === flat(x.name)) || x)
      .filter((m) => m && m.id !== me).slice(0, 4);
    if (!list.length) return null;
    const canLog = App.canLog && App.canLog();
    return App.section("新しく入ったメンバー",
      h("p", { class: "ev-new-lead" }, "BT-EX5 に新しく入った方です。プロフィールを見て、1on1 でお互いの仕事を知っておきましょう。"),
      h("div", { class: "ev-new-list" }, list.map((m) => h("article", { class: "ev-new-card" },
        h("a", { class: "ev-new-who", href: App.profileHref(m.id, "events") },
          App.avatar(m.name, "lg"),
          h("span", { class: "ev-new-main" },
            h("b", null, `${m.name}さん`),
            m.kana ? h("small", { class: "ev-new-kana" }, m.kana) : null,
            m.company ? h("small", { class: "ev-new-co" }, m.company) : null,
            h("span", { class: "ev-new-tags" }, m.category ? h("span", null, m.category) : null, m.base && m.base !== "未設定" ? h("span", null, `${m.base}拠点`) : null))),
        m.wants ? h("p", { class: "ev-new-wants" }, h("span", null, "求める紹介"), ((w) => w.replace(/\s+/g, " ").slice(0, 80) + (w.length > 80 ? "…" : ""))(App.plain(m.wants))) : null,
        h("div", { class: "app-btn-row" },
          h("a", { class: "app-btn ghost small", href: App.profileHref(m.id, "events") }, "プロフィールを見る"),
          canLog ? h("a", { class: "app-btn primary small", href: `#log/1on1?new&with=${encodeURIComponent(m.id)}` }, "1on1 を予定する") : null)))));
  }

  // 欠席の人の名前(共有サーバーが古くて名前が来ないときは、その定例会の出欠一覧から取る)
  function absentLine(e) {
    const line = (names) => (names && names.length ? h("p", { class: "ev-names is-absent" }, `欠席:${names.join("、")}`) : null);
    if (Array.isArray(e.noNames)) return line(e.noNames);
    if (!e.noCount) return null;
    const box = h("div");
    App.api("getEvent", { id: e.id }, { quiet: true }).then((d) => {
      if (!d) return;
      const names = d.members.filter((m) => m.rsvp === "no" && !m.attended).map((m) => m.name);
      const p = line(names);
      if (p) box.replaceWith(p);
    });
    return box;
  }

  async function renderVisitors(el) {
    const d = await App.api("listMyVisitors", {}, { quiet: true });
    if (!d || !d.visitors.length) return;
    el.append(App.section(App.isAdmin() ? "ビジター(全員分)" : "あなたが招待したビジター",
      h("ul", { class: "app-cards" }, d.visitors.slice(0, 30).map((v) => h("li", null, visitorCard(v))))));
  }

  function visitorCard(v) {
    const st = App.VISITOR_STATUS[v.status] || App.VISITOR_STATUS.invited;
    const url = App.siteUrl(`../visit/?t=${encodeURIComponent(v.token)}`);
    const sel = h("select", { "aria-label": "状況", onchange: async () => {
      if (await App.api("updateVisitor", { id: v.id, status: sel.value })) App.toast("更新しました");
    } }, Object.keys(App.VISITOR_STATUS).map((k) => h("option", { value: k }, App.VISITOR_STATUS[k].label)));
    sel.value = v.status;
    return h("article", { class: "ref-card" },
      h("div", { class: "ref-card-head" }, App.avatar(v.name || "?"), h("div", null, h("b", null, v.name || "(未入力)"), h("small", null, `${App.fmtDate(v.eventDate)} ${v.eventTitle}`)), App.chip(st.label, st.tone)),
      h("dl", { class: "ref-card-body" },
        v.company ? [h("dt", null, "会社"), h("dd", null, v.company)] : null,
        v.business ? [h("dt", null, "事業"), h("dd", null, v.business)] : null,
        v.contact ? [h("dt", null, "連絡先"), h("dd", null, v.contact)] : null,
        v.message ? [h("dt", null, "ひとこと"), h("dd", null, v.message)] : null,
        App.isAdmin() ? [h("dt", null, "招待した人"), h("dd", null, v.byName)] : null),
      h("div", { class: "ref-card-actions" }, sel, App.btn("URLをコピー", () => App.copyText(url), "ghost small")));
  }

  // ---------- 定例会の作成・編集(管理者) ----------
  // ev: 編集する定例会 / tpl: 新しく作るときのひな形(直近の定例会。当日の流れなどをそのまま使う)
  let eventMeta = { calendar: false };
  // 定例会の名前: いつもの定例会はこの名前から。特別会は回の数字だけを入れる(「第◯回BT-EXフェス」)
  const REGULAR_TITLE = "日本海側最大のマーケット 新潟⇔東京";
  const KANJI = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
  const kanjiNum = (n) => (n < 10 ? KANJI[n] : n < 100 ? `${n >= 20 ? KANJI[Math.floor(n / 10)] : ""}十${KANJI[n % 10]}` : String(n));
  const fesTitle = (n) => `第${kanjiNum(n)}回BT-EXフェス`;
  // 「第一回BT-EXフェス」→ 1(数字で書かれていても読む)
  function fesNumber(title) {
    const m = /第\s*([0-9０-９]+|[一二三四五六七八九十]+)\s*回/.exec(String(title || ""));
    if (!m) return "";
    const t = m[1].replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
    if (/^\d+$/.test(t)) return t;
    const [a, b] = t.split("十");
    const v = t.includes("十") ? (a ? KANJI.indexOf(a) : 1) * 10 + (b ? KANJI.indexOf(b) : 0) : KANJI.indexOf(t);
    return v > 0 ? String(v) : "";
  }
  function eventForm(ev, tpl) {
    const base = ev || tpl || null;
    App.openSheet(ev ? "定例会を編集" : "定例会を作る", (body, close) => {
      const f = {
        title: h("input", { type: "text", maxlength: "80", value: ev && ev.kind !== "special" ? ev.title : REGULAR_TITLE, required: true }),
        date: h("input", { type: "date", value: ev ? ev.date : "", required: true }),
        place: h("input", { type: "text", maxlength: "120", value: base && !base.online ? base.place : "", placeholder: "会場名・住所" }),
        fee: h("input", { type: "text", maxlength: "60", value: base ? base.fee : "会員 無料", placeholder: "例:会員 無料(ビジター 3,000円)" }),
        url: h("input", { type: "url", maxlength: "300", value: ev ? ev.url : "", placeholder: "https://(地図・案内ページ。任意)" }),
        agenda: h("textarea", { rows: "6", maxlength: "2000", placeholder: "①はじめのあいさつ\n②…" }),
        body: h("textarea", { rows: "3", maxlength: "2000", placeholder: "ご案内(どんな会か・持ち物など)" }),
      };
      f.agenda.value = base ? base.agenda : "";
      f.body.value = base ? base.body : "";
      const start = App.timeSelect(base ? base.start : "19:00", { label: "開始" });
      // 種類(いつもの定例会か、特別会か)・受付の時刻・定員
      // 特別会: 名前は回の数字だけを入れる
      const fesNo = h("input", { type: "number", min: "1", max: "99", inputmode: "numeric", class: "ev-fes-no", "aria-label": "何回目か", placeholder: "1", value: ev && ev.kind === "special" ? fesNumber(ev.title) : "" });
      const fesPreview = h("small", { class: "app-field-hint" });
      const syncFes = () => { const n = Number(fesNo.value); fesPreview.textContent = n >= 1 ? `名前:${fesTitle(n)}` : "何回目かを数字で入れてください"; };
      fesNo.addEventListener("input", syncFes);
      syncFes();
      const fesBox = h("div", { class: "ev-fes-name" }, h("span", null, "第"), fesNo, h("span", null, "回BT-EXフェス"));
      const titleBox = h("div", null, f.title, fesBox, fesPreview);
      // 特別会の入れ方の例(今回の第一回BT-EXフェス)。いつもの定例会の中身が入っていたら空にして、例を薄く出す
      const FES = (typeof REF_SEED_EVENTS !== "undefined" ? REF_SEED_EVENTS : []).find((x) => x.kind === "special") || null;
      const fromRegular = !(ev && ev.kind === "special");
      let exampleSet = false, saved = null;
      // 定例会に戻したときは、いつもの定例会の中身に戻す
      const hideExample = () => {
        if (!exampleSet || !saved) return;
        exampleSet = false;
        saved.forEach(([el, v, ph]) => { if (!el.value) el.value = v; el.placeholder = ph; });
        how.setValue && how.setValue(saved.how); onlineBox.hidden = saved.how !== "online"; venueBox.hidden = saved.how !== "venue"; areaSel.value = saved.area;
      };
      const showExample = () => {
        if (exampleSet || !FES || !fromRegular) return;
        exampleSet = true;
        saved = [f.fee, f.place, f.agenda, f.body, capacity].map((el) => [el, el.value, el.placeholder]);
        saved.how = how.getValue(); saved.area = areaSel.value;
        fesNo.placeholder = String(Number(fesNumber(FES.title)) + 1 || 2);
        [[f.fee, FES.fee], [f.place, FES.place], [f.agenda, "(例)\n14:00 受付\n14:30 開始・はじめの挨拶\n…\n16:30 終了"], [f.body, `(例)\n${FES.body}`], [capacity, FES.capacity ? `例:${FES.capacity}` : ""]].forEach(([el, ex]) => {
          el.value = "";
          if (ex) el.placeholder = String(ex).startsWith("例") || String(ex).startsWith("(例)") ? ex : `例:${ex}`;
        });
        // 会場の例(東京・会場)
        if (FES.place) { how.setValue && how.setValue("venue"); onlineBox.hidden = true; venueBox.hidden = false; areaSel.value = FES.area || "tokyo"; }
      };
      const syncKind = (v) => {
        const sp = v === "special";
        if (sp) showExample(); else hideExample();
        f.title.hidden = sp; fesBox.hidden = !sp; fesPreview.hidden = !sp;
        f.title.required = !sp;
        // いつもの定例会に戻したとき、名前が空ならいつもの名前を入れる
        if (!sp && !f.title.value.trim()) f.title.value = REGULAR_TITLE;
      };
      const kind = App.toggle([{ id: "", label: "定例会" }, { id: "special", label: "特別会" }], ev && ev.kind === "special" ? "special" : "", syncKind);
      syncKind(kind.getValue());
      const doors = App.timeSelect(ev ? ev.doors || "" : "", { label: "受付", none: "なし" });
      const capacity = h("input", { type: "number", min: "0", max: "999", inputmode: "numeric", value: ev && ev.capacity ? String(ev.capacity) : "", placeholder: "例:144(なしは空)" });
      const end = App.timeSelect(base ? base.end : "21:00", { label: "終了" });
      // 新しく作るとき: 時間はひな形(いつもの定例会)と同じものを薄く出しておく(変えたらふつうの濃さに)
      if (!ev) [start, end].forEach((sel) => { sel.classList.add("is-example"); sel.addEventListener("change", () => sel.classList.remove("is-example")); });

      // 開催方法: オンライン(Google Meet)か会場
      const meetUrl = h("input", { type: "url", maxlength: "200", placeholder: "https://meet.google.com/…", value: ev && ev.meetUrl ? ev.meetUrl : "" });
      const areaSel = h("select", { "aria-label": "エリア" }, ["niigata", "tokyo", "other"].map((k) => h("option", { value: k }, App.AREA_LABELS[k])));
      areaSel.value = base && !base.online ? base.area : "niigata";
      const onlineBox = h("div", { class: "one-mode-box" },
        eventMeta.calendar
          ? h("p", { class: "one-meet-note" }, ev && ev.hasMeet ? "Google Meet は作成済みです。日時を変えるとカレンダーの予定も変わります。" : "保存すると Google Meet を自動で作り、申し込んだメンバーに参加リンクを表示します。")
          : [h("p", { class: "one-meet-note" }, "いまはお試し版のため、Google Meet は自動で作れません(共有サーバーで Google カレンダーを連携すると、保存したときに自動で作られます)。下のボタンで作り、URL を貼り付けてください。"),
            h("div", { class: "app-btn-row" }, h("a", { class: "app-btn ghost small", href: "https://meet.google.com/new", target: "_blank", rel: "noopener" }, "Meet を作る")),
            App.meetHowTo(),
            meetUrl]);
      const venueBox = h("div", { class: "one-mode-box" }, areaSel, f.place);
      const how = App.toggle([{ id: "online", label: "オンライン(Google Meet)" }, { id: "venue", label: "会場" }], base && !base.online ? "venue" : "online", (v) => {
        onlineBox.hidden = v !== "online";
        venueBox.hidden = v !== "venue";
      });
      onlineBox.hidden = how.getValue() !== "online";
      venueBox.hidden = how.getValue() !== "venue";

      // 申込締切
      const dlKind = h("select", { "aria-label": "申込締切" },
        h("option", { value: "" }, "締切なし(当日まで)"),
        h("option", { value: "-1|23:59" }, "前日 23:59 まで"),
        h("option", { value: "-2|00:00" }, "2日前 0:00 まで"),
        h("option", { value: "-3|23:59" }, "3日前 23:59 まで"),
        h("option", { value: "custom" }, "日時を指定"));
      const dlDate = h("input", { type: "date" });
      const dlTime = App.timeSelect("23:30", { label: "締切の時刻", from: 0, to: 23 });
      if (![...dlTime.options].some((o) => o.value === "23:59")) dlTime.append(h("option", { value: "23:59" }, "23:59"));
      const dlCustom = h("div", { class: "app-grid2" }, dlDate, dlTime);
      const addDays = (key, n) => {
        const [y, m, d] = key.split("-").map(Number);
        const x = new Date(y, m - 1, d + n);
        return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
      };
      if (ev && ev.deadline) { dlKind.value = "custom"; dlDate.value = ev.deadline.slice(0, 10); dlTime.value = ev.deadline.slice(11); }
      else if (!ev && tpl && tpl.deadline) {
        // ひな形の回と同じ「◯日前の◯時まで」を選んでおく(選択肢になければ足す)
        const day = (k) => Date.UTC(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, Number(k.slice(8, 10))) / 86400000;
        const off = Math.round(day(tpl.deadline.slice(0, 10)) - day(tpl.date));
        const t = tpl.deadline.slice(11);
        const key = `${off}|${t}`;
        if (![...dlKind.options].some((o) => o.value === key)) {
          const when = off === 0 ? "当日" : off === -1 ? "前日" : `${-off}日前`;
          dlKind.insertBefore(h("option", { value: key }, `${when} ${t} まで(いつもと同じ)`), dlKind.querySelector('option[value="custom"]'));
        }
        dlKind.value = key;
      }
      const syncDl = () => { dlCustom.hidden = dlKind.value !== "custom"; };
      // 締切を自分で変えたか(変えていなければ、いつもの定例会はもとの回と同じ「◯日前の◯時」にそろえる)
      let dlTouched = false;
      [dlKind, dlDate, dlTime].forEach((el) => el.addEventListener("change", () => { dlTouched = true; }));
      dlKind.addEventListener("change", syncDl);
      syncDl();
      // いつもの定例会の締切: もとの回と同じ「◯日前の◯時」にそろえる(日付を変えたら締切も動く)
      const regularDeadline = () => {
        if (!f.date.value) return "";
        const src = base && base.kind !== "special" ? base : null;
        if (!src || !src.deadline) return dlKind.value && dlKind.value !== "custom" ? deadline() : "";
        // もとの回の「締切の日 − 開催日」の日数(前日なら −1)
        const day = (k) => Date.UTC(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, Number(k.slice(8, 10))) / 86400000;
        const off = Math.round(day(src.deadline.slice(0, 10)) - day(src.date));
        return `${addDays(f.date.value, off)}T${src.deadline.slice(11)}`;
      };
      const deadline = () => {
        if (!dlKind.value || !f.date.value) return "";
        if (dlKind.value === "custom") return dlDate.value ? `${dlDate.value}T${dlTime.value}` : "";
        const [n, t] = dlKind.value.split("|");
        return `${addDays(f.date.value, Number(n))}T${t}`;
      };

      // 懇親会
      const party = (base && base.party) || null;
      const partyPlace = h("input", { type: "text", maxlength: "120", placeholder: "お店・場所", value: party ? party.place : "" });
      const partyFee = h("input", { type: "text", maxlength: "60", placeholder: "例:5,000円", value: party ? party.fee : "" });
      const partyTime = App.timeSelect(party && party.time ? party.time : "", { label: "懇親会の開始", none: "時刻未定", from: 11 });
      const partyBox = h("div", { class: "one-mode-box" }, partyPlace, h("div", { class: "app-grid2" }, partyTime, partyFee));
      const hasParty = App.toggle([{ id: "no", label: "懇親会なし" }, { id: "yes", label: "懇親会あり" }], party ? "yes" : "no", (v) => { partyBox.hidden = v !== "yes"; });
      partyBox.hidden = hasParty.getValue() !== "yes";

      const err = h("p", { class: "app-error", role: "alert" });

      const save = h("button", { type: "submit", class: "app-btn primary wide" }, "保存する");
      body.append(h("form", { class: "app-form", onsubmit: async (e) => {
        e.preventDefault();
        const special = kind.getValue() === "special";
        if (special && !(Number(fesNo.value) >= 1)) { err.textContent = "特別会は、何回目かを数字で入れてください。"; fesNo.focus(); return; }
        const title = special ? fesTitle(Number(fesNo.value)) : f.title.value.trim();
        if (!title || !f.date.value) { err.textContent = "名前と日付を入れてください。"; return; }
        const online = how.getValue() === "online";
        const payload = {
          id: ev ? ev.id : "", title, date: f.date.value, start: start.value, end: end.value,
          area: online ? "online" : areaSel.value, place: online ? "" : f.place.value.trim(), fee: f.fee.value.trim(), url: f.url.value.trim(),
          agenda: f.agenda.value, body: f.body.value, deadline: !special && !dlTouched ? regularDeadline() : deadline(), meet: online, meetUrl: meetUrl.value.trim(),
          party: hasParty.getValue() === "yes" ? { enabled: true, place: partyPlace.value.trim(), fee: partyFee.value.trim(), time: partyTime.value } : { enabled: false },
          kind: kind.getValue(), doors: doors.value, capacity: Number(capacity.value) || 0,
        };
        // 日にちを変えると、出欠の回答はリセットされる(前の日への「欠席」などを持ちこさない)
        if (ev && ev.date !== f.date.value && (ev.yesCount || ev.noCount) && !(await App.confirm("日にちを変えると、この定例会の出欠の回答はリセットされます(新しい日にちで、もう一度答えてもらいます)。変えますか?", { ok: "変える" }))) return;
        save.disabled = true;
        const d = await App.api("adminSaveEvent", { event: payload, dates: [] });
        save.disabled = false;
        if (!d) return;
        close();
        App.toast(`${d.created > 1 ? `${d.created}回分の定例会を作りました` : "保存しました"}${online && d.event.meetUrl ? "(Google Meet を作りました)" : ""}`);
        App.route();
      } },
      App.field("種類", kind),
      App.field("名前", titleBox),
      App.field("日付", f.date),
      h("div", { class: "app-grid2" }, App.field("開始", start), App.field("終了", end)),
      h("div", { class: "app-grid2" }, App.field("受付(任意)", doors), App.field("定員(任意)", capacity)),
      App.field("開催方法", h("div", null, how, onlineBox, venueBox)),
      App.field("申込締切", h("div", null, dlKind, dlCustom), "締切を過ぎると、メンバーは出欠を変えられません(管理者は変えられます)"),
      App.field("参加費", f.fee),
      App.field("当日の流れ", f.agenda),
      App.field("ご案内", f.body),
      App.field("懇親会", h("div", null, hasParty, partyBox)),
      App.field("案内ページ(任意)", f.url),
      err, save,
      // 編集のときは、この回を消せる(管理者・運営メンバー)
      ev ? h("div", { class: "app-btn-row ev-del-row" }, App.btn("この定例会を削除", async () => {
        if (!(await App.confirm(`${App.fmtDate(ev.date)}の「${ev.title}」を削除しますか?(出欠の記録も消えます)`, { ok: "削除する", danger: true }))) return;
        if (await App.api("adminDeleteEvent", { id: ev.id })) { close(); App.toast("削除しました"); App.go("events"); App.route(); }
      }, "ghost small danger")) : null));
    }, { noFocus: true });
  }
  // 新しい定例会: いちばん新しい「いつもの定例会」の中身(当日の流れ・ご案内など)を読みこんで、ひな形にする
  async function newEvent(events) {
    // ひな形は、これからのいちばん近い「いつもの定例会」(なければ、いちばん新しい回)
    const today = App.todayKey ? App.todayKey() : new Date().toISOString().slice(0, 10);
    const reg = (events || []).filter((e) => e.kind !== "special");
    const last = reg.find((e) => e.date >= today) || reg[reg.length - 1] || (events || [])[events.length - 1];
    let tpl = last || null;
    if (last) { const d = await App.api("getEvent", { id: last.id }, { quiet: true }); if (d && d.event) tpl = d.event; }
    eventForm(null, tpl);
  }
  // 日程を作る・直せる人: 管理者と、プレゼン(定例会の進行)を任された運営メンバー
  const canPlan = () => App.isAdmin() || (App.canPresent && App.canPresent());
  // 一覧から編集: 定例会の中身(当日の流れ・ご案内など)を読みこんでから開く
  async function editEvent(id) {
    const d = await App.api("getEvent", { id });
    if (d && d.event) eventForm(d.event);
  }
  // 定例会の一覧から削除(確かめてから。出欠の記録も消える)
  async function deleteEvent(e) {
    if (!(await App.confirm(`${App.fmtDate(e.date)}の「${e.title}」を削除しますか?(出欠の記録も消えます)`, { ok: "削除する", danger: true }))) return;
    if (await App.api("adminDeleteEvent", { id: e.id })) { App.toast("削除しました"); App.route(); }
  }

  // ---------- 定例会の詳細(全員): 出欠・参加リンク・メンバーの出欠一覧・ビジター ----------
  const KIND_LABELS = { general: "一般", link: "LINK会員" };
  function memberStatus(m) {
    if (m.attended && m.late) return { label: "遅刻早退", tone: "warn" };
    if (m.attended) return { label: "出席", tone: "good" };
    if (m.rsvp === "yes") return { label: "申込", tone: "info" };
    if (m.rsvp === "no") return { label: "事前欠席", tone: "warn" };
    return { label: "未回答", tone: "mute" };
  }
  function minutesForm(ev, cur) {
    App.openSheet("議事録・決定事項", (body, close) => {
      const text = App.draft(`minutes-${ev.id}`, h("textarea", { rows: "10", maxlength: "4000", placeholder: "例:\n■ 決まったこと\n・次回は11/14(土)、テーマは「紹介の出し方」\n■ 次回までにやること\n・全員:プロフィールのリンクを登録する" }));
      if (cur && !text.value) text.value = cur.text;
      const publish = h("input", { type: "checkbox", checked: true });
      body.append(h("form", { class: "app-form", onsubmit: async (e) => {
        e.preventDefault();
        const d = await App.api("adminSaveMinutes", { id: ev.id, text: text.value, publish: publish.checked });
        if (!d) return;
        App.clearDraft(`minutes-${ev.id}`);
        close();
        App.toast(!d.minutes ? "議事録を消しました" : publish.checked ? "保存し、運営連絡で全員に届けました" : "保存しました");
        App.route();
      } },
      h("p", { class: "app-lead" }, `${App.fmtDate(ev.date)} ${ev.title}`),
      App.field("内容", text, "URL はリンクになります。空にして保存すると消えます"),
      h("label", { class: "app-check" }, publish, cur && cur.annId ? " 運営連絡も直して、もう一度全員に知らせる" : " 運営連絡で全員に届ける(スマホにも通知)"),
      h("button", { type: "submit", class: "app-btn primary wide" }, "保存する")));
    });
  }

  async function renderDetail(el, id) {
    const d = await App.api("getEvent", { id });
    if (!d) return;
    const ev = d.event;
    document.getElementById("appTitle").textContent = "定例会の詳細";
    el.append(h("a", { class: "app-back", href: "#events" }, "← 定例会の一覧"));
    el.append(h("h1", { class: "app-h1" }, ev.title),
      h("p", { class: "app-lead" }, `${App.fmtDateLong(ev.date)} ${ev.start || ""}${ev.end ? `〜${ev.end}` : ""}`));
    const open = !ev.past && !ev.deadlinePassed;
    el.append(h("div", { class: "evd-badges" },
      ev.kind === "special" ? App.chip("特別会", "warn") : null,
      App.chip(ev.online ? "オンライン" : App.AREA_LABELS[ev.area] || "会場", "info"),
      App.chip(ev.past ? "終了" : open ? "受付中" : "受付終了", ev.past || !open ? "mute" : "good"),
      ev.past ? null : App.chip(ev.myRsvp === "yes" ? "申込済" : ev.myRsvp === "no" ? "欠席で登録済" : "未申込", ev.myRsvp ? "good" : "warn"),
      ev.deadline && !ev.past ? App.chip(`申込締切 ${App.fmtStamp(ev.deadline).replace(/(\d+:\d+)/, "$1まで")}`, ev.deadlinePassed ? "mute" : "warn") : null));

    const card = h("section", { class: "evd-card" });
    const yesN = d.members.filter((m) => m.rsvp === "yes").length;
    card.append(h("dl", { class: "evd-info" },
      h("div", null, h("dt", null, "開催日時"), h("dd", null, `${App.fmtDate(ev.date)} ${ev.start || ""}${ev.end ? `〜${ev.end}` : ""}${ev.doors ? `(${ev.doors}受付)` : ""}`)),
      h("div", null, h("dt", null, "参加費"), h("dd", null, ev.fee || "—")),
      ev.capacity ? h("div", null, h("dt", null, "定員"), h("dd", null, `${ev.capacity}名`)) : null,
      h("div", null, h("dt", null, "参加予定"), h("dd", null, `${yesN}名${d.visitors.length ? `(ビジター ${d.visitors.length}名)` : ""}`)),
      h("div", null, h("dt", null, "申込締切"), h("dd", null, ev.deadline ? App.fmtStamp(ev.deadline).replace(/(\d+:\d+)/, "$1まで") : "当日まで"))));
    // 開催場所(オンラインは、申し込んだ人だけに参加リンク)
    card.append(h("div", { class: "evd-block" }, h("h2", null, "開催場所"),
      ev.online
        ? (ev.meetUrl
          ? h("div", null, h("p", null, "オンライン(Google Meet)"), h("a", { class: "app-btn primary", href: ev.meetUrl, target: "_blank", rel: "noopener" }, "Google Meet に参加する"), h("p", { class: "app-field-hint" }, ev.meetUrl))
          : h("p", null, ev.hasMeet ? "オンライン開催です。参加リンクはお申し込み後に表示されます。" : "オンライン開催です。参加リンクは運営からご案内します。"))
        : h("p", null, ev.place || "会場は追ってご案内します", ev.place ? h("a", { href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ev.place)}`, target: "_blank", rel: "noopener", class: "evd-map" }, " 地図") : null)));
    if (ev.agenda) card.append(h("div", { class: "evd-block" }, h("h2", null, "当日の流れ"), App.richText(ev.agenda),
      /30秒/.test(ev.agenda) && !ev.past ? h("div", { class: "app-btn-row evd-pitch" },
        h("a", { class: "app-btn ghost small", href: "#me/pitch" }, "プレゼンを練習する"),
        App.roundSheet && App.canPresent && App.canPresent() ? h("button", { type: "button", class: "app-btn ghost small", onclick: () => App.roundSheet({ eventId: ev.id }) }, "プレゼンを順番に進行する") : null) : null));
    if (ev.body) card.append(h("div", { class: "evd-block" }, h("h2", null, "ご案内"), App.richText(ev.body)));
    if (ev.url) card.append(h("a", { class: "app-more", href: ev.url, target: "_blank", rel: "noopener" }, "案内ページを見る →"));
    // 議事録・決定事項(終わったあとに運営が書く)
    if (d.minutes || (d.isAdmin && (ev.past || ev.date === App.todayKey()))) {
      card.append(h("div", { class: "evd-block evd-minutes" }, h("h2", null, "議事録・決定事項"),
        d.minutes ? [App.richText(d.minutes.text), h("p", { class: "app-field-hint" }, `${App.fmtTime(d.minutes.at)} ・ ${d.minutes.byName}`)]
          : h("p", { class: "app-field-hint" }, "まだありません。決まったこと・次回までにやることを残しておくと、休んだ人にも伝わります。"),
        d.isAdmin ? App.btn(d.minutes ? "議事録を直す" : "議事録を書く", () => minutesForm(ev, d.minutes), "ghost small") : null));
    }
    // この定例会で決まったやること(担当・期限・済んだ人)
    const tk = await App.api("listTasks", { eventId: ev.id }, { quiet: true });
    if (tk && (tk.items.length || d.isAdmin)) {
      const evTitle = `${App.fmtDate(ev.date)} ${ev.title}`;
      card.append(h("div", { class: "evd-block" }, h("h2", null, `やること(${tk.items.length})`),
        tk.items.length ? h("ul", { class: "task-list" }, tk.items.map((t) => App.taskRow(t, { showPeople: true, canManage: d.isAdmin }))) : h("p", { class: "app-field-hint" }, "議事録の「次回までにやること」を、担当と期限つきで配れます。担当の人のホームに出て、スマホにも届きます。"),
        d.isAdmin ? App.btn("＋ やることを追加", () => App.taskForm({ eventId: ev.id, eventTitle: evTitle }, () => App.route()), "ghost small") : null));
    }

    // 出欠の登録
    const rsvpBox = h("div", { class: "evd-block evd-rsvp" });
    const drawRsvp = () => {
      const btns = (field, cur, items) => h("div", { class: "ev-rsvp" }, items.map(([val, label]) => h("button", {
        type: "button", class: `ev-rsvp-btn is-${val}${cur === val ? " is-on" : ""}`, "aria-pressed": cur === val ? "true" : "false",
        disabled: !open && !d.isAdmin,
        onclick: async () => {
          const payload = { eventId: ev.id };
          payload[field] = cur === val ? "" : val;
          // 欠席は、どの日の定例会かを確かめてから(別の日のカードの押しまちがいを防ぐ)
          if (field === "answer" && payload.answer === "no" && !(await App.confirm(`${App.fmtDateLong(ev.date)}の定例会を「欠席」にしますか?`, { ok: "欠席にする" }))) return;
          const r = await App.api("rsvpEvent", payload);
          if (!r) return;
          App.toast(field === "answer" ? `${App.fmtDate(ev.date)}の定例会を${r.event.myRsvp === "yes" ? "出席で申し込みました" : r.event.myRsvp === "no" ? "欠席で登録しました" : "取り消しました"}` : "懇親会の出欠を登録しました");
          App.route();
        },
      }, cur === val ? `✓ ${label}` : label)));
      App.fill(rsvpBox,
        h("h2", null, "定例会の出欠"),
        ev.past ? h("p", null, ev.attended ? "出席しました。" : ev.myRsvp === "yes" ? "申込済みでした。" : "この定例会は終了しました。")
          : [btns("answer", ev.myRsvp, [["yes", "出席する"], ["no", "欠席する"]]),
            !ev.myRsvp && open ? h("p", { class: "ev-must" }, "出席・欠席のどちらかを必ずご登録ください") : null,
            !open ? h("p", { class: "app-field-hint" }, d.isAdmin ? "申込締切を過ぎています(管理者は変更できます)" : "申込の受付は終了しました。変更は運営にご連絡ください。") : null],
        ev.party ? h("div", { class: "evd-party" },
          h("h2", null, "懇親会"),
          h("p", null, [ev.party.time && `${ev.party.time}〜`, ev.party.place, ev.party.fee && `会費 ${ev.party.fee}`].filter(Boolean).join(" ・ ") || "詳細は追ってご案内します"),
          ev.past ? null : btns("party", ev.myParty, [["yes", "参加する"], ["no", "参加しない"]]),
          h("p", { class: "app-field-hint" }, `参加予定 ${ev.partyYes}名`))
          : h("div", { class: "evd-party" }, h("h2", null, "懇親会"), h("p", { class: "app-field-hint" }, "この回は懇親会の設定がありません。")),
        ev.past ? null : App.calendarButtons({ uid: ev.id, title: ev.title, date: ev.date, start: ev.start, end: ev.end, place: ev.online ? ev.meetUrl || "オンライン(Google Meet)" : ev.place, body: [ev.meetUrl ? `参加リンク:${ev.meetUrl}` : "", ev.agenda, ev.body].filter(Boolean).join("\n\n") }));
    };
    drawRsvp();
    card.append(rsvpBox);
    el.append(card);

    el.append(h("div", { class: "app-btn-row" },
      App.btn("💡 定例会メモ(紹介できそう)", () => App.go(`meeting/${ev.id}`), "primary small"),
      ev.past ? null : App.btn("ビジターを招待", () => App.go(`invite?event=${ev.id}`), "small"),
      d.isAdmin ? App.btn("受付・出欠の管理", () => App.go(`events/manage/${ev.id}`), "ghost small") : null,
      d.isAdmin || canPlan() ? App.btn("日時・内容を編集", () => eventForm(ev), "ghost small") : null));

    // 運営(管理者・プレゼンを任された人)は、メンバーの出欠の回答を直せる(押しまちがい・口頭で聞いた出欠など)
    const fixable = !ev.past && (d.isAdmin || canPlan());
    const rsvpFix = (m) => {
      const sel = h("select", { class: "evd-fix", "aria-label": `${m.name}さんの出欠を直す`, onchange: async () => {
        const label = sel.value === "yes" ? "出席" : sel.value === "no" ? "欠席" : "未回答";
        if (!(await App.confirm(`${m.name}さんの${App.fmtDateLong(ev.date)}の出欠を「${label}」に直しますか?`, { ok: "直す" }))) { sel.value = m.rsvp || ""; return; }
        const r = await App.api("adminSetRsvp", { id: ev.id, memberId: m.id, answer: sel.value });
        if (!r) { sel.value = m.rsvp || ""; return; }
        App.toast(`${m.name}さんを「${label}」に直しました`);
        App.route();
      } }, [["yes", "出席"], ["no", "欠席"], ["", "未回答"]].map(([v, t]) => h("option", { value: v }, `出欠を直す:${t}`)));
      sel.value = m.rsvp || "";
      return sel;
    };
    // メンバーの出欠一覧(出席・欠席・未回答に分けて)
    const groups = [
      { label: "出席", tone: "good", list: d.members.filter((m) => m.rsvp === "yes" || m.attended) },
      { label: "欠席", tone: "warn", list: d.members.filter((m) => m.rsvp === "no" && !m.attended) },
      { label: "未回答", tone: "mute", list: d.members.filter((m) => !m.rsvp && !m.attended), note: "申込・欠席のいずれの回答もないメンバー" },
    ];
    el.append(App.section(`メンバー(出席 ${groups[0].list.length} / 欠席 ${groups[1].list.length} / 未回答 ${groups[2].list.length})`,
      ...groups.filter((g) => g.list.length).map((g) => h("div", { class: "evd-group" },
        h("p", { class: `evd-group-head tone-${g.tone}` }, `${g.label}(${g.list.length}名)`, g.note ? h("small", null, ` ${g.note}`) : null),
        h("ul", { class: "app-list evd-members" }, g.list.map((m, i) => {
          const st = memberStatus(m);
          return h("li", { class: `${m.isMe ? "is-me" : ""}${fixable ? " evd-fixable" : ""}` }, h("a", { class: "app-row", href: App.profileHref(m.id) },
            h("span", { class: "evd-no" }, String(i + 1)),
            h("span", { class: "app-row-main" }, h("b", null, m.name, m.isMe ? "(あなた)" : ""), h("small", null, [m.team, m.category].filter(Boolean).join(" ・ ") || "—")),
            App.chip(st.label, st.tone),
            ev.party ? App.chip(m.party === "yes" ? "懇親会○" : m.party === "no" ? "懇親会×" : "懇親会—", m.party === "yes" ? "good" : "mute") : null),
            fixable && !m.attended ? rsvpFix(m) : null);
        }))))));

    // 申込ビジター
    const visitorText = () => [`${ev.title}(${App.fmtDate(ev.date)})申込ビジター ${d.visitors.length}名`,
      ...d.visitors.map((v, i) => `${i + 1}. ${v.name || "(未入力)"} / ${[v.company, v.business].filter(Boolean).join(" ")} / ${KIND_LABELS[v.kind] || "一般"} / 紹介者:${v.byName} / ${App.VISITOR_STATUS[v.status] ? App.VISITOR_STATUS[v.status].label : v.status}${v.contact ? ` / ${v.contact}` : ""}`)].join("\n");
    el.append(App.section(`申込ビジター(${d.visitors.length})`,
      d.visitors.length
        ? [h("ul", { class: "app-list" }, d.visitors.map((v, i) => h("li", null, h("div", { class: "app-row" },
          h("span", { class: "evd-no" }, String(i + 1)),
          h("span", { class: "app-row-main" }, h("b", null, v.name || "(未入力)"), h("small", null, [v.company, v.business].filter(Boolean).join(" ・ ") || "—"), h("small", null, `紹介者:${v.byName}${v.contact ? ` ・ ${v.contact}` : ""}`)),
          App.chip(KIND_LABELS[v.kind] || "一般", v.kind === "link" ? "info" : "mute"),
          App.chip((App.VISITOR_STATUS[v.status] || { label: v.status }).label, (App.VISITOR_STATUS[v.status] || {}).tone)))))
          , d.isAdmin ? h("div", { class: "app-btn-row" },
            App.btn("テキストで書き出す", () => {
              const a = document.createElement("a");
              a.href = URL.createObjectURL(new Blob([visitorText()], { type: "text/plain;charset=utf-8" }));
              a.download = `visitors-${ev.date}.txt`;
              document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
            }, "ghost small"),
            App.btn("コピー", () => App.copyText(visitorText()), "ghost small")) : null]
        : App.empty("まだ申込がありません。")));
  }

  // ---------- 定例会の管理(受付・出欠一覧) ----------
  async function renderManage(el, id) {
    const d = await App.api("adminEventDetail", { id });
    if (!d) return;
    const ev = d.event;
    el.append(h("a", { class: "app-back", href: "#events" }, "← 予定に戻る"));
    el.append(h("h1", { class: "app-h1" }, ev.title), h("p", { class: "app-lead" }, `${App.fmtDateLong(ev.date)} ${ev.start}〜${ev.end} ・ ${ev.online ? "オンライン(Google Meet)" : ev.place || "会場未定"}`));

    if (ev.online) {
      // オンライン: Google Meet の参加時間で出欠をつける(出席コードは使わない)
      const mt = d.meet;
      const box = h("div", { class: "code-box meet-att" },
        h("p", { class: "meet-rule" }, `Google Meet に ${mt.presentMin}分以上 → 出席 / ${mt.lateMin}分以上${mt.presentMin}分未満 → 遅刻早退 / ${mt.lateMin}分未満 → 欠席`),
        h("p", { class: "app-field-hint" }, mt.available
          ? (mt.syncedAt ? `最後に読み込んだ時刻:${App.fmtTime(mt.syncedAt)}(終わってから15分後〜3時間、1時間ごとに自動で読み込みます)` : "定例会が終わってから15分後に、自動で読み込みます。いますぐ読み込むこともできます。")
          : "いまはお試し版のため、Meet の参加記録は読み込めません(共有サーバーで設定すると、終わったあと自動で出欠がつきます)。下の一覧で手で付けられます。"),
        mt.error ? h("p", { class: "app-error" }, `前回の読み込みでエラー:${mt.error}`) : null,
        mt.available ? App.btn("いま Meet の参加記録から出欠をつける", async () => {
          const r = await App.api("adminSyncMeetAttendance", { id });
          if (r) { App.toast(`${r.matched}名の出欠をつけました${r.unmatched ? `(名簿に当てはまらない名前 ${r.unmatched}件)` : ""}`); App.route(); }
        }, "primary") : null);
      el.append(App.section("出欠の自動判定(Google Meet)", box));
      if (mt.unmatched.length) {
        el.append(App.section(`名簿に当てはまらなかった Meet の名前(${mt.unmatched.length})`,
          h("p", { class: "app-field-hint" }, "誰かを選ぶと、その人の出欠になります。次からは同じ名前を自動で当てはめます。"),
          h("ul", { class: "app-list" }, mt.unmatched.map((u) => {
            const sel = h("select", { "aria-label": `${u.name}を誰に当てはめるか` }, h("option", { value: "" }, "メンバーを選ぶ"),
              d.members.map((m) => h("option", { value: m.memberId }, m.name)));
            sel.addEventListener("change", async () => {
              if (!sel.value) return;
              if (await App.api("adminMapMeetName", { id, name: u.name, memberId: sel.value })) { App.toast("当てはめました"); App.route(); }
            });
            return h("li", null, h("div", { class: "app-row" }, h("span", { class: "app-row-main" }, h("b", null, u.name), h("small", null, `${u.minutes}分`)), sel));
          }))));
      }
    } else {
      const codeBox = h("div", { class: "code-box" });
      const drawCode = (code) => {
        App.fill(codeBox,
          code ? h("p", { class: "code-big", "aria-label": `出席コード ${code}` }, code) : h("p", { class: "code-off" }, "受付は閉じています"),
          code ? App.qrImage(App.siteUrl(`#events?checkin=${code}`), "出席の QR コード") : null,
          h("p", { class: "app-field-hint" }, code ? "数字か QR コードを会場で見せてください(当日だけ有効)。QR をスマホのカメラで読み取ると、そのまま出席になります。" : "会場で開くときは、当日に受付を開くと4桁の出席コードと QR コードが出ます。"),
          h("div", { class: "app-btn-row" },
            code ? App.btn("受付を閉じる", async () => { const r = await App.api("adminOpenCheckIn", { id, open: false }); if (r) drawCode(""); }, "ghost")
              : App.btn("受付を開く(コードを出す)", async () => { const r = await App.api("adminOpenCheckIn", { id, open: true }); if (r) drawCode(r.code); }, "primary"),
            code ? App.btn("コードを作り直す", async () => { const r = await App.api("adminOpenCheckIn", { id, open: true }); if (r) drawCode(r.code); }, "ghost") : null));
      };
      drawCode(d.code);
      el.append(App.section("受付(会場の出席コード)", codeBox));
    }

    const yes = d.members.filter((m) => m.rsvp === "yes").length;
    const att = d.members.filter((m) => m.attended).length;
    const noAns = d.members.filter((m) => !m.rsvp).length;
    // 運営の手間を減らす: 未回答の人への声かけ文・出欠の一覧をコピー
    const when = `${App.fmtDate(ev.date)} ${ev.start || ""}`.trim();
    const pending = d.members.filter((m) => !m.rsvp);
    const remindText = [
      `【出欠のお願い】${ev.title}(${when}${ev.place ? ` ${ev.place}` : ""})`,
      `まだ出欠の回答がない方:${pending.map((m) => `${m.name}さん`).join("、")}`,
      "",
      "会員サイトの「予定」から、出席・欠席をタップでお知らせください。",
      App.siteUrl("#events"),
    ].join("\n");
    const listText = [
      `${ev.title}(${when})`,
      `出席予定(${yes}名):${d.members.filter((m) => m.rsvp === "yes").map((m) => m.name).join("、") || "なし"}`,
      `欠席(${d.members.filter((m) => m.rsvp === "no").length}名):${d.members.filter((m) => m.rsvp === "no").map((m) => m.name).join("、") || "なし"}`,
      `未回答(${noAns}名):${pending.map((m) => m.name).join("、") || "なし"}`,
      `出席(${d.members.filter((m) => m.attendance === "present").length}名):${d.members.filter((m) => m.attendance === "present").map((m) => m.name).join("、") || "なし"}`,
      `遅刻早退(${d.members.filter((m) => m.attendance === "late").length}名):${d.members.filter((m) => m.attendance === "late").map((m) => m.name).join("、") || "なし"}`,
      d.visitors.length ? `ビジター(${d.visitors.length}名):${d.visitors.map((v) => `${v.name || "(未入力)"}(${v.byName}さん招待)`).join("、")}` : "",
    ].filter(Boolean).join("\n");
    el.append(h("div", { class: "app-btn-row" },
      pending.length ? App.btn(`未回答の ${pending.length} 名への声かけ文をコピー`, () => App.copyText(remindText, "コピーしました。LINE グループなどに貼り付けてください"), "small") : null,
      App.btn("出欠の一覧をコピー", () => App.copyText(listText), "ghost small")));

    const late = d.members.filter((m) => m.attendance === "late").length;
    // 出欠をつける一覧: 開催前はたたんでおき、出席予定の人をまとめて出席にできる
    const toggles = [];
    const before = ev.date > App.todayKey();
    const bulk = App.btn("出席予定の人を、まとめて出席にする", async () => {
      const targets = toggles.filter(({ m }) => m.rsvp === "yes" && !m.attendance);
      if (!targets.length) { App.toast("まとめて出席にする人はいません"); return; }
      if (!(await App.confirm(`出席予定の ${targets.length} 名を「出席」にします。来なかった人は、あとで1人ずつ直せます。`, { ok: "出席にする" }))) return;
      bulk.disabled = true;
      let n = 0;
      for (const { m, t } of targets) {
        const r = await App.api("adminMarkAttendance", { id, memberId: m.memberId, status: "present" }, { quiet: true });
        if (r) { m.attendance = "present"; t.setValue("present"); n++; }
      }
      bulk.disabled = false;
      App.toast(`${n} 名を出席にしました`);
    }, "ghost small");
    const attBox = (list) => before
      ? h("details", { class: "app-more-box att-before" }, h("summary", null, `開催前です。当日の出欠をつける(${d.members.length}名)`), list)
      : h("div", null, h("div", { class: "app-btn-row" }, bulk), list);
    el.append(App.section(`出欠(出席予定 ${yes} ・ 出席 ${att - late} ・ 遅刻早退 ${late} ・ 未回答 ${noAns})`,
      h("p", { class: "app-field-hint" }, ev.online ? "Meet の記録とちがうときや、名前で当てはまらなかった人は、ここで直せます(手で直した人は自動で上書きしません)。" : "コードを入れられなかった人は、ここで出席にできます。"),
      attBox(h("ul", { class: "app-list att-list" }, d.members.map((m) => {
        const t = App.toggle([{ id: "present", label: "出席" }, { id: "late", label: "遅刻早退" }, { id: "", label: "未記録" }], m.attendance, async (v) => {
          const r = await App.api("adminMarkAttendance", { id, memberId: m.memberId, status: v });
          if (!r) t.setValue(m.attendance); else m.attendance = v;
        });
        t.classList.add("att-toggle");
        toggles.push({ m, t });
        return h("li", null, h("div", { class: "app-row att-row" },
          h("span", { class: "app-row-main" }, h("b", null, m.name),
            h("small", null, [m.team, typeof m.minutes === "number" ? `Meet ${m.minutes}分` : "", m.source === "manual" ? "手で修正" : ""].filter(Boolean).join(" ・ "))),
          m.rsvp === "yes" ? App.chip("出席予定", "info") : m.rsvp === "no" ? App.chip("欠席", "mute") : App.chip("未回答", "warn"),
          t));
      })))));

    if (d.visitors.length) {
      el.append(App.section(`ビジター(${d.visitors.length})`, h("ul", { class: "app-cards" }, d.visitors.map((v) => h("li", null, visitorCard(v))))));
    }
    el.append(h("div", { class: "app-btn-row" },
      App.btn("定例会を編集", () => eventForm(ev), "ghost"),
      App.btn("削除", async () => {
        if (!(await App.confirm(`「${ev.title}」を削除しますか?出欠の記録も消えます。`, { ok: "削除する", danger: true }))) return;
        if (await App.api("adminDeleteEvent", { id })) { App.toast("削除しました"); App.go("events"); }
      }, "ghost danger")));
  }
})();
