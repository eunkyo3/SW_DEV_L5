import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { transaction } from "./db.js";
import {
  COOKIE, hashPassword, verifyPassword, dummyVerify, createSession, getSessionUser,
  destroySession, parseCookies, sessionCookie, clearCookie, loginLimiter,
} from "./auth.js";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;
const MODES = ["practice", "review"];
const MAX_BODY = 5 * 1024 * 1024;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function send(res, status, body, headers = {}) {
  const data = body === undefined ? "" : JSON.stringify(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    "Cache-Control": "no-store",
    ...(body === undefined ? {} : { "Content-Type": "application/json; charset=utf-8" }),
    ...headers,
  });
  res.end(data);
}

async function readJson(req) {
  if (!String(req.headers["content-type"] || "").startsWith("application/json")) {
    throw new HttpError(415, "JSON 요청만 받습니다.");
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, "요청이 너무 큽니다.");
    chunks.push(chunk);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw new HttpError(400, "JSON 형식이 잘못됐습니다.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "JSON 객체를 보내야 합니다.");
  return body;
}

const isClientId = (v) => typeof v === "string" && v.length > 0 && v.length <= 64;
const MAX_CONFIG = 2000;

const isoOrNow = (v) => {
  const d = typeof v === "string" ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toISOString() : new Date().toISOString();
};

const rowToAttempt = (r) => ({
  id: r.id, clientId: r.client_id, questionId: r.question_id, mode: r.mode, examId: r.exam_id,
  score: r.score, manual: Boolean(r.manual), response: JSON.parse(r.response), createdAt: r.created_at,
});

const rowToExam = (r) => ({
  id: r.id, clientId: r.client_id, config: JSON.parse(r.config), startedAt: r.started_at, finishedAt: r.finished_at,
});

// allowedHosts: 받아 줄 Host 헤더 목록(DNS 리바인딩 방어). 비우면 검사하지 않는다(테스트용).
export function createApp({ db, questions, publicDir, allowedHosts = null }) {
  const questionIds = new Set(questions.map((q) => q.id));
  const questionsBody = JSON.stringify({ questions });

  function checkAttempt(a) {
    if (!a || typeof a !== "object") throw new HttpError(400, "풀이 기록 형식이 잘못됐습니다.");
    if (!isClientId(a.clientId)) throw new HttpError(400, "clientId가 필요합니다.");
    if (!questionIds.has(a.questionId)) throw new HttpError(400, `없는 문항입니다: ${a.questionId}`);
    if (typeof a.score !== "number" || !(a.score >= 0 && a.score <= 1)) throw new HttpError(400, "score는 0~1 사이 숫자입니다.");
    const response = JSON.stringify(a.response ?? null);
    if (response.length > 10_000) throw new HttpError(400, "답안이 너무 깁니다.");
    return { clientId: a.clientId, questionId: a.questionId, score: a.score, manual: a.manual ? 1 : 0, response, createdAt: isoOrNow(a.createdAt) };
  }

  const insertAttempt = db.prepare(
    `INSERT INTO attempts (user_id, client_id, question_id, mode, exam_id, score, manual, response, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (user_id, client_id) DO NOTHING`
  );
  const insertExam = db.prepare(
    `INSERT INTO exams (user_id, client_id, config, started_at, finished_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (user_id, client_id) DO NOTHING`
  );
  const examIdByClient = db.prepare("SELECT id FROM exams WHERE user_id = ? AND client_id = ?");
  const attemptIdByClient = db.prepare("SELECT id FROM attempts WHERE user_id = ? AND client_id = ?");

  function saveExam(userId, body) {
    if (!isClientId(body.clientId)) throw new HttpError(400, "clientId가 필요합니다.");
    if (!Array.isArray(body.attempts) || body.attempts.length === 0 || body.attempts.length > 500) throw new HttpError(400, "모의고사 답안은 1~500개입니다.");
    const attempts = body.attempts.map(checkAttempt);
    const config = JSON.stringify(body.config ?? {});
    if (config.length > MAX_CONFIG) throw new HttpError(400, "모의고사 설정이 너무 큽니다.");
    return transaction(db, () => {
      const created = insertExam.run(userId, body.clientId, config, isoOrNow(body.startedAt), isoOrNow(body.finishedAt)).changes;
      const examId = examIdByClient.get(userId, body.clientId).id;
      const ids = {};
      if (!created) {
        // 이미 저장된 시험을 다시 받으면 기록을 더하지 않고, 있는 기록의 id만 돌려준다
        for (const a of attempts) {
          const row = attemptIdByClient.get(userId, a.clientId);
          if (row) ids[a.clientId] = row.id;
        }
        return { examId, ids };
      }
      for (const a of attempts) {
        insertAttempt.run(userId, a.clientId, a.questionId, "exam", examId, a.score, a.manual, a.response, a.createdAt);
        ids[a.clientId] = attemptIdByClient.get(userId, a.clientId).id;
      }
      return { examId, ids };
    });
  }

  const routes = [
    ["GET", /^\/api\/questions$/, false, (_req, res) => {
      res.writeHead(200, { ...SECURITY_HEADERS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-cache" });
      res.end(questionsBody);
    }],

    ["POST", /^\/api\/auth\/signup$/, false, async (req, res) => {
      const { username, password } = await readJson(req);
      if (typeof username !== "string" || !USERNAME_RE.test(username)) throw new HttpError(400, "아이디는 영문, 숫자, 밑줄(_)로 3~20자입니다.");
      if (typeof password !== "string" || password.length < 8 || password.length > 128) throw new HttpError(400, "비밀번호는 8~128자입니다.");
      if (db.prepare("SELECT 1 FROM users WHERE username = ?").get(username)) throw new HttpError(409, "이미 있는 아이디입니다.");
      const hash = await hashPassword(password);
      let lastInsertRowid;
      try {
        ({ lastInsertRowid } = db.prepare("INSERT INTO users (username, password_hash, created_at) VALUES (?, ?, ?)")
          .run(username, hash, new Date().toISOString()));
      } catch (e) {
        // 같은 아이디로 동시에 가입하면 해시를 만드는 사이에 다른 요청이 먼저 넣을 수 있다
        if (/UNIQUE/.test(e.message)) throw new HttpError(409, "이미 있는 아이디입니다.");
        throw e;
      }
      const { token, expires } = createSession(db, Number(lastInsertRowid));
      send(res, 201, { user: { id: Number(lastInsertRowid), username } }, { "Set-Cookie": sessionCookie(token, expires) });
    }],

    ["POST", /^\/api\/auth\/login$/, false, async (req, res) => {
      const { username, password } = await readJson(req);
      const badLogin = () => new HttpError(401, "아이디 또는 비밀번호가 맞지 않습니다.");
      if (typeof username !== "string" || typeof password !== "string") throw new HttpError(400, "아이디와 비밀번호를 입력하세요.");
      // 가입할 수 없는 형식이면 확인할 필요도, 제한 기록에 남길 필요도 없다
      if (!USERNAME_RE.test(username) || password.length > 128) throw badLogin();
      // 확인(await) 전에 시도로 먼저 센다. 동시 요청도 순서대로 세어져 제한을 우회하지 못한다.
      if (!loginLimiter.begin(username)) throw new HttpError(429, "로그인 실패가 많아 1분 동안 막았습니다. 잠시 후 다시 시도하세요.");
      const user = db.prepare("SELECT id, username, password_hash FROM users WHERE username = ?").get(username);
      const ok = user ? await verifyPassword(password, user.password_hash) : await dummyVerify(password);
      if (!ok) throw badLogin();
      loginLimiter.succeed(username);
      const { token, expires } = createSession(db, user.id);
      send(res, 200, { user: { id: user.id, username: user.username } }, { "Set-Cookie": sessionCookie(token, expires) });
    }],

    ["POST", /^\/api\/auth\/logout$/, false, async (req, res) => {
      await readJson(req);
      destroySession(db, parseCookies(req.headers.cookie)[COOKIE]);
      send(res, 200, { ok: true }, { "Set-Cookie": clearCookie() });
    }],

    // 로그인 전 첫 접속에서 콘솔에 401이 찍히지 않도록, 로그인 여부는 user: null로 알려 준다
    ["GET", /^\/api\/me$/, false, (req, res) => {
      send(res, 200, { user: getSessionUser(db, parseCookies(req.headers.cookie)[COOKIE]) });
    }],

    ["GET", /^\/api\/attempts$/, true, (_req, res, user) => {
      const rows = db.prepare("SELECT * FROM attempts WHERE user_id = ? ORDER BY created_at, id").all(user.id);
      send(res, 200, { attempts: rows.map(rowToAttempt) });
    }],

    ["POST", /^\/api\/attempts$/, true, async (req, res, user) => {
      const body = await readJson(req);
      const list = Array.isArray(body.attempts) ? body.attempts : [];
      if (list.length === 0 || list.length > 500) throw new HttpError(400, "풀이 기록은 1~500개씩 보냅니다.");
      const items = list.map((a) => {
        if (!MODES.includes(a?.mode)) throw new HttpError(400, "mode는 practice 또는 review입니다.");
        return { ...checkAttempt(a), mode: a.mode };
      });
      const ids = transaction(db, () => {
        const out = {};
        for (const a of items) {
          insertAttempt.run(user.id, a.clientId, a.questionId, a.mode, null, a.score, a.manual, a.response, a.createdAt);
          out[a.clientId] = attemptIdByClient.get(user.id, a.clientId).id;
        }
        return out;
      });
      send(res, 201, { ids });
    }],

    ["POST", /^\/api\/attempts\/(\d+)\/override$/, true, async (req, res, user, [id]) => {
      await readJson(req);
      const r = db.prepare("UPDATE attempts SET score = 1, manual = 1 WHERE id = ? AND user_id = ?").run(Number(id), user.id);
      if (r.changes === 0) throw new HttpError(404, "풀이 기록을 찾을 수 없습니다.");
      send(res, 200, { attempt: rowToAttempt(db.prepare("SELECT * FROM attempts WHERE id = ?").get(Number(id))) });
    }],

    ["GET", /^\/api\/exams$/, true, (_req, res, user) => {
      const rows = db.prepare("SELECT * FROM exams WHERE user_id = ? ORDER BY finished_at, id").all(user.id);
      send(res, 200, { exams: rows.map(rowToExam) });
    }],

    ["POST", /^\/api\/exams$/, true, async (req, res, user) => {
      send(res, 201, saveExam(user.id, await readJson(req)));
    }],

    ["GET", /^\/api\/export$/, true, (_req, res, user) => {
      const exams = db.prepare("SELECT * FROM exams WHERE user_id = ? ORDER BY id").all(user.id).map(rowToExam);
      const byId = new Map(exams.map((e) => [e.id, e.clientId]));
      const attempts = db.prepare("SELECT * FROM attempts WHERE user_id = ? ORDER BY id").all(user.id).map(rowToAttempt)
        .map(({ id, examId, ...a }) => ({ ...a, examClientId: examId ? byId.get(examId) : null }));
      send(res, 200, {
        format: "sw-l5-written-records", version: 1, exportedAt: new Date().toISOString(), username: user.username,
        exams: exams.map(({ id, ...e }) => e), attempts,
      }, { "Content-Disposition": `attachment; filename="sw-l5-records-${user.username}.json"` });
    }],

    ["POST", /^\/api\/import$/, true, async (req, res, user) => {
      const body = await readJson(req);
      if (body.format !== "sw-l5-written-records" || !Array.isArray(body.attempts)) throw new HttpError(400, "이 사이트에서 내보낸 기록 파일이 아닙니다.");
      const exams = Array.isArray(body.exams) ? body.exams : [];
      // 문항이 바뀌어 없어진 기록은 건너뛴다
      const attempts = body.attempts.filter((a) => questionIds.has(a?.questionId));
      const skipped = body.attempts.length - attempts.length;
      const counts = transaction(db, () => {
        let addedExams = 0, addedAttempts = 0;
        const examIds = new Map();
        for (const e of exams) {
          if (!isClientId(e?.clientId)) continue;
          const config = JSON.stringify(e.config ?? {});
          if (config.length > MAX_CONFIG) continue;
          addedExams += insertExam.run(user.id, e.clientId, config, isoOrNow(e.startedAt), isoOrNow(e.finishedAt)).changes;
          examIds.set(e.clientId, examIdByClient.get(user.id, e.clientId).id);
        }
        for (const raw of attempts) {
          const a = checkAttempt(raw);
          const mode = ["practice", "review", "exam"].includes(raw.mode) ? raw.mode : "practice";
          const examId = mode === "exam" ? examIds.get(raw.examClientId) ?? null : null;
          if (mode === "exam" && examId === null) continue;
          addedAttempts += insertAttempt.run(user.id, a.clientId, a.questionId, mode, examId, a.score, a.manual, a.response, a.createdAt).changes;
        }
        return { addedExams, addedAttempts };
      });
      send(res, 200, { ...counts, skipped });
    }],

    ["POST", /^\/api\/records\/reset$/, true, async (req, res, user) => {
      const { confirm } = await readJson(req);
      if (confirm !== true) throw new HttpError(400, "확인 값이 필요합니다.");
      transaction(db, () => {
        db.prepare("DELETE FROM attempts WHERE user_id = ?").run(user.id);
        db.prepare("DELETE FROM exams WHERE user_id = ?").run(user.id);
      });
      send(res, 200, { ok: true });
    }],
  ];

  async function serveStatic(req, res, pathname) {
    let rel;
    try {
      rel = pathname === "/" ? "index.html" : decodeURIComponent(pathname).replace(/^\/+/, "");
    } catch {
      return send(res, 400, { error: "주소 형식이 잘못됐습니다." });
    }
    const file = normalize(join(publicDir, rel));
    if (!file.startsWith(publicDir + sep)) return send(res, 404, { error: "찾을 수 없습니다." });
    try {
      const data = await readFile(file);
      res.writeHead(200, { ...SECURITY_HEADERS, "Content-Type": MIME[extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
      res.end(req.method === "HEAD" ? undefined : data);
    } catch {
      send(res, 404, { error: "찾을 수 없습니다." });
    }
  }

  return async function handle(req, res) {
    try {
      // 요청 대상이 이상하면(예: "http://a:99999/") URL 해석이 예외를 던진다. try 밖이면 프로세스가 죽는다.
      let pathname;
      try {
        ({ pathname } = new URL(req.url, "http://localhost"));
      } catch {
        throw new HttpError(400, "요청 주소 형식이 잘못됐습니다.");
      }
      // DNS 리바인딩 방어: 알고 있는 호스트 이름으로 온 요청만 받는다
      if (allowedHosts && !allowedHosts.has(String(req.headers.host || "").toLowerCase())) {
        throw new HttpError(421, "허용되지 않은 호스트입니다.");
      }
      if (req.method !== "GET" && req.method !== "HEAD") {
        // 다른 사이트에서 보낸 요청을 막는다(Origin이 있으면 같은 호스트여야 함)
        const origin = req.headers.origin;
        if (origin && origin !== `http://${req.headers.host}`) throw new HttpError(403, "허용되지 않은 요청입니다.");
      }
      for (const [method, re, needsUser, handler] of routes) {
        const m = pathname.match(re);
        if (!m) continue;
        if (req.method !== method) continue;
        let user = null;
        if (needsUser) {
          user = getSessionUser(db, parseCookies(req.headers.cookie)[COOKIE]);
          if (!user) throw new HttpError(401, "로그인이 필요합니다.");
        }
        return await handler(req, res, user, m.slice(1));
      }
      if (pathname.startsWith("/api/")) throw new HttpError(404, "없는 API입니다.");
      if (req.method !== "GET" && req.method !== "HEAD") throw new HttpError(405, "허용되지 않은 메서드입니다.");
      return await serveStatic(req, res, pathname);
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      console.error(e);
      return send(res, 500, { error: "서버 오류가 발생했습니다." });
    }
  };
}
