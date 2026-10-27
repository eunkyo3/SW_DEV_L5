// 풀이 기록에서 오답노트와 통계를 계산한다. 기록 자체는 서버(SQLite)에만 있다.

export const UNITS = [
  { key: "req", name: "요구사항 확인" },
  { key: "pkg", name: "제품소프트웨어 패키징" },
  { key: "test", name: "애플리케이션 테스트 관리" },
  { key: "sec", name: "SW개발 보안 구축" },
];
export const ETC_UNIT = { key: "etc", name: "범위 밖(공개자료 예시)" };
export const unitName = (key) => (UNITS.find((u) => u.key === key) ?? ETC_UNIT).name;

export const TYPES = [
  { key: "ox", name: "진위형" },
  { key: "choice", name: "선다형" },
  { key: "match", name: "연결형" },
  { key: "short", name: "순수단답형" },
  { key: "fill", name: "완성형" },
  { key: "multi", name: "복수단답형" },
];
export const typeName = (key) => TYPES.find((t) => t.key === key)?.name ?? key;

export const KINDS = [
  { key: "official_mock", name: "공식 모의", badge: "mock" },
  { key: "official_example", name: "공식 예시", badge: "example" },
  { key: "recall", name: "복원·미검증", badge: "recall" },
  { key: "generated", name: "생성", badge: "generated" },
];
export const kindOf = (key) => KINDS.find((k) => k.key === key) ?? { key, name: key, badge: "generated" };

export const PASS_SCORE = 60;
export const NOTE_GRADUATE_STREAK = 3;

export function groupByQuestion(attempts) {
  const map = new Map();
  for (const a of attempts) {
    if (!map.has(a.questionId)) map.set(a.questionId, []);
    map.get(a.questionId).push(a);
  }
  for (const list of map.values()) list.sort((x, y) => x.createdAt.localeCompare(y.createdAt) || x.id - y.id);
  return map;
}

// 한 번이라도 완전히 맞히지 못한 문항 중, 마지막으로 틀린 뒤 3번 연속 맞히지 못한 문항
export function wrongNote(attempts) {
  const out = [];
  for (const [questionId, list] of groupByQuestion(attempts)) {
    const lastWrong = list.findLastIndex((a) => a.score < 1);
    if (lastWrong < 0) continue;
    const streak = list.length - 1 - lastWrong;
    if (streak < NOTE_GRADUATE_STREAK) {
      out.push({ questionId, streak, wrongCount: list.filter((a) => a.score < 1).length, lastAt: list.at(-1).createdAt });
    }
  }
  return out.sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}

// 문항별 마지막 풀이 점수 기준 정답률
export function accuracy(questions, attempts, keyFn) {
  const latest = new Map();
  for (const [qid, list] of groupByQuestion(attempts)) latest.set(qid, list.at(-1).score);
  const groups = new Map();
  for (const q of questions) {
    const k = keyFn(q);
    if (k == null) continue;
    if (!groups.has(k)) groups.set(k, { key: k, total: 0, solved: 0, scoreSum: 0 });
    const g = groups.get(k);
    g.total++;
    if (latest.has(q.id)) {
      g.solved++;
      g.scoreSum += latest.get(q.id);
    }
  }
  return [...groups.values()].map((g) => ({ ...g, rate: g.solved ? g.scoreSum / g.solved : null }));
}

// 모의고사 결과: 단위별 평균 점수를 100점으로 환산
export function examResult(exam, attempts, questionsById) {
  const mine = attempts.filter((a) => a.examId === exam.id);
  const perUnit = new Map();
  for (const a of mine) {
    const unit = questionsById.get(a.questionId)?.unit;
    if (!unit) continue;
    if (!perUnit.has(unit)) perUnit.set(unit, { unit, count: 0, sum: 0 });
    const u = perUnit.get(unit);
    u.count++;
    u.sum += a.score;
  }
  const units = UNITS.filter((u) => perUnit.has(u.key)).map((u) => {
    const p = perUnit.get(u.key);
    // 1/3, 1/5 같은 부분 점수의 합은 부동소수 오차로 정확한 값보다 아주 조금 작게 나온다(60 → 59.999…).
    // 소수 6자리에서 먼저 정리한 뒤, 판정은 그 값으로(59.5점은 Fail), 표시는 내림으로 한다.
    const raw = Math.round((p.sum / p.count) * 100 * 1e6) / 1e6;
    return { unit: u.key, name: u.name, count: p.count, score: Math.floor(raw), pass: raw >= PASS_SCORE };
  });
  return { units, passCount: units.filter((u) => u.pass).length, attempts: mine };
}

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// 단위별 n문항. 진위형 / 연결·선다형 / 주관식(단답·완성·복수단답)이 고루 섞이게 뽑는다
export function pickExamQuestions(questions, perUnit, kinds) {
  const groups = [["ox"], ["match", "choice"], ["short", "fill", "multi"]];
  const picked = [];
  for (const u of UNITS) {
    const pool = shuffle(questions.filter((q) => q.unit === u.key && kinds.includes(q.source.kind)));
    const chosen = [];
    for (let i = 0; chosen.length < Math.min(perUnit, pool.length) && i < perUnit * 3; i++) {
      const want = groups[i % groups.length];
      const next = pool.find((q) => !chosen.includes(q) && want.includes(q.type)) ?? pool.find((q) => !chosen.includes(q));
      if (next) chosen.push(next);
    }
    picked.push(...chosen);
  }
  return picked;
}
