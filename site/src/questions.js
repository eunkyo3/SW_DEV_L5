import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { validateQuestion } from "../scripts/validate-questions.mjs";

const UNIT_ORDER = ["req", "pkg", "test", "sec", "etc"];
const KIND_ORDER = ["mock", "ex", "recall", "gen"];

const sortKey = (q) => {
  const [unit, kind, num] = q.id.split("-");
  return [UNIT_ORDER.indexOf(unit), KIND_ORDER.indexOf(kind), Number(num)];
};

// data/parts/*.json을 합쳐 한 목록으로 만든다. 형식이 틀린 문항은 빼고 경고를 남긴다.
export function loadQuestions(dir, log = console.warn) {
  const all = [];
  const seen = new Set();
  for (const name of readdirSync(dir).filter((n) => n.endsWith(".json")).sort()) {
    const items = JSON.parse(readFileSync(join(dir, name), "utf8"));
    for (const q of items) {
      const errs = validateQuestion(q);
      if (seen.has(q.id)) errs.push("id 중복");
      if (errs.length) {
        log(`[문항 제외] ${name} ${q.id}: ${errs.join(" / ")}`);
        continue;
      }
      seen.add(q.id);
      all.push(q);
    }
  }
  return all.sort((a, b) => {
    const ka = sortKey(a), kb = sortKey(b);
    return ka[0] - kb[0] || ka[1] - kb[1] || ka[2] - kb[2];
  });
}
