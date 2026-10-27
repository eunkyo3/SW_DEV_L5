// 첫 화면이 그려지기 전에 테마를 적용한다(깜빡임 방지). 값은 이 브라우저에만 저장된다.
(function () {
  var t = null;
  try { t = localStorage.getItem("theme"); } catch (e) { /* 저장소를 못 쓰면 시스템 설정을 따른다 */ }
  if (t === "light" || t === "dark") document.documentElement.setAttribute("data-theme", t);
})();
