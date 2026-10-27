// 문제 데이터 스키마 검사. 사용법: node scripts/validate-questions.mjs <json 파일...>
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const UNITS = ["req", "pkg", "test", "sec", "etc"];
const TYPES = ["ox", "choice", "match", "short", "fill", "multi"];
const KINDS = { ex: "official_example", mock: "official_mock", recall: "recall", gen: "generated" };
const ID_RE = /^(req|pkg|test|sec|etc)-(ex|mock|recall|gen)-\d{3}$/;

const isStr = (v) => typeof v === "string" && v.trim().length > 0;
const isStrArr = (v) => Array.isArray(v) && v.length > 0 && v.every(isStr);

export function validateQuestion(q) {
  const errs = [];
  const err = (m) => errs.push(m);
  if (!isStr(q.id) || !ID_RE.test(q.id)) err("id 형식 오류");
  const [idUnit, idKind] = (q.id || "").split("-");
  if (!UNITS.includes(q.unit)) err(`unit 값 오류: ${q.unit}`);
  else if (idUnit !== q.unit) err("id의 단위와 unit 불일치");
  if (!TYPES.includes(q.type)) err(`type 값 오류: ${q.type}`);
  if (!isStr(q.question)) err("question 없음");
  if (!isStr(q.explanation)) err("explanation 없음");
  if (q.unit !== "etc") {
    if (!isStr(q.element)) err("element 없음");
    if (!isStr(q.section)) err("section 없음");
    if (!isStr(q.evidence)) err("evidence 없음");
    if (!q.evidenceRef || !isStr(q.evidenceRef.file) || !Number.isInteger(q.evidenceRef.page)) err("evidenceRef(file, page) 오류");
  }
  const s = q.source || {};
  if (KINDS[idKind] && s.kind !== KINDS[idKind]) err(`source.kind가 id와 불일치: ${s.kind}`);
  if (!isStr(s.file)) err("source.file 없음");
  if (s.kind === "recall" && (!Number.isInteger(s.year) || !Number.isInteger(s.round))) err("recall은 source.year, source.round 필요");
  if ((s.kind === "recall" || q.convertedFrom) && !isStr(q.original)) err("original(원문) 없음");
  if (typeof q.verified !== "boolean") err("verified는 boolean");
  if (typeof q.answerUncertain !== "boolean") err("answerUncertain은 boolean");
  if (q.outsideModule !== undefined && typeof q.outsideModule !== "boolean") err("outsideModule은 boolean");
  if (q.outsideModule && s.kind !== "official_mock") err("outsideModule은 공식 모의평가 문항에만 쓴다");

  const a = q.answer;
  switch (q.type) {
    case "ox":
      if (a !== "O" && a !== "X") err("ox 답은 'O' 또는 'X'");
      break;
    case "choice":
      if (!isStrArr(q.options)) err("choice는 options 필요");
      else if (new Set(q.options).size !== q.options.length) err("options에 같은 보기가 두 번 있음");
      if (!Number.isInteger(q.pickCount) || q.pickCount < 1) err("choice는 pickCount 필요");
      else if (q.options && q.pickCount > q.options.length) err("pickCount가 보기 수보다 큼");
      if (!isStrArr(a)) err("choice 답은 문자열 배열");
      else {
        if (a.length < q.pickCount) err("choice 정답 수가 pickCount보다 적음");
        for (const x of a) if (!q.options?.includes(x)) err(`choice 답이 options에 없음: ${x}`);
      }
      break;
    case "match": {
      const L = q.pairs?.left, R = q.pairs?.right;
      const ok = (arr) => Array.isArray(arr) && arr.length > 1 && arr.every((p) => isStr(p?.key) && isStr(p?.text));
      if (!ok(L) || !ok(R)) err("match는 pairs.left/right [{key,text}] 필요");
      else if (!a || typeof a !== "object" || Array.isArray(a)) err("match 답은 {왼쪽key: 오른쪽key}");
      else {
        const lk = L.map((p) => p.key), rk = R.map((p) => p.key);
        if (new Set(lk).size !== lk.length || new Set(rk).size !== rk.length) err("pairs에 같은 key가 두 번 있음");
        if (Object.keys(a).sort().join() !== [...lk].sort().join()) err("match 답의 키가 left와 불일치");
        for (const v of Object.values(a)) if (!rk.includes(v)) err(`match 답 값이 right에 없음: ${v}`);
      }
      break;
    }
    case "short":
      if (!isStrArr(a)) err("short 답은 허용 답 문자열 배열");
      break;
    case "fill":
    case "multi":
      if (!Array.isArray(a) || a.length === 0 || !a.every(isStrArr)) err(`${q.type} 답은 칸별 허용 답 배열의 배열`);
      if (typeof q.orderMatters !== "boolean") err(`${q.type}는 orderMatters(boolean) 필요`);
      if (Array.isArray(a)) {
        const n = q.blankCount ?? a.length;
        if (!Number.isInteger(n) || n < 1 || n > a.length) err("blankCount는 1 이상, 정답 묶음 수 이하");
        if (q.orderMatters && n !== a.length) err("orderMatters가 true면 blankCount와 정답 묶음 수가 같아야 함");
        if (q.type === "multi" && n < 2) err("multi는 입력 칸이 2개 이상");
        if (q.blankLabels && (!isStrArr(q.blankLabels) || q.blankLabels.length !== n)) err("blankLabels 개수가 입력 칸 수와 다름");
      }
      break;
  }
  return errs;
}

