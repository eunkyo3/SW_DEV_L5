import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openDb } from "./src/db.js";
import { purgeExpiredSessions } from "./src/auth.js";
import { loadQuestions } from "./src/questions.js";
import { createApp } from "./src/app.js";

const root = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 5175);
// 기본은 이 PC에서만 접속 가능. 같은 네트워크의 휴대폰으로 쓰려면 HOST=0.0.0.0
const HOST = process.env.HOST || "127.0.0.1";
const DB_PATH = resolve(process.env.DB_PATH || join(root, "data", "app.db"));

// 받아 줄 Host 헤더. 이름을 바꿔 들어오는 요청(DNS 리바인딩)을 막는다.
// 다른 이름으로 접속해야 하면 ALLOWED_HOSTS=이름1,이름2 (포트 없이)
function allowedHosts() {
  const names = new Set(["127.0.0.1", "localhost", "[::1]"]);
  if (HOST !== "127.0.0.1" && HOST !== "localhost") {
    names.add(HOST);
    for (const list of Object.values(networkInterfaces())) {
      for (const a of list ?? []) names.add(a.family === "IPv6" ? `[${a.address}]` : a.address);
    }
  }
  for (const n of (process.env.ALLOWED_HOSTS || "").split(",").map((s) => s.trim()).filter(Boolean)) names.add(n);
  return new Set([...names].map((n) => `${n}:${PORT}`.toLowerCase()));
}

const db = openDb(DB_PATH);
purgeExpiredSessions(db);
const questions = loadQuestions(join(root, "data", "parts"));
const handler = createApp({ db, questions, publicDir: join(root, "public"), allowedHosts: allowedHosts() });

createServer((req, res) => {
  // 처리기 안에서 놓친 예외가 있어도 서버 프로세스는 계속 산다
  handler(req, res).catch((e) => {
    console.error(e);
    if (!res.headersSent) res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
    res.end();
  });
}).listen(PORT, HOST, () => {
  console.log(`문항 ${questions.length}개를 불러왔습니다. 기록 DB: ${DB_PATH}`);
  console.log(`http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT} 에서 실행 중 (종료: Ctrl+C)`);
});
