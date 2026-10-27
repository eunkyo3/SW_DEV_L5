import { test } from "node:test";
import assert from "node:assert/strict";
import { normalize, variants, matchesAny, grade, formatAnswer, isAnswered } from "../public/js/grading.js";

test("정규화: 공백, 대소문자, 끝 마침표, 가운뎃점 변형", () => {
  assert.equal(normalize("  통합   테스트. "), "통합테스트");
  assert.equal(normalize("Top Down"), "topdown");
  assert.equal(normalize("기밀성ㆍ무결성"), "기밀성·무결성");
  assert.equal(normalize("ＤＲＭ"), "drm");
});

test("괄호 병기는 안과 밖 모두 인정", () => {
  assert.deepEqual([...variants("디지털 저작권 관리(DRM)")].sort(), ["drm", "디지털저작권관리", "디지털저작권관리(drm)"].sort());
  assert.ok(matchesAny("DRM", ["디지털 저작권 관리(DRM)"]));
  assert.ok(matchesAny("디지털저작권관리", ["DRM(디지털 저작권 관리)"]));
  assert.ok(matchesAny("하향식 통합(Top Down)", ["하향식 통합"]));
  assert.ok(!matchesAny("상향식 통합", ["하향식 통합", "Top Down"]));
  assert.ok(!matchesAny("", ["하향식"]));
});

test("입력에 괄호로 답 두 개를 함께 쓰면 인정하지 않는다", () => {
  assert.ok(!matchesAny("결합도(응집도)", ["응집도", "Cohesion"]));
  assert.ok(matchesAny("응집도(Cohesion)", ["응집도"]));
  const q = { type: "multi", orderMatters: true, answer: [["상향식"], ["하향식"]] };
  assert.equal(grade(q, ["하향식(상향식)", "상향식(하향식)"]).score, 0);
});

test("하이픈은 무시한다", () => {
  assert.ok(matchesAny("whitebox", ["White-box Test", "White-box"]));
  assert.ok(matchesAny("do-while", ["do while"]));
});

test("선다형에서 정해진 개수보다 많이 고르면 넘친 만큼 뺀다", () => {
  const q = { type: "choice", options: ["a", "b", "c", "d", "e"], pickCount: 2, answer: ["a", "b"] };
  assert.equal(grade(q, ["a", "b", "c", "d", "e"]).score, 0);
  assert.equal(grade(q, ["a", "b", "c"]).score, 0.5);
});

test("진위형", () => {
  const q = { type: "ox", answer: "X" };
  assert.equal(grade(q, "X").score, 1);
  assert.equal(grade(q, "O").score, 0);
  assert.equal(grade(q, null).score, 0);
});

test("선다형: 맞힌 보기 수만큼 부분점수", () => {
  const q = { type: "choice", options: ["a", "b", "c", "d"], pickCount: 2, answer: ["a", "b"] };
  assert.equal(grade(q, ["a", "b"]).score, 1);
  assert.equal(grade(q, ["a", "c"]).score, 0.5);
  assert.equal(grade(q, []).score, 0);
  // 정답 후보가 pickCount보다 많으면 그중 아무거나 맞으면 된다
  const q2 = { type: "choice", options: ["a", "b", "c", "d"], pickCount: 2, answer: ["a", "b", "c"] };
  assert.equal(grade(q2, ["b", "c"]).score, 1);
});

test("연결형: 맞힌 쌍 비율", () => {
  const q = { type: "match", pairs: { left: [{ key: "가" }, { key: "나" }, { key: "다" }, { key: "라" }] }, answer: { 가: "b", 나: "c", 다: "d", 라: "a" } };
  assert.equal(grade(q, { 가: "b", 나: "c", 다: "d", 라: "a" }).score, 1);
  assert.equal(grade(q, { 가: "b", 나: "c" }).score, 0.5);
  assert.equal(grade(q, null).score, 0);
});

test("단답형", () => {
  const q = { type: "short", answer: ["응집도", "Cohesion"] };
  assert.equal(grade(q, " 응집도 ").score, 1);
  assert.equal(grade(q, "cohesion").score, 1);
  assert.equal(grade(q, "결합도").score, 0);
});

test("복수단답형: 순서가 정해진 칸", () => {
  const q = { type: "multi", orderMatters: true, answer: [["회복", "Recovery"], ["성능", "Performance"]] };
  assert.equal(grade(q, ["회복", "성능"]).score, 1);
  assert.equal(grade(q, ["성능", "회복"]).score, 0);
  assert.equal(grade(q, ["recovery", ""]).score, 0.5);
});

test("복수단답형: 순서 무관, 같은 답 두 번은 한 번만 인정", () => {
  const q = { type: "multi", orderMatters: false, answer: [["상향식 통합", "상향식"], ["하향식 통합", "하향식"]] };
  assert.equal(grade(q, ["하향식", "상향식"]).score, 1);
  assert.equal(grade(q, ["하향식", "하향식"]).score, 0.5);
});

test("복수단답형: 후보 중 아무거나 blankCount개", () => {
  const q = { type: "multi", orderMatters: false, blankCount: 2, answer: [["설치 파일"], ["매뉴얼"], ["시리얼 번호"]] };
  assert.equal(grade(q, ["시리얼 번호", "매뉴얼"]).score, 1);
  assert.equal(grade(q, ["매뉴얼", "없는 답"]).score, 0.5);
  assert.match(formatAnswer(q), /^다음 중 2가지/);
});

test("완성형 여러 칸에서 같은 칸 답이 다른 칸을 가로채지 않는다", () => {
  // 첫 입력이 두 묶음 모두에 맞을 때도 최대로 짝지어야 한다
  const q = { type: "fill", orderMatters: false, answer: [["a", "b"], ["a"]] };
  assert.equal(grade(q, ["b", "a"]).score, 1);
  assert.equal(grade(q, ["a", "b"]).score, 1);
});

test("정답 표시와 답안 여부", () => {
  assert.equal(formatAnswer({ type: "match", pairs: { left: [{ key: "가" }, { key: "나" }] }, answer: { 가: "b", 나: "a" } }), "가-b, 나-a");
  assert.equal(formatAnswer({ type: "multi", orderMatters: true, blankLabels: ["①", "②"], answer: [["회복"], ["성능"]] }), "① 회복 / ② 성능");
  assert.equal(isAnswered({ type: "multi" }, ["", " "]), false);
  assert.equal(isAnswered({ type: "match" }, { 가: "a" }), true);
});
