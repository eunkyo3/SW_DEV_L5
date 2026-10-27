// 연습 설정 화면: 단위, 능력단위요소, 유형, 출처로 거르고 풀기 시작
import { h, clear } from "../dom.js";
import { UNITS, TYPES, KINDS, groupByQuestion, shuffle } from "../store.js";
import { state } from "../state.js";
import { runQuestions } from "./runner.js";

const PREF_KEY = "practice-filter";
const defaults = () => ({
  units: UNITS.map((u) => u.key), element: "", types: TYPES.map((t) => t.key), kinds: KINDS.map((k) => k.key),
  status: "all", order: "seq", includeEtc: false,
});

// 저장된 값은 형식을 확인하고, 맞지 않는 항목만 기본값으로 되돌린다
function loadPrefs() {
  const d = defaults();
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(PREF_KEY) || "{}") ?? {}; } catch { saved = {}; }
  const strArr = (v) => Array.isArray(v) && v.every((x) => typeof x === "string");
  return {
    units: strArr(saved.units) ? saved.units : d.units,
    element: typeof saved.element === "string" ? saved.element : d.element,
    types: strArr(saved.types) ? saved.types : d.types,
    kinds: strArr(saved.kinds) ? saved.kinds : d.kinds,
    status: ["all", "new", "wrong"].includes(saved.status) ? saved.status : d.status,
    order: ["seq", "random"].includes(saved.order) ? saved.order : d.order,
    includeEtc: typeof saved.includeEtc === "boolean" ? saved.includeEtc : d.includeEtc,
  };
}
function savePrefs(p) {
  try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch { /* 저장소를 못 쓰면 이번 화면에서만 유지 */ }
}

export function renderPractice(main, ctx) {
  const f = loadPrefs();
  const byQ = groupByQuestion(state.attempts);

  function matches(q) {
    if (q.unit === "etc") { if (!f.includeEtc) return false; }
    else if (!f.units.includes(q.unit)) return false;
    if (f.element && q.element !== f.element) return false;
    if (!f.types.includes(q.type) || !f.kinds.includes(q.source.kind)) return false;
    const tries = byQ.get(q.id);
    if (f.status === "new" && tries) return false;
    if (f.status === "wrong" && !tries?.some((a) => a.score < 1)) return false;
    return true;
  }

  const countEl = h("strong", {});
  const startBtn = h("button", { type: "button", class: "btn", onclick: start }, "풀기 시작");
  const elementField = h("label", { class: "field" });

  function refresh() {
    // 단위를 하나만 골랐을 때만 능력단위요소로 더 좁힐 수 있다. 요소 선택을 먼저 정리해야 개수가 맞는다.
    clear(elementField);
    const only = f.units.length === 1 ? f.units[0] : null;
    const elements = only ? [...new Set(state.questions.filter((q) => q.unit === only).map((q) => q.element))] : [];
    if (!elements.includes(f.element)) f.element = "";
    elementField.hidden = !only;
    if (only) {
      elementField.append(h("span", {}, "능력단위요소"),
        h("select", { onchange: (e) => { f.element = e.target.value; refresh(); } },
          h("option", { value: "", selected: !f.element }, "전체"),
          elements.map((el) => h("option", { value: el, selected: f.element === el }, el))));
    }
    savePrefs(f);
    const n = state.questions.filter(matches).length;
    countEl.textContent = `${n}문제`;
    startBtn.disabled = n === 0;
  }

  const countFor = (pred) => state.questions.filter(pred).length;
  const chipGroup = (legend, items, key, countPred) => h("fieldset", {},
    h("legend", {}, legend),
    h("div", { class: "chips" }, items.map((it) => h("label", { class: "chip" },
      h("input", {
        type: "checkbox", checked: f[key].includes(it.key),
        onchange: (e) => {
          f[key] = e.target.checked ? [...f[key], it.key] : f[key].filter((x) => x !== it.key);
          refresh();
        },
      }),
      it.name, h("span", { class: "count" }, countFor((q) => countPred(q, it.key)))))));

  const radioGroup = (legend, name, items) => h("fieldset", {},
    h("legend", {}, legend),
    h("div", { class: "chips" }, items.map(([value, label]) => h("label", { class: "chip" },
      h("input", { type: "radio", name, checked: f[name] === value, onchange: () => { f[name] = value; refresh(); } }), label))));

  function start() {
    let list = state.questions.filter(matches);
    if (f.order === "random") list = shuffle(list);
    runQuestions(main, { title: "연습", questions: list, mode: "practice", signal: ctx.signal, onDone: () => ctx.go("practice") });
  }

  main.append(
    h("div", { class: "page-head" }, h("h1", {}, "연습"), h("p", {}, "범위를 고르고 한 문제씩 풀면 바로 채점합니다.")),
    h("div", { class: "sheet" },
      chipGroup("능력단위", UNITS, "units", (q, k) => q.unit === k),
      elementField,
      chipGroup("문항 유형", TYPES, "types", (q, k) => q.type === k && q.unit !== "etc"),
      chipGroup("출처", KINDS, "kinds", (q, k) => q.source.kind === k && q.unit !== "etc"),
      radioGroup("풀이 기록", "status", [["all", "전체"], ["new", "안 푼 문제만"], ["wrong", "틀린 적 있는 문제만"]]),
      radioGroup("순서", "order", [["seq", "순서대로"], ["random", "무작위"]]),
      h("label", { class: "toggle" },
        h("input", { type: "checkbox", checked: f.includeEtc, onchange: (e) => { f.includeEtc = e.target.checked; refresh(); } }),
        `범위 밖 공개 예시(자바 문법 등 ${countFor((q) => q.unit === "etc")}문제)도 포함`),
      h("div", { class: "setup-summary" }, h("span", {}, "조건에 맞는 문제 ", countEl), startBtn)));
  refresh();
}
