// 서버 API 호출. 세션은 HttpOnly 쿠키로만 주고받는다.
export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

async function request(method, path, body) {
  let res;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "서버에 연결할 수 없습니다. 서버(npm start)가 켜져 있는지 확인하세요.");
  }
  let data = null;
  try { data = await res.json(); } catch { /* 본문 없는 응답 */ }
  if (!res.ok) {
    const err = new ApiError(res.status, data?.error || `요청에 실패했습니다 (${res.status})`);
    if (res.status === 401 && !path.startsWith("/api/auth/")) onUnauthorized(err);
    throw err;
  }
  return data;
}

export const api = {
  get: (path) => request("GET", path),
  post: (path, body = {}) => request("POST", path, body),
};
