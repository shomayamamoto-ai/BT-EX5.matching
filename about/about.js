// ============================================
// about/ — BT-EX5 の公開ページ
// ・ログインしている方には、「会員ログイン」を「会員サイトへ」にする(この端末にログインの印があるときだけ)
// ・見えてきたまとまりを、ふわっと出す
// ============================================
(function () {
  "use strict";
  document.documentElement.classList.add("ab-js");

  // ログインの印(auth/session.js と同じ置き場所)。有効かどうかは会員サイトを開いたときに確かめる
  let member = false;
  try { member = !!(sessionStorage.getItem("kouryukai-auth-session") || localStorage.getItem("kouryukai-auth-session")); } catch { member = false; }
  function applyMember() {
    if (!member) return;
    document.querySelectorAll("[data-member-link]").forEach((a) => {
      a.href = "../app/";
      a.textContent = "会員サイトへ";
    });
    document.querySelectorAll("[data-member-text]").forEach((p) => {
      p.textContent = "ログイン中です。紹介先早見表・定例会の予定・紹介の記録などは、会員サイトから使えます。";
    });
  }

  function reveal() {
    const els = document.querySelectorAll(".ab-reveal");
    if (!("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      els.forEach((el) => el.classList.add("is-in"));
      return;
    }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        e.target.classList.add("is-in");
        io.unobserve(e.target);
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
    els.forEach((el) => io.observe(el));
  }

  function start() { applyMember(); reveal(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
