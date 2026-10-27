// 화면 전환(해시 라우터)과 로그인 상태 관리
import { h, clear, toast, icon } from "./dom.js";
import { api, setUnauthorizedHandler } from "./api.js";
import { state, loadQuestions, loadRecords, resetSession } from "./state.js";
import { renderAuth } from "./views/auth.js";
import { renderPractice } from "./views/practice.js";
import { renderExam } from "./views/exam.js";
import { renderNotes } from "./views/notes.js";
import { renderStats } from "./views/stats.js";
import { renderRecords } from "./views/records.js";

const main = document.getElementById("main");
const topbar = document.getElementById("topbar");
const VIEWS = { practice: renderPractice, exam: renderExam, notes: renderNotes, stats: renderStats, records: renderRecords };
const TITLES = { practice: "연습", exam: "모의고사", notes: "오답노트", stats: "통계", records: "내 기록" };
let screen = new AbortController();

function go(route, { replace = false } = {}) {
  const hash = `#/${route}`;
  if (location.hash === hash) render();
  else if (replace) { history.replaceState(null, "", hash); render(); }
  else location.hash = hash;
}

function parseRoute() {
  const [name, arg] = location.hash.replace(/^#\/?/, "").split("/");
  return { name: VIEWS[name] ? name : "practice", arg };
}

function render(message) {
  screen.abort();
  screen = new AbortController();
  clear(main);
  main.className = "main";
  if (!state.user) {
    topbar.hidden = true;
    document.title = "로그인 - SW개발 L5 지필";
    renderAuth(main, { onLogin, message });
    return;
  }
  topbar.hidden = false;
  const { name, arg } = parseRoute();
  for (const a of document.querySelectorAll(".nav a")) {
    if (a.dataset.route === name) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  document.title = `${TITLES[name]} - SW개발 L5 지필`;
  VIEWS[name](main, { signal: screen.signal, go }, arg);
  main.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

async function onLogin(user) {
  state.user = user;
  document.getElementById("who").textContent = user.username;
  await Promise.all([loadQuestions(), loadRecords()]);
  if (!location.hash || location.hash === "#/" || location.hash === "#/login") history.replaceState(null, "", "#/practice");
  render();
}

setUnauthorizedHandler(() => {
  // 처음 접속해서 로그인 전인 경우는 만료가 아니다
  if (!state.user) return;
  resetSession();
  render("로그인이 만료됐습니다. 다시 로그인하세요.");
});

document.getElementById("logout").addEventListener("click", async () => {
  try {
    await api.post("/api/auth/logout");
  } catch {
    // 서버가 꺼져 있어도 화면에서는 로그아웃한다
  }
  resetSession();
  render();
  toast("로그아웃했습니다.");
});

// 테마: 시스템 → 밝게 → 어둡게 순서로 바꾼다. 값은 이 브라우저에만 저장된다.
const THEMES = [
  { key: "system", label: "시스템 설정", icon: "auto" },
  { key: "light", label: "밝은 화면", icon: "sun" },
  { key: "dark", label: "어두운 화면", icon: "moon" },
];
const themeBtn = document.getElementById("theme-toggle");
function currentTheme() {
  return document.documentElement.getAttribute("data-theme") ?? "system";
}
function paintThemeButton() {
  const t = THEMES.find((x) => x.key === currentTheme());
  clear(themeBtn).append(icon(t.icon));
  themeBtn.setAttribute("aria-label", `화면 테마: ${t.label} (눌러서 바꾸기)`);
  themeBtn.title = `화면 테마: ${t.label}`;
}
themeBtn.addEventListener("click", () => {
  const next = THEMES[(THEMES.findIndex((x) => x.key === currentTheme()) + 1) % THEMES.length].key;
  if (next === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", next);
  try { localStorage.setItem("theme", next); } catch { /* 이번 화면에서만 적용 */ }
  paintThemeButton();
});
paintThemeButton();

// 화면 주소(#/...)가 아닌 해시(예: 본문으로 건너뛰기의 #main)는 화면 전환으로 보지 않는다
window.addEventListener("hashchange", () => {
  if (location.hash === "" || location.hash.startsWith("#/")) render();
});

document.querySelector(".skip-link").addEventListener("click", (e) => {
  e.preventDefault();
  main.focus();
});

// 지금 화면과 같은 메뉴를 다시 누르면 해시가 그대로라 hashchange가 없다. 그때는 처음 화면으로 다시 그린다.
topbar.addEventListener("click", (e) => {
  const a = e.target.closest("a[href^='#/']");
  if (a && a.getAttribute("href") === location.hash) {
    e.preventDefault();
    render();
  }
});

(async function boot() {
  main.append(h("p", { class: "loading" }, "불러오는 중입니다."));
  try {
    const { user } = await api.get("/api/me");
    if (user) await onLogin(user);
    else render();
  } catch (e) {
    resetSession();
    render(e.message);
  }
})();
