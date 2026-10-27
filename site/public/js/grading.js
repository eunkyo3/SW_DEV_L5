// 채점 규칙. 브라우저와 node 테스트가 같은 파일을 쓴다.

const TRANS = { "∙": "·", "ㆍ": "·", "･": "·", "‧": "·", "“": '"', "”": '"', "‘": "'", "’": "'", "～": "~", "∼": "~" };

// 공백과 하이픈 제거, 영문 소문자, 끝의 마침표 제거
export function normalize(s) {
  // NFKC가 'ㆍ'를 다른 글자로 바꾸므로 가운뎃점 통일을 먼저 한다
  return String(s ?? "")
    .replace(/[∙ㆍ･‧“”‘’～∼]/g, (c) => TRANS[c])
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\-‐‑–—]+/g, "")
    .replace(/[.。]+$/, "");
}

const PAREN = /^(.*?)\s*[(（]([^()（）]+)[)）]\s*(.*)$/;

// 정답 쪽 "용어(영문)"은 괄호 밖, 괄호 안, 전체를 모두 같은 답으로 본다
export function variants(s) {
  const out = new Set();
  const whole = normalize(s);
  if (whole) out.add(whole);
  const m = String(s ?? "").match(PAREN);
  if (m) {
    const outer = normalize(m[1] + m[3]);
    const inner = normalize(m[2]);
    if (outer) out.add(outer);
    if (inner) out.add(inner);
  }
  return out;
}

// 입력 쪽은 전체와 괄호 밖만 본다. 괄호 안까지 따로 인정하면 "결합도(응집도)"처럼 답을 둘 써서 맞힐 수 있다.
function inputVariants(s) {
  const out = new Set();
  const whole = normalize(s);
  if (whole) out.add(whole);
  const m = String(s ?? "").match(PAREN);
  if (m) {
    const outer = normalize(m[1] + m[3]);
    if (outer) out.add(outer);
  }
  return out;
}

export function matchesAny(input, accepted) {
  const iv = inputVariants(input);
  if (iv.size === 0) return false;
  return accepted.some((a) => [...variants(a)].some((v) => iv.has(v)));
}

// 순서 상관없는 칸: 입력마다 서로 다른 정답 묶음에 짝지어 맞힌 개수가 가장 많게
function bestUnorderedMatches(inputs, groups) {
  const can = inputs.map((x) => groups.map((g) => matchesAny(x, g)));
  const used = new Array(groups.length).fill(false);
  let best = 0;
  const assign = new Array(inputs.length).fill(-1);
  let bestAssign = [...assign];
  (function dfs(i, count) {
    if (count + (inputs.length - i) <= best) return;
    if (i === inputs.length) {
      best = count;
      bestAssign = [...assign];
      return;
    }
    for (let g = 0; g < groups.length; g++) {
      if (!used[g] && can[i][g]) {
        used[g] = true; assign[i] = g;
        dfs(i + 1, count + 1);
        used[g] = false; assign[i] = -1;
      }
    }
    dfs(i + 1, count);
  })(0, 0);
  return { count: best, assign: bestAssign };
}

export const blankCountOf = (q) => q.blankCount ?? q.answer.length;

// response 형식: ox "O"|"X", choice string[], match {가: "a"}, short string, fill/multi string[]
export function grade(q, response) {
  switch (q.type) {
    case "ox": {
      const ok = response === q.answer;
      return { score: ok ? 1 : 0 };
    }
    case "choice": {
      const picked = Array.isArray(response) ? [...new Set(response)] : [];
      // 화면은 pickCount개까지만 고르게 하지만, 넘게 고른 답이 오면 넘친 만큼 뺀다(전부 고르기 방지)
      const right = picked.filter((x) => q.answer.includes(x));
      const over = Math.max(0, picked.length - q.pickCount);
      const score = Math.max(0, Math.min(right.length, q.pickCount) - over) / q.pickCount;
      return { score, perItem: picked.map((x) => q.answer.includes(x)) };
    }
    case "match": {
      const keys = q.pairs.left.map((p) => p.key);
      const perItem = keys.map((k) => response?.[k] === q.answer[k]);
      return { score: perItem.filter(Boolean).length / keys.length, perItem };
    }
    case "short": {
      const ok = matchesAny(response, q.answer);
      return { score: ok ? 1 : 0 };
    }
    case "fill":
    case "multi": {
      const n = blankCountOf(q);
      const inputs = Array.from({ length: n }, (_, i) => (Array.isArray(response) ? response[i] ?? "" : ""));
      let perItem;
      if (q.orderMatters) {
        perItem = inputs.map((x, i) => matchesAny(x, q.answer[i]));
      } else {
        const { assign } = bestUnorderedMatches(inputs, q.answer);
        perItem = assign.map((g) => g >= 0);
      }
      return { score: perItem.filter(Boolean).length / n, perItem };
    }
    default:
      throw new Error(`알 수 없는 유형: ${q.type}`);
  }
}

// 정답 표시용 문자열
export function formatAnswer(q) {
  switch (q.type) {
    case "ox": return q.answer;
    case "choice": {
      const extra = q.answer.length > q.pickCount ? ` (이 중 ${q.pickCount}개)` : "";
      return q.answer.join(", ") + extra;
    }
    case "match": return q.pairs.left.map((p) => `${p.key}-${q.answer[p.key]}`).join(", ");
    case "short": return q.answer[0];
    case "fill":
    case "multi": {
      const n = blankCountOf(q);
      if (!q.orderMatters && q.answer.length > n) return `다음 중 ${n}가지: ${q.answer.map((g) => g[0]).join(", ")}`;
      const labels = q.blankLabels ?? q.answer.map((_, i) => (q.answer.length > 1 ? `${i + 1}` : ""));
      return q.answer.map((g, i) => (labels[i] ? `${labels[i]} ${g[0]}` : g[0])).join(" / ");
    }
    default: return "";
  }
}

// 대표 답 말고도 인정하는 표기
export function acceptedAlternatives(q) {
  if (q.type === "short") return q.answer.slice(1);
  if (q.type === "fill" || q.type === "multi") return q.answer.flatMap((g) => g.slice(1));
  return [];
}

export function isAnswered(q, response) {
  switch (q.type) {
    case "ox": return response === "O" || response === "X";
    case "choice": return Array.isArray(response) && response.length > 0;
    case "match": return Boolean(response) && Object.values(response).some(Boolean);
    case "short": return normalize(response).length > 0;
    case "fill":
    case "multi": return Array.isArray(response) && response.some((x) => normalize(x).length > 0);
    default: return false;
  }
}
