// ==UserScript==
// @name         SB아카데미 강습신청 자동 채우기 (무주 스키샵)
// @namespace    https://akico99.github.io/muju-reservation/
// @version      1.0
// @description  견적·예약 사이트의 "SB아카데미 신청" 버튼으로 연 화면에서 강사 검색과 신청서를 채운다
// @match        https://sbski.co.kr/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

// SB아카데미 강습신청 자동 채우기
// - 견적·예약 사이트(akico99.github.io/mujuskishop)의 "SB아카데미 신청" 버튼이 https://sbski.co.kr/#sbprefill=… 로 연다.
// - 주소에 담긴 값으로 강습종목·날짜·시간을 넣고 강사찾기를 누른 뒤, 나온 신청서에 성함·연락처·스키샵·인원·리프트권·렌탈·내용을 채운다.
// - 강사 선택, 개인정보 동의, 신청하기는 사람이 직접 한다. 주소에 sbprefill이 없으면 아무것도 하지 않는다.
// 쓰는 방법 두 가지 (같은 파일)
// - SB아카데미 사이트에 넣기: 메인 페이지 맨 아래(</body> 앞)에 <script src="이 파일 주소"></script> 또는 내용을 그대로 붙여 넣는다.
// - 직원 기기에 설치: Tampermonkey(PC 크롬·엣지) 또는 Userscripts(아이폰 사파리)에 이 파일을 사용자 스크립트로 추가한다.
(function () {
  var match = location.hash.match(/sbprefill=([^&]+)/);
  if (!match) return;
  var data;
  try { data = JSON.parse(decodeURIComponent(match[1])); } catch (e) { return; }
  history.replaceState(null, '', location.pathname + location.search + '#teacherReserve');

  // 값이 있을 때만 넣고, 사이트의 화면 처리(change)가 따라오도록 알린다
  function setValue(el, value) {
    if (!el || value === undefined || value === null || value === '') return;
    el.value = String(value);
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  // 화면 요소가 생길 때까지 0.3초마다 다시 확인 (최대 tries번)
  function whenReady(find, done, tries) {
    var el = find();
    if (el) return done(el);
    if (tries > 0) setTimeout(function () { whenReady(find, done, tries - 1); }, 300);
  }

  whenReady(function () { return document.getElementById('clsrSearchForm'); }, function (searchForm) {
    setValue(searchForm.elements.subject, data.subject);
    setValue(searchForm.elements.time, data.time);
    setValue(document.getElementById('lr_date'), data.date);
    document.getElementById('teacherReserve').scrollIntoView();
    // 종목·날짜·시간 중 빠진 것이 있으면 검색은 직접 누른다
    if (!data.subject || !data.date || !data.time) return;
    document.getElementById('clsrBtnSearch').click();

    whenReady(function () { return document.getElementById('clsrReserveForm'); }, function (reserveForm) {
      var f = reserveForm.elements;
      setValue(f.lr_name, data.name);
      setValue(f.lr_tel, data.tel);
      setValue(f.lr_shop, data.shop);
      setValue(f.lr_person, data.person);
      setValue(f.lr_lift_hours, data.liftHours);
      setValue(f.lr_lift_adult, data.liftAdult);
      setValue(f.lr_lift_child, data.liftChild);
      setValue(f.lr_rent_wear, data.wear);
      setValue(f.lr_rent_gear, data.gear);
      setValue(f.memo, data.memo);
      document.getElementById('clsrResultBox').scrollIntoView();
    }, 40);
  }, 40);
})();
