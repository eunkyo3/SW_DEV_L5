// 모의고사: 시간 제한 안에 모두 푼 뒤 한꺼번에 채점한다. 진행 중인 시험은 탭을 새로 고쳐도 이어 볼 수 있다.
import { h, clear, toast, svg, announce, openDialog } from "../dom.js";
import { questionHeader, answerInput, feedback, grade, isAnswered } from "../question.js";
import { KINDS, PASS_SCORE, pickExamQuestions, examResult, unitName, uid } from "../store.js";
import { state, saveExam, overrideAttempt } from "../state.js";

const PRESETS = {
  real: { perUnit: 3, label: "실전형", desc: "단위별 3문제, 모두 12문제. 2025년 1회 응시자 복기와 같은 구성입니다." },
  drill: { perUnit: 10, label: "연습형", desc: "단위별 10문제, 모두 40문제. 범위를 넓게 점검할 때 씁니다." },
};
const RETRY_MS = 5000;
const progressKey = () => `exam-progress-${state.user?.username}`;

// 저장된 진행 상황이 지금 형식과 맞을 때만 쓴다(형식이 바뀌었거나 손상됐으면 버린다)
function loadProgress() {
  let p = null;
  try { p = JSON.parse(sessionStorage.getItem(progressKey()) || "null"); } catch { p = null; }
  const ok = p && typeof p.clientId === "string" && Array.isArray(p.questionIds) && p.questionIds.length > 0
    && p.responses && typeof p.responses === "object" && typeof p.startedAt === "string"
    && (p.deadline === null || Number.isFinite(p.deadline)) && p.config && PRESETS[p.config.preset];
  if (!ok) { clearProgress(); return null; }
  return p;
}
function saveProgress(p) {
  try { sessionStorage.setItem(progressKey(), JSON.stringify(p)); } catch { /* 새로 고치면 이어 보기만 안 될 뿐 시험은 계속된다 */ }
}
function clearProgress() {
  try { sessionStorage.removeItem(progressKey()); } catch { /* 무시 */ }
}

export function renderExam(main, ctx, examId) {
  if (examId) return renderResult(main, ctx, Number(examId));
  const p = loadProgress();
  if (p && p.questionIds.every((id) => state.byId.has(id))) return runExam(main, ctx, p);
  return renderSetup(main, ctx);
}

function renderSetup(main, ctx) {
  let preset = "real";
  let minutes = 40;
  let kinds = KINDS.map((k) => k.key);
  const err = h("p", { class: "form-error", role: "alert" });

  const cards = Object.entries(PRESETS).map(([key, p]) => h("label", { class: "option-card" },
    h("span", { class: "title" }, h("input", { type: "radio", name: "preset", checked: key === preset, onchange: () => { preset = key; } }), p.label),
    h("span", { class: "desc" }, p.desc)));

  const start = () => {
    const qs = pickExamQuestions(state.questions, PRESETS[preset].perUnit, kinds);
    if (qs.length === 0) { err.textContent = "출처를 하나 이상 고르세요."; return; }
    const now = Date.now();
    const p = {
      clientId: uid(),
      config: { preset, perUnit: PRESETS[preset].perUnit, minutes, kinds },
      questionIds: qs.map((q) => q.id),
      responses: {},
      startedAt: new Date(now).toISOString(),
      deadline: minutes ? now + minutes * 60_000 : null,
      index: 0,
    };
    saveProgress(p);
    runExam(main, ctx, p);
  };

  main.append(
    h("div", { class: "page-head" }, h("h1", {}, "모의고사"), h("p", {}, "실제 지필평가처럼 4개 단위를 한 번에 풀고, 끝난 뒤 단위별로 채점합니다.")),
    h("div", { class: "sheet" },
      h("fieldset", {}, h("legend", {}, "구성"), h("div", { class: "option-cards" }, cards)),
      h("fieldset", {}, h("legend", {}, "시험 시간"),
        h("div", { class: "chips" }, [[40, "40분 (실제 시험)"], [60, "60분"], [90, "90분"], [0, "제한 없음"]].map(([m, label]) =>
          h("label", { class: "chip" }, h("input", { type: "radio", name: "minutes", checked: m === minutes, onchange: () => { minutes = m; } }), label)))),
      h("fieldset", {}, h("legend", {}, "출처"),
        h("div", { class: "chips" }, KINDS.map((k) => h("label", { class: "chip" },
          h("input", { type: "checkbox", checked: true, onchange: (e) => { kinds = e.target.checked ? [...kinds, k.key] : kinds.filter((x) => x !== k.key); } }),
          k.name)))),
      err,
      h("div", { class: "actions" }, h("button", { type: "button", class: "btn", onclick: start }, "모의고사 시작"),
        h("span", { class: "kbd-hint" }, "시험 중에는 정답을 보여 주지 않습니다."))));
}

