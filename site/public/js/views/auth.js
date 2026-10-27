import { h } from "../dom.js";
import { api } from "../api.js";
import { UNITS } from "../store.js";

const CODES = { req: "2001020201", pkg: "2001020209", test: "2001020226", sec: "2001020611" };

export function renderAuth(main, { onLogin, message }) {
  let mode = "login";
  const err = h("p", { class: "form-error", role: "alert" }, message ?? "");
  // 도움말은 레이블 밖에 두고 aria-describedby로 잇는다(입력란 이름에 섞이지 않게)
  const userHelp = h("span", { class: "field-help", id: "username-help", hidden: true }, "영문, 숫자, 밑줄(_)로 3~20자");
  const pwHelp = h("span", { class: "field-help", id: "password-help", hidden: true }, "8자 이상");
  const username = h("input", { type: "text", id: "username", name: "username", autocomplete: "username", required: true, minlength: "3", maxlength: "20", autocapitalize: "off", spellcheck: "false" });
  const password = h("input", { type: "password", id: "password", name: "password", autocomplete: "current-password", required: true, minlength: "8", maxlength: "128" });
  const password2 = h("input", { type: "password", id: "password2", name: "password2", autocomplete: "new-password", minlength: "8", maxlength: "128" });
  const confirmField = h("div", { class: "field", hidden: true }, h("label", { htmlFor: "password2" }, "비밀번호 확인"), password2);
  const submit = h("button", { type: "submit", class: "btn" }, "로그인");

  const MODES = ["login", "signup"];
  const tabs = MODES.map((m) => h("button", {
    type: "button", role: "tab", id: `tab-${m}`, "aria-selected": String(m === mode), "aria-controls": "auth-panel",
    tabindex: m === mode ? "0" : "-1",
    onclick: () => setMode(m),
    onkeydown: (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      const next = MODES[(MODES.indexOf(mode) + 1) % MODES.length];
      setMode(next);
      tabs[MODES.indexOf(next)].focus();
    },
  }, m === "login" ? "로그인" : "회원가입"));

  function setMode(m) {
    mode = m;
    tabs.forEach((t, i) => {
      const on = MODES[i] === m;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
    });
    form.setAttribute("aria-labelledby", `tab-${m}`);
    confirmField.hidden = m === "login";
    password2.required = m === "signup";
    userHelp.hidden = pwHelp.hidden = m === "login";
    // 숨긴 도움말도 describedby로 이어 두면 읽히므로, 가입 화면에서만 잇는다
    for (const [input, help] of [[username, userHelp], [password, pwHelp]]) {
      if (m === "signup") input.setAttribute("aria-describedby", help.id);
      else input.removeAttribute("aria-describedby");
    }
    password.autocomplete = m === "login" ? "current-password" : "new-password";
    submit.textContent = m === "login" ? "로그인" : "가입하고 시작하기";
    err.textContent = "";
  }

  const form = h("form", {
    novalidate: true, role: "tabpanel", id: "auth-panel", "aria-labelledby": "tab-login",
    onsubmit: async (e) => {
      e.preventDefault();
      err.textContent = "";
      const u = username.value.trim();
      if (!/^[A-Za-z0-9_]{3,20}$/.test(u)) return fail("아이디는 영문, 숫자, 밑줄(_)로 3~20자입니다.", username);
      if (password.value.length < 8) return fail("비밀번호는 8자 이상입니다.", password);
      if (mode === "signup" && password.value !== password2.value) return fail("비밀번호 확인이 일치하지 않습니다.", password2);
      submit.disabled = true;
      try {
        const { user } = await api.post(mode === "login" ? "/api/auth/login" : "/api/auth/signup", { username: u, password: password.value });
        await onLogin(user);
      } catch (ex) {
        fail(ex.message);
      } finally {
        submit.disabled = false;
      }
    },
  },
  h("div", { class: "field" }, h("label", { htmlFor: "username" }, "아이디"), username, userHelp),
  h("div", { class: "field" }, h("label", { htmlFor: "password" }, "비밀번호"), password, pwHelp),
  confirmField,
  err,
  submit);

  function fail(msg, field) {
    err.textContent = msg;
    field?.focus();
  }

  main.append(h("div", { class: "auth" },
    h("div", { class: "auth-inner" },
      h("div", { class: "auth-intro" },
        h("h1", {}, "SW개발_L5 지필평가 문제풀이"),
        h("p", { class: "lead" }, "공식 모의평가, 큐넷 공개 예시, 응시자 복기, 학습모듈 기반 문제로 연습합니다. 틀린 문제는 오답노트에 모이고, 40분 모의고사로 단위별 Pass 여부를 확인합니다."),
        h("ul", { class: "unit-list" }, UNITS.map((u) => h("li", {}, h("span", {}, u.name), h("span", { class: "code" }, CODES[u.key]))))),
      h("div", { class: "auth-card" },
        h("div", { class: "tabs", role: "tablist", "aria-label": "로그인 또는 회원가입" }, tabs),
        form,
        h("p", { class: "storage-note" }, "계정과 풀이 기록은 이 PC에서 실행 중인 서버의 SQLite 파일(site/data/app.db)에만 저장됩니다.")))));
  username.focus();
}
