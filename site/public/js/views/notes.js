// 오답노트: 틀린 뒤 3번 연속 맞히기 전까지 남아 있는 문제
import { h, fmtDate } from "../dom.js";
import { UNITS, wrongNote, unitName, typeName, NOTE_GRADUATE_STREAK } from "../store.js";
import { state } from "../state.js";
import { runQuestions } from "./runner.js";

export function renderNotes(main, ctx) {
  const notes = wrongNote(state.attempts).filter((n) => state.byId.has(n.questionId));
  const head = h("div", { class: "page-head" }, h("h1", {}, "오답노트"),
    h("p", {}, `틀린 문제를 모아 둡니다. 그 문제를 ${NOTE_GRADUATE_STREAK}번 연속 맞히면 오답노트에서 빠집니다.`));

  if (notes.length === 0) {
    main.append(head, h("div", { class: "sheet empty" },
      h("h2", {}, "남은 오답이 없습니다"),
      h("p", {}, state.attempts.length ? "틀린 문제를 모두 세 번 연속 맞혔습니다." : "연습이나 모의고사에서 문제를 풀면 틀린 문제가 여기에 모입니다."),
      h("a", { class: "btn", href: "#/practice" }, "연습하러 가기")));
    return;
  }

  const solve = (list, title) => runQuestions(main, {
    title, questions: list.map((n) => state.byId.get(n.questionId)), mode: "review", signal: ctx.signal, onDone: () => ctx.go("notes"),
  });

  const sections = UNITS.concat([{ key: "etc", name: unitName("etc") }]).map((u) => {
    const list = notes.filter((n) => state.byId.get(n.questionId).unit === u.key);
    if (!list.length) return null;
    return h("section", { class: "section" },
      h("div", { class: "actions" }, h("h2", {}, `${u.name} ${list.length}문제`),
        h("button", { type: "button", class: "btn btn-line", onclick: () => solve(list, `오답노트: ${u.name}`) }, "이 단위만 풀기")),
      h("ul", { class: "list" }, list.map((n) => {
        const q = state.byId.get(n.questionId);
        return h("li", {},
          h("div", {},
            h("div", { class: "q-preview" }, q.question),
            h("div", { class: "meta" }, `${typeName(q.type)}, 틀린 횟수 ${n.wrongCount}, 연속 정답 ${n.streak}/${NOTE_GRADUATE_STREAK}`)),
          h("span", { class: "meta" }, fmtDate(n.lastAt)));
      })));
  });

  main.append(head,
    h("div", { class: "sheet" },
      h("div", { class: "summary-line" }, h("div", {}, h("b", {}, `${notes.length}`), h("span", {}, "남은 오답"))),
      h("div", { class: "actions" }, h("button", { type: "button", class: "btn", onclick: () => solve(notes, "오답노트") }, "모두 다시 풀기"))),
    ...sections.filter(Boolean));
}
