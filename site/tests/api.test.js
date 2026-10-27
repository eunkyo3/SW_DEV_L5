import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { connect } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openDb } from "../src/db.js";
import { createApp } from "../src/app.js";
import { loginLimiter } from "../src/auth.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const questions = [
  { id: "req-gen-001", unit: "req", type: "ox", answer: "O" },
  { id: "req-gen-002", unit: "req", type: "short", answer: ["가"] },
];
let server, base;

before(async () => {
  const db = openDb(":memory:");
  server = createServer(createApp({ db, questions, publicDir: join(root, "public") }));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

// 쿠키를 들고 다니는 간단한 클라이언트
function client() {
  let cookie = "";
  return async (method, path, body, headers = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0].endsWith("=") ? "" : set.split(";")[0];
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
  };
}

test("가입, 로그인, 로그아웃과 세션", async () => {
  const c = client();
  assert.equal((await c("GET", "/api/me")).body.user, null);
  const bad = await c("POST", "/api/auth/signup", { username: "a", password: "12345678" });
  assert.equal(bad.status, 400);
  const s = await c("POST", "/api/auth/signup", { username: "tester", password: "password1" });
  assert.equal(s.status, 201);
  assert.match(s.headers.get("set-cookie"), /HttpOnly; SameSite=Strict/);
  assert.equal((await c("GET", "/api/me")).body.user.username, "tester");
  assert.equal((await c("POST", "/api/auth/signup", { username: "TESTER", password: "password1" })).status, 409, "대소문자만 다른 아이디는 중복");
  await c("POST", "/api/auth/logout", {});
  assert.equal((await c("GET", "/api/me")).body.user, null);
  assert.equal((await c("POST", "/api/auth/login", { username: "tester", password: "wrongpass" })).status, 401);
  assert.equal((await c("POST", "/api/auth/login", { username: "tester", password: "password1" })).status, 200);
  assert.equal((await c("GET", "/api/me")).body.user.username, "tester");
});

test("로그인 실패 5번이면 잠시 막는다", async () => {
  const c = client();
  await c("POST", "/api/auth/signup", { username: "locked", password: "password1" });
  for (let i = 0; i < 5; i++) await c("POST", "/api/auth/login", { username: "locked", password: "nope-nope" });
  assert.equal((await c("POST", "/api/auth/login", { username: "locked", password: "password1" })).status, 429);
});

test("풀이 기록은 사용자별로 저장되고 직접 인정할 수 있다", async () => {
  const a = client(), b = client();
  await a("POST", "/api/auth/signup", { username: "alice", password: "password1" });
  await b("POST", "/api/auth/signup", { username: "bob", password: "password1" });
  const r = await a("POST", "/api/attempts", { attempts: [{ clientId: "c1", questionId: "req-gen-002", mode: "practice", score: 0, response: "나" }] });
  assert.equal(r.status, 201);
  const id = r.body.ids.c1;
  // 같은 clientId를 다시 보내도 한 번만 저장
  await a("POST", "/api/attempts", { attempts: [{ clientId: "c1", questionId: "req-gen-002", mode: "practice", score: 0, response: "나" }] });
  assert.equal((await a("GET", "/api/attempts")).body.attempts.length, 1);
  assert.equal((await b("GET", "/api/attempts")).body.attempts.length, 0);
  assert.equal((await b("POST", `/api/attempts/${id}/override`, {})).status, 404, "남의 기록은 고칠 수 없음");
  const o = await a("POST", `/api/attempts/${id}/override`, {});
  assert.equal(o.body.attempt.score, 1);
  assert.equal(o.body.attempt.manual, true);
  assert.equal((await a("POST", "/api/attempts", { attempts: [{ clientId: "c2", questionId: "nope", mode: "practice", score: 1 }] })).status, 400);
  assert.equal((await a("POST", "/api/attempts", { attempts: [{ clientId: "c3", questionId: "req-gen-001", mode: "exam", score: 1 }] })).status, 400);
});

test("모의고사 저장, 내보내기, 가져오기, 초기화", async () => {
  const a = client();
  await a("POST", "/api/auth/signup", { username: "carol", password: "password1" });
  const e = await a("POST", "/api/exams", {
    clientId: "e1", config: { preset: "real" }, startedAt: "2026-10-27T01:00:00Z", finishedAt: "2026-10-27T01:30:00Z",
    attempts: [{ clientId: "x1", questionId: "req-gen-001", score: 1, response: "O" }, { clientId: "x2", questionId: "req-gen-002", score: 0, response: "" }],
  });
  assert.equal(e.status, 201);
  const exported = (await a("GET", "/api/export")).body;
  assert.equal(exported.exams.length, 1);
  assert.equal(exported.attempts.length, 2);
  assert.equal(exported.attempts[0].examClientId, "e1");

  assert.equal((await a("POST", "/api/records/reset", { confirm: true })).status, 200);
  assert.equal((await a("GET", "/api/attempts")).body.attempts.length, 0);
  const imp = await a("POST", "/api/import", exported);
  assert.deepEqual([imp.body.addedExams, imp.body.addedAttempts], [1, 2]);
  const again = await a("POST", "/api/import", exported);
  assert.deepEqual([again.body.addedExams, again.body.addedAttempts], [0, 0], "다시 가져와도 중복되지 않음");
  const atts = (await a("GET", "/api/attempts")).body.attempts;
  assert.ok(atts.every((x) => x.mode === "exam" && x.examId));
});

test("다른 출처 요청과 JSON이 아닌 요청은 막는다", async () => {
  const c = client();
  const res = await fetch(`${base}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json", Origin: "http://evil.example" }, body: "{}" });
  assert.equal(res.status, 403);
  const form = await fetch(`${base}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "username=a" });
  assert.equal(form.status, 415);
  assert.equal((await c("GET", "/api/attempts")).status, 401);
});

