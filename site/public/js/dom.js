// 작은 DOM 도우미. 문항 내용은 항상 텍스트로 넣고 innerHTML을 쓰지 않는다.
const PROPS = new Set(["value", "checked", "disabled", "selected", "htmlFor", "type", "name", "multiple"]);

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "dataset") Object.assign(el.dataset, v);
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (PROPS.has(k)) el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

const SVG_NS = "http://www.w3.org/2000/svg";
export function svg(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const c of children.flat()) if (c) el.append(c);
  return el;
}

// 빨간 펜 채점 표시: 정답 ○, 부분 정답 △, 오답 ✕
export function penMark(kind, label) {
  const paths = {
    right: ["M27 6.5 C 14 5.5, 6 14, 7.2 26 C 8.5 38, 22 46, 34 41.5 C 45 37, 48.5 23, 41 13.5 C 37 8.6, 31 6.6, 24.5 7.6"],
    partial: ["M27 7 L 45 42 L 8 42 Z"],
    wrong: ["M10 10 L 44 44", "M44 10 L 10 44"],
  }[kind];
  const lens = { right: 150, partial: 120, wrong: 50 };
  return svg("svg", { class: "pen-mark", viewBox: "0 0 54 54", role: "img", "aria-label": label },
    paths.map((d) => {
      const p = svg("path", { d });
      // CSP가 style 속성을 막으므로 CSSOM으로 넣는다
      p.style.setProperty("--len", String(lens[kind]));
      return p;
    }));
}

export function icon(name) {
  const d = {
    warn: "M12 3 L22 20 H2 Z M12 9 V14 M12 17 V17.5",
    sun: "M12 7a5 5 0 1 0 0 10a5 5 0 1 0 0-10 M12 1v2 M12 21v2 M4.2 4.2l1.4 1.4 M18.4 18.4l1.4 1.4 M1 12h2 M21 12h2 M4.2 19.8l1.4-1.4 M18.4 5.6l1.4-1.4",
    moon: "M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z",
    auto: "M12 3a9 9 0 1 0 0 18z M12 3a9 9 0 0 1 0 18",
    circle: "M12 3.5a8.5 8.5 0 1 0 0.01 0",
    cross: "M5 5 L19 19 M19 5 L5 19",
  }[name];
  return svg("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" }, svg("path", { d }));
}

export function clear(el) {
  while (el.firstChild) el.firstChild.remove();
  return el;
}

// 화면 읽기 프로그램에 알릴 말. 늘 있는 live 영역에 넣어야 새로 그린 노드보다 확실히 읽힌다.
export function announce(message) {
  const el = document.getElementById("sr-status");
  if (!el) return;
  el.textContent = "";
  setTimeout(() => { el.textContent = message; }, 30);
}

// 여러 신호 중 하나라도 끝나면 끝나는 신호. AbortSignal.any가 없는 오래된 브라우저(iOS 17.3 이하)도 지원한다.
export function anySignal(signals) {
  if (AbortSignal.any) return AbortSignal.any(signals);
  const ctl = new AbortController();
  for (const s of signals) {
    if (s.aborted) { ctl.abort(); break; }
    s.addEventListener("abort", () => ctl.abort(), { once: true });
  }
  return ctl.signal;
}

// 화면이 바뀌면(signal) 함께 닫히는 대화상자
export function openDialog(dlg, signal) {
  dlg.addEventListener("close", () => dlg.remove());
  signal?.addEventListener("abort", () => { if (dlg.open) dlg.close(); }, { once: true });
  document.body.append(dlg);
  dlg.showModal();
  return dlg;
}

let toastTimer;
export function toast(message) {
  const el = document.getElementById("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

export const fmtDate = (iso) => {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

export const pct = (rate) => (rate == null ? "–" : `${Math.round(rate * 100)}%`);
