import { test } from "node:test";
import assert from "node:assert/strict";
import { examResult, wrongNote, pickExamQuestions } from "../public/js/store.js";

const at = (id, questionId, score, minute, examId = null) => ({
  id, questionId, score, examId, createdAt: `2026-10-27T01:${String(minute).padStart(2, "0")}:00.000Z`,
});

test("Pass 판정은 반올림 전 점수로 한다", () => {
  const byId = new Map([["q1", { unit: "req" }], ["q2", { unit: "req" }]]);
  // 평균 0.595 → 59.5점은 Fail
  const r = examResult({ id: 1 }, [at(1, "q1", 1, 1, 1), at(2, "q2", 0.19, 2, 1)], byId);
  assert.equal(r.units[0].pass, false);
  assert.equal(r.units[0].score, 59);
  const ok = examResult({ id: 1 }, [at(1, "q1", 1, 1, 1), at(2, "q2", 0.2, 2, 1)], byId);
  assert.equal(ok.units[0].pass, true);
});

test("부동소수 오차로 점수가 깎이거나 정확히 60점이 Fail이 되지 않는다", () => {
  const unitOf = (scores) => {
    const byId = new Map(scores.map((_, i) => [`q${i}`, { unit: "req" }]));
    return examResult({ id: 1 }, scores.map((s, i) => at(i + 1, `q${i}`, s, i % 60, 1)), byId).units[0];
  };
  assert.equal(unitOf([0.25, 0.4, 1]).score, 55);
  const sixty = unitOf([1 / 3, 3 / 5, 3 / 5, 1 / 3, 4 / 5, 2 / 3, 2 / 5, 1, 2 / 3, 3 / 5]);
  assert.equal(sixty.score, 60);
  assert.equal(sixty.pass, true);
});

test("오답노트: 틀린 뒤 3번 연속 맞히면 빠진다", () => {
  const list = [at(1, "q1", 0, 1), at(2, "q1", 1, 2), at(3, "q1", 1, 3)];
  assert.equal(wrongNote(list).length, 1);
  assert.equal(wrongNote([...list, at(4, "q1", 1, 4)]).length, 0);
  assert.equal(wrongNote([...list, at(4, "q1", 0.5, 4)])[0].streak, 0, "부분 정답은 다시 틀린 것으로 본다");
  assert.equal(wrongNote([at(1, "q2", 1, 1)]).length, 0, "처음부터 맞힌 문제는 넣지 않는다");
});

test("모의고사는 단위별로 정한 개수만큼, 유형을 섞어 뽑는다", () => {
  const qs = [];
  for (const unit of ["req", "pkg", "test", "sec"]) {
    for (const type of ["ox", "ox", "match", "choice", "short", "fill"]) {
      qs.push({ id: `${unit}-${qs.length}`, unit, type, source: { kind: "generated" } });
    }
  }
  const picked = pickExamQuestions(qs, 3, ["generated"]);
  assert.equal(picked.length, 12);
  for (const unit of ["req", "pkg", "test", "sec"]) {
    const types = picked.filter((q) => q.unit === unit).map((q) => q.type);
    assert.equal(types.length, 3);
    assert.ok(types.includes("ox"), `${unit}: 진위형 포함`);
    assert.ok(types.some((t) => ["match", "choice"].includes(t)), `${unit}: 연결·선다형 포함`);
    assert.ok(types.some((t) => ["short", "fill", "multi"].includes(t)), `${unit}: 주관식 포함`);
  }
  assert.equal(pickExamQuestions(qs, 3, []).length, 0);
});
