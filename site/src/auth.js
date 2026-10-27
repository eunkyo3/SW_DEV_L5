import { randomBytes, scrypt, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);
const KEYLEN = 64;
// N=2^15는 해시 하나에 메모리 약 32MB. 파라미터를 저장 형식에 넣어 나중에 올릴 수 있게 한다.
const SCRYPT = { N: 32768, r: 8, p: 1 };
const SESSION_DAYS = 30;
// 다른 localhost 앱과 쿠키가 섞이지 않도록 고유한 이름을 쓴다
export const COOKIE = "swl5_sid";

const maxmemFor = ({ N, r }) => 128 * N * r * 2;

// 저장 형식: scrypt$N$r$p$<salt hex>$<hash hex>
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, KEYLEN, { ...SCRYPT, maxmem: maxmemFor(SCRYPT) });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("hex")}$${key.toString("hex")}`;
}

export async function verifyPassword(password, stored) {
  let parts = String(stored).split("$");
  // 초기 빌드의 형식(scrypt$salt$hash, N=2^14)도 받는다
  if (parts[0] === "scrypt" && parts.length === 3) parts = ["scrypt", "16384", "8", "1", parts[1], parts[2]];
  if (parts[0] !== "scrypt" || parts.length !== 6) return false;
  const [N, r, p] = parts.slice(1, 4).map(Number);
  const expected = Buffer.from(parts[5], "hex");
  if (![N, r, p].every(Number.isInteger) || expected.length === 0) return false;
  const key = await scryptAsync(password, Buffer.from(parts[4], "hex"), expected.length, { N, r, p, maxmem: maxmemFor({ N, r }) });
  return timingSafeEqual(key, expected);
}

// 없는 아이디도 비밀번호 확인과 비슷한 시간이 걸리게 하는 더미 해시(서버 시작 때 한 번 만든다)
const dummyHash = hashPassword("dummy-password-for-timing");
export async function dummyVerify(password) {
  await verifyPassword(password, await dummyHash);
  return false;
}

const sha256 = (s) => createHash("sha256").update(s).digest("hex");

// 쿠키에는 원본 토큰을, DB에는 해시만 저장한다
export function createSession(db, userId) {
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 86400_000);
  db.prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
    .run(sha256(token), userId, now.toISOString(), expires.toISOString());
  return { token, expires };
}

export function getSessionUser(db, token) {
  if (!token) return null;
  const row = db.prepare(
    `SELECT u.id, u.username, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`
  ).get(sha256(token));
  if (!row) return null;
  if (row.expires_at <= new Date().toISOString()) {
    destroySession(db, token);
    return null;
  }
  return { id: row.id, username: row.username };
}

export function destroySession(db, token) {
  if (token) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256(token));
}

export function purgeExpiredSessions(db) {
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(new Date().toISOString());
}

// 형식이 깨진 쿠키 하나 때문에 전체가 실패하지 않도록 쿠키마다 따로 해석한다
export function parseCookies(header = "") {
  const out = {};
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i <= 0) continue;
    const raw = part.slice(i + 1).trim();
    let value = raw;
    try { value = decodeURIComponent(raw); } catch { /* 원래 값을 쓴다 */ }
    out[part.slice(0, i).trim()] = value;
  }
  return out;
}

export function sessionCookie(token, expires) {
  return `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Expires=${expires.toUTCString()}`;
}

export const clearCookie = () => `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`;

// 아이디별 로그인 제한: 10분 안에 5번 시도가 실패하면 1분 동안 막는다.
// 비밀번호 확인(await) 전에 먼저 시도로 세고 성공하면 지운다. 그래야 동시 요청으로 우회하지 못한다.
const WINDOW_MS = 10 * 60_000;
const BLOCK_MS = 60_000;
const MAX_TRIES = 5;
const MAX_ENTRIES = 10_000;
const tries = new Map();

function prune(now) {
  for (const [k, t] of tries) if (now - t.first > WINDOW_MS && t.until <= now) tries.delete(k);
}

export const loginLimiter = {
  // 막혀 있으면 false, 아니면 시도를 하나 기록하고 true
  begin(username, now = Date.now()) {
    const key = username.toLowerCase();
    let t = tries.get(key);
    if (t && t.until > now) return false;
    if (!t || now - t.first > WINDOW_MS) t = { first: now, count: 0, until: 0 };
    t.count++;
    if (t.count >= MAX_TRIES) t.until = now + BLOCK_MS;
    tries.set(key, t);
    if (tries.size > MAX_ENTRIES) prune(now);
    return true;
  },
  succeed(username) {
    tries.delete(username.toLowerCase());
  },
  size: () => tries.size,
};
