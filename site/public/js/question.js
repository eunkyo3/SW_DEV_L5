// 문항 하나를 시험지 형태로 그리고, 답안 입력과 채점 결과 표시를 맡는다.
import { h, penMark, icon } from "./dom.js";
import { grade, formatAnswer, acceptedAlternatives, blankCountOf, isAnswered } from "./grading.js";
import { unitName, typeName, kindOf } from "./store.js";

const CIRCLED = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩", "⑪", "⑫"];

function hintFor(q) {
  switch (q.type) {
    case "ox": return "옳으면 O, 틀리면 X를 고르세요.";
    case "choice": return `보기에서 ${q.pickCount}개를 고르세요.`;
    case "match": return "왼쪽 항목마다 알맞은 설명을 고르세요.";
    case "fill":
    case "multi": return q.orderMatters ? "칸마다 답을 쓰세요." : "칸마다 답을 하나씩 쓰세요. 순서는 상관없습니다.";
    default: return "답을 쓰세요.";
  }
}

export function questionHeader(q, { number, progress } = {}) {
  const kind = kindOf(q.source.kind);
  return h("div", { class: "q-head" },
    number != null && h("span", { class: "q-num" }, `문제 ${number}`),
    h("span", { class: "tag" }, unitName(q.unit)),
    h("span", { class: "tag" }, typeName(q.type)),
    h("span", { class: `tag kind-${kind.badge}` }, kind.name),
    progress && h("span", { class: "q-progress" }, progress));
}

