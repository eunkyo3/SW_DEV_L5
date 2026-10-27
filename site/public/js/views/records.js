// 내 기록: 내보내기, 가져오기, 초기화
import { h, toast, openDialog, announce } from "../dom.js";
import { api } from "../api.js";
import { state, loadRecords } from "../state.js";

// 가져오기 결과는 화면을 다시 그린 뒤에도 보이도록 한 번만 넘겨준다
let pendingStatus = "";

export function renderRecords(main, ctx) {
  const fileInput = h("input", { type: "file", accept: "application/json,.json", hidden: true, onchange: importFile });
  const status = h("p", { class: "field-help" }, pendingStatus);
  // 다시 그린 화면의 새 노드는 읽히지 않을 수 있어 상시 알림 영역으로도 알린다
  if (pendingStatus) announce(pendingStatus);
  pendingStatus = "";

  async function exportFile() {
    try {
      const data = await api.get("/api/export");
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const a = h("a", { href: URL.createObjectURL(blob), download: `sw-l5-records-${state.user.username}-${new Date().toISOString().slice(0, 10)}.json` });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      toast("기록 파일을 내려받았습니다.");
    } catch (e) {
      toast(e.message);
    }
  }

  async function importFile() {
    const file = fileInput.files[0];
    fileInput.value = "";
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const r = await api.post("/api/import", data);
      await loadRecords();
      pendingStatus = `가져오기 완료: 풀이 ${r.addedAttempts}건, 모의고사 ${r.addedExams}건을 추가했습니다.${r.skipped ? ` 지금은 없는 문제의 기록 ${r.skipped}건은 건너뛰었습니다.` : ""} 이미 있던 기록은 그대로 둡니다.`;
      // 위쪽 기록 수도 새로 보여 주도록 화면을 다시 그린다
      ctx.go("records", { replace: true });
    } catch (e) {
      status.textContent = e instanceof SyntaxError ? "JSON 파일이 아닙니다." : e.message;
    }
  }

  function confirmReset() {
    const input = h("input", { type: "text", autocomplete: "off", "aria-label": "확인 문구" });
    const go = h("button", { type: "button", class: "btn btn-danger", disabled: true, onclick: async () => {
      try {
        await api.post("/api/records/reset", { confirm: true });
        await loadRecords();
        dlg.close();
        toast("풀이 기록을 모두 지웠습니다.");
        ctx.go("records", { replace: true });
      } catch (e) {
        toast(e.message);
      }
    } }, "모두 지우기");
    input.addEventListener("input", () => { go.disabled = input.value.trim() !== state.user.username; });
    const dlg = h("dialog", { "aria-labelledby": "reset-t" },
      h("h2", { id: "reset-t" }, "풀이 기록을 모두 지울까요?"),
      h("p", {}, `풀이 ${state.attempts.length}건과 모의고사 ${state.exams.length}건이 지워지고 되돌릴 수 없습니다. 계속하려면 아이디(${state.user.username})를 입력하세요.`),
      h("label", { class: "field" }, input),
      h("div", { class: "actions" }, go, h("button", { type: "button", class: "btn btn-line", onclick: () => dlg.close() }, "취소")));
    openDialog(dlg, ctx.signal);
    input.focus();
  }

  main.append(
    h("div", { class: "page-head" }, h("h1", {}, "내 기록"), h("p", {}, `${state.user.username} 계정의 풀이 기록을 관리합니다.`)),
    h("div", { class: "sheet" },
      h("div", { class: "summary-line" },
        h("div", {}, h("b", {}, `${state.attempts.length}`), h("span", {}, "풀이 기록")),
        h("div", {}, h("b", {}, `${state.exams.length}`), h("span", {}, "모의고사"))),
      h("p", {}, "기록은 이 PC에서 실행 중인 서버의 SQLite 파일(site/data/app.db)에 저장됩니다. 다른 PC로 옮기거나 백업하려면 파일로 내보내세요."),
      h("div", { class: "actions" },
        h("button", { type: "button", class: "btn", onclick: exportFile }, "기록 내보내기"),
        h("button", { type: "button", class: "btn btn-line", onclick: () => fileInput.click() }, "기록 가져오기"),
        fileInput),
      status),
    h("div", { class: "sheet section" },
      h("h2", {}, "기록 초기화"),
      h("p", {}, "계정은 남기고 풀이 기록과 모의고사 기록만 지웁니다."),
      h("button", { type: "button", class: "btn btn-danger", onclick: confirmReset }, "풀이 기록 지우기")));
}