// 오류는 아니지만 확인할 것: 채점은 정답 쪽 "A(B)"의 괄호 안 B도 따로 정답으로 받는다.
// 괄호 안이 한글 설명이면 그 설명만 써도 정답이 되므로 알린다.
export function warnQuestion(q) {
  const out = [];
  if (!Array.isArray(q.answer)) return out;
  const accepted = q.type === "short" ? q.answer : q.type === "fill" || q.type === "multi" ? q.answer.flat() : [];
  for (const a of accepted) {
    const m = String(a).match(/[(（]([^()（）]+)[)）]/);
    if (m && /[가-힣]/.test(m[1])) out.push(`허용 답의 괄호 안이 한글이라 그것만 써도 정답이 됨: "${a}"`);
  }
  return out;
}

// 폴더를 넘기면 그 안의 .json 파일을 모두 읽는다
const expand = (args) => args.flatMap((p) =>
  statSync(p).isDirectory() ? readdirSync(p).filter((n) => n.endsWith(".json")).sort().map((n) => join(p, n)) : [p]);

function main(args) {
  const files = expand(args.length ? args : ["data/parts"]);
  const all = [];
  let bad = 0;
  for (const f of files) {
    const data = JSON.parse(readFileSync(f, "utf8"));
    if (!Array.isArray(data)) { console.error(`${f}: 최상위가 배열이 아님`); bad++; continue; }
    all.push(...data);
  }
  const seen = new Set();
  for (const q of all) {
    const errs = validateQuestion(q);
    if (seen.has(q.id)) errs.push("id 중복");
    seen.add(q.id);
    if (errs.length) { bad++; console.error(`✗ ${q.id ?? "(id 없음)"}: ${errs.join(" / ")}`); }
  }
  // 단위 × 유형, 단위 × 출처 개수
  const count = (key) => {
    const t = {};
    for (const q of all) { const k = `${q.unit}\t${key(q)}`; t[k] = (t[k] || 0) + 1; }
    return Object.entries(t).sort().map(([k, v]) => `${k}\t${v}`).join("\n");
  };
  console.log(`총 ${all.length}문항, 오류 ${bad}건`);
  console.log("--- 단위 × 유형\n" + count((q) => q.type));
  console.log("--- 단위 × 출처\n" + count((q) => q.source?.kind));
  const unc = all.filter((q) => q.answerUncertain).map((q) => q.id);
  if (unc.length) console.log("--- answerUncertain: " + unc.join(", "));
  const warns = all.flatMap((q) => warnQuestion(q).map((w) => `${q.id}: ${w}`));
  if (warns.length) console.log("--- 확인 필요\n" + warns.join("\n"));
  process.exitCode = bad ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