// 답안 입력 영역. onSubmit은 Enter로 제출할 때 부른다.
export function answerInput(q, { initial, disabled = false, onChange = () => {}, onSubmit = () => {} } = {}) {
  let response = initial ?? (q.type === "choice" ? [] : q.type === "match" ? {} : q.type === "fill" || q.type === "multi" ? [] : q.type === "short" ? "" : null);
  const changed = () => onChange(response);
  const enter = (e) => {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      onSubmit();
    }
  };
  let el, focusTarget;

  switch (q.type) {
    case "ox": {
      const values = ["O", "X"];
      const choose = (v) => {
        response = v;
        buttons.forEach((b) => {
          const on = b.dataset.v === v;
          b.setAttribute("aria-checked", String(on));
          b.tabIndex = on ? 0 : -1;
        });
        changed();
      };
      const KEY_TO_VALUE = { o: "O", ㅐ: "O", x: "X", ㅌ: "X" };
      const buttons = values.map((v) => h("button", {
        type: "button", class: "ox-btn", role: "radio", "aria-checked": String(response === v), disabled, tabindex: "-1",
        "aria-label": v === "O" ? "O (옳다)" : "X (틀리다)", dataset: { v },
        onclick: () => choose(v),
        onkeydown: (e) => {
          if (e.isComposing) return;
          if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
            // 라디오 버튼처럼 방향키로 옮기면서 고른다
            e.preventDefault();
            const next = values[(values.indexOf(v) + 1) % values.length];
            choose(next);
            buttons[values.indexOf(next)].focus();
          } else if (e.key === "Enter") {
            // 아직 이 칸을 고르지 않았으면 Enter는 고르기만 하고, 고른 뒤의 Enter가 제출이다
            e.preventDefault();
            if (response === v) onSubmit();
            else choose(v);
          } else if (KEY_TO_VALUE[e.key.toLowerCase()]) {
            const target = KEY_TO_VALUE[e.key.toLowerCase()];
            choose(target);
            buttons[values.indexOf(target)].focus();
          }
        },
      }, v));
      buttons[Math.max(0, values.indexOf(response))].tabIndex = 0;
      el = h("div", { class: "ox-group", role: "radiogroup", "aria-label": "O 또는 X (O, X 키로도 고를 수 있습니다)" }, buttons);
      focusTarget = buttons[Math.max(0, values.indexOf(response))];
      break;
    }
    case "choice": {
      const counter = h("div", { class: "pick-counter", "aria-live": "polite" });
      const boxes = [];
      const sync = () => {
        counter.textContent = `${response.length} / ${q.pickCount}개 선택`;
        for (const b of boxes) b.disabled = disabled || (!b.checked && response.length >= q.pickCount);
      };
      const labels = q.options.map((opt) => {
        const box = h("input", {
          type: "checkbox", checked: response.includes(opt), disabled, onkeydown: enter,
          onchange: (e) => {
            response = e.target.checked ? [...response, opt] : response.filter((x) => x !== opt);
            sync();
            changed();
          },
        });
        boxes.push(box);
        return h("label", { class: "choice", dataset: { opt } }, box, opt);
      });
      el = h("div", {}, h("div", { class: "choice-group", role: "group", "aria-label": "보기" }, labels), counter);
      sync();
      focusTarget = boxes[0];
      break;
    }
    case "match": {
      const rightList = h("ul", { class: "match-right-list", "aria-label": "설명 목록" },
        q.pairs.right.map((r) => h("li", {}, `${r.key}. ${r.text}`)));
      const rows = q.pairs.left.map((l) => {
        const id = `m-${q.id}-${l.key}`;
        const sel = h("select", {
          class: "answer-input", id, disabled, onkeydown: enter,
          onchange: (e) => {
            response = { ...response, [l.key]: e.target.value || undefined };
            changed();
          },
        },
        h("option", { value: "" }, "선택"),
        q.pairs.right.map((r) => h("option", { value: r.key, selected: response[l.key] === r.key }, `${r.key}. ${truncate(r.text, 34)}`)));
        return h("div", { class: "match-row", dataset: { key: l.key } }, h("label", { class: "left", htmlFor: id }, `${l.key}. ${l.text}`), sel);
      });
      el = h("div", {}, rightList, h("div", { class: "match-list" }, rows));
      focusTarget = rows[0]?.querySelector("select");
      break;
    }
    case "short": {
      const id = `s-${q.id}`;
      const input = h("input", {
        type: "text", class: "answer-input", id, value: response, disabled, autocomplete: "off", spellcheck: "false",
        oninput: (e) => { response = e.target.value; changed(); }, onkeydown: enter,
      });
      el = h("div", { class: "answer-row" }, h("label", { htmlFor: id }, "답"), input);
      focusTarget = input;
      break;
    }
    case "fill":
    case "multi": {
      const n = blankCountOf(q);
      const labels = q.blankLabels ?? (n > 1 ? CIRCLED.slice(0, n) : ["답"]);
      response = Array.from({ length: n }, (_, i) => response[i] ?? "");
      const inputs = labels.map((_, i) => h("input", {
        type: "text", class: "answer-input", id: `b-${q.id}-${i}`, value: response[i], disabled, autocomplete: "off", spellcheck: "false",
        oninput: (e) => { response = response.map((x, j) => (j === i ? e.target.value : x)); changed(); },
        onkeydown: (e) => {
          // 마지막 칸이 아니면 Enter로 다음 칸으로 간다
          if (e.key === "Enter" && !e.isComposing && i < n - 1) { e.preventDefault(); inputs[i + 1].focus(); }
          else enter(e);
        },
      }));
      el = h("div", {}, inputs.map((input, i) =>
        h("div", { class: "answer-row" }, h("label", { htmlFor: input.id }, labels[i]), input)));
      focusTarget = inputs[0];
      break;
    }
  }

  return {
    el: h("div", { class: "answer-area" }, h("p", { class: "q-hint" }, hintFor(q)), el),
    get response() { return response; },
    focus: (opts) => focusTarget?.focus(opts),
    // 채점 후 맞고 틀린 칸 표시
    markResult(result) {
      if (q.type === "choice") {
        for (const lab of el.querySelectorAll(".choice")) {
          const picked = response.includes(lab.dataset.opt);
          if (picked) lab.classList.add(q.answer.includes(lab.dataset.opt) ? "right" : "wrong");
        }
      } else if (q.type === "match") {
        for (const row of el.querySelectorAll(".match-row")) {
          if (response[row.dataset.key] !== q.answer[row.dataset.key]) row.classList.add("wrong");
        }
      } else if ((q.type === "fill" || q.type === "multi" || q.type === "short") && result) {
        const inputs = el.querySelectorAll("input.answer-input");
        const per = q.type === "short" ? [result.score === 1] : result.perItem;
        inputs.forEach((inp, i) => inp.classList.add(per[i] ? "right" : "wrong"));
      }
      el.querySelectorAll("input, select, button").forEach((x) => { x.disabled = true; });
    },
  };
}

