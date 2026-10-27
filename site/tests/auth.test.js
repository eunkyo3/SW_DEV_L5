import { test } from "node:test";
import assert from "node:assert/strict";
import { scryptSync, randomBytes } from "node:crypto";
import { hashPassword, verifyPassword, parseCookies } from "../src/auth.js";

test("비밀번호 해시는 파라미터를 담고, 맞는 비밀번호만 통과한다", async () => {
  const stored = await hashPassword("password1");
  assert.match(stored, /^scrypt\$32768\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.equal(await verifyPassword("password1", stored), true);
  assert.equal(await verifyPassword("password2", stored), false);
  assert.equal(await verifyPassword("password1", "garbage"), false);
});

test("초기 빌드 형식(scrypt$salt$hash)도 확인할 수 있다", async () => {
  const salt = randomBytes(16);
  const legacy = `scrypt$${salt.toString("hex")}$${scryptSync("old-pass1", salt, 64).toString("hex")}`;
  assert.equal(await verifyPassword("old-pass1", legacy), true);
  assert.equal(await verifyPassword("other-pass", legacy), false);
});

test("쿠키 해석: 깨진 값은 원래 값으로 둔다", () => {
  assert.deepEqual(parseCookies("a=1; b=%u00e9; c=%ED%95%9C"), { a: "1", b: "%u00e9", c: "한" });
});
