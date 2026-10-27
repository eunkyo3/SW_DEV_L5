// 연습·오답노트 풀이: 한 문제씩 풀고 바로 채점한다.
import { h, clear, toast, announce, anySignal } from "../dom.js";
import { questionHeader, answerInput, feedback, grade, isAnswered, verdictOf } from "../question.js";
import { saveAttempt, overrideAttempt } from "../state.js";

export function runQuestions(main, { title, questions, mode, signal, onDone }) {
  let index = 0;
  const results = [];
  let keyCtl;

  function show() {
    keyCtl?.abort();
    clear(main);
    const q = questions[index];
    const myIndex = index;
    // Enter로는 빈 답을 내지 않는다. 답을 모를 때는 "채점하기" 버튼으로 정답을 볼 수 있다.
    const input = answerInput(q, {
      onSubmit: () => (isAnswered(q, input.response) ? submit() : toast("답을 입력하세요. 모르면 '채점하기'를 눌러 정답을 볼 수 있습니다.")),
    });
    const submitBtn = h("button", { type: "button", class: "btn", onclick: () => submit() }, "채점하기");
    const actions = h("div", { class: "actions" },
      submitBtn,
      h("span", { class: "kbd-hint" }, h("kbd", {}, "Enter"), " 채점"),
      h("button", { type: "button", class: "btn btn-quiet", onclick: () => next() }, "건너뛰기"),
      h("button", { type: "button", class: "btn btn-quiet", onclick: finish }, "그만 풀기"));
    const sheet = h("article", { class: "sheet", "aria-labelledby": `qt-${q.id}` },
      questionHeader(q, { number: index + 1, progress: `${index + 1} / ${questions.length}` }),
      h("p", { class: "q-text", id: `qt-${q.id}` }, q.question),
      input.el,
      actions);
    main.append(h("div", { class: "page-head" }, h("h1", {}, title)), sheet);
    input.focus();

    let submitted = false;
    async function submit() {
      if (submitted) return;
      submitted = true;
      const response = input.response;
      const answered = isAnswered(q, response);
      const result = grade(q, response);
      input.markResult(result);
      const entry = { q, score: result.score, attempt: null };
      results.push(entry);
      try {
        entry.attempt = await saveAttempt({ questionId: q.id, mode, score: result.score, response });
      } catch (e) {
        toast(`기록을 저장하지 못했습니다: ${e.message}`);
      }
      // 저장하는 사이에 다른 문제로 넘어갔거나 화면을 떠났으면 여기서 멈춘다
      if (index !== myIndex || signal.aborted || !sheet.isConnected) return;
      let fb = feedback(q, { score: result.score, answered, onOverride: entry.attempt && override });
      async function override() {
        try {
          entry.attempt = await overrideAttempt(entry.attempt);
          entry.score = 1;
          const updated = feedback(q, { score: 1, manual: true, answered });
          fb.replaceWith(updated);
          fb = updated;
          toast("정답으로 인정했습니다.");
          return true;
        } catch (e) {
          toast(e.message);
          return false;
        }
      }
      const v = verdictOf(result.score);
      announce(answered ? `${v.text}. 정답은 ${fb.querySelector(".key-value").textContent}` : `답을 쓰지 않았습니다. 정답은 ${fb.querySelector(".key-value").textContent}`);
      const isLast = index === questions.length - 1;
      const nextBtn = h("button", { type: "button", class: "btn", onclick: () => next() }, isLast ? "결과 보기" : "다음 문제");
      actions.replaceWith(fb, h("div", { class: "actions" }, nextBtn,
        h("span", { class: "kbd-hint" }, h("kbd", {}, "Enter"), " 또는 ", h("kbd", {}, "→"), isLast ? " 결과 보기" : " 다음 문제")));
      nextBtn.focus({ preventScroll: true });
      fb.scrollIntoView({ block: "nearest", behavior: "smooth" });
      keyCtl = new AbortController();
      document.addEventListener("keydown", (e) => {
        if (e.isComposing || e.target.closest?.("input, select, textarea")) return;
        if (e.key === "ArrowRight" || (e.key === "Enter" && e.target === document.body)) {
          e.preventDefault();
          next();
        }
      }, { signal: anySignal([keyCtl.signal, signal]) });
    }
  }

  function next() {
    if (index < questions.length - 1) {
      index++;
      show();
    } else {
      finish();
    }
  }

  function finish() {
    keyCtl?.abort();
    clear(main);
    const done = results.length;
    const right = results.filter((r) => r.score >= 1).length;
    const avg = done ? Math.round((results.reduce((s, r) => s + r.score, 0) / done) * 100) : 0;
    const wrong = results.filter((r) => r.score < 1).map((r) => r.q);
    main.append(
      h("div", { class: "page-head" }, h("h1", {}, `${title} 결과`)),
      h("div", { class: "sheet" },
        done === 0
          ? h("p", {}, "채점한 문제가 없습니다.")
          : h("div", { class: "summary-line" },
            h("div", {}, h("b", {}, `${done}`), h("span", {}, "푼 문제")),
            h("div", {}, h("b", {}, `${right}`), h("span", {}, "정답")),
            h("div", {}, h("b", {}, `${avg}점`), h("span", {}, "평균 점수"))),
        h("div", { class: "actions" },
          wrong.length > 0 && h("button", {
            type: "button", class: "btn",
            onclick: () => runQuestions(main, { title: "틀린 문제 다시 풀기", questions: wrong, mode: "review", signal, onDone }),
          }, `틀린 ${wrong.length}문제 다시 풀기`),
          h("button", { type: "button", class: "btn btn-line", onclick: onDone }, "처음으로"))));
  }

  if (questions.length === 0) {
    finish();
    return;
  }
  show();
}