const truncate = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

// 화면에 "정답 / 부분 정답 / 오답"과 펜 표시 종류를 정한다
export function verdictOf(score) {
  if (score >= 1) return { kind: "right", text: "정답" };
  if (score > 0) return { kind: "partial", text: "부분 정답" };
  return { kind: "wrong", text: "오답" };
}

// 채점 결과: 펜 표시, 정답, 해설, 근거, 출처
export function feedback(q, { score, manual = false, answered = true, onOverride } = {}) {
  const v = verdictOf(score);
  const alts = acceptedAlternatives(q);
  const ref = q.evidenceRef;
  const src = q.source;
  // onOverride는 성공하면 true를 돌려준다. 실패하면 다시 누를 수 있게 버튼을 풀어 준다.
  const overrideBtn = onOverride && score < 1 && h("button", {
    type: "button", class: "btn btn-line", onclick: async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      const ok = await onOverride();
      if (!ok && btn.isConnected) btn.disabled = false;
    },
  }, "내 답도 맞음");

  return h("section", { class: "feedback" },
    h("div", { class: "verdict" },
      penMark(v.kind, v.text),
      h("div", {},
        h("div", { class: "verdict-text" }, manual ? "정답 (직접 인정)" : answered ? v.text : "답을 쓰지 않음"),
        q.type !== "ox" && q.type !== "short" && h("div", { class: "verdict-score" }, `${Math.round(score * 100)}점`))),
    q.answerUncertain && h("div", { class: "notice" }, icon("warn"),
      h("span", {}, "이 문항은 정답 근거가 확실하지 않습니다. 해설을 함께 확인하세요.")),
    q.outsideModule && h("div", { class: "notice" }, icon("warn"),
      h("span", {}, "현행 학습모듈에는 이 내용이 없어 공식 모의평가 정답을 따릅니다. 아래 근거 문장은 가장 가까운 내용입니다.")),
    src.kind === "recall" && h("div", { class: "notice" }, icon("warn"),
      h("span", {}, `응시자 복원 문항입니다 (${src.year}년 ${src.round}회). 실제 시험 문구와 다를 수 있습니다.`)),
    h("div", { class: "key" },
      h("div", { class: "key-label" }, "정답"),
      h("div", { class: "key-value" }, formatAnswer(q)),
      alts.length > 0 && h("div", { class: "key-alt" }, `함께 인정하는 답: ${alts.join(", ")}`)),
    h("p", { class: "explain" }, q.explanation),
    q.evidence && h("blockquote", { class: "evidence" }, q.evidence),
    ref && h("p", { class: "evidence-src" }, `근거: ${ref.file} PDF ${ref.page}쪽`),
    // 학습모듈로 만든 문항은 출처가 근거와 같은 파일이라 한 번만 보여 준다
    src.file !== ref?.file && h("p", { class: "evidence-src" }, `출처: ${src.file}${src.page ? ` ${src.page}쪽` : ""}${src.originalRef ? ` (${src.originalRef})` : ""}`),
    q.original && h("details", { class: "original" }, h("summary", {}, q.convertedFrom === "interview" ? "원래 면접 문항 보기" : "복기 원문 보기"), h("pre", {}, q.original)),
    overrideBtn && h("div", { class: "actions" }, overrideBtn,
      h("span", { class: "kbd-hint" }, "표기만 다르고 뜻이 같으면 직접 정답으로 인정할 수 있습니다.")),
  );
}

export { grade, isAnswered };