function runExam(main, ctx, p) {
  const questions = p.questionIds.map((id) => state.byId.get(id));
  let current = null;
  let done = false;        // 서버에 저장까지 끝남
  let submitting = false;  // 제출 요청이 진행 중
  let lastTry = 0;         // 마지막 제출 시도 시각(자동 재시도 간격용)
  let warned = false;
  let dialog = null;

  const timerEl = h("span", { class: "timer", role: "timer", "aria-live": "off" });
  const answeredEl = h("span", { class: "kbd-hint" });
  const grid = h("div", { class: "qgrid", role: "navigation", "aria-label": "문제 번호" });
  const body = h("div", {});
  const submitBtn = h("button", { type: "button", class: "btn", onclick: () => confirmSubmit() }, "제출하기");
  clear(main);
  main.append(h("div", { class: "exam-bar" }, timerEl, answeredEl, submitBtn), grid, body);

  const timeLeft = () => (p.deadline ? Math.max(0, p.deadline - Date.now()) : Infinity);

  const tick = () => {
    if (!p.deadline) { timerEl.textContent = "시간 제한 없음"; return; }
    const left = timeLeft();
    const m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000);
    timerEl.textContent = `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    timerEl.classList.toggle("low", left <= 5 * 60_000);
    timerEl.setAttribute("aria-label", `남은 시간 ${m}분 ${s}초`);
    if (!warned && left <= 5 * 60_000 && left > 0) {
      warned = true;
      // 다시 열었을 때는 5분보다 적게 남았을 수 있으니 실제 남은 시간을 알린다
      const msg = left > 60_000 ? `남은 시간이 ${Math.ceil(left / 60_000)}분 이하입니다.` : `남은 시간이 ${Math.ceil(left / 1000)}초입니다.`;
      announce(msg);
      toast(msg);
    }
    if (left === 0) {
      // 마감 뒤에는 답을 고칠 수 없다. 제출이 실패했으면 몇 초마다 다시 시도한다.
      if (!body.inert) {
        body.inert = true;
        grid.inert = true;
        dialog?.close();
        toast("시간이 끝났습니다. 답안을 제출합니다.");
      }
      if (!done && !submitting && Date.now() - lastTry >= RETRY_MS) submit();
    }
  };
  const timer = setInterval(tick, 1000);
  ctx.signal.addEventListener("abort", () => clearInterval(timer));
  window.addEventListener("beforeunload", (e) => {
    if (done) return;
    e.preventDefault();
    e.returnValue = "";
  }, { signal: ctx.signal });

  function drawGrid() {
    clear(grid);
    let lastUnit = null;
    questions.forEach((q, i) => {
      if (q.unit !== lastUnit) {
        grid.append(h("span", { class: "unit-sep" }, unitName(q.unit)));
        lastUnit = q.unit;
      }
      const answered = isAnswered(q, p.responses[q.id]);
      grid.append(h("button", {
        type: "button", class: answered ? "done" : "", "aria-current": String(i === p.index),
        "aria-label": `${i + 1}번 ${answered ? "답함" : "안 답함"}`, onclick: () => go(i),
      }, i + 1));
    });
    const n = questions.filter((q) => isAnswered(q, p.responses[q.id])).length;
    answeredEl.textContent = `답한 문제 ${n} / ${questions.length}`;
  }

  function go(i) {
    p.index = i;
    saveProgress(p);
    const q = questions[i];
    current = answerInput(q, {
      initial: p.responses[q.id],
      onChange: (r) => { p.responses[q.id] = r; saveProgress(p); drawGrid(); },
      onSubmit: () => (i < questions.length - 1 ? go(i + 1) : submitBtn.focus()),
    });
    clear(body);
    body.append(h("article", { class: "sheet", "aria-labelledby": `qt-${q.id}` },
      questionHeader(q, { number: i + 1, progress: `${i + 1} / ${questions.length}` }),
      h("p", { class: "q-text", id: `qt-${q.id}` }, q.question),
      current.el,
      h("div", { class: "actions" },
        h("button", { type: "button", class: "btn btn-line", disabled: i === 0, onclick: () => go(i - 1) }, "이전 문제"),
        i < questions.length - 1
          ? h("button", { type: "button", class: "btn btn-line", onclick: () => go(i + 1) }, "다음 문제")
          : h("button", { type: "button", class: "btn", onclick: () => confirmSubmit() }, "제출하기"),
        h("span", { class: "kbd-hint" }, h("kbd", {}, "Enter"), " 다음 문제"))));
    drawGrid();
    current.focus({ preventScroll: true });
    body.scrollIntoView({ block: "nearest" });
  }

  function confirmSubmit() {
    const left = questions.filter((q) => !isAnswered(q, p.responses[q.id])).length;
    // 마감 뒤에는 답을 고칠 수 없으니 "계속 풀기"를 묻지 않고 바로 제출한다
    if (left === 0 || timeLeft() === 0) return submit();
    dialog = h("dialog", { "aria-labelledby": "dlg-t" },
      h("h2", { id: "dlg-t" }, "제출할까요?"),
      h("p", {}, `답하지 않은 문제가 ${left}개 있습니다. 제출하면 0점으로 채점합니다.`),
      h("div", { class: "actions" },
        h("button", { type: "button", class: "btn", onclick: () => { dialog.close(); submit(); } }, "제출하기"),
        h("button", { type: "button", class: "btn btn-line", onclick: () => dialog.close() }, "계속 풀기")));
    dialog.addEventListener("close", () => { dialog = null; });
    openDialog(dialog, ctx.signal);
  }

  async function submit() {
    if (done || submitting) return;
    submitting = true;
    lastTry = Date.now();
    submitBtn.disabled = true;
    // 마감이 지난 뒤 다시 열어 제출해도 푼 시간은 마감 시각까지로 자른다
    const finishedAt = new Date(p.deadline ? Math.min(Date.now(), p.deadline) : Date.now()).toISOString();
    const attempts = questions.map((q) => {
      const response = p.responses[q.id] ?? null;
      return { questionId: q.id, score: grade(q, response).score, response };
    });
    try {
      const exam = await saveExam({ clientId: p.clientId, config: p.config, startedAt: p.startedAt, finishedAt, attempts });
      done = true;
      clearInterval(timer);
      clearProgress();
      ctx.go(`exam/${exam.id}`);
    } catch (e) {
      // 타이머는 계속 돌고, 마감 뒤라면 tick이 다시 제출한다
      submitBtn.disabled = false;
      toast(`제출 기록을 저장하지 못했습니다: ${e.message}${timeLeft() === 0 ? " 잠시 뒤 다시 시도합니다." : ""}`);
    } finally {
      submitting = false;
    }
  }

  go(Math.min(p.index ?? 0, questions.length - 1));
  tick();
}

function passMark(pass) {
  const d = pass ? "M12 3.5a8.5 8.5 0 1 0 0.01 0" : "M5 5 L19 19 M19 5 L5 19";
  return h("span", { class: "pass-mark" }, svg("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" }, svg("path", { d })), pass ? "Pass" : "Fail");
}

function renderResult(main, ctx, examId) {
  const exam = state.exams.find((e) => e.id === examId);
  if (!exam) {
    main.append(h("div", { class: "empty" }, h("h2", {}, "모의고사 기록을 찾을 수 없습니다."),
      h("p", {}, "다른 계정으로 본 시험이거나 기록을 초기화했을 수 있습니다."),
      h("a", { href: "#/exam" }, "새 모의고사 보기")));
    return;
  }
  const minutes = Math.round((new Date(exam.finishedAt) - new Date(exam.startedAt)) / 60000);
  const reviewList = h("div", { class: "review-list" });

  function summary() {
    const result = examResult(exam, state.attempts, state.byId);
    return h("div", { class: "sheet" },
      h("div", { class: "summary-line" },
        h("div", {}, h("b", {}, `${result.passCount} / ${result.units.length}`), h("span", {}, `Pass한 단위 (단위별 ${PASS_SCORE}점 이상)`))),
      h("table", { class: "result-table" },
        h("thead", {}, h("tr", {}, h("th", {}, "능력단위"), h("th", { class: "num" }, "문항"), h("th", { class: "num" }, "점수"), h("th", {}, "판정"))),
        h("tbody", {}, result.units.map((u) => h("tr", {},
          h("td", {}, u.name), h("td", { class: "num" }, `${u.count}문제`), h("td", { class: "num" }, `${u.score}점`), h("td", {}, passMark(u.pass)))))),
      h("p", { class: "disclaimer" }, "실제 배점이 공개되지 않아, 단위별 정답률을 100점으로 환산한 점수입니다. 부분 정답은 맞힌 비율만큼 점수를 줍니다."),
      h("div", { class: "actions" },
        h("a", { class: "btn", href: "#/exam" }, "새 모의고사"),
        h("a", { class: "btn btn-line", href: "#/notes" }, "오답노트 보기")));
  }
  let summaryEl = summary();
  const attempts = examResult(exam, state.attempts, state.byId).attempts;
  const wrongCount = h("span", {}, `${attempts.filter((a) => a.score < 1).length}`);
  const onlyWrong = h("input", { type: "checkbox", onchange: applyFilter });
  function applyFilter() {
    for (const el of reviewList.children) el.hidden = onlyWrong.checked && el.dataset.full === "1";
  }

  main.append(
    h("div", { class: "page-head" }, h("h1", {}, "모의고사 결과"),
      h("p", {}, `${PRESETS[exam.config.preset]?.label ?? "모의고사"}, 푼 시간 약 ${minutes}분`)),
    summaryEl,
    h("div", { class: "section" }, h("h2", {}, "문제별 채점"),
      h("label", { class: "toggle" }, onlyWrong, h("span", {}, "틀린 문제만 보기 (", wrongCount, "문제)")),
      reviewList));
  attempts.forEach((a, i) => {
    const item = reviewItem(a, i);
    if (item) reviewList.append(item);
  });

  function reviewItem(attempt, i) {
    const q = state.byId.get(attempt.questionId);
    if (!q) return null;
    const input = answerInput(q, { initial: attempt.response ?? undefined, disabled: true });
    // 직접 인정한 문항은 오답 표시를 하지 않는다
    if (!attempt.manual) input.markResult(grade(q, attempt.response));
    const sheet = h("article", { class: "sheet", dataset: { full: attempt.score >= 1 ? "1" : "0" } },
      questionHeader(q, { number: i + 1 }),
      h("p", { class: "q-text" }, q.question),
      input.el,
      feedback(q, {
        score: attempt.score, manual: attempt.manual, answered: isAnswered(q, attempt.response),
        onOverride: async () => {
          try {
            const updated = await overrideAttempt(attempt);
            // 페이지 전체를 다시 그리지 않고, 이 문항과 위의 점수표만 바꾼다
            const fresh = reviewItem(updated, i);
            sheet.replaceWith(fresh);
            // 누른 버튼이 사라졌으니 바뀐 문항으로 포커스를 옮겨 키보드 위치를 지킨다
            fresh.tabIndex = -1;
            fresh.focus({ preventScroll: true });
            const next = summary();
            summaryEl.replaceWith(next);
            summaryEl = next;
            wrongCount.textContent = `${reviewList.querySelectorAll(".sheet[data-full='0']").length}`;
            applyFilter();
            toast("정답으로 인정하고 점수를 다시 계산했습니다.");
            return true;
          } catch (e) {
            toast(e.message);
            return false;
          }
        },
      }));
    return sheet;
  }
}
