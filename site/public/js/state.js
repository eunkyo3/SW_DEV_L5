// 로그인한 사용자의 문항과 기록을 메모리에 들고 있고, 바뀔 때마다 서버에 저장한다.
import { api } from "./api.js";
import { uid } from "./store.js";

export const state = {
  user: null,
  questions: [],
  byId: new Map(),
  attempts: [],
  exams: [],
};

export async function loadQuestions() {
  if (state.questions.length) return;
  const { questions } = await api.get("/api/questions");
  state.questions = questions;
  state.byId = new Map(questions.map((q) => [q.id, q]));
}

export async function loadRecords() {
  const [{ attempts }, { exams }] = await Promise.all([api.get("/api/attempts"), api.get("/api/exams")]);
  state.attempts = attempts;
  state.exams = exams;
}

export function resetSession() {
  state.user = null;
  state.attempts = [];
  state.exams = [];
}

// 연습·오답노트 풀이 하나를 저장한다
export async function saveAttempt({ questionId, mode, score, response }) {
  const a = { clientId: uid(), questionId, mode, score, response, createdAt: new Date().toISOString() };
  const { ids } = await api.post("/api/attempts", { attempts: [a] });
  const saved = { ...a, id: ids[a.clientId], examId: null, manual: false };
  state.attempts.push(saved);
  return saved;
}

export async function overrideAttempt(attempt) {
  const { attempt: updated } = await api.post(`/api/attempts/${attempt.id}/override`);
  const i = state.attempts.findIndex((a) => a.id === attempt.id);
  if (i >= 0) state.attempts[i] = updated;
  return updated;
}

// 문항별 기록 id를 시험 id와 문항 id로 고정해서, 응답을 잃고 다시 제출해도 서버에 한 번만 저장되게 한다
export async function saveExam({ clientId, config, startedAt, finishedAt, attempts }) {
  const list = attempts.map((a) => ({ ...a, clientId: a.clientId ?? `${clientId}:${a.questionId}`, createdAt: a.createdAt ?? finishedAt }));
  const { examId, ids } = await api.post("/api/exams", { clientId, config, startedAt, finishedAt, attempts: list });
  const exam = { id: examId, clientId, config, startedAt, finishedAt };
  if (!state.exams.some((e) => e.id === examId)) state.exams.push(exam);
  for (const a of list) {
    if (ids[a.clientId] != null && !state.attempts.some((x) => x.id === ids[a.clientId])) {
      state.attempts.push({ ...a, id: ids[a.clientId], mode: "exam", examId, manual: false });
    }
  }
  return exam;
}
