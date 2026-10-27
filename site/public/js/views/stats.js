// 통계: 문항별 마지막 풀이 기준 정답률과 모의고사 기록
import { h, pct, fmtDate } from "../dom.js";
import { UNITS, TYPES, PASS_SCORE, accuracy, examResult } from "../store.js";
import { state } from "../state.js";

// 정답률 막대 한 줄. 값은 막대 옆 글자로도 보여 주고, Pass 기준(60%) 점선을 겹친다
function barRow(label, g) {
  const rate = g.rate;
  const fill = h("span", { class: "bar-fill" });
  fill.style.width = `${Math.round((rate ?? 0) * 100)}%`;
  if (rate == null) fill.hidden = true;
  const passLine = h("span", { class: "bar-pass", "aria-hidden": "true" });
  passLine.style.left = `${PASS_SCORE}%`;
  const tip = `${label}: 정답률 ${pct(rate)}, ${g.total}문제 중 ${g.solved}문제 풀이`;
  return h("div", { class: "bar-row", role: "group", tabindex: "0", "aria-label": tip, dataset: { tip } },
    h("span", { class: "bar-tip", "aria-hidden": "true" }, tip),
    h("span", { class: "label" }, label),
    h("span", { class: "bar-track" }, fill, passLine),
    h("span", { class: "value" }, pct(rate), h("small", {}, `${g.solved}/${g.total} 풀이`)));
}

const legend = () => h("div", { class: "bar-legend" }, h("i", {}), `점선은 Pass 기준 ${PASS_SCORE}%입니다. 정답률은 문제마다 마지막으로 푼 결과로 계산합니다.`);

export function renderStats(main) {
  const qs = state.questions.filter((q) => q.unit !== "etc");
  const head = h("div", { class: "page-head" }, h("h1", {}, "통계"), h("p", {}, "어느 단위와 능력단위요소가 약한지 확인합니다."));
  if (state.attempts.length === 0) {
    main.append(head, h("div", { class: "sheet empty" }, h("h2", {}, "아직 풀이 기록이 없습니다"),
      h("p", {}, "연습이나 모의고사를 풀면 단위별 정답률이 여기에 나옵니다."), h("a", { class: "btn", href: "#/practice" }, "연습하러 가기")));
    return;
  }

  // 범위 밖(etc) 문항과 지금은 없는 문항의 기록은 "푼 문제"에 세지 않는다
  const inScope = new Set(qs.map((q) => q.id));
  const solvedIds = new Set(state.attempts.map((a) => a.questionId).filter((id) => inScope.has(id)));
  const byUnit = accuracy(qs, state.attempts, (q) => q.unit);
  const byType = accuracy(qs, state.attempts, (q) => q.type);
  const totalRate = accuracy(qs, state.attempts, () => "all")[0];

  const unitBars = UNITS.map((u) => barRow(u.name, byUnit.find((g) => g.key === u.key) ?? { total: 0, solved: 0, rate: null }));
  const typeBars = TYPES.map((t) => barRow(t.name, byType.find((g) => g.key === t.key) ?? { total: 0, solved: 0, rate: null }));

  const elementSections = UNITS.map((u) => {
    const unitQs = qs.filter((q) => q.unit === u.key);
    // 능력단위요소를 학습 순서(section 번호 1-1, 2-1 …)대로 놓는다
    const firstSection = new Map();
    for (const q of unitQs) {
      const s = q.section ?? "";
      if (!firstSection.has(q.element) || s < firstSection.get(q.element)) firstSection.set(q.element, s);
    }
    const groups = accuracy(unitQs, state.attempts, (q) => q.element)
      .sort((a, b) => firstSection.get(a.key).localeCompare(firstSection.get(b.key)));
    return h("div", { class: "section" }, h("h3", {}, u.name),
      groups.length ? h("div", { class: "bars" }, groups.map((g) => barRow(g.key, g))) : h("p", { class: "disclaimer" }, "아직 문제가 없습니다."));
  });

  const exams = [...state.exams].sort((a, b) => b.finishedAt.localeCompare(a.finishedAt));
  const examTable = exams.length === 0
    ? h("p", { class: "empty" }, "아직 본 모의고사가 없습니다. ", h("a", { href: "#/exam" }, "모의고사 보기"))
    : h("div", { class: "table-wrap" }, h("table", { class: "result-table" },
      h("thead", {}, h("tr", {}, h("th", {}, "날짜"), UNITS.map((u) => h("th", { class: "num" }, u.name)), h("th", { class: "num" }, "Pass"))),
      h("tbody", {}, exams.map((e) => {
        const r = examResult(e, state.attempts, state.byId);
        return h("tr", {},
          h("td", {}, h("a", { href: `#/exam/${e.id}` }, fmtDate(e.finishedAt))),
          UNITS.map((u) => {
            const s = r.units.find((x) => x.unit === u.key);
            return h("td", { class: "num" }, s ? `${s.score}${s.pass ? "" : " ✕"}` : "–");
          }),
          h("td", { class: "num" }, `${r.passCount}/${r.units.length}`));
      }))));

  main.classList.add("wide");
  main.append(head,
    h("div", { class: "sheet" },
      h("div", { class: "summary-line" },
        h("div", {}, h("b", {}, `${solvedIds.size} / ${qs.length}`), h("span", {}, "푼 문제")),
        h("div", {}, h("b", {}, pct(totalRate?.rate)), h("span", {}, "전체 정답률")),
        h("div", {}, h("b", {}, `${state.attempts.length}`), h("span", {}, "누적 풀이 횟수"))),
      h("div", { class: "section" }, h("h2", {}, "능력단위별 정답률"), h("div", { class: "bars" }, unitBars), legend()),
      h("div", { class: "section" }, h("h2", {}, "문항 유형별 정답률"), h("div", { class: "bars" }, typeBars))),
    h("div", { class: "sheet section" }, h("h2", {}, "능력단위요소별 정답률"), elementSections, legend()),
    h("div", { class: "sheet section" }, h("h2", {}, "모의고사 기록"),
      h("p", { class: "disclaimer" }, `점수는 단위별 정답률을 100점으로 환산한 값이고, ✕는 ${PASS_SCORE}점 미만입니다. 날짜를 누르면 문제별 채점을 볼 수 있습니다.`),
      examTable));
}