test("정적 파일과 경로 이탈 차단", async () => {
  const index = await fetch(`${base}/`);
  assert.equal(index.status, 200);
  assert.match(index.headers.get("content-security-policy"), /default-src 'self'/);
  const js = await fetch(`${base}/js/grading.js`);
  assert.match(js.headers.get("content-type"), /javascript/);
  const escape = await fetch(`${base}/..%2F..%2Fpackage.json`);
  assert.equal(escape.status, 404);
  const q = await fetch(`${base}/api/questions`);
  assert.equal((await q.json()).questions.length, 2);
  assert.equal((await fetch(`${base}/%E0%A4%A`)).status, 400, "잘못된 퍼센트 인코딩은 400");
});

// 원시 TCP로 요청 한 줄을 보내고 첫 응답 줄을 받는다
function rawRequest(text) {
  return new Promise((resolve, reject) => {
    const { port } = server.address();
    const sock = connect(port, "127.0.0.1", () => sock.write(text));
    let buf = "";
    sock.on("data", (d) => { buf += d; if (buf.includes("\r\n")) { sock.destroy(); resolve(buf.split("\r\n")[0]); } });
    sock.on("error", reject);
    sock.setTimeout(3000, () => { sock.destroy(); reject(new Error("응답 없음")); });
  });
}

test("이상한 요청 대상에도 서버가 죽지 않는다", async () => {
  const line = await rawRequest("GET http://a:99999/ HTTP/1.1\r\nHost: x\r\n\r\n");
  assert.match(line, /^HTTP\/1\.1 400/);
  assert.equal((await fetch(`${base}/api/me`)).status, 200, "그 뒤에도 정상 응답");
});

test("형식이 깨진 다른 쿠키가 있어도 세션 API가 동작한다", async () => {
  const res = await fetch(`${base}/api/me`, { headers: { Cookie: "other=%u00e9; swl5_sid=abc" } });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).user, null);
});

test("동시에 보낸 로그인 실패도 순서대로 세어 5번 뒤에는 막는다", async () => {
  const c = client();
  await c("POST", "/api/auth/signup", { username: "burst", password: "password1" });
  const statuses = await Promise.all(Array.from({ length: 20 }, () =>
    fetch(`${base}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "burst", password: "wrong-pass" }) })
      .then((r) => r.status)));
  assert.equal(statuses.filter((s) => s === 401).length, 5);
  assert.equal(statuses.filter((s) => s === 429).length, 15);
});

test("형식이 틀린 아이디로 로그인하면 제한 기록에 남기지 않는다", async () => {
  const before = loginLimiter.size();
  const r = await fetch(`${base}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "x".repeat(5000), password: "whatever1" }) });
  assert.equal(r.status, 401);
  assert.equal(loginLimiter.size(), before);
});

test("같은 아이디 동시 가입은 하나만 성공하고 나머지는 409", async () => {
  const statuses = await Promise.all(Array.from({ length: 3 }, () =>
    fetch(`${base}/api/auth/signup`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "racer", password: "password1" }) })
      .then((r) => r.status)));
  assert.deepEqual(statuses.sort(), [201, 409, 409]);
});

test("JSON 본문이 객체가 아니면 400", async () => {
  const r = await fetch(`${base}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "null" });
  assert.equal(r.status, 400);
});

test("모의고사를 다시 제출해도 기록이 중복되지 않는다", async () => {
  const a = client();
  await a("POST", "/api/auth/signup", { username: "dave", password: "password1" });
  const body = {
    clientId: "exam-1", config: { preset: "real" }, startedAt: "2026-10-27T01:00:00Z", finishedAt: "2026-10-27T01:30:00Z",
    attempts: [{ clientId: "exam-1:req-gen-001", questionId: "req-gen-001", score: 1, response: "O" }, { clientId: "exam-1:req-gen-002", questionId: "req-gen-002", score: 0, response: "" }],
  };
  const first = await a("POST", "/api/exams", body);
  const second = await a("POST", "/api/exams", body);
  assert.equal(first.body.examId, second.body.examId);
  assert.equal((await a("GET", "/api/attempts")).body.attempts.length, 2);
  // 이미 저장된 시험에 다른 id의 기록을 보내도 더하지 않는다
  const renamed = { ...body, attempts: body.attempts.map((x, i) => ({ ...x, clientId: `other-${i}` })) };
  assert.equal((await a("POST", "/api/exams", renamed)).status, 201);
  assert.equal((await a("GET", "/api/attempts")).body.attempts.length, 2);
  assert.equal((await a("POST", "/api/exams", { ...body, clientId: "exam-2", config: { big: "x".repeat(3000) } })).status, 400, "설정이 너무 크면 거부");
});

test("허용하지 않은 Host로 온 요청은 421 (DNS 리바인딩 방어)", async () => {
  const db = openDb(":memory:");
  const s = createServer();
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const { port } = s.address();
  s.on("request", createApp({ db, questions, publicDir: join(root, "public"), allowedHosts: new Set([`127.0.0.1:${port}`]) }));
  try {
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/me`)).status, 200);
    const line = await new Promise((resolve, reject) => {
      const sock = connect(port, "127.0.0.1", () => sock.write(`GET /api/me HTTP/1.1\r\nHost: rebind.example:${port}\r\nConnection: close\r\n\r\n`));
      let buf = "";
      sock.on("data", (d) => { buf += d; });
      sock.on("end", () => resolve(buf.split("\r\n")[0]));
      sock.on("error", reject);
    });
    assert.match(line, /^HTTP\/1\.1 421/);
  } finally {
    s.close();
  }
});
