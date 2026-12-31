// 무주 스키샵 통합 예약사이트 (국가대표·스카이·초이스·놀러와)
// 데이터는 놀러와 Supabase 프로젝트에 있고, 직원 계정의 매장 권한은 DB(staff_can)가 막는다.
'use strict';

var SUPABASE_URL = 'https://ffreclgubmxdznubedam.supabase.co';
var SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZmcmVjbGd1Ym14ZHpudWJlZGFtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg3NDI2OTIsImV4cCI6MjA5NDMxODY5Mn0.PLb2oy5u5qd7lqFOlbr4UJDIk2okxy3OJZkE1sW6FLY';
var STAFF_EMAIL_DOMAIN = 'staff.nolleowaski.com';
var NOLLEOWA_STORE_ID = 4;
var NATIONAL_STORE_ID = 1;
// 국가대표 강습 입금 요청 문자: 강습료(1팀 170,000원 × 팀 수) + 예약금 50,000원
var LESSON_TEAM_FEE = 170000;
var LESSON_DEPOSIT = 50000;
var IDLE_LOGOUT_MS = 3 * 60 * 60 * 1000;   // 3시간 동안 사용이 없으면 로그아웃
var LIFT_TYPES = [['3h', '3시간권'], ['4h', '4시간권'], ['6h', '6시간권']];
// 인원 정보 한 줄에서 고르는 권종. 'none'은 리프트권 없이 오는 인원 (nolift_adult, nolift_child 칸)
var PEOPLE_TYPES = LIFT_TYPES.concat([['none', '리프트권 미필요']]);
var NOL_LESSON_SLOTS = [['am', '오전'], ['pm', '오후'], ['night', '야간']];
var NOL_LESSON_SPORTS = [['ski', '스키'], ['board', '보드']];
var DEFAULT_HOLIDAYS = [
  ['2026-12-25', '기독탄신일'], ['2027-01-01', '1월 1일'], ['2027-02-06', '설날 연휴'], ['2027-02-07', '설날'],
  ['2027-02-08', '설날 연휴'], ['2027-02-09', '대체공휴일(설날)'], ['2027-03-01', '3·1절'], ['2027-12-25', '기독탄신일'],
  ['2027-12-27', '대체공휴일(기독탄신일)']
];
var SOURCE_LABEL = { homepage: '홈페이지', quote: '견적', legacy: '이관', kakao: '카톡 알림' };
// [객실 기능 보관] 리조트 객실은 나중에 다시 쓸 때 주석을 푼다
// var ROOM_TYPES = [['silver', '실버'], ['gold', '골드'], ['royal', '로얄']];

var db = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });

var state = {
  me: null,
  stores: [],
  storeById: {},
  allowedIds: [],
  storeFilter: 'all',
  view: 'day',
  from: todayKST(),
  to: todayKST(),
  prices: {},
  holidays: {},
  searchText: '',
  statusFilter: 'all',
  listQuery: '',      // 날짜별 목록 안 검색어 (이름·전화번호·메모)
  selected: {},       // 날짜별 목록에서 체크한 예약 id
  inboxKind: 'all',   // 접수함 글 종류 (all, reserve, quote)
  inboxQuery: '',     // 접수함 검색어
  inboxCounts: {},    // 매장별 답변 대기 글 수
  realtime: null
};

// ---------- 공통 ----------
function $(sel, root) { return (root || document).querySelector(sel); }
function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function won(n) { return (Number(n) || 0).toLocaleString('ko-KR'); }
function digits(v) { return String(v || '').replace(/\D/g, ''); }
function formatPhone(v) {
  var d = digits(v);
  if (d.length === 11) return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7);
  if (d.length === 10) return d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6);
  return v || '';
}
function todayKST() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
}
function addDays(date, n) {
  var d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function dayInfo(date) {
  if (!date) return { weekend: false, label: '' };
  var dow = new Date(date + 'T00:00:00Z').getUTCDay();
  var names = ['일', '월', '화', '수', '목', '금', '토'];
  var holiday = state.holidays[date];
  var weekend = dow === 0 || dow === 6 || !!holiday;
  return { weekend: weekend, dow: names[dow], holiday: holiday, label: holiday ? '공휴일 · ' + holiday : (weekend ? '주말' : '주중') };
}
// 등록 시각 (한국 시간, 예: 오후 2:05)
function timeKST(iso) {
  return new Date(iso).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: 'numeric', minute: '2-digit' });
}
function toast(msg) {
  var t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(function () { t.classList.remove('show'); }, 3200);
}
function fail(err) {
  console.error(err);
  toast('오류: ' + (err && err.message ? err.message : err));
}
function store(id) { return state.storeById[id] || { name: '?', color: '#999', deposit_statuses: [] }; }
function storeTag(id) {
  var s = store(id);
  return '<span class="tag store" style="--store:' + esc(s.color) + '">' + esc(s.name) + '</span>';
}
function isNolleowa(storeId) { return Number(storeId) === NOLLEOWA_STORE_ID; }
// 국가대표·스카이·초이스 중 문자 발신번호가 설정된 매장 (미입금으로 등록 → 입금 안내, 미입금 → 예약 완료 등으로 변경 → 예약 완료 안내)
function storeSmsOn(storeId) { return !isNolleowa(storeId) && !!store(storeId).sms_sender; }
// 미입금에서 이 상태로 바뀌면 예약 완료 안내 문자가 나간다 ('입금'은 예전 기록에만 남은 상태, 'SB예약완료'는 문자를 보내지 않음).
// DB 트리거 reservation_notify_trigger의 목록과 같아야 한다
var CONFIRM_FROM_UNPAID = ['예약 완료', '강습+예약금완료', '부분입금', '입금', 'Npay'];
// 이 상태 변경으로 예약 완료 안내 문자가 나가는가. 스카이는 예약금이 없어 '예약 완료'로 등록·변경할 때도 나간다 (before가 없으면 새 등록)
function sendsConfirmSms(storeId, before, after) {
  if (Number(storeId) === 2 && after === '예약 완료' && before !== '예약 완료') return true;
  return before === '미입금' && CONFIRM_FROM_UNPAID.indexOf(after) >= 0;
}
// 이 상태 변경으로 고객에게 나가는 안내 (없으면 빈 문자열). 놀러와는 알림톡, 다른 매장은 발신번호가 있을 때 문자.
function statusNotice(storeId, before, after) {
  if (before === after) return '';
  if (isNolleowa(storeId)) return after === '예약 완료' ? '예약 확정 안내(알림톡)' : after === '취소' ? '취소 안내(알림톡)' : '';
  return storeSmsOn(storeId) && sendsConfirmSms(storeId, before, after) ? '예약 완료 안내 문자' : '';
}
// 선택 문자 요금 (솔라피 건당, 부가세 별도). 90바이트까지 단문(SMS), 넘으면 장문(LMS)
var SMS_PRICE = { SMS: 18, LMS: 45 };
function smsBytes(text) {
  var n = 0;
  for (var i = 0; i < text.length; i += 1) n += text.charCodeAt(i) <= 0x7f ? 1 : 2;
  return n;
}
// 예약상태별 색: 미입금 빨강, 부분입금 노랑, 입금·예약 완료 초록, SB예약완료 보라, 강습+예약금완료 파랑, Npay 네이버 초록, 취소 회색
var DEPOSIT_CLASS = {
  '미입금': 'unpaid', '예약 신청(미입금)': 'unpaid',
  '예약 완료(미입금)': 'deposit',
  '부분입금': 'partial',
  '입금': 'paid', '예약 완료': 'paid',
  'SB예약완료': 'lesson',
  '강습+예약금완료': 'lessonpaid',
  'Npay': 'npay',
  '취소': 'cancel'
};
function depClass(status) { return DEPOSIT_CLASS[status] || 'unpaid'; }
// 도착시간 선택지 '전일이용자': 목록에서는 두 줄, 인쇄에서는 빨간 글씨로 표시
var PREV_DAY_TIME = '전일이용자';
// 매장의 예약상태 선택지. 예전 기록의 상태(이관된 '입금' 등)가 선택지에 없으면 그 값도 넣어 그대로 보이게 한다
function statusChoices(storeId, current) {
  var list = store(storeId).deposit_statuses;
  return current && list.indexOf(current) < 0 ? list.concat([current]) : list;
}
function isCancelled(r) { return r.deposit_status === '취소'; }
// 인원 정보 칸 이름: 리프트권은 lift_3h_adult 같은 칸, 리프트권 미필요는 nolift_adult 칸
function peopleCol(type, who) { return type === 'none' ? 'nolift_' + who : 'lift_' + type + '_' + who; }
// 통합권 인원 칸: comb_3h_adult 같은 칸 (lift_3h_adult 전체 인원 중 통합권인 인원)
function combCol(type, who) { return 'comb_' + type + '_' + who; }
// [객실 기능 보관] 리조트 객실: '골드1·실버2'
// function roomCount(r) { return (r.room_silver || 0) + (r.room_gold || 0) + (r.room_royal || 0); }
// function roomText(r) {
//   return ROOM_TYPES.filter(function (t) { return r['room_' + t[0]] > 0; }).map(function (t) { return t[1] + r['room_' + t[0]]; }).join('·');
// }
// function roomStayText(r) {
//   if (!r.room_check_in) return (r.room_nights || 1) + '박';
//   return Number(r.room_check_in.slice(5, 7)) + '/' + Number(r.room_check_in.slice(8, 10)) + '부터 ' + (r.room_nights || 1) + '박';
// }
// 충성도: 그 매장 방문 횟수 1회 하(회색), 2회 중(파랑), 3회 이상 상(초록)
function loyaltyClass(visits) {
  if (visits >= 3) return 'high';
  if (visits === 2) return 'mid';
  if (visits === 1) return 'low';
  return 'none';
}
function loyaltyLabel(visits) {
  if (visits >= 3) return '상 · ' + visits + '회';
  if (visits === 2) return '중 · 2회';
  if (visits === 1) return '하 · 1회';
  return '처음';
}
function storeIdsForQuery() {
  return state.storeFilter === 'all' ? state.allowedIds : [Number(state.storeFilter)];
}
function chunk(list, size) {
  var out = [];
  for (var i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

// ---------- 리프트권 금액 ----------
function liftUnitPrices(storeId, date) {
  var day = dayInfo(date).weekend ? 'weekend' : 'weekday';
  var out = { day: day };
  LIFT_TYPES.forEach(function (t) {
    var p = state.prices[storeId + '|' + t[0] + '|' + day] || { adult_price: 0, child_price: 0 };
    out[t[0]] = { adult: p.adult_price, child: p.child_price };
  });
  return out;
}
function liftTotal(row, unit) {
  return LIFT_TYPES.reduce(function (sum, t) {
    return sum + (row['lift_' + t[0] + '_adult'] || 0) * unit[t[0]].adult + (row['lift_' + t[0] + '_child'] || 0) * unit[t[0]].child;
  }, 0);
}
function liftText(r) {
  var parts = [];
  LIFT_TYPES.forEach(function (t) {
    var a = r['lift_' + t[0] + '_adult'] || 0, c = r['lift_' + t[0] + '_child'] || 0;
    if (a || c) parts.push(t[1] + ' ' + (a ? '대' + a : '') + (a && c ? ' ' : '') + (c ? '소' + c : ''));
  });
  return parts.join(', ');
}
function nolLessons(r) {
  return Array.isArray(r.lessons) ? r.lessons.filter(function (l) { return l && Number(l.people) > 0; }) : [];
}
var LESSON_SLOT_LABEL = { am: '오전', pm: '오후', night: '야간' };
var LESSON_SPORT_LABEL = { ski: '스키', board: '보드' };
function lessonKind(l) { return (LESSON_SLOT_LABEL[l.slot] || l.slot) + (LESSON_SPORT_LABEL[l.sport] || l.sport); }
function lessonLabel(l, withLevel) { return lessonKind(l) + (withLevel && l.level ? ' Lv' + l.level : '') + ' ' + l.people + '명'; }
// 국가대표 강습 입금 요청 문자 본문: 강습 팀 수 × 170,000원 + 예약금 50,000원과 입금 계좌
function lessonSmsText(r, lessons, s) {
  var fee = LESSON_TEAM_FEE * lessons.length;
  return [
    '[' + s.name + '스키샵] 강습료·예약금 입금 안내',
    r.name + '님, 예약 신청 감사합니다.',
    '',
    '■ 이용일: ' + dateLabel(r.visit_date),
    '■ 강습: ' + lessons.map(function (l) { return lessonLabel(l, false); }).join(', ') + ' (' + lessons.length + '팀)',
    '■ 강습료: ' + won(fee) + '원 (1팀 ' + won(LESSON_TEAM_FEE) + '원)',
    '■ 예약금: ' + won(LESSON_DEPOSIT) + '원',
    '■ 입금하실 금액: ' + won(fee + LESSON_DEPOSIT) + '원',
    '',
    '■ 입금계좌',
    String(s.sms_account || '').trim(),
    '',
    '입금이 확인되면 예약이 확정됩니다.',
    s.sms_contact ? '문의 ' + s.sms_contact : ''
  ].join('\n').trim();
}
// 강습: 팀 목록(lessons)이 있으면 그것을, 없으면 예전 사이트의 강습 글자(lesson)를 보여 준다
function lessonText(r) {
  var list = nolLessons(r);
  if (list.length) return list.map(function (l) { return lessonLabel(l, isNolleowa(r.store_id)); }).join(', ');
  return r.lesson || '';
}
// '오전스키', '오후보드:2' 같은 글자를 강습 팀으로
function lessonsFromText(text) {
  var out = [];
  String(text || '').split(',').forEach(function (part) {
    var m = part.match(/(오전|오후|야간)\s*(스키|보드)(?:\s*[:x×]\s*(\d))?/);
    if (m) out.push({ slot: { '오전': 'am', '오후': 'pm', '야간': 'night' }[m[1]], sport: m[2] === '스키' ? 'ski' : 'board', level: 1, people: Math.min(5, Number(m[3]) || 1) });
  });
  return out;
}
function rentalText(r) {
  var equip = (r.equip_normal || 0) + (r.equip_premium || 0);
  var cloth = (r.cloth_normal || 0) + (r.cloth_premium || 0);
  var opt = (r.helmet_count || 0) + (r.goggle_count || 0) + (r.visor_count || 0);
  return [equip ? '장비 ' + equip : '', cloth ? '의류 ' + cloth : '', opt ? '헬멧·고글 ' + opt : ''].filter(Boolean).join(' · ');
}

// ---------- 로그인 ----------
function loginEmail(id) {
  var v = id.trim();
  return v.indexOf('@') >= 0 ? v : v.toLowerCase() + '@' + STAFF_EMAIL_DOMAIN;
}
$('#login-form').addEventListener('submit', async function (e) {
  e.preventDefault();
  $('#login-error').textContent = '';
  var res = await db.auth.signInWithPassword({ email: loginEmail($('#login-id').value), password: $('#login-pw').value });
  if (res.error) {
    $('#login-error').textContent = '아이디 또는 비밀번호가 맞지 않습니다.';
    return;
  }
  $('#login-pw').value = '';
  localStorage.setItem('autoLogin', $('#login-keep').checked ? '1' : '0');
  await startApp().catch(fail);
});

// 로그아웃은 이 기기만 끝낸다 (scope: 'local'). 기본값(global)은 같은 계정으로 로그인한 다른 기기까지 모두 끊는다
async function logout() {
  if (state.realtime) db.removeChannel(state.realtime);
  state.realtime = null;
  await db.auth.signOut({ scope: 'local' });
  location.hash = '';
  showLogin();
}
function showLogin() {
  $('#app').hidden = true;
  $('#login-view').hidden = false;
  $('#login-keep').checked = autoLogin();
}

// 자동 로그인: 로그인할 때 체크하면 이 기기에서는 오래 쓰지 않아도 로그아웃하지 않는다 (직접 로그아웃하면 끝남)
function autoLogin() { return localStorage.getItem('autoLogin') === '1'; }
function touchActivity() { localStorage.setItem('lastActivity', String(Date.now())); }
['click', 'keydown', 'touchstart'].forEach(function (ev) { document.addEventListener(ev, touchActivity, { passive: true }); });
setInterval(function () {
  var last = Number(localStorage.getItem('lastActivity') || Date.now());
  if (state.me && !autoLogin() && Date.now() - last > IDLE_LOGOUT_MS) { logout(); toast('오래 사용하지 않아 로그아웃했습니다.'); }
}, 60000);

async function startApp() {
  touchActivity();
  var meRes = await db.from('staff').select('*').eq('user_id', (await db.auth.getUser()).data.user.id).maybeSingle();
  // 연결 오류는 로그아웃하지 않는다 (로그인은 그대로 두고 다시 열면 이어서 쓴다)
  if (meRes.error) throw meRes.error;
  if (!meRes.data || !meRes.data.active) {
    await db.auth.signOut({ scope: 'local' });
    showLogin();
    $('#login-error').textContent = '직원 계정이 아니거나 사용이 중지된 계정입니다.';
    return;
  }
  state.me = meRes.data;
  var results = await Promise.all([
    db.from('stores').select('*').order('sort_order'),
    db.from('ticket_prices').select('*'),
    db.from('site_content').select('value').eq('key', 'holidays').maybeSingle()
  ]);
  state.stores = results[0].data || [];
  state.storeById = {};
  state.stores.forEach(function (s) { state.storeById[s.id] = s; });
  state.allowedIds = state.stores.filter(function (s) {
    return state.me.all_stores || state.me.store_ids.indexOf(s.id) >= 0;
  }).map(function (s) { return s.id; });
  state.prices = {};
  (results[1].data || []).forEach(function (p) { state.prices[p.store_id + '|' + p.lift_type + '|' + p.day_type] = p; });
  var holidayList = DEFAULT_HOLIDAYS.map(function (h) { return { date: h[0], name: h[1] }; });
  try {
    var saved = results[2].data && results[2].data.value ? JSON.parse(results[2].data.value) : null;
    if (Array.isArray(saved)) holidayList = saved;
  } catch (err) { console.warn(err); }
  state.holidays = {};
  holidayList.forEach(function (h) { state.holidays[h.date] = h.name; });

  var savedFilter = localStorage.getItem('storeFilter');
  state.storeFilter = savedFilter && (savedFilter === 'all' || state.allowedIds.indexOf(Number(savedFilter)) >= 0) ? savedFilter : 'all';
  if (state.allowedIds.length === 1) state.storeFilter = String(state.allowedIds[0]);

  $('#login-view').hidden = true;
  $('#app').hidden = false;
  renderStoreTabs();
  startRealtime();
  refreshInboxCount();
  setView(location.hash.indexOf('#inbox') === 0 ? 'inbox' : 'day');
  openPrefillFromHash();
}

// 견적 사이트·접수함·카톡 알림(홈페이지 예약글) 링크(#new?...)로 들어오면 값을 채운 예약 등록 화면을 연다. 직원이 확인하고 저장한다.
// 같은 홈페이지 글로 이미 등록한 예약이 있으면 그 예약을 연다. (예전 카톡 링크에 붙은 auto=1은 쓰지 않는다)
// 카톡 접수함 알림 링크(#inbox?store=sky)는 접수함을 그 매장 탭으로 연다.
async function openPrefillFromHash() {
  var hash = location.hash;
  if (hash.indexOf('#new') !== 0 && hash.indexOf('#inbox') !== 0) return;
  var params = new URLSearchParams(hash.indexOf('?') >= 0 ? hash.slice(hash.indexOf('?') + 1) : '');
  history.replaceState(null, '', location.pathname);
  if (hash.indexOf('#inbox') === 0) {
    var s = state.stores.find(function (x) { return x.code === params.get('store'); });
    if (s && state.allowedIds.indexOf(s.id) >= 0 && state.allowedIds.length > 1) {
      state.storeFilter = String(s.id);
      localStorage.setItem('storeFilter', state.storeFilter);
    }
    return setView('inbox');
  }
  return openPrefill(params);
}
async function openPrefill(params) {
  var prefill = prefillFromParams(params);
  if (prefill.homepage_url) {
    var found = await db.from('reservations').select('*').eq('homepage_url', prefill.homepage_url).is('deleted_at', null).limit(1);
    if (found.error) return fail(found.error);
    if (found.data.length) {
      toast('이미 등록된 예약입니다.');
      return openEditor(found.data[0]);
    }
  }
  openEditor(null, prefill);
}
window.addEventListener('hashchange', function () { if (state.me) openPrefillFromHash(); });

function renderStoreTabs() {
  var box = $('#store-tabs');
  var tabs = [];
  if (state.allowedIds.length > 1) tabs.push({ id: 'all', name: '전체', color: '#ffffff' });
  state.stores.forEach(function (s) { if (state.allowedIds.indexOf(s.id) >= 0) tabs.push(s); });
  box.innerHTML = tabs.map(function (t) {
    var selected = String(state.storeFilter) === String(t.id);
    // 접수함에서는 매장마다 답변 대기 글 수를 붙인다
    var waiting = state.view === 'inbox' ? inboxCountFor(t.id) : 0;
    return '<button type="button" role="tab" aria-selected="' + selected + '" data-store="' + t.id + '">' +
      (t.id === 'all' ? '' : '<span class="dot" style="background:' + esc(t.color) + '"></span>') + esc(t.name) +
      (waiting ? '<span class="count">' + waiting + '</span>' : '') + '</button>';
  }).join('');
  // 휴대폰에서 고른 매장 탭이 화면 밖에 있으면 보이게 옮긴다 (글꼴이 늦게 적용되면 탭 폭이 바뀌어 그 뒤에도 한 번 더)
  requestAnimationFrame(showPickedStoreTab);
  if (document.fonts) document.fonts.ready.then(showPickedStoreTab);
  $all('button', box).forEach(function (b) {
    b.addEventListener('click', function () {
      state.storeFilter = b.dataset.store;
      localStorage.setItem('storeFilter', state.storeFilter);
      renderStoreTabs();
      render();
    });
  });
}

function showPickedStoreTab() {
  var box = $('#store-tabs');
  var picked = $('[aria-selected="true"]', box);
  if (!picked) return;
  var left = picked.offsetLeft - box.offsetLeft;
  if (left < box.scrollLeft || left + picked.offsetWidth > box.scrollLeft + box.clientWidth) box.scrollLeft = Math.max(0, left - 12);
}

function setView(view) {
  state.view = view;
  $all('[data-view]').forEach(function (b) { b.classList.toggle('active', b.dataset.view === view); });
  renderStoreTabs();
  render();
}
$all('[data-view]').forEach(function (b) { b.addEventListener('click', function () { setView(b.dataset.view); }); });
$('#add-btn').addEventListener('click', openNewReservation);
$('#add-btn-m').addEventListener('click', openNewReservation);

function render() {
  var views = { day: renderDay, today: renderToday, inbox: renderInbox, search: renderSearch, trash: renderTrash, settings: renderSettings };
  return (views[state.view] || renderDay)().catch(fail);
}

// ---------- 실시간 ----------
// 다른 직원이 등록하거나 고친 예약이 바로 보이게 다시 그린다
function startRealtime() {
  if (state.realtime) return;
  state.realtime = db.channel('reservations-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'reservations' }, function (payload) {
      var row = payload.new || {};
      if (payload.eventType === 'INSERT' && row.created_by !== (state.me && state.me.name)) {
        toast('새 예약: ' + store(row.store_id).name + ' ' + (row.name || '') + ' (' + (row.visit_date || '') + ')');
      }
      clearTimeout(startRealtime.timer);
      startRealtime.timer = setTimeout(function () {
        if (!$('#sheet').open && state.view !== 'settings') render();
      }, 800);
    })
    .subscribe();
  // 접수함 글이 들어오거나 빠지면 숫자와 목록을 다시 그린다
  db.channel('inbox-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'board_posts' }, function () {
      clearTimeout(startRealtime.inboxTimer);
      startRealtime.inboxTimer = setTimeout(function () {
        refreshInboxCount();
        // 접수함에서 초안을 고치는 중이면 다시 그리지 않는다 (고친 내용이 사라지지 않게)
        if (state.view === 'inbox' && !$('#sheet').open && !inboxEditing()) render();
      }, 800);
    })
    .subscribe();
}

// ---------- 예약 목록 공통 ----------
async function loadExtras(rows) {
  var legacyIds = rows.filter(function (r) { return r.source === 'legacy'; }).map(function (r) { return r.id; });
  var phones = Array.from(new Set(rows.map(function (r) { return r.phone_norm; }).filter(Boolean)));
  var items = {}, visits = {};
  var jobs = [];
  chunk(legacyIds, 150).forEach(function (ids) {
    jobs.push(db.from('reservation_items').select('*').in('reservation_id', ids).then(function (res) {
      (res.data || []).forEach(function (it) { (items[it.reservation_id] = items[it.reservation_id] || []).push(it); });
    }));
  });
  chunk(phones, 150).forEach(function (list) {
    jobs.push(db.from('customer_visits').select('store_id,phone_norm,visits').in('phone_norm', list).then(function (res) {
      (res.data || []).forEach(function (v) { visits[v.store_id + '|' + v.phone_norm] = v.visits; });
    }));
  });
  await Promise.all(jobs);
  return { items: items, visits: visits };
}

function reservationLines(r, extras) {
  var legacy = extras.items[r.id];
  if (legacy && legacy.length) {
    return legacy.map(function (it) {
      return { label: it.ticket_type || '권종 없음', adult: it.adult_count || 0, child: it.child_count || 0,
               amount: (it.adult_count || 0) * (it.adult_price || 0) + (it.child_count || 0) * (it.child_price || 0) };
    });
  }
  var unit = r.lift_prices && r.lift_prices['3h'] ? r.lift_prices : liftUnitPrices(r.store_id, r.visit_date);
  var dayLabel = (r.lift_prices && r.lift_prices.day ? r.lift_prices.day === 'weekend' : dayInfo(r.visit_date).weekend) ? '(주말)' : '(주중)';
  var lines = [];
  LIFT_TYPES.forEach(function (t) {
    var a = r['lift_' + t[0] + '_adult'] || 0, c = r['lift_' + t[0] + '_child'] || 0;
    // 통합권 인원은 따로 한 줄 ('4시간권(주말) 통합권'), 나머지는 일반 줄
    var ca = Math.min(a, r[combCol(t[0], 'adult')] || 0), cc = Math.min(c, r[combCol(t[0], 'child')] || 0);
    if (a - ca || c - cc) lines.push({ label: t[1] + dayLabel, adult: a - ca, child: c - cc, amount: (a - ca) * unit[t[0]].adult + (c - cc) * unit[t[0]].child });
    if (ca || cc) lines.push({ label: t[1] + dayLabel + ' 통합권', adult: ca, child: cc, amount: ca * unit[t[0]].adult + cc * unit[t[0]].child });
  });
  return lines;
}

function peopleText(adult, child) {
  return [adult ? '대' + adult : '', child ? '소' + child : ''].filter(Boolean).join('·');
}
function dateLabel(date) {
  var info = dayInfo(date);
  return Number(date.slice(5, 7)) + '월 ' + Number(date.slice(8, 10)) + '일 (' + info.dow + ')';
}

// 인원·강습 칩: 리프트권마다 한 칩, 리프트권 미필요, 강습
function itemChips(r, extras) {
  var chips = reservationLines(r, extras).map(function (l) {
    return '<span class="chip lift' + (/통합권$/.test(l.label) ? ' combined' : '') + '">' + esc(l.label) + ' <b>' + esc(peopleText(l.adult, l.child)) + '</b></span>';
  });
  if (r.nolift_adult || r.nolift_child) chips.push('<span class="chip">리프트권 미필요 <b>' + esc(peopleText(r.nolift_adult, r.nolift_child)) + '</b></span>');
  if (lessonText(r)) chips.push('<span class="chip lesson">강습 <b>' + esc(lessonText(r)) + '</b></span>');
  return chips;
}

// 예약 한 건: 시간 | 고객 | 인원·강습 | 예약상태 를 칸으로 나눠 보여 준다. 인원은 리프트권마다 한 줄.
// opts.selectable: 맨 앞에 선택 체크박스 (날짜별 목록)
function cardHtml(r, extras, opts) {
  opts = opts || {};
  var visits = extras.visits[r.store_id + '|' + r.phone_norm] || 0;
  var chips = itemChips(r, extras);
  // [객실 기능 보관]
  // if (roomCount(r)) chips.push('<span class="chip room">객실 <b>' + esc(roomText(r)) + '</b> <span class="nowrap">' + esc(roomStayText(r)) + '</span>' +
  //   (r.room_paid ? ' <span class="room-pay paid">객실 입금</span>' : ' <span class="room-pay unpaid">객실 미입금</span>') + '</span>');
  var statuses = statusChoices(r.store_id, r.deposit_status);
  var options = statuses.map(function (s) { return '<option' + (s === r.deposit_status ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('');
  var memo = (r.memo ? '<div><span class="memo-label">요청</span>' + esc(r.memo) + '</div>' : '') +
             (r.admin_memo ? '<div><span class="memo-label">메모</span>' + esc(r.admin_memo) + '</div>' : '');
  var tags = (state.storeFilter === 'all' || opts.showStore ? storeTag(r.store_id) : '') +
    (SOURCE_LABEL[r.source] && r.source !== 'legacy' ? '<span class="tag src">' + SOURCE_LABEL[r.source] + '</span>' : '') +
    (isNolleowa(r.store_id) && r.reservation_no ? '<span class="tag">#' + String(r.reservation_no).padStart(4, '0') + '</span>' : '');
  var actions = (r.phone ? '<a class="btn small phone-only" href="tel:' + esc(digits(r.phone)) + '">전화</a><a class="btn small phone-only" href="sms:' + esc(digits(r.phone)) + '">문자</a>' : '') +
    (opts.trash ? '<button class="btn small" data-action="restore">복원</button><button class="btn small danger" data-action="purge">완전 삭제</button>' : '') +
    (opts.showCreated ? '<span class="muted small-text">' + esc(timeKST(r.created_at) + ' 등록' + (r.created_by ? ' · ' + r.created_by : '')) + '</span>' : '');
  var check = opts.selectable ? '<label class="res-check"><input type="checkbox" data-select aria-label="' + esc(r.name) + ' 선택"' + (state.selected[r.id] ? ' checked' : '') + '></label>' : '';
  // 전일이용자는 좁은 시간 칸에 두 줄로 빨갛게 표시한다
  var timeText = r.visit_time === PREV_DAY_TIME ? '<span class="prev-day">전일<br>이용자</span>' : esc(r.visit_time || '미정');
  return '<article class="res' + (isCancelled(r) ? ' cancelled' : '') + (opts.selectable ? ' selectable' : '') + (state.selected[r.id] ? ' is-selected' : '') +
    '" style="--store:' + esc(store(r.store_id).color) + '" data-id="' + esc(r.id) + '">' +
    '<div class="res-time">' + check + '<span>' + (opts.showDate ? '<span class="res-date">' + esc(dateLabel(r.visit_date)) + '</span>' : '') + timeText + '</span></div>' +
    '<div class="res-who">' +
      '<div class="res-name-line"><span class="loyal ' + loyaltyClass(visits) + '" title="' + esc(loyaltyLabel(visits)) + '"></span>' +
        '<span class="res-name">' + esc(r.name) + '</span>' + tags + '</div>' +
      '<div class="res-phone">' + esc(formatPhone(r.phone)) + '</div>' +
    '</div>' +
    '<div class="res-items">' + (chips.length ? chips.join('') : '<span class="muted">항목 없음</span>') + '</div>' +
    '<div class="res-pay">' +
      (opts.trash ? '<span class="dep ' + depClass(r.deposit_status) + '">' + esc(r.deposit_status) + '</span>'
                  : '<select class="dep ' + depClass(r.deposit_status) + '" data-action="deposit" aria-label="예약상태">' + options + '</select>') +
    '</div>' +
    (memo ? '<div class="res-memo">' + memo + '</div>' : '') +
    (actions ? '<div class="res-actions">' + actions + '</div>' : '') +
  '</article>';
}


function bindCards(container, rows) {
  var byId = {};
  rows.forEach(function (r) { byId[r.id] = r; });
  $all('.res', container).forEach(function (card) {
    var r = byId[card.dataset.id];
    card.addEventListener('click', function (e) {
      if (e.target.closest('select, a, button, label, input')) return;
      openEditor(r, null);
    });
    var box = $('input[data-select]', card);
    if (box) box.addEventListener('change', function () {
      if (box.checked) state.selected[r.id] = true;
      else delete state.selected[r.id];
      card.classList.toggle('is-selected', box.checked);
      container.dispatchEvent(new Event('res-select'));
    });
    var sel = $('select[data-action=deposit]', card);
    if (sel) sel.addEventListener('change', async function () {
      var next = sel.value;
      var choice = await confirmStatusChange(r, next);
      if (!choice) { sel.value = r.deposit_status; return; }
      var res = await saveReservation(r.id, { deposit_status: next }, choice.silent, next === '취소');
      if (res.error) { sel.value = r.deposit_status; return fail(res.error); }
      if (next === '취소') {
        toast(r.name + ' 예약을 취소해서 휴지통으로 옮겼습니다.');
        return render();
      }
      r.deposit_status = next;
      sel.className = 'dep ' + depClass(next);
      toast(r.name + ' · ' + next + (choice.silent ? ' (안내 보내지 않음)' : ''));
    });
    $all('button[data-action]', card).forEach(function (b) {
      b.addEventListener('click', async function () {
        var action = b.dataset.action, res;
        if (action === 'restore') res = await db.from('reservations').update({ deleted_at: null }).eq('id', r.id);
        if (action === 'purge') {
          if (!confirm(r.name + ' 예약을 완전히 삭제할까요? 되돌릴 수 없습니다.')) return;
          res = await db.from('reservations').delete().eq('id', r.id);
        }
        if (res && res.error) return fail(res.error);
        render();
      });
    });
  });
}

// 목록에서 예약상태를 바꿀 때: 고객 안내가 나가거나(놀러와 예약 확정·취소 알림톡, 다른 매장 예약 완료 안내 문자) 휴지통으로 옮겨지는 변경이면
// 작은 창으로 묻고, '안내 보내기' 체크로 보낼지 고르게 한다. 돌려주는 값: null(바꾸지 않음) 또는 { silent: 안내를 보내지 않음 }
// 취소는 모든 매장에서 휴지통으로 옮겨진다 (휴지통에서 복원 가능, 취소 기록은 자동 삭제되지 않음)
function confirmStatusChange(r, after) {
  var notice = statusNotice(r.store_id, r.deposit_status, after);
  if (!notice && after !== '취소') return Promise.resolve({ silent: false });
  var dlg = $('#ask-dialog');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'ask-dialog';
    dlg.className = 'ask';
    document.body.appendChild(dlg);
  }
  dlg.innerHTML = '<form method="dialog">' +
    '<p class="ask-msg"><b>' + esc(r.name) + '</b> 예약상태<br>' + esc(r.deposit_status) + ' → <b>' + esc(after) + '</b></p>' +
    (after === '취소' ? '<p class="muted">예약은 휴지통으로 옮겨집니다.</p>' : '') +
    (notice ? '<div class="checks"><label><input type="checkbox" name="send" checked> 고객에게 ' + esc(notice) + ' 보내기</label></div>' : '') +
    '<div class="ask-foot"><button class="btn" value="cancel">바꾸지 않기</button><button class="btn primary" value="ok">바꾸기</button></div></form>';
  dlg.returnValue = '';
  dlg.showModal();
  return new Promise(function (resolve) {
    dlg.addEventListener('close', function () {
      resolve(dlg.returnValue === 'ok' ? { silent: !!notice && !$('[name=send]', dlg).checked } : null);
    }, { once: true });
  });
}
// 예약을 고쳐 저장한다. silent면 잠깐 휴지통 상태로 저장했다가 바로 꺼낸다
// (휴지통 예약에는 DB가 고객 안내를 보내지 않는다. 새 예약을 안내 없이 등록할 때와 같은 방식)
// toTrash: 취소처럼 휴지통으로 옮길 예약. 안내를 보낼 때는 상태를 먼저 저장하고 옮긴다 (놀러와 취소 알림톡은 휴지통에 들어가기 전에 나간다)
async function saveReservation(id, fields, silent, toTrash) {
  if (!silent) {
    var res = await db.from('reservations').update(fields).eq('id', id);
    return res.error || !toTrash ? res : moveToTrash(id);
  }
  var hidden = await db.from('reservations').update(Object.assign({}, fields, { deleted_at: new Date().toISOString() })).eq('id', id);
  return hidden.error || toTrash ? hidden : db.from('reservations').update({ deleted_at: null }).eq('id', id);
}
// 상태를 먼저 '취소'로 저장한 뒤 따로 휴지통으로 옮긴다 (놀러와 취소 알림톡은 휴지통에 들어가기 전에 나간다)
function moveToTrash(id) {
  return db.from('reservations').update({ deleted_at: new Date().toISOString() }).eq('id', id);
}

// ---------- 날짜별 (기간) ----------
function setRange(from, to) {
  state.from = from;
  state.to = to < from ? from : to;
  render();
}
function daysBetween(a, b) { return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000); }

async function renderDay() {
  var main = $('#main');
  var from = state.from, to = state.to;
  var single = from === to;
  var info = dayInfo(from);
  var rangeText = single ? info.dow + '요일 · ' + info.label : (daysBetween(from, to) + 1) + '일간';
  main.innerHTML =
    '<div class="toolbar">' +
      '<div class="range">' +
        '<button class="btn" data-shift="-1" aria-label="이전 기간">◀</button>' +
        '<label class="date-field">시작<input type="date" id="from-input" value="' + from + '"></label>' +
        '<span class="range-sep">~</span>' +
        '<label class="date-field">끝<input type="date" id="to-input" value="' + to + '"></label>' +
        '<button class="btn" data-shift="1" aria-label="다음 기간">▶</button>' +
      '</div>' +
      '<div class="quick">' +
        '<button class="btn" data-quick="today">오늘</button>' +
        '<button class="btn" data-quick="tomorrow">내일</button>' +
        '<button class="btn" data-quick="weekend">이번 주말</button>' +
        '<button class="btn" data-quick="week">7일</button>' +
      '</div>' +
      '<span class="day-label' + (single && info.weekend ? ' weekend' : '') + '">' + esc(rangeText) + '</span>' +
      '<label class="status-filter">예약상태<select id="status-filter"><option value="all">전체</option>' + statusOptions() + '</select></label>' +
      '<span class="spacer"></span>' +
      '<div class="legend"><span><i class="loyal high"></i>상 3회+</span><span><i class="loyal mid"></i>중 2회</span><span><i class="loyal low"></i>하 1회</span></div>' +
      '<button class="btn" id="print-btn">인쇄</button>' +
    '</div>' +
    '<div id="day-summary"></div>' +
    '<div class="list-tools" id="list-tools">' +
      '<label class="check-all"><input type="checkbox" id="select-all"> 전체 선택</label>' +
      '<input type="search" id="list-search" placeholder="이름·전화번호·메모 검색" value="' + esc(state.listQuery) + '" autocomplete="off">' +
      '<span class="spacer"></span>' +
      '<span class="muted" id="select-count"></span>' +
      '<button class="btn primary" id="sms-selected" disabled>선택 문자 보내기</button>' +
    '</div>' +
    '<div id="day-list"><p class="empty">불러오는 중...</p></div><div id="print-box"></div>';
  $all('[data-shift]', main).forEach(function (b) {
    b.addEventListener('click', function () {
      var span = (daysBetween(from, to) + 1) * Number(b.dataset.shift);
      setRange(addDays(from, span), addDays(to, span));
    });
  });
  $all('[data-quick]', main).forEach(function (b) {
    b.addEventListener('click', function () {
      var today = todayKST();
      var dow = new Date(today + 'T00:00:00Z').getUTCDay();
      if (b.dataset.quick === 'today') setRange(today, today);
      if (b.dataset.quick === 'tomorrow') setRange(addDays(today, 1), addDays(today, 1));
      if (b.dataset.quick === 'week') setRange(today, addDays(today, 6));
      if (b.dataset.quick === 'weekend') {
        if (dow === 0) setRange(today, today);
        else setRange(addDays(today, 6 - dow), addDays(today, 7 - dow));
      }
    });
  });
  $('#from-input').addEventListener('change', function (e) {
    if (!e.target.value) return;
    // 하루만 보고 있었으면 끝일도 같이 옮기고, 기간을 보고 있었으면 끝일을 유지한다
    var keepSingle = state.from === state.to || e.target.value > state.to;
    setRange(e.target.value, keepSingle ? e.target.value : state.to);
  });
  $('#to-input').addEventListener('change', function (e) { if (e.target.value) setRange(state.from > e.target.value ? e.target.value : state.from, e.target.value); });
  $('#print-btn').addEventListener('click', function () { window.print(); });
  $('#status-filter').addEventListener('change', function (e) { state.statusFilter = e.target.value; render(); });

  var list = $('#day-list');
  var LIMIT = 1000;   // Supabase가 한 번에 돌려주는 최대 건수
  var res = await db.from('reservations').select('*').gte('visit_date', from).lte('visit_date', to).is('deleted_at', null)
    .in('store_id', storeIdsForQuery()).order('visit_date').order('visit_time').order('created_at').limit(LIMIT);
  if (res.error) throw res.error;
  var rows = res.data;
  // 같은 날에는 전일이용자를 맨 위로 (나머지는 도착시간·등록 순서 그대로). 목록과 인쇄가 이 순서를 쓴다
  rows.sort(function (a, b) {
    if (a.visit_date !== b.visit_date) return a.visit_date < b.visit_date ? -1 : 1;
    return (b.visit_time === PREV_DAY_TIME) - (a.visit_time === PREV_DAY_TIME);
  });
  var extras = await loadExtras(rows);
  // 불러오는 동안 다른 화면이나 기간으로 바뀌었으면 그리지 않는다
  if (!list.isConnected) return;
  $('#day-summary').innerHTML = summaryHtml(rows, extras);
  var shown = [];

  // 예약상태를 고르면 목록과 인쇄에는 그 상태인 예약만 (요약은 기간 전체). 검색어가 있으면 이름·전화번호·메모로 한 번 더 거른다.
  function drawList() {
    var filtered = state.statusFilter !== 'all';
    var q = state.listQuery.trim().toLowerCase();
    var qDigits = digits(q);
    shown = rows.filter(function (r) {
      if (filtered && r.deposit_status !== state.statusFilter) return false;
      if (!q) return true;
      var text = [r.name, r.memo, r.admin_memo].filter(Boolean).join(' ').toLowerCase();
      return text.indexOf(q) >= 0 || (qDigits.length >= 3 && (r.phone_norm || '').indexOf(qDigits) >= 0);
    });
    // 목록에서 사라진 예약은 선택도 푼다
    var visible = {};
    shown.forEach(function (r) { visible[r.id] = true; });
    Object.keys(state.selected).forEach(function (id) { if (!visible[id]) delete state.selected[id]; });
    renderPrint(rows, shown.filter(function (r) { return !isCancelled(r); }), extras);
    updateSelection();
    if (!shown.length) {
      list.innerHTML = '<p class="empty">' + (q ? '\'' + esc(state.listQuery.trim()) + '\' 검색 결과가 없습니다.' :
        '이 기간에 ' + (filtered ? '\'' + esc(state.statusFilter) + '\' ' : '') + '예약이 없습니다.') + '</p>';
      return;
    }
    var byDate = {};
    shown.forEach(function (r) { (byDate[r.visit_date] = byDate[r.visit_date] || []).push(r); });
    list.innerHTML = (rows.length >= LIMIT ? '<p class="notice">예약이 많아 앞의 ' + LIMIT + '건만 보여 줍니다. 기간을 줄여 주세요.</p>' : '') +
      (filtered ? '<p class="notice info">예약상태 \'' + esc(state.statusFilter) + '\'인 예약 ' + shown.length + '건만 보는 중입니다.</p>' : '') +
      Object.keys(byDate).sort().map(function (date) {
        var g = byDate[date];
        var d = dayInfo(date);
        var active = g.filter(function (r) { return !isCancelled(r); });
        var people = active.reduce(function (s, r) { return s + LIFT_TYPES.reduce(function (n, t) { return n + (r['lift_' + t[0] + '_adult'] || 0) + (r['lift_' + t[0] + '_child'] || 0); }, 0); }, 0);
        return '<section class="date-group"><h3' + (d.weekend ? ' class="weekend"' : '') + '>' + esc(dateLabel(date)) + ' <span>' + esc(d.label) + ' · ' + active.length + '건' +
          (people ? ' · 리프트 ' + people + '명' : '') + (g.length > active.length ? ' · 취소 ' + (g.length - active.length) + '건' : '') + '</span></h3>' +
          '<div class="res-list">' + g.map(function (r) { return cardHtml(r, extras, { selectable: true }); }).join('') + '</div></section>';
      }).join('');
    bindCards(list, shown);
  }
  function updateSelection() {
    var n = shown.filter(function (r) { return state.selected[r.id]; }).length;
    $('#select-count').textContent = n ? n + '건 선택' : '';
    $('#sms-selected').disabled = !n;
    $('#sms-selected').textContent = n ? '선택 ' + n + '건 문자 보내기' : '선택 문자 보내기';
    $('#select-all').checked = n > 0 && n === shown.length;
    $('#select-all').indeterminate = n > 0 && n < shown.length;
  }

  list.addEventListener('res-select', updateSelection);
  $('#list-search').addEventListener('input', function (e) { state.listQuery = e.target.value; drawList(); });
  $('#select-all').addEventListener('change', function (e) {
    shown.forEach(function (r) {
      if (e.target.checked) state.selected[r.id] = true;
      else delete state.selected[r.id];
    });
    $all('input[data-select]', list).forEach(function (box) {
      box.checked = e.target.checked;
      box.closest('.res').classList.toggle('is-selected', e.target.checked);
    });
    updateSelection();
  });
  $('#sms-selected').addEventListener('click', function () {
    openSmsSheet(shown.filter(function (r) { return state.selected[r.id]; }));
  });
  drawList();
}

// 예약상태 선택 상자: 지금 보는 매장들의 상태를 겹치지 않게
function statusOptions() {
  var list = [];
  storeIdsForQuery().forEach(function (id) {
    store(id).deposit_statuses.forEach(function (s) { if (list.indexOf(s) < 0) list.push(s); });
  });
  // 매장 탭을 바꿔서 고른 상태가 없어졌으면 전체로 돌린다
  if (list.indexOf(state.statusFilter) < 0) state.statusFilter = 'all';
  return list.map(function (s) { return '<option' + (s === state.statusFilter ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('');
}

// 인쇄: 전체 매장이면 첫 장에 전체 요약만, 다음 장부터 매장마다 새 장에 [매장 요약 + 명단(예약상태·메모 칸 없음)].
// 한 매장이면 [요약 + 명단(예약상태·메모 칸 있음)] 한 묶음. 명단은 목록에 보이는 예약(상태·검색 반영)에서 취소 건을 뺀 것.
function renderPrint(rows, printRows, extras) {
  var period = state.from === state.to ? dateLabel(state.from) : dateLabel(state.from) + ' ~ ' + dateLabel(state.to);
  var legendMarks = '<span class="p-loyal high">●</span>3회 이상 <span class="p-loyal mid">◑</span>2회 <span class="p-loyal low">○</span>1회 · <span class="p-unpaid">빨간 글씨</span> 미입금';
  var legend = '<span class="p-legend">' + legendMarks + '</span>';
  // 매장 탭 인쇄는 Npay도 녹색으로 구분한다
  var storeLegend = '<span class="p-legend">' + legendMarks + ' · <span class="p-npay">녹색 글씨</span> Npay</span>';
  // allStores: 전체 매장 인쇄의 매장별 장. 매장마다 새 장에서 시작하고, 크기는 매장 탭 인쇄와 같다 (예약상태·메모 칸과 Npay 녹색만 없음)
  function page(title, sumRows, listRows, allStores) {
    return '<section class="print-page"><h1 class="print-title">' + esc(period + ' · ' + title) + '</h1>' + summaryHtml(sumRows, extras) +
      (listRows ? (listRows.length ? (allStores ? legend : storeLegend) + printTableHtml(listRows, extras, !allStores) : '<p class="muted">인쇄할 예약이 없습니다.</p>') : '') + '</section>';
  }
  var html;
  if (state.storeFilter === 'all') {
    var ids = storeIdsForQuery().filter(function (id) { return rows.some(function (r) { return r.store_id === id; }); });
    html = page('전체 매장 요약', rows, null) + ids.map(function (id) {
      function mine(r) { return r.store_id === id; }
      return page(store(id).name + ' 예약', rows.filter(mine), printRows.filter(mine), true);
    }).join('');
  } else {
    html = page(store(state.storeFilter).name + ' 예약', rows, printRows);
  }
  $('#print-box').innerHTML = rows.length ? html : '';
}

// 인쇄 명단: A4 세로에 한 줄 한 건. 번호는 장마다 1부터. 인원은 리프트권마다 한 줄. 이름 앞 기호는 그 매장 방문 횟수.
// 미입금 예약은 이름과 인원을 빨간 글씨로, 전일이용자는 시간을 빨간 글씨로 표시한다.
// 매장 탭 인쇄(withStatusMemo)에만 예약상태·메모 칸을 넣고, Npay 예약은 이름·인원·예약상태를 녹색 글씨로 표시한다.
function printTableHtml(rows, extras, withStatusMemo) {
  var showDate = state.from !== state.to;
  var LOYAL_MARK = { high: '●', mid: '◑', low: '○', none: '' };
  return '<table class="print-table' + (withStatusMemo ? ' with-status' : '') + '"><colgroup><col class="c-no"><col class="c-time">' +
    '<col class="c-name"><col class="c-phone"><col class="c-lift"><col class="c-lesson">' +
    (withStatusMemo ? '<col class="c-dep"><col class="c-memo">' : '') + '</colgroup>' +
    '<thead><tr><th>번호</th><th>' + (showDate ? '날짜·시간' : '시간') + '</th>' +
    '<th>이름</th><th>전화</th><th>인원</th><th>강습</th>' + (withStatusMemo ? '<th>예약상태</th><th>메모</th>' : '') + '</tr></thead><tbody>' +
    rows.map(function (r, i) {
      var lift = reservationLines(r, extras).map(function (l) { return esc(l.label.replace('시간권', 'h') + ' ' + peopleText(l.adult, l.child)); })
        .concat(r.nolift_adult || r.nolift_child ? [esc('리프트권 미필요 ' + peopleText(r.nolift_adult, r.nolift_child))] : []).join('<br>');
      var when = (showDate ? Number(r.visit_date.slice(5, 7)) + '/' + Number(r.visit_date.slice(8, 10)) + ' ' : '') + (r.visit_time || '');
      var loyal = loyaltyClass(extras.visits[r.store_id + '|' + r.phone_norm] || 0);
      var tone = '';
      if (UNPAID_STATUSES.indexOf(r.deposit_status) >= 0) tone = ' p-unpaid';
      else if (withStatusMemo && r.deposit_status === 'Npay') tone = ' p-npay';
      var prevDay = r.visit_time === PREV_DAY_TIME ? ' p-prev-day' : '';
      var statusMemo = '';
      if (withStatusMemo) {
        var memo = [r.memo, r.admin_memo].filter(Boolean).join(' / ');
        statusMemo = '<td class="wrap' + tone + '">' + esc(r.deposit_status) + '</td><td class="wrap">' + esc(memo) + '</td>';
      }
      return '<tr><td class="num">' + (i + 1) + '</td><td class="wrap when' + prevDay + '">' + esc(when) + '</td>' +
        '<td class="wrap' + tone + '">' + (LOYAL_MARK[loyal] ? '<span class="p-loyal ' + loyal + '">' + LOYAL_MARK[loyal] + '</span> ' : '') + esc(r.name) + '</td>' +
        '<td>' + esc(formatPhone(r.phone)) + '</td><td class="wrap' + tone + '">' + lift + '</td>' +
        '<td class="wrap">' + esc(lessonText(r)) + '</td>' + statusMemo + '</tr>';
    }).join('') + '</tbody></table>';
}

// 요약 표에서 괄호로 따로 세는 미입금 상태 (놀러와는 '예약 신청(미입금)')
var UNPAID_STATUSES = ['미입금', '예약 신청(미입금)'];
// 인원 칸: 전체 인원, 그중 미입금 인원이 있으면 빨간 괄호로 (예: 10 (2))
function countCell(total, unpaid) {
  return '<td class="num">' + total + (unpaid ? ' <span class="unpaid-n">(' + unpaid + ')</span>' : '') + '</td>';
}

// 요약: 권종별 대인·소인 합계(괄호는 그중 미입금), 강습 팀, 예약상태별 건수 (취소 건은 인원에서 뺀다). 화면과 인쇄에서 같이 쓴다.
// 리프트권 미필요 인원은 요약에서 세지 않는다 (예약 카드와 인쇄 명단에는 그대로 나온다).
function summaryHtml(rows, extras) {
  var byLabel = {}, lessonKinds = {}, deposit = {};
  rows.forEach(function (r) {
    deposit[r.deposit_status] = (deposit[r.deposit_status] || 0) + 1;
    if (isCancelled(r)) return;   // 취소 건은 인원 합계에서 뺀다
    var unpaid = UNPAID_STATUSES.indexOf(r.deposit_status) >= 0;
    reservationLines(r, extras).forEach(function (l) {
      var s = byLabel[l.label] = byLabel[l.label] || { adult: 0, child: 0, unpaidAdult: 0, unpaidChild: 0 };
      s.adult += l.adult; s.child += l.child;
      if (unpaid) { s.unpaidAdult += l.adult; s.unpaidChild += l.child; }
    });
    // [객실 기능 보관] 객실 수·금액·객실 미입금 합계
    // if (roomCount(r)) { rooms += roomCount(r); roomTotal += r.room_price || 0; if (!r.room_paid) roomUnpaid += 1; }
    var teams = nolLessons(r);
    if (!teams.length && r.lesson) teams = lessonsFromText(r.lesson).map(function (l) { l.people = 0; return l; });
    if (!teams.length && r.lesson) teams = [{ kind: r.lesson, people: 0 }];
    teams.forEach(function (l) {
      var k = l.kind || lessonKind(l);
      var s = lessonKinds[k] = lessonKinds[k] || { teams: 0, people: 0 };
      s.teams += 1; s.people += Number(l.people) || 0;
    });
  });
  var labels = Object.keys(byLabel).sort();
  var sumAdult = 0, sumChild = 0, sumUnpaidAdult = 0, sumUnpaidChild = 0;
  var body = labels.map(function (k) {
    var s = byLabel[k];
    sumAdult += s.adult; sumChild += s.child;
    sumUnpaidAdult += s.unpaidAdult; sumUnpaidChild += s.unpaidChild;
    return '<tr><td>' + esc(k) + '</td>' + countCell(s.adult, s.unpaidAdult) + countCell(s.child, s.unpaidChild) + '</tr>';
  }).join('');
  // 미입금 인원이 있으면 머리글에 괄호의 뜻을 적는다
  var unpaidNote = sumUnpaidAdult + sumUnpaidChild ? ' <span class="unpaid-n">(미입금)</span>' : '';
  return rows.length ? '<section class="summary"><h2>요약 · 예약 ' + rows.filter(function (r) { return !isCancelled(r); }).length + '건' + (deposit['취소'] ? ' (취소 ' + deposit['취소'] + '건 제외)' : '') + '</h2>' +
    (labels.length ? '<table><thead><tr><th>권종</th><th>대인' + unpaidNote + '</th><th>소인' + unpaidNote + '</th></tr></thead><tbody>' + body +
      '</tbody><tfoot><tr><td>합계</td>' + countCell(sumAdult, sumUnpaidAdult) + countCell(sumChild, sumUnpaidChild) + '</tr></tfoot></table>' : '') +
    '<div class="summary-extra"><span>강습 ' + (Object.keys(lessonKinds).length ? Object.keys(lessonKinds).sort().map(function (k) {
      return '<b>' + esc(k) + '</b> ' + lessonKinds[k].teams + '팀' + (lessonKinds[k].people ? '·' + lessonKinds[k].people + '명' : ''); }).join(' / ') : '없음') + '</span>' +
      // [객실 기능 보관]
      // (rooms ? '<span>객실 ' + rooms + '실' + (roomTotal ? ' ' + won(roomTotal) + '원' : '') + (roomUnpaid ? ' · <b class="room-pay unpaid">객실 미입금 ' + roomUnpaid + '건</b>' : '') + '</span>' : '') +
      Object.keys(deposit).map(function (k) { return '<span class="dep ' + depClass(k) + '">' + esc(k) + ' ' + deposit[k] + '</span>'; }).join('') +
    '</div></section>' : '';
}

// ---------- 휴지통 ----------
async function renderTrash() {
  var main = $('#main');
  main.innerHTML = '<div class="toolbar"><strong>휴지통</strong><span class="muted">30일이 지난 예약은 자동으로 완전 삭제됩니다. 취소된 예약은 기록으로 남겨 둡니다.</span></div><div id="trash-list"><p class="empty">불러오는 중...</p></div>';
  var list = $('#trash-list');
  var res = await db.from('reservations').select('*').not('deleted_at', 'is', null)
    .in('store_id', storeIdsForQuery()).order('deleted_at', { ascending: false }).limit(200);
  if (res.error) throw res.error;
  var extras = await loadExtras(res.data);
  if (!list.isConnected) return;
  list.innerHTML = res.data.length ? '<div class="res-list">' + res.data.map(function (r) { return cardHtml(r, extras, { showDate: true, trash: true }); }).join('') + '</div>'
    : '<p class="empty">휴지통이 비어 있습니다.</p>';
  bindCards(list, res.data);
}

// ---------- 오늘 등록 ----------
// 오늘(한국 시간 0시부터) 등록한 예약을 이용일과 상관없이 최근 등록 순으로 보여 준다. 매장별로 묶는다.
// 이관 기록은 옮겨 온 날이 등록일로 찍혀 있어 빼고, 취소해서 휴지통으로 옮긴 예약도 빠진다.
async function renderToday() {
  var main = $('#main');
  var today = todayKST();
  main.innerHTML = '<div class="toolbar"><strong>오늘 등록</strong><span class="muted">' + esc(dateLabel(today)) + ' 0시부터 · 최근 등록 순</span></div>' +
    '<div id="today-list"><p class="empty">불러오는 중...</p></div>';
  var list = $('#today-list');
  var since = new Date(today + 'T00:00:00+09:00').toISOString();
  var res = await db.from('reservations').select('*').gte('created_at', since).is('deleted_at', null)
    .in('store_id', storeIdsForQuery()).order('created_at', { ascending: false }).limit(500);
  if (res.error) throw res.error;
  var rows = res.data.filter(function (r) { return r.source !== 'legacy'; });
  var extras = await loadExtras(rows);
  if (!list.isConnected) return;
  if (!rows.length) {
    list.innerHTML = '<p class="empty">오늘 등록한 예약이 없습니다.</p>';
    return;
  }
  list.innerHTML = state.stores.map(function (s) {
    var mine = rows.filter(function (r) { return r.store_id === s.id; });
    if (!mine.length) return '';
    return '<section class="date-group"><h3>' + storeTag(s.id) + ' <span>오늘 ' + mine.length + '건 등록</span></h3>' +
      '<div class="res-list">' + mine.map(function (r) { return cardHtml(r, extras, { showDate: true, showCreated: true }); }).join('') + '</div></section>';
  }).join('');
  bindCards(list, rows);
}

// ---------- 접수함 ----------
// 세 매장 홈페이지에서 관리자 댓글이 아직 없는 글(견적신청·예약확인)과 답변 초안. 원래 PC 자동화가 넣고 뺀다 (inbox_sync).
// 홈페이지에 댓글을 달거나 글을 지우면 다음 확인 때 저절로 빠지고, 전화·카톡으로 처리한 글은 '숨기기'로 뺀다.
// 보관함: 댓글을 등록했거나 숨긴 글, 홈페이지에서 직접 답변해서 빠진 글. 나중에 예약을 등록하거나 숨긴 글을 되돌릴 때 쓴다.
var INBOX_KINDS = [['all', '전체'], ['reserve', '예약확인'], ['quote', '견적신청'], ['archive', '보관함']];
var NOTICE_LABEL = { received: '입금 안내 문자', confirmed: '예약 완료 문자', cancelled: '취소 안내', deposit_request: '입금 요청' };
var NOTICE_STATUS = { pending: '발송 대기', sending: '발송 중', sent: '발송됨', failed: '발송 실패', skipped: '보내지 않음' };

function inboxCountFor(tabId) {
  if (tabId === 'all') return state.allowedIds.reduce(function (s, id) { return s + (state.inboxCounts[id] || 0); }, 0);
  return state.inboxCounts[tabId] || 0;
}
// 접수함에서 초안을 고치는 중인지 (저장하지 않은 수정이 있거나 입력칸에 커서가 있음)
function inboxEditing() {
  if (state.view !== 'inbox') return false;
  var el = document.activeElement;
  return !!state.inboxDirty || !!(el && el.classList && el.classList.contains('draft-text'));
}
// 메뉴와 매장 탭의 답변 대기 숫자
async function refreshInboxCount() {
  var res = await db.from('board_posts').select('store_id').eq('status', 'open');
  if (res.error) return console.warn(res.error);
  state.inboxCounts = {};
  res.data.forEach(function (r) { state.inboxCounts[r.store_id] = (state.inboxCounts[r.store_id] || 0) + 1; });
  var total = inboxCountFor('all');
  $all('.inbox-count').forEach(function (el) { el.textContent = total; el.hidden = !total; });
  if (state.view === 'inbox') renderStoreTabs();
}
// '오늘 14:05', '어제 21:33', '12월 18일 10:02'
function shortDateTime(iso) {
  if (!iso) return '';
  var kst = new Date(new Date(iso).getTime() + 9 * 3600000).toISOString();
  var day = kst.slice(0, 10);
  var hm = kst.slice(11, 16);
  if (day === todayKST()) return '오늘 ' + hm;
  if (day === addDays(todayKST(), -1)) return '어제 ' + hm;
  return Number(day.slice(5, 7)) + '월 ' + Number(day.slice(8, 10)) + '일 ' + hm;
}
function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
  var area = document.createElement('textarea');
  area.value = text;
  document.body.appendChild(area);
  area.select();
  document.execCommand('copy');
  area.remove();
  return Promise.resolve();
}

// 글 카드 윗부분: 매장 · 종류 · 이름 · 이용일 · 작성 시각, 신청 내용, 기타사항 (접수함과 보관함 공통)
function postTopHtml(p) {
  var s = store(p.store_id);
  var weekend = p.visit_date && dayInfo(p.visit_date).weekend;
  return '<div class="post-head">' +
      '<span class="tag store">' + esc(s.name) + '</span>' +
      '<span class="kind ' + p.kind + '">' + (p.kind === 'quote' ? '견적신청' : '예약확인') + '</span>' +
      '<span class="break"></span>' +
      '<span class="post-name">' + esc(p.name || '이름 없음') + '</span>' +
      (p.visit_date ? '<span class="post-date' + (weekend ? ' weekend' : '') + '">' + esc(dateLabel(p.visit_date)) + '</span>' : '') +
      '<span class="spacer"></span>' +
      (p.written_at ? '<span class="post-time">' + esc(shortDateTime(p.written_at)) + ' 작성</span>' : '') +
    '</div>' +
    '<div class="post-facts">' + (p.facts || []).map(function (f) { return '<span class="chip">' + esc(f) + '</span>'; }).join('') +
      (p.phone ? '<span class="chip">' + esc(formatPhone(p.phone)) + '</span>' : '') + '</div>' +
    (p.memo ? '<div class="post-memo"><span class="memo-label">기타사항</span>' + esc(p.memo) + '</div>' : '');
}

function postHtml(p) {
  var s = store(p.store_id);
  var drafts = p.drafts || [];
  var edit = p._edit || drafts.map(function (d) { return d.text; });
  var changed = edit.some(function (t, i) { return t !== drafts[i].text; });
  var notice = p.last_notice ? (NOTICE_LABEL[p.last_notice.kind] || p.last_notice.kind) + ' ' + (NOTICE_STATUS[p.last_notice.status] || p.last_notice.status) + ' · ' + shortDateTime(p.last_notice.at) : '';
  return '<article class="post" style="--store:' + esc(s.color) + '" data-id="' + esc(p.id) + '">' +
    postTopHtml(p) +
    ((p.checks || []).length ? '<div class="checks-box"><b>확인할 점 (답변에는 넣지 않음)</b><ul>' + p.checks.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul></div>' : '') +
    (p.reservation_id ? '<div class="linked"><b>예약 등록됨</b><span class="dep ' + depClass(p.reservation_status) + '">' + esc(p.reservation_status) + '</span>' +
      (notice ? '<span class="muted">' + esc(notice) + '</span>' : '') + '</div>' : '') +
    (drafts.length ? '<div class="draft">' +
      '<div class="draft-tabs">' + drafts.map(function (d, i) { return '<button type="button" data-tab="' + i + '" class="' + (i === 0 ? 'on' : '') + '">' + esc(d.label || '답변') + '</button>'; }).join('') + '</div>' +
      '<div class="draft-body"><textarea class="draft-text" spellcheck="false" aria-label="답변 초안">' + esc(edit[0]) + '</textarea></div>' +
      '<p class="draft-edited"' + (p.drafts_edited_at ? '' : ' hidden') + '>' + (p.drafts_edited_at ? esc((p.drafts_edited_by || '직원') + ' 수정 · ' + shortDateTime(p.drafts_edited_at)) : '') + '</p>' +
      (p.reply_error ? '<p class="draft-error">댓글 등록 실패: ' + esc(p.reply_error) + '</p>' : '') +
      '<div class="draft-foot"><button type="button" class="btn small" data-act="expand">전체 보기</button>' +
      '<button type="button" class="btn small" data-act="save"' + (changed ? '' : ' disabled') + '>수정 저장</button><span class="spacer"></span>' +
      '<button type="button" class="btn small" data-act="copy">복사</button>' +
      '<button type="button" class="btn small primary" data-act="reply">홈페이지에 댓글 등록</button></div></div>'
      : '<p class="draft-wait">답변 초안을 만드는 중입니다.</p>') +
    '<div class="post-actions">' +
      '<a class="btn small" href="' + esc(p.post_url) + '" target="_blank" rel="noopener">게시글 열기</a>' +
      (p.kind === 'reserve' ? '<button type="button" class="btn small" data-act="book">' + (p.reservation_id ? '등록된 예약 보기' : '예약 등록') + '</button>' : '') +
      '<button type="button" class="btn small hide-btn" data-act="hide" title="전화·카톡으로 처리해서 댓글을 달지 않는 글">숨기기</button>' +
    '</div>' +
  '</article>';
}

// 보관함 글이 어떻게 처리됐는지: 접수함에서 댓글 등록 / 숨김 / 홈페이지에서 직접 답변했거나 글이 빠짐
function archiveStateText(p) {
  if (p.replied_at) return '댓글 등록 · ' + (p.replied_by || '직원') + ' · ' + shortDateTime(p.replied_at);
  if (p.hidden_at) return '숨김 · ' + (p.hidden_by || '직원') + ' · ' + shortDateTime(p.hidden_at);
  return '홈페이지에서 처리 · ' + shortDateTime(p.closed_at);
}
function archiveHtml(p) {
  var needsBooking = p.kind === 'reserve' && !p.reservation_id;
  return '<article class="post archived" style="--store:' + esc(store(p.store_id).color) + '" data-id="' + esc(p.id) + '">' +
    postTopHtml(p) +
    '<div class="archive-state">' + esc(archiveStateText(p)) +
      (p.reply_url ? ' <a href="' + esc(p.reply_url) + '" target="_blank" rel="noopener">댓글 보기</a>' : '') + '</div>' +
    (p.reservation_id ? '<div class="linked"><b>예약 등록됨</b><span class="dep ' + depClass(p.reservation_status) + '">' + esc(p.reservation_status) + '</span></div>' : '') +
    (needsBooking ? '<div class="linked missing"><b>예약 미등록</b></div>' : '') +
    '<div class="post-actions">' +
      '<a class="btn small" href="' + esc(p.post_url) + '" target="_blank" rel="noopener">게시글 열기</a>' +
      '<button type="button" class="btn small' + (needsBooking ? ' primary' : '') + '" data-act="book">' + (p.reservation_id ? '등록된 예약 보기' : '예약 등록') + '</button>' +
      (p.status === 'hidden' ? '<button type="button" class="btn small" data-act="unhide">답변 대기로 되돌리기</button>' : '') +
    '</div>' +
  '</article>';
}

// 보관함 글 (최근 처리한 150건) + 같은 홈페이지 글로 등록한 예약
async function loadArchive() {
  var res = await db.from('board_posts')
    .select('id,store_id,kind,post_url,name,phone,visit_date,visit_time,facts,memo,register_link,written_at,status,closed_at,hidden_at,hidden_by,replied_at,replied_by,reply_url,updated_at')
    .in('status', ['closed', 'hidden']).in('store_id', storeIdsForQuery()).order('updated_at', { ascending: false }).limit(150);
  if (res.error) throw res.error;
  var posts = res.data || [];
  var linked = {};
  await Promise.all(chunk(posts.map(function (p) { return p.post_url; }), 40).map(async function (urls) {
    var found = await db.from('reservations').select('id,deposit_status,homepage_url').in('homepage_url', urls).is('deleted_at', null).order('created_at');
    if (found.error) throw found.error;
    found.data.forEach(function (x) { linked[x.homepage_url] = x; });
  }));
  posts.forEach(function (p) {
    var r = linked[p.post_url];
    p.reservation_id = r ? r.id : null;
    p.reservation_status = r ? r.deposit_status : null;
  });
  function handledAt(p) { return p.replied_at || p.hidden_at || p.closed_at || p.updated_at || ''; }
  posts.sort(function (a, b) { return handledAt(b).localeCompare(handledAt(a)); });
  return { data: posts };
}

async function renderInbox() {
  var main = $('#main');
  state.inboxDirty = false;
  var archive = state.inboxKind === 'archive';
  main.innerHTML = '<div class="inbox-tools">' +
      '<div class="seg" id="kind-seg">' + INBOX_KINDS.map(function (k) {
        return '<button type="button" data-kind="' + k[0] + '" class="' + (state.inboxKind === k[0] ? 'on' : '') + '">' + k[1] + '</button>';
      }).join('') + '</div>' +
      '<input type="search" id="inbox-q" placeholder="이름·전화번호 검색" value="' + esc(state.inboxQuery) + '" autocomplete="off">' +
      '<span class="sync-line" id="sync-line"></span>' +
    '</div>' +
    '<div class="post-list" id="inbox-list"><p class="empty">불러오는 중...</p></div>';
  // 목록 칸은 불러오기 전에 잡아 둔다. 불러오는 사이 화면을 다시 그리면 이 칸이 사라지므로 아래에서 멈추고,
  // 새로 그린 목록에 클릭 처리가 두 번 붙지 않는다 (두 번 붙으면 '전체 보기'가 펼쳤다 바로 접힘)
  var list = $('#inbox-list');
  var results = await Promise.all([archive ? loadArchive() : db.rpc('inbox_list'), db.from('board_sync').select('*')]);
  if (results[0].error) throw results[0].error;
  if (!list.isConnected) return;
  var posts = results[0].data || [];
  var ids = storeIdsForQuery();
  var checked = (results[1].data || []).filter(function (r) { return ids.indexOf(r.store_id) >= 0; });
  $('#sync-line').innerHTML = checked.length ? '홈페이지 확인 ' + checked.map(function (r) {
    return (ids.length > 1 ? esc(store(r.store_id).name) + ' ' : '') + '<b>' + esc(shortDateTime(r.checked_at)) + '</b>';
  }).join(' · ') : '';

  function draw() {
    var q = state.inboxQuery.trim().toLowerCase();
    var qDigits = digits(q);
    var shown = posts.filter(function (p) {
      if (ids.indexOf(p.store_id) < 0) return false;
      if ((state.inboxKind === 'reserve' || state.inboxKind === 'quote') && p.kind !== state.inboxKind) return false;
      if (!q) return true;
      return (p.name || '').toLowerCase().indexOf(q) >= 0 || (qDigits.length >= 3 && digits(p.phone).indexOf(qDigits) >= 0);
    });
    var emptyText = q || state.inboxKind === 'reserve' || state.inboxKind === 'quote' ? '해당하는 글이 없습니다.'
      : archive ? '보관함이 비어 있습니다.' : '답변할 글이 없습니다.';
    list.innerHTML = shown.length ? shown.map(archive ? archiveHtml : postHtml).join('') : '<p class="empty">' + emptyText + '</p>';
  }
  $all('[data-kind]', main).forEach(function (b) {
    b.addEventListener('click', function () {
      // 보관함은 다른 글을 불러오므로 들어가고 나올 때 다시 불러온다
      var reload = (b.dataset.kind === 'archive') !== archive;
      state.inboxKind = b.dataset.kind;
      if (reload) return render();
      $all('[data-kind]', main).forEach(function (x) { x.classList.toggle('on', x === b); });
      draw();
    });
  });
  $('#inbox-q').addEventListener('input', function (e) { state.inboxQuery = e.target.value; draw(); });

  // 초안 고치기: 탭마다 고친 글을 p._edit에 들고 있다가 '수정 저장'이나 '댓글 등록' 때 저장한다
  function edits(p) { return p._edit || (p._edit = p.drafts.map(function (d) { return d.text; })); }
  function curTab(draft) { return Number(draft.dataset.cur || 0); }
  function syncEdit(p, draft) { edits(p)[curTab(draft)] = $('.draft-text', draft).value; }
  function dirty(p) { return !!p._edit && p._edit.some(function (t, i) { return t !== p.drafts[i].text; }); }
  function fit(draft) {
    var ta = $('.draft-text', draft);
    ta.style.height = '';
    if (draft.classList.contains('open')) ta.style.height = (ta.scrollHeight + 4) + 'px';
  }
  function markDirty(p, card) {
    var save = $('[data-act="save"]', card);
    if (save) save.disabled = !dirty(p);
    state.inboxDirty = posts.some(dirty);
  }
  async function saveDrafts(p, card) {
    var draft = $('.draft', card);
    syncEdit(p, draft);
    var next = p.drafts.map(function (d, i) { return Object.assign({}, d, { text: p._edit[i] }); });
    var res = await db.rpc('inbox_save_drafts', { p_id: p.id, p_drafts: next });
    if (res.error) throw res.error;
    p.drafts = res.data.drafts;
    p.drafts_edited_at = res.data.drafts_edited_at;
    p.drafts_edited_by = res.data.drafts_edited_by;
    p._edit = null;
    var edited = $('.draft-edited', card);
    edited.hidden = false;
    edited.textContent = (p.drafts_edited_by || '직원') + ' 수정 · ' + shortDateTime(p.drafts_edited_at);
    markDirty(p, card);
  }
  list.addEventListener('input', function (e) {
    if (!e.target.classList.contains('draft-text')) return;
    var card = e.target.closest('.post');
    var p = posts.find(function (x) { return x.id === card.dataset.id; });
    var draft = $('.draft', card);
    syncEdit(p, draft);
    markDirty(p, card);
    fit(draft);
  });

  // 예약 등록 화면 열기: 이미 등록한 예약이 있으면 그 예약, 없으면 글 내용을 채운 새 예약
  async function openBooking(p) {
    if (p.reservation_id) {
      var found = await db.from('reservations').select('*').eq('id', p.reservation_id).single();
      if (found.error) return fail(found.error);
      return openEditor(found.data);
    }
    if (p.register_link && p.register_link.indexOf('#new?') >= 0) {
      return openPrefill(new URLSearchParams(p.register_link.slice(p.register_link.indexOf('#new?') + 5)));
    }
    return openEditor(null, { store_id: p.store_id, name: p.name || '', phone: p.phone || '', visit_date: p.visit_date || todayKST(),
      memo: p.memo || null, source: 'homepage', homepage_url: p.post_url });
  }

  list.addEventListener('click', async function (e) {
    var b = e.target.closest('button');
    var card = e.target.closest('.post');
    if (!b || !card) return;
    var p = posts.find(function (x) { return x.id === card.dataset.id; });
    var draft = $('.draft', card);
    if (b.dataset.tab) {
      syncEdit(p, draft);
      draft.dataset.cur = b.dataset.tab;
      $all('.draft-tabs button', draft).forEach(function (x) { x.classList.toggle('on', x === b); });
      $('.draft-text', draft).value = edits(p)[Number(b.dataset.tab)];
      fit(draft);
      return;
    }
    var act = b.dataset.act;
    if (act === 'expand') {
      draft.classList.toggle('open');
      b.textContent = draft.classList.contains('open') ? '접기' : '전체 보기';
      fit(draft);
    }
    if (act === 'copy') {
      copyText($('.draft-text', draft).value).then(function () { toast('답변을 복사했습니다.'); }, fail);
    }
    if (act === 'save') {
      b.disabled = true;
      try { await saveDrafts(p, card); toast('수정한 초안을 저장했습니다.'); }
      catch (err) { markDirty(p, card); fail(err); }
    }
    if (act === 'reply') {
      syncEdit(p, draft);
      var cur = curTab(draft);
      var text = (edits(p)[cur] || '').trim();
      if (!text) return toast('답변 내용이 비어 있습니다.');
      var label = p.drafts[cur].label || '답변';
      if (!confirm(store(p.store_id).name + ' 홈페이지 ' + (p.name || '') + '님 글에 [' + label + '] 내용을 관리자 댓글로 등록합니다.\n등록하면 손님에게 바로 보입니다. 진행할까요?')) return;
      b.disabled = true;
      b.textContent = '등록 중...';
      try {
        if (dirty(p)) await saveDrafts(p, card);
        var res = await db.functions.invoke('inbox-reply', { body: { post_id: p.id, text: text } });
        if (res.error) {
          var msg = res.error.message;
          try { var body = await res.error.context.json(); msg = body.error || msg; } catch (x) { /* 응답 본문 없음 */ }
          throw new Error(msg);
        }
        posts = posts.filter(function (x) { return x !== p; });
        state.inboxDirty = posts.some(dirty);
        draw();
        refreshInboxCount();
        // 댓글을 달면 바로 예약 등록으로 이어간다 (직원이 확인하고 저장)
        var next = p.reservation_id ? '이미 등록된 예약이 있습니다. 예약을 열어 볼까요?'
          : '이어서 예약을 등록할까요?\n(취소를 누르면 나중에 \'보관함\'에서 등록할 수 있습니다)';
        if (confirm((p.name || '손님') + '님 글에 댓글을 등록했습니다.\n\n' + next)) await openBooking(p);
        else toast((p.name || '손님') + '님 글에 댓글을 등록했습니다.');
      } catch (err) {
        b.disabled = false;
        b.textContent = '홈페이지에 댓글 등록';
        fail(err);
      }
    }
    if (act === 'book') {
      return openBooking(p);
    }
    if (act === 'unhide') {
      var back = await db.rpc('inbox_hide', { p_id: p.id, p_hidden: false });
      if (back.error) return fail(back.error);
      posts = posts.filter(function (x) { return x !== p; });
      draw();
      refreshInboxCount();
      toast((p.name || '글') + ' 글을 답변 대기로 되돌렸습니다.');
    }
    if (act === 'hide') {
      var res = await db.rpc('inbox_hide', { p_id: p.id, p_hidden: true });
      if (res.error) return fail(res.error);
      posts = posts.filter(function (x) { return x !== p; });
      draw();
      refreshInboxCount();
      var t = $('#toast');
      t.innerHTML = esc(p.name || '글') + ' 글을 숨겼습니다.<button type="button" class="toast-undo">되돌리기</button>';
      t.classList.add('show');
      clearTimeout(toast.timer);
      toast.timer = setTimeout(function () { t.classList.remove('show'); }, 6000);
      $('.toast-undo', t).addEventListener('click', async function () {
        t.classList.remove('show');
        var back = await db.rpc('inbox_hide', { p_id: p.id, p_hidden: false });
        if (back.error) return fail(back.error);
        refreshInboxCount();
        render();
      });
    }
  });
  draw();
}

// ---------- 고객 검색 ----------
async function renderSearch() {
  var main = $('#main');
  main.innerHTML = '<form class="toolbar" id="search-form"><input id="search-input" type="search" placeholder="이름 또는 전화번호" value="' + esc(state.searchText) + '" style="flex:1;min-width:200px">' +
    '<button class="btn primary">검색</button></form><div id="search-result"></div>';
  $('#search-form').addEventListener('submit', function (e) { e.preventDefault(); state.searchText = $('#search-input').value.trim(); runSearch(); });
  if (state.searchText) runSearch();
  else $('#search-input').focus();
}

// 이름이나 전화번호로 고객 찾기 (예약 기록 + 예전 회원 목록)
async function findCustomers(q, storeIds) {
  var d = digits(q);
  var byPhone = d.length >= 3 && d.length === q.replace(/[\s-]/g, '').length;
  var rq = db.from('reservations').select('store_id,name,phone,phone_norm,visit_date').is('deleted_at', null)
    .in('store_id', storeIds).order('visit_date', { ascending: false }).limit(500);
  var cq = db.from('customers').select('store_id,name,phone_norm').in('store_id', storeIds).limit(200);
  rq = byPhone ? rq.like('phone_norm', '%' + d + '%') : rq.ilike('name', '%' + q + '%');
  cq = byPhone ? cq.like('phone_norm', '%' + d + '%') : cq.ilike('name', '%' + q + '%');
  var results = await Promise.all([rq, cq]);
  if (results[0].error) throw results[0].error;
  var map = {};
  function key(storeId, phone, name) { return storeId + '|' + (phone || name); }
  results[0].data.forEach(function (r) {
    var k = key(r.store_id, r.phone_norm, r.name);
    var c = map[k] = map[k] || { store_id: r.store_id, name: r.name, phone: r.phone, phone_norm: r.phone_norm, count: 0, last: r.visit_date };
    c.count += 1;
  });
  (results[1].data || []).forEach(function (m) {
    var k = key(m.store_id, m.phone_norm, m.name);
    if (!map[k]) map[k] = { store_id: m.store_id, name: m.name, phone: formatPhone(m.phone_norm), phone_norm: m.phone_norm, count: 0, last: '' };
  });
  var list = Object.keys(map).map(function (k) { return map[k]; });
  list.sort(function (a, b) { return (b.last || '').localeCompare(a.last || ''); });
  return { list: list, truncated: results[0].data.length >= 500 };
}

function customerTableHtml(list) {
  return '<table class="data-table"><thead><tr><th></th><th>이름</th><th>전화</th><th>매장</th><th class="hide-m">예약</th><th class="hide-m">최근 이용일</th></tr></thead><tbody>' +
    list.map(function (c, i) {
      return '<tr class="cust-row" data-i="' + i + '"><td><span class="loyal ' + loyaltyClass(c.count) + '"></span></td><td><b>' + esc(c.name) + '</b></td><td>' + esc(formatPhone(c.phone)) + '</td><td>' +
        storeTag(c.store_id) + '</td><td class="num hide-m">' + c.count + '회</td><td class="hide-m">' + esc(c.last || '-') + '</td></tr>';
    }).join('') + '</tbody></table>';
}

async function runSearch() {
  var q = state.searchText;
  var box = $('#search-result');
  if (!q) { box.innerHTML = ''; return; }
  box.innerHTML = '<p class="empty">검색 중...</p>';
  var found = await findCustomers(q, storeIdsForQuery());
  if (!found.list.length) { box.innerHTML = '<p class="empty">찾는 고객이 없습니다.</p>'; return; }
  box.innerHTML = customerTableHtml(found.list) + (found.truncated ? '<p class="muted">결과가 많아 최근 500건만 보여 줍니다. 더 자세히 검색해 주세요.</p>' : '');
  $all('.cust-row', box).forEach(function (tr) {
    tr.addEventListener('click', function () { openCustomer(found.list[Number(tr.dataset.i)]); });
  });
}

// 예약 등록: 먼저 고객을 조회해서 고르면 이름·전화가 채워진 등록 화면으로 간다
function openNewReservation() {
  var sheet = openSheet(
    '<div class="sheet-head"><h2>예약 등록 · 고객 조회</h2><button type="button" class="btn" data-close>닫기</button></div>' +
    '<div class="sheet-body">' +
      '<form id="lookup-form" class="lookup"><input id="lookup-input" type="search" placeholder="이름 또는 전화번호" autocomplete="off">' +
        '<button class="btn primary">조회</button></form>' +
      '<div id="lookup-result"><p class="muted">다녀간 고객이면 조회해서 고르세요. 처음 오는 고객이면 아래 버튼으로 바로 입력합니다.</p></div>' +
      '<button type="button" class="btn wide" id="lookup-new">새 고객으로 입력</button>' +
    '</div>');
  var input = $('#lookup-input', sheet);
  input.focus();
  function startWith(c) {
    var sid = state.storeFilter !== 'all' ? Number(state.storeFilter) : c.store_id;
    openEditor(null, { store_id: sid, name: c.name || '', phone: c.phone || '' });
  }
  $('#lookup-form', sheet).addEventListener('submit', async function (e) {
    e.preventDefault();
    var q = input.value.trim();
    var box = $('#lookup-result', sheet);
    if (!q) return;
    box.innerHTML = '<p class="empty">조회 중...</p>';
    try {
      var found = await findCustomers(q, state.allowedIds);
      if (!found.list.length) { box.innerHTML = '<p class="empty">찾는 고객이 없습니다. 새 고객으로 입력하세요.</p>'; return; }
      box.innerHTML = customerTableHtml(found.list.slice(0, 50));
      $all('.cust-row', box).forEach(function (tr) {
        tr.addEventListener('click', function () { startWith(found.list[Number(tr.dataset.i)]); });
      });
    } catch (err) { fail(err); }
  });
  $('#lookup-new', sheet).addEventListener('click', function () {
    var q = input.value.trim();
    var isPhone = digits(q).length >= 9 && digits(q).length === q.replace(/[\s-]/g, '').length;
    openEditor(null, { name: isPhone ? '' : q, phone: isPhone ? formatPhone(q) : '' });
  });
}


// ---------- 시트 공통 ----------
function openSheet(html) {
  var sheet = $('#sheet');
  sheet.innerHTML = html;
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
  $all('[data-close]', sheet).forEach(function (b) { b.addEventListener('click', function () { sheet.close(); }); });
  return sheet;
}
$('#sheet').addEventListener('close', function () { if (state.view !== 'settings') render(); });

// ---------- 고객 상세 ----------
// 고객 검색에서 고른 고객 (매장마다 따로): ① 회원정보 요약 ② 이 고객으로 예약하기 ③ 이 매장 예약 내역 (최근순)
async function openCustomer(c) {
  var phone = c.phone_norm, sid = c.store_id;
  var resQuery = db.from('reservations').select('*').eq('store_id', sid).is('deleted_at', null)
    .order('visit_date', { ascending: false }).order('visit_time', { ascending: false }).limit(300);
  resQuery = phone ? resQuery.eq('phone_norm', phone) : resQuery.eq('name', c.name);
  var results = await Promise.all([
    resQuery,
    phone ? db.rpc('phone_store_visits', { p_phone: phone }) : Promise.resolve({ data: [] }),
    phone ? db.from('customers').select('*').eq('phone_norm', phone).eq('store_id', sid) : Promise.resolve({ data: [] })
  ]);
  if (results[0].error) return fail(results[0].error);
  var rows = results[0].data;
  var counts = results[1].data || [];
  var members = results[2].data || [];
  var member = members.find(function (m) { return m.memo; }) || members[0];
  var extras = await loadExtras(rows);
  var here = counts.find(function (x) { return x.store_id === sid; });
  var visits = here ? Number(here.visits) : rows.filter(function (r) { return !isCancelled(r); }).length;
  var today = todayKST();
  var past = rows.filter(function (r) { return r.visit_date <= today && !isCancelled(r); });
  var upcoming = rows.filter(function (r) { return r.visit_date > today && !isCancelled(r); }).length;
  var others = counts.filter(function (x) { return x.store_id !== sid && state.allowedIds.indexOf(x.store_id) >= 0; })
    .map(function (x) { return store(x.store_id).name + ' ' + x.visits + '회'; });
  var legacy = member ? [member.legacy_member_no ? '예전 회원번호 ' + member.legacy_member_no : '', member.gender, member.region,
    member.joined_at ? '가입 ' + member.joined_at.slice(0, 10) : ''].filter(Boolean) : [];
  function infoRow(label, valueHtml) { return '<div class="info-row"><span>' + esc(label) + '</span><b>' + valueHtml + '</b></div>'; }
  var sheet = openSheet(
    '<div class="sheet-head"><h2>' + esc(c.name) + ' ' + storeTag(sid) + '</h2>' +
      (phone ? '<a class="btn" href="tel:' + esc(phone) + '">전화</a>' : '') + '<button class="btn" data-close>닫기</button></div>' +
    '<div class="sheet-body">' +
      '<section class="panel"><h3>회원정보</h3><div class="info-grid">' +
        infoRow('전화', esc(formatPhone(c.phone) || '-')) +
        infoRow('방문', '<span class="loyal ' + loyaltyClass(visits) + '"></span> ' + esc(loyaltyLabel(visits))) +
        infoRow('최근 이용일', esc(past.length ? past[0].visit_date : '-')) +
        infoRow('첫 이용일', esc(past.length ? past[past.length - 1].visit_date : '-')) +
        (upcoming ? infoRow('다가오는 예약', upcoming + '건') : '') +
        (others.length ? infoRow('다른 매장', esc(others.join(', '))) : '') +
        (legacy.length ? infoRow('예전 사이트', esc(legacy.join(' · '))) : '') +
      '</div>' +
      (phone ? '<label>고객 메모<textarea id="cust-memo">' + esc(member && member.memo || '') + '</textarea></label><button class="btn" id="save-memo">메모 저장</button>' : '') +
      '</section>' +
      '<button type="button" class="btn primary wide big" id="cust-book">이 고객으로 예약하기</button>' +
      '<section class="panel"><h3>예약 내역 ' + rows.length + '건</h3>' +
        (rows.length ? '<div class="res-list" id="cust-list">' + rows.map(function (r) { return cardHtml(r, extras, { showDate: true }); }).join('') + '</div>'
                     : '<p class="muted">예약 기록이 없습니다.</p>') +
      '</section>' +
    '</div>');
  if (rows.length) bindCards($('#cust-list', sheet), rows);
  $('#cust-book', sheet).addEventListener('click', function () {
    openEditor(null, { store_id: sid, name: c.name || '', phone: c.phone || '' });
  });
  var saveBtn = $('#save-memo', sheet);
  if (saveBtn) saveBtn.addEventListener('click', async function () {
    var text = $('#cust-memo', sheet).value.trim();
    var res = member
      ? await db.from('customers').update({ memo: text || null, updated_at: new Date().toISOString() }).eq('id', member.id)
      : (text ? await db.from('customers').insert({ store_id: sid, phone_norm: phone, name: c.name, memo: text }) : { error: null });
    if (res.error) return fail(res.error);
    toast('고객 메모를 저장했습니다.');
  });
}

// ---------- 선택 문자 ----------
// 날짜별 목록에서 체크한 예약 고객에게 문자를 보낸다. 직접 쓰거나 저장 문구를 고르고, 각 고객에게 그 예약 매장 번호로 나간다.
// {이름}·{이용일}·{매장}은 고객마다 바뀐다. 실제 발송은 서버(send_staff_sms → reservation-notify)가 한다.
// single: 예약 한 건에서 연 개별 문자 (제목을 고객 이름으로, 날짜별 목록의 선택은 그대로 둔다)
async function openSmsSheet(targets, single) {
  if (!targets.length) return;
  var tpl = await db.from('sms_templates').select('*').order('sort_order').order('id');
  if (tpl.error) return fail(tpl.error);
  var templates = tpl.data || [];
  function hasMobile(r) { return /^01[016789]\d{7,8}$/.test(digits(r.phone)); }
  function hasSender(r) { return isNolleowa(r.store_id) || !!store(r.store_id).sms_sender; }
  var ok = targets.filter(function (r) { return hasMobile(r) && hasSender(r); });
  var noPhone = targets.filter(function (r) { return !hasMobile(r); }).length;
  var noSender = targets.filter(function (r) { return hasMobile(r) && !hasSender(r); });
  var noSenderStores = Array.from(new Set(noSender.map(function (r) { return store(r.store_id).name; })));
  var byStore = {};
  ok.forEach(function (r) { byStore[r.store_id] = (byStore[r.store_id] || 0) + 1; });
  var sheet = openSheet(
    '<div class="sheet-head"><h2>' + (single ? esc(targets[0].name) + '님께 문자 보내기' : '선택 문자 보내기') + '</h2><button type="button" class="btn" data-close>닫기</button></div>' +
    '<div class="sheet-body">' +
      '<section class="panel"><h3>받는 사람 ' + ok.length + '명</h3>' +
        '<div class="checks">' + Object.keys(byStore).map(function (id) { return '<span>' + storeTag(id) + ' ' + byStore[id] + '명</span>'; }).join('') + '</div>' +
        (noPhone ? '<p class="notice">휴대폰 번호가 없는 ' + noPhone + '명은 빼고 보냅니다.</p>' : '') +
        (noSender.length ? '<p class="notice">' + esc(noSenderStores.join(', ')) + ' 매장은 문자 발신번호가 아직 설정되지 않아 ' + noSender.length + '명은 보내지 않습니다.</p>' : '') +
        '<p class="muted">각 고객에게 그 예약 매장 번호로 나갑니다.</p>' +
      '</section>' +
      '<section class="panel"><h3>내용</h3>' +
        (templates.length ? '<label>저장 문구<select id="sms-template"><option value="">직접 입력</option>' +
          templates.map(function (t) { return '<option value="' + t.id + '">' + esc(t.title) + '</option>'; }).join('') + '</select></label>' : '') +
        '<textarea id="sms-text" rows="8" maxlength="1000" placeholder="보낼 내용을 입력하세요"></textarea>' +
        '<div class="sms-vars">' + ['{이름}', '{이용일}', '{매장}'].map(function (v) { return '<button type="button" class="btn small" data-var="' + v + '">' + v + '</button>'; }).join('') +
          '<span class="muted small-text">누르면 커서 자리에 넣습니다. 고객마다 이름·이용일·매장으로 바뀝니다.</span></div>' +
        '<div class="muted" id="sms-meta"></div>' +
        (state.me.is_admin ? '<button type="button" class="btn" id="sms-save-tpl">이 내용을 저장 문구로</button>' : '') +
      '</section>' +
    '</div>' +
    '<div class="sheet-foot"><span class="spacer"></span><button type="button" class="btn primary" id="sms-send"' + (ok.length ? '' : ' disabled') + '>' + ok.length + '명에게 보내기</button></div>');
  var text = $('#sms-text', sheet);
  // 길이·요금은 바뀔 자리를 '홍길동', '12월 20일(일) 10:00', '국가대표'로 넣어 어림한다
  function estimate() {
    var sample = text.value.replace(/\{이름\}/g, '홍길동').replace(/\{이용일\}/g, '12월 20일(일) 10:00').replace(/\{매장\}/g, '국가대표');
    var bytes = smsBytes(sample);
    var type = bytes > 90 ? 'LMS' : 'SMS';
    return { bytes: bytes, type: type, cost: ok.length * SMS_PRICE[type] };
  }
  function syncMeta() {
    var e = estimate();
    $('#sms-meta', sheet).textContent = text.value.trim() ? '약 ' + e.bytes + '바이트 · ' + (e.type === 'SMS' ? '단문(SMS)' : '장문(LMS)') +
      ' · 예상 비용 약 ' + won(e.cost) + '원 (부가세 별도)' : '';
  }
  text.addEventListener('input', syncMeta);
  var pick = $('#sms-template', sheet);
  if (pick) pick.addEventListener('change', function () {
    var t = templates.find(function (x) { return String(x.id) === pick.value; });
    if (t) text.value = t.body;
    syncMeta();
  });
  $all('[data-var]', sheet).forEach(function (b) {
    b.addEventListener('click', function () {
      text.setRangeText(b.dataset.var, text.selectionStart, text.selectionEnd, 'end');
      text.focus();
      syncMeta();
    });
  });
  var saveTpl = $('#sms-save-tpl', sheet);
  if (saveTpl) saveTpl.addEventListener('click', async function () {
    if (!text.value.trim()) return toast('저장할 내용을 먼저 입력하세요.');
    var title = (prompt('저장 문구 이름 (예: 우천 안내)') || '').trim();
    if (!title) return;
    var res = await db.from('sms_templates').insert({ title: title, body: text.value.trim(), updated_by: state.me.name }).select('*').single();
    if (res.error) return fail(res.error);
    templates.push(res.data);
    toast('\'' + title + '\' 문구를 저장했습니다.');
  });
  $('#sms-send', sheet).addEventListener('click', async function () {
    if (!text.value.trim()) { text.focus(); return toast('보낼 내용을 입력하세요.'); }
    var e = estimate();
    if (!confirm(ok.length + '명에게 문자를 보냅니다.\n예상 비용 약 ' + won(e.cost) + '원 (부가세 별도)\n보낼까요?')) return;
    var btn = this;
    btn.disabled = true;
    var res = await db.rpc('send_staff_sms', { p_ids: ok.map(function (r) { return r.id; }), p_text: text.value.trim() });
    btn.disabled = false;
    if (res.error) return fail(res.error);
    toast(res.data.queued + '명에게 발송을 요청했습니다. 결과는 각 예약의 기록에서 볼 수 있습니다.');
    if (!single) state.selected = {};
    sheet.close();
  });
}

// ---------- 견적 사이트·카톡 알림 링크로 받은 값 ----------
// 예: #new?store=choice&name=홍길동&phone=010...&date=2027-01-02&time=10:00&l4a=2&l4c=1&eq=3&cl=2&lesson=오전스키&memo=...&src=quote
function prefillFromParams(p) {
  var code = p.get('store');
  var s = state.stores.find(function (x) { return x.code === code || String(x.id) === code; });
  var row = { source: p.get('src') || 'staff', homepage_url: p.get('url') || null };
  if (s && state.allowedIds.indexOf(s.id) >= 0) row.store_id = s.id;
  ['name', 'phone', 'memo'].forEach(function (k) { if (p.get(k)) row[k] = p.get(k); });
  // 등록 화면에 칸이 없는 신청 내용(렌탈 종류·인원, 바이저헬멧, 전화상담 요청 등)은 직원 메모로
  if (p.get('amemo')) row.admin_memo = p.get('amemo');
  if (/^\d{4}-\d{2}-\d{2}$/.test(p.get('date') || '')) row.visit_date = p.get('date');
  if (p.get('time')) row.visit_time = p.get('time');
  LIFT_TYPES.forEach(function (t) {
    var n = t[0].charAt(0);
    row['lift_' + t[0] + '_adult'] = Number(p.get('l' + n + 'a')) || 0;
    row['lift_' + t[0] + '_child'] = Number(p.get('l' + n + 'c')) || 0;
  });
  // 리프트권 미필요 인원(nla, nlc)과 통합권 인원(c3a, c3c … c6c, l3a 등 전체 인원 중 통합권인 인원)
  row.nolift_adult = Number(p.get('nla')) || 0;
  row.nolift_child = Number(p.get('nlc')) || 0;
  LIFT_TYPES.forEach(function (t) {
    var n = t[0].charAt(0);
    row[combCol(t[0], 'adult')] = Math.min(row['lift_' + t[0] + '_adult'], Number(p.get('c' + n + 'a')) || 0);
    row[combCol(t[0], 'child')] = Math.min(row['lift_' + t[0] + '_child'], Number(p.get('c' + n + 'c')) || 0);
  });
  // lessons=오전스키:2,오후보드:1 (팀별 인원) 또는 lesson=오전스키
  // [객실 기능 보관] rooms=gold:1,silver:2 & room_date=YYYY-MM-DD & nights=2
  // (p.get('rooms') || '').split(',').forEach(function (part) {
  //   var kv = part.split(':');
  //   if (['silver', 'gold', 'royal'].indexOf(kv[0]) >= 0) row['room_' + kv[0]] = Math.max(0, Number(kv[1]) || 0);
  // });
  // if (/^\d{4}-\d{2}-\d{2}$/.test(p.get('room_date') || '')) row.room_check_in = p.get('room_date');
  // if (Number(p.get('nights')) >= 1) row.room_nights = Math.min(90, Number(p.get('nights')));
  var lessonParam = p.get('lessons') || p.get('lesson');
  if (lessonParam) row.lessons = lessonsFromText(lessonParam);
  return row;
}

// ---------- 예약 등록·수정 ----------
// attrs: 숫자 칸에 붙일 속성 (예: 'data-p="adult"')
function stepper(attrs, value) {
  return '<span class="stepper"><button type="button" data-step="-1" aria-label="빼기">−</button>' +
    '<input type="number" min="0" inputmode="numeric" ' + attrs + ' value="' + (value || 0) + '">' +
    '<button type="button" data-step="1" aria-label="더하기">+</button></span>';
}
// 인원 정보 한 줄: 권종(리프트권 미필요 포함) · 대인 · 소인 · 통합권 (리프트권 미필요 줄에는 통합권을 숨긴다)
function peopleRowHtml(p) {
  return '<div class="people-row' + (p.type === 'none' ? ' is-none' : '') + '"><select data-p="type" aria-label="권종">' + PEOPLE_TYPES.map(function (t) {
      return '<option value="' + t[0] + '"' + (t[0] === p.type ? ' selected' : '') + '>' + t[1] + '</option>';
    }).join('') + '</select>' +
    '<button type="button" class="btn small danger" data-remove-people>삭제</button>' +
    '<div class="people-counts"><label>대인 ' + stepper('data-p="adult"', p.adult) + '</label>' +
    '<label>소인 ' + stepper('data-p="child"', p.child) + '</label>' +
    '<label class="people-comb"><input type="checkbox" data-p="comb"' + (p.comb ? ' checked' : '') + '> 통합권</label></div></div>';
}
// 저장된 인원을 줄로: 권종마다 일반 인원 한 줄, 통합권 인원 한 줄. 아무 인원도 없으면 빈 줄 하나
function peopleRows(r) {
  var rows = [];
  PEOPLE_TYPES.forEach(function (t) {
    var a = r[peopleCol(t[0], 'adult')] || 0, c = r[peopleCol(t[0], 'child')] || 0;
    var ca = t[0] === 'none' ? 0 : Math.min(a, r[combCol(t[0], 'adult')] || 0);
    var cc = t[0] === 'none' ? 0 : Math.min(c, r[combCol(t[0], 'child')] || 0);
    if (a - ca || c - cc) rows.push({ type: t[0], adult: a - ca, child: c - cc, comb: false });
    if (ca || cc) rows.push({ type: t[0], adult: ca, child: cc, comb: true });
  });
  return rows.length ? rows : [{ type: PEOPLE_TYPES[0][0], adult: 0, child: 0, comb: false }];
}
function timeOptions(selected) {
  var list = ['시간 미정', PREV_DAY_TIME];
  for (var h = 6; h <= 23; h += 1) list.push(String(h).padStart(2, '0') + ':00');
  if (selected && list.indexOf(selected) < 0) list.push(selected);
  return list.map(function (t) { return '<option' + (t === (selected || '시간 미정') ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('');
}
// 강습 한 팀: 시간대 · 종목 · (놀러와만 레벨) · 인원
function lessonRow(l) {
  l = l || { slot: 'am', sport: 'ski', level: 1, people: 1 };
  function opts(list, v) { return list.map(function (o) { return '<option value="' + o[0] + '"' + (String(o[0]) === String(v) ? ' selected' : '') + '>' + o[1] + '</option>'; }).join(''); }
  return '<div class="lesson-row"><select data-l="slot" aria-label="시간대">' + opts(NOL_LESSON_SLOTS, l.slot) + '</select>' +
    '<select data-l="sport" aria-label="종목">' + opts(NOL_LESSON_SPORTS, l.sport) + '</select>' +
    '<select data-l="level" class="nol-only" aria-label="레벨">' + opts([[1, '레벨1'], [2, '레벨2']], l.level || 1) + '</select>' +
    '<label class="lesson-people">인원<input data-l="people" type="number" min="1" max="5" inputmode="numeric" value="' + (l.people || 1) + '"></label>' +
    '<button type="button" class="btn small danger" data-remove-lesson>삭제</button></div>';
}

async function openEditor(existing, prefill) {
  var r = existing ? Object.assign({}, existing) : Object.assign({
    store_id: state.storeFilter !== 'all' ? Number(state.storeFilter) : state.allowedIds[0],
    visit_date: state.view === 'day' ? state.from : todayKST(), visit_time: '시간 미정', source: 'staff'
  }, prefill || {});
  if (!r.store_id) r.store_id = state.allowedIds[0];
  var legacyItems = [];
  if (existing && existing.source === 'legacy') {
    var it = await db.from('reservation_items').select('*').eq('reservation_id', existing.id).order('line_no');
    legacyItems = it.data || [];
  }
  var storeOptions = state.allowedIds.map(function (id) { return '<option value="' + id + '"' + (id === r.store_id ? ' selected' : '') + '>' + esc(store(id).name) + '</option>'; }).join('');
  var sheet = openSheet(
    '<form id="res-form" novalidate>' +
    '<div class="sheet-head"><h2>' + (existing ? '예약 수정' : '예약 등록') + '</h2>' +
      (existing && existing.phone ? '<a class="btn phone-only" href="tel:' + esc(digits(existing.phone)) + '">전화</a>' : '') +
      '<button type="button" class="btn" data-close>닫기</button></div>' +
    '<div class="sheet-body">' +
      (existing ? '<div id="stay-box"></div>' : '') +
      (prefill && prefill.source && prefill.source !== 'staff' ? '<p class="notice info">' + esc(SOURCE_LABEL[prefill.source] || prefill.source) + '에서 넘어온 내용입니다. 확인 후 저장하세요.' +
        (prefill.homepage_url ? ' <a href="' + esc(prefill.homepage_url) + '" target="_blank" rel="noopener">원문 보기</a>' : '') + '</p>' : '') +
      '<section class="panel">' +
        // 안내 문자 보내기 체크는 예약상태 칸 바로 위에 둔다 (상태를 바꾸면서 문자 여부를 같이 고르도록)
        '<div class="checks notify-top" id="notify-row"><label><input type="checkbox" name="send_notice" checked> 고객에게 안내 문자 보내기</label></div>' +
        '<div class="grid2">' +
          '<label>매장<select name="store_id"' + (existing ? ' disabled' : '') + '>' + storeOptions + '</select></label>' +
          '<label>예약상태<select name="deposit_status"></select></label>' +
        '</div>' +
        '<p class="notice" id="nol-notice" hidden></p>' +
        '<div class="grid2">' +
          '<label>이름<input name="name" required value="' + esc(r.name || '') + '"></label>' +
          '<label>전화번호<input name="phone" type="tel" inputmode="tel" value="' + esc(formatPhone(r.phone || '')) + '"></label>' +
        '</div>' +
        '<div id="customer-info"></div>' +
        '<div class="grid2">' +
          '<label>이용일<input name="visit_date" type="date" required value="' + esc(r.visit_date || '') + '"><span id="day-type" class="muted"></span></label>' +
          '<label>도착시간<select name="visit_time">' + timeOptions(r.visit_time) + '</select></label>' +
        '</div>' +
      '</section>' +
      // 새 예약: 고객을 고르거나 전화번호를 넣으면 기본 정보 아래에 이 매장 예약 이력이 나온다 (예약 수정은 맨 위)
      (existing ? '' : '<div id="stay-box"></div>') +
      '<section class="panel"><h3>인원 정보</h3>' +
        (legacyItems.length ? '<div class="notice info">예전 사이트 권종: ' + legacyItems.map(function (it) {
          return esc(it.ticket_type) + ' 대' + (it.adult_count || 0) + '×' + won(it.adult_price) + ' 소' + (it.child_count || 0) + '×' + won(it.child_price);
        }).join(' / ') + '<br>인원을 바꾸면 지금 단가로 다시 계산합니다.</div>' : '') +
        '<div id="people-rows">' + peopleRows(r).map(peopleRowHtml).join('') + '</div>' +
        '<div class="people-actions"><button type="button" class="btn" id="people-add">+ 추가</button></div>' +
      '</section>' +
      '<section class="panel"><h3>강습 <span class="muted">눌러서 팀 추가 · 팀당 최대 5명</span></h3>' +
        '<div class="lesson-quick">' + NOL_LESSON_SLOTS.map(function (s) {
          return NOL_LESSON_SPORTS.map(function (p) { return '<button type="button" class="btn" data-add-lesson="' + s[0] + '|' + p[0] + '">+ ' + s[1] + p[1] + '</button>'; }).join('');
        }).join('') + '</div>' +
        '<div id="lessons">' + (nolLessons(r).length ? nolLessons(r) : lessonsFromText(r.lesson)).map(lessonRow).join('') + '</div>' +
        (r.lesson && !nolLessons(r).length && existing ? '<p class="muted">예전 사이트 기록: ' + esc(r.lesson) + '</p>' : '') +
        '<div class="checks" id="lesson-sms-row"><label><input type="checkbox" name="lesson_sms"> (국대전용)강습 입금 요청 문자 보내기</label>' +
          '<span class="lesson-sms-note" id="lesson-sms-note"></span></div>' +
      '</section>' +
      // [객실 기능 보관] 리조트 객실 칸 (다시 쓸 때 index.html의 room-prices.js도 함께 살린다)
      // '<section class="panel"><h3>리조트 객실 <span class="muted">렌탈 금액과 따로 관리</span></h3>' +
      //   '<div class="grid2"><label>숙박 시작일<input name="room_check_in" type="date" value="' + esc(r.room_check_in || '') + '"></label>' +
      //     '<label>박수<input name="room_nights" type="number" min="1" max="90" inputmode="numeric" value="' + (r.room_nights || 1) + '"></label></div>' +
      //   '<div class="grid3">' + ROOM_TYPES.map(function (t) {
      //     return '<label>' + t[1] + ' ' + stepper('name="room_' + t[0] + '"', r['room_' + t[0]]) + '<span class="muted small-text" id="room-rate-' + t[0] + '"></span></label>';
      //   }).join('') + '</div>' +
      //   '<label>객실 금액 <span class="muted" id="room-price-note"></span><input name="room_price" type="number" step="1000" inputmode="numeric" value="' + (r.room_price != null ? r.room_price : '') + '"></label>' +
      //   '<div class="checks"><label><input type="checkbox" name="room_paid"' + (r.room_paid ? ' checked' : '') + '> 객실료 입금 완료</label></div>' +
      // '</section>' +
      '<section class="panel" id="price-panel"><h3>금액</h3>' +
        '<div class="price-line"><span>리프트권 (<span id="price-day"></span>)</span><span class="num" id="price-base"></span></div>' +
        '<label>증감 (할인은 마이너스)<input name="adjust_price" type="number" step="1000" value="' + (r.adjust_price || 0) + '"></label>' +
        '<div class="price-line total"><span>합계</span><span class="num" id="price-total"></span></div>' +
      '</section>' +
      '<section class="panel">' +
        '<label>고객 요청사항<textarea name="memo">' + esc(r.memo || '') + '</textarea></label>' +
        '<label>직원 메모<textarea name="admin_memo">' + esc(r.admin_memo || '') + '</textarea></label>' +
      '</section>' +
      (existing ? '<section class="panel" id="extra-panel"><h3>기록</h3><div class="history" id="history">불러오는 중...</div></section>' : '') +
    '</div>' +
    '<div class="sheet-foot">' +
      (existing && !existing.deleted_at ? '<button type="button" class="btn danger" id="trash-btn">휴지통으로</button>' : '') +
      (existing && !existing.deleted_at ? '<button type="button" class="btn" id="sms-one-btn">문자 보내기</button>' : '') +
      (existing && isNolleowa(existing.store_id) ? '<button type="button" class="btn" id="deposit-req-btn">입금 요청 보내기</button>' : '') +
      '<span class="spacer"></span>' +
      '<button type="submit" class="btn primary">' + (existing ? '저장' : '등록') + '</button>' +
    '</div></form>');

  var form = $('#res-form', sheet);
  var liftDirty = false;
  function field(name) { return form.elements[name]; }
  function num(name) { return Math.max(0, Number(field(name) && field(name).value) || 0); }
  function currentStore() { return Number(field('store_id').value); }
  // 인원 정보 줄들을 권종별로 더한다 (같은 권종 줄이 여러 개면 합침). 통합권에 체크한 줄은 통합권 인원에도 더한다
  function readPeople() {
    var out = {};
    PEOPLE_TYPES.forEach(function (t) { out[peopleCol(t[0], 'adult')] = 0; out[peopleCol(t[0], 'child')] = 0; });
    LIFT_TYPES.forEach(function (t) { out[combCol(t[0], 'adult')] = 0; out[combCol(t[0], 'child')] = 0; });
    $all('.people-row', sheet).forEach(function (div) {
      var type = $('[data-p=type]', div).value;
      var a = Math.max(0, Number($('[data-p=adult]', div).value) || 0);
      var c = Math.max(0, Number($('[data-p=child]', div).value) || 0);
      out[peopleCol(type, 'adult')] += a;
      out[peopleCol(type, 'child')] += c;
      if (type !== 'none' && $('[data-p=comb]', div).checked) {
        out[combCol(type, 'adult')] += a;
        out[combCol(type, 'child')] += c;
      }
    });
    return out;
  }

  function syncStore() {
    var sid = currentStore();
    var statuses = statusChoices(sid, r.store_id === sid ? r.deposit_status : null);
    var cur = r.store_id === sid && r.deposit_status ? r.deposit_status : statuses[0];
    field('deposit_status').innerHTML = statuses.map(function (s) { return '<option' + (s === cur ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('');
    var nol = isNolleowa(sid);
    sheet.classList.toggle('is-nol', nol);
    // 강습 입금 요청 문자는 국가대표만
    $('#lesson-sms-row', sheet).hidden = sid !== NATIONAL_STORE_ID;
    if (sid !== NATIONAL_STORE_ID) field('lesson_sms').checked = false;
    syncNotice();
    syncPrice();
  }
  // 강습 입금 요청 문자를 보내기로 체크했는가 (국가대표에서만 보임)
  function lessonSmsChecked() { return !$('#lesson-sms-row', sheet).hidden && field('lesson_sms').checked; }
  function lessonTeamCount() { return $all('#lessons .lesson-row', sheet).length; }
  // 체크했을 때 보낼 금액, 또는 보낼 수 없는 까닭을 체크 옆에 보여 준다
  function syncLessonSms() {
    var note = $('#lesson-sms-note', sheet);
    var teams = lessonTeamCount();
    var text = '';
    if (lessonSmsChecked()) {
      if (field('deposit_status').value !== '미입금') text = '예약상태가 미입금일 때만 보낼 수 있습니다.';
      else if (!teams) text = '강습 팀을 추가하세요.';
      else text = '강습 ' + teams + '팀 × ' + won(LESSON_TEAM_FEE) + '원 + 예약금 ' + won(LESSON_DEPOSIT) + '원 = ' + won(LESSON_TEAM_FEE * teams + LESSON_DEPOSIT) + '원';
    }
    note.textContent = text;
    note.classList.toggle('warn', /미입금일 때만|추가하세요/.test(text));
  }
  // 저장 전에 확인: 보낼 수 없으면 까닭을 돌려준다 (예약 저장도 멈춘다)
  function lessonSmsProblem(sid, status, teams, phone) {
    var s = store(sid);
    if (status !== '미입금') return '강습 입금 요청 문자는 예약상태가 미입금일 때만 보낼 수 있습니다.\n예약상태를 미입금으로 바꾸거나 체크를 풀어 주세요.';
    if (!teams) return '강습 팀이 없습니다. 강습을 추가한 뒤 보내 주세요.';
    if (!/^01[016789]\d{7,8}$/.test(digits(phone))) return '휴대폰 번호가 없어 강습 입금 요청 문자를 보낼 수 없습니다.';
    if (!s.sms_sender || !String(s.sms_account || '').trim()) return s.name + ' 문자 발신번호나 입금 계좌가 설정되지 않았습니다 (설정 > 안내 문자).';
    return '';
  }
  // 예약을 저장한 뒤 보낸다. 문자만 실패하면 예약은 그대로 두고 알려 준다 (다시 저장해서 예약이 두 번 생기지 않게)
  async function sendLessonSms(id, row, lessons) {
    var res = await db.rpc('send_staff_sms', { p_ids: [id], p_text: lessonSmsText(row, lessons, store(row.store_id)) });
    if (res.error || !res.data || !res.data.queued) {
      return alert('예약은 저장했지만 강습 입금 요청 문자를 보내지 못했습니다.' + (res.error ? '\n' + res.error.message : ''));
    }
    toast(row.name + '님께 강습 입금 요청 문자를 보냈습니다.');
  }
  // 이미 등록된 예약에서 지금 고른 예약상태로 저장하면 고객에게 나가는 안내 (휴지통 예약은 보내지 않음)
  function changeNotice() {
    return existing && !existing.deleted_at ? statusNotice(currentStore(), existing.deposit_status, field('deposit_status').value) : '';
  }
  function syncNotice() {
    field('deposit_status').className = 'dep ' + depClass(field('deposit_status').value);
    var box = $('#nol-notice', sheet);
    var next = field('deposit_status').value;
    var msg = '';
    var sid = currentStore();
    var notice = changeNotice();
    var send = field('send_notice').checked;
    // 안내 문자 보내기 체크는 늘 보인다. 풀고 저장하면 이번 저장으로 나갈 기본 안내(입금 안내·예약 완료 안내·알림톡)를 보내지 않는다
    $('#notify-row', sheet).hidden = false;
    if (lessonSmsChecked() && next === '미입금') {
      msg = '저장하면 고객에게 강습 입금 요청 문자(강습료 + 예약금 50,000원)가 나갑니다.' + (existing ? '' : ' 계좌를 함께 안내하므로 입금 안내 문자는 따로 보내지 않습니다.');
    } else if (existing) {
      if (notice) msg = send ? '저장하면 고객에게 ' + notice + '가 나갑니다.' : '고객 안내를 보내지 않고 저장합니다.';
    } else if (storeSmsOn(sid) && send) {
      if (next === '미입금') msg = '저장하면 고객에게 입금 안내 문자(계좌 안내)가 나갑니다.';
      if (sendsConfirmSms(sid, null, next)) msg = '저장하면 고객에게 예약 완료 안내 문자가 나갑니다.';
    }
    box.textContent = msg;
    box.hidden = !msg;
    syncLessonSms();
  }
  // [객실 기능 보관] 객실 금액: 요금표로 자동 계산. 직원이 금액을 직접 고치면 그 값을 유지한다.
  // var roomPriceDirty = !!(existing && existing.room_price != null);
  // function syncRoom() {
  //   var counts = {};
  //   ROOM_TYPES.forEach(function (t) { counts[t[0]] = num('room_' + t[0]); });
  //   var start = field('room_check_in').value || field('visit_date').value;
  //   var nights = Math.min(90, Math.max(1, Number(field('room_nights').value) || 1));
  //   var any = counts.silver + counts.gold + counts.royal > 0;
  //   var preview = window.ResortRooms ? ResortRooms.quote(start, nights, { silver: 1, gold: 1, royal: 1 }) : { total: null };
  //   ROOM_TYPES.forEach(function (t) {
  //     $('#room-rate-' + t[0], sheet).textContent = preview.total === null ? '' : '1실 ' + nights + '박 ' + won(preview.nights.reduce(function (s, n) { return s + n.rates[t[0]]; }, 0)) + '원';
  //   });
  //   var q = any && window.ResortRooms ? ResortRooms.quote(start, nights, counts) : { total: null };
  //   var note = $('#room-price-note', sheet);
  //   if (!any) { note.textContent = ''; return; }
  //   if (q.total === null) { note.textContent = '(요금표에 없는 날짜, 직접 입력)'; return; }
  //   // 저장된 금액이 요금표와 같으면 다시 자동 계산으로 돌린다
  //   if (roomPriceDirty && Number(field('room_price').value) === q.total) roomPriceDirty = false;
  //   note.textContent = roomPriceDirty ? '(요금표 ' + won(q.total) + '원, 직접 입력함)' : '(요금표 자동 계산)';
  //   if (!roomPriceDirty) field('room_price').value = q.total;
  // }
  function syncPrice() {
    var date = field('visit_date').value;
    var info = dayInfo(date);
    $('#day-type', sheet).textContent = date ? info.dow + '요일 · ' + info.label : '';
    var keepLegacy = existing && existing.source === 'legacy' && !liftDirty && existing.base_price != null;
    var unit = liftUnitPrices(currentStore(), date);
    var base = keepLegacy ? existing.base_price : liftTotal(readPeople(), unit);
    var adjust = Number(field('adjust_price').value) || 0;
    $('#price-day', sheet).textContent = keepLegacy ? '예전 사이트 금액' : (unit.day === 'weekend' ? '주말·공휴일 단가' : '주중 단가');
    $('#price-base', sheet).textContent = won(base) + '원';
    $('#price-total', sheet).textContent = won(base + adjust) + '원';
    return { base: base, adjust: adjust, unit: unit, keepLegacy: keepLegacy };
  }

  // − + 버튼 (인원 줄은 나중에 추가되므로 form에서 한 번에 받는다)
  form.addEventListener('click', function (e) {
    var b = e.target.closest('.stepper button');
    if (!b) return;
    var input = $('input', b.closest('.stepper'));
    input.value = Math.max(0, (Number(input.value) || 0) + Number(b.dataset.step));
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  // + 추가: 아직 안 쓴 권종으로 한 줄 더
  $('#people-add', sheet).addEventListener('click', function () {
    var used = $all('.people-row [data-p=type]', sheet).map(function (s) { return s.value; });
    var next = PEOPLE_TYPES.find(function (t) { return used.indexOf(t[0]) < 0; }) || PEOPLE_TYPES[0];
    $('#people-rows', sheet).insertAdjacentHTML('beforeend', peopleRowHtml({ type: next[0], adult: 0, child: 0 }));
    liftDirty = true;
    syncPrice();
  });
  $('#people-rows', sheet).addEventListener('click', function (e) {
    if (!e.target.matches('[data-remove-people]')) return;
    e.target.closest('.people-row').remove();
    liftDirty = true;
    syncPrice();
  });
  form.addEventListener('input', function (e) {
    if (e.target.closest('#people-rows')) liftDirty = true;
    // 리프트권 미필요로 바꾸면 그 줄의 통합권은 숨기고 끈다
    if (e.target.matches('[data-p=type]')) {
      var peopleRow = e.target.closest('.people-row');
      peopleRow.classList.toggle('is-none', e.target.value === 'none');
      if (e.target.value === 'none') $('[data-p=comb]', peopleRow).checked = false;
    }
    if (e.target.name === 'deposit_status' || e.target.name === 'send_notice' || e.target.name === 'lesson_sms') syncNotice();
    // [객실 기능 보관]
    // if (e.target.name === 'room_price') roomPriceDirty = e.target.value !== '';
    // if (e.target.name && (e.target.name.indexOf('room_') === 0 || e.target.name === 'visit_date')) syncRoom();
    syncPrice();
  });
  field('store_id').addEventListener('change', function () { syncStore(); lookupCustomer(); });
  field('deposit_status').addEventListener('change', syncNotice);
  field('phone').addEventListener('change', lookupCustomer);
  field('visit_date').addEventListener('change', function () { syncPrice(); lookupCustomer(); });
  var lessonsDirty = false;
  $all('[data-add-lesson]', sheet).forEach(function (b) {
    b.addEventListener('click', function () {
      var k = b.dataset.addLesson.split('|');
      $('#lessons', sheet).insertAdjacentHTML('beforeend', lessonRow({ slot: k[0], sport: k[1], level: 1, people: 1 }));
      lessonsDirty = true;
      syncLessonSms();
    });
  });
  $('#lessons', sheet).addEventListener('click', function (e) {
    if (e.target.matches('[data-remove-lesson]')) { e.target.closest('.lesson-row').remove(); lessonsDirty = true; syncLessonSms(); }
  });
  $('#lessons', sheet).addEventListener('change', function () { lessonsDirty = true; });

  async function lookupCustomer() {
    var box = $('#customer-info', sheet);
    var phone = digits(field('phone').value);
    if (!existing) $('#stay-box', sheet).innerHTML = '';
    if (phone.length < 9) { box.innerHTML = ''; return; }
    var sid = currentStore();
    if (!existing) {
      loadStay({ store_id: sid, phone_norm: phone, name: field('name').value.trim(), phone: field('phone').value, visit_date: field('visit_date').value }, sheet, formChanged);
    }
    var results = await Promise.all([
      db.rpc('phone_store_visits', { p_phone: phone }),
      db.from('reservations').select('id,name,visit_time').eq('store_id', sid).eq('phone_norm', phone).eq('visit_date', field('visit_date').value).is('deleted_at', null),
      db.from('customers').select('store_id,memo').eq('phone_norm', phone).eq('store_id', sid).not('memo', 'is', null)
    ]);
    var counts = results[0].data || [];
    var here = counts.find(function (x) { return x.store_id === sid; });
    var visits = here ? Number(here.visits) : 0;
    var others = counts.filter(function (x) { return x.store_id !== sid; }).map(function (x) { return store(x.store_id).name + ' ' + x.visits + '회'; });
    var dups = (results[1].data || []).filter(function (x) { return !existing || x.id !== existing.id; });
    var memos = (results[2].data || []).map(function (m) { return m.memo; });
    box.innerHTML =
      '<div class="notice info"><span class="loyal ' + loyaltyClass(visits) + '"></span> ' + esc(store(sid).name) + ' ' + loyaltyLabel(visits) +
        (others.length ? ' · 다른 매장 ' + esc(others.join(', ')) : '') +
        (memos.length ? '<br>고객 메모: ' + esc(memos.join(' / ')) : '') + '</div>' +
      (dups.length ? '<div class="notice">같은 날 같은 번호로 예약이 이미 있습니다: ' + esc(dups.map(function (d) { return d.name + ' ' + d.visit_time; }).join(', ')) + '</div>' : '');
  }

  syncStore();
  // syncRoom();   // [객실 기능 보관]
  lookupCustomer();
  // 처음 연 상태를 기억해 두고, 이용 일정에서 다른 날로 넘어갈 때 저장하지 않은 수정이 있는지 확인한다
  var openedForm = JSON.stringify(Array.from(new FormData(form).entries()));
  function formChanged() { return liftDirty || lessonsDirty || JSON.stringify(Array.from(new FormData(form).entries())) !== openedForm; }
  if (existing) {
    loadHistory(existing, sheet);
    loadStay(existing, sheet, formChanged);
  }

  var trashBtn = $('#trash-btn', sheet);
  // 이 고객에게 문자 한 통 (직접 입력하거나 저장 문구 선택, 그 예약 매장 번호로 나감)
  var smsOneBtn = $('#sms-one-btn', sheet);
  if (smsOneBtn) smsOneBtn.addEventListener('click', function () {
    if (formChanged() && !confirm('저장하지 않은 수정 내용이 있습니다. 저장하지 않고 문자 보내기로 넘어갈까요?')) return;
    openSmsSheet([existing], true);
  });
  if (trashBtn) trashBtn.addEventListener('click', async function () {
    if (!confirm(existing.name + ' 예약을 휴지통으로 옮길까요?')) return;
    var res = await db.from('reservations').update({ deleted_at: new Date().toISOString() }).eq('id', existing.id);
    if (res.error) return fail(res.error);
    toast('휴지통으로 옮겼습니다.');
    sheet.close();
  });
  var depBtn = $('#deposit-req-btn', sheet);
  if (depBtn) depBtn.addEventListener('click', async function () {
    if (!confirm('고객에게 입금 요청 안내(알림톡)를 보낼까요? 예약상태는 \'예약 완료(미입금)\'이 됩니다.')) return;
    var res = await db.rpc('request_deposit', { p_ids: [existing.id] });
    if (res.error) return fail(res.error);
    toast(res.data && res.data.queued ? '입금 요청 안내를 보냈습니다.' : '보낼 대상이 아닙니다 (입금 전 예약만 가능).');
    sheet.close();
  });

  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    var name = field('name').value.trim();
    var date = field('visit_date').value;
    if (!name) { field('name').focus(); return toast('이름을 입력해 주세요.'); }
    if (!date) { field('visit_date').focus(); return toast('이용일을 입력해 주세요.'); }
    var sid = currentStore();
    var price = syncPrice();
    var row = {
      store_id: sid, name: name, phone: formatPhone(field('phone').value.trim()), visit_date: date,
      visit_time: field('visit_time').value === '시간 미정' ? '' : field('visit_time').value,
      deposit_status: field('deposit_status').value,
      memo: field('memo').value.trim() || null, admin_memo: field('admin_memo').value.trim() || null,
      adjust_price: price.adjust, base_price: price.base, total_price: price.base + price.adjust
    };
    // 렌탈 인원은 화면에서 뺐다. 저장 내용에 넣지 않으므로 예전 예약의 렌탈 기록은 그대로 남는다.
    Object.assign(row, readPeople());
    // 통합권이 하나라도 있는지 (예전 화면과 목록 표시용)
    row.lift_combined = LIFT_TYPES.some(function (t) { return row[combCol(t[0], 'adult')] + row[combCol(t[0], 'child')] > 0; });
    if (!price.keepLegacy) row.lift_prices = price.unit;
    // 강습: 새 예약이거나 강습을 손댔을 때만 저장 (예전 기록을 그대로 열고 저장하면 바꾸지 않음)
    var lessons = $all('#lessons .lesson-row', sheet).map(function (div) {
      return { slot: $('[data-l=slot]', div).value, sport: $('[data-l=sport]', div).value,
               level: isNolleowa(sid) ? Number($('[data-l=level]', div).value) : 1,
               people: Math.min(5, Math.max(1, Number($('[data-l=people]', div).value) || 1)) };
    });
    if (!existing || lessonsDirty) {
      row.lessons = lessons;
      row.lesson = isNolleowa(sid) ? null : (lessons.map(function (l) { return lessonLabel(l, false); }).join(', ') || null);
    }
    // 국가대표 강습 입금 요청 문자: 미입금 상태가 아니거나 보낼 수 없으면 경고하고 저장하지 않는다
    var lessonSms = lessonSmsChecked();
    if (lessonSms) {
      var problem = lessonSmsProblem(sid, row.deposit_status, lessons.length, row.phone);
      if (problem) return alert(problem);
    }
    // [객실 기능 보관] 객실 칸 저장
    // ROOM_TYPES.forEach(function (t) { row['room_' + t[0]] = num('room_' + t[0]); });
    // var hasRoom = row.room_silver + row.room_gold + row.room_royal > 0;
    // row.room_check_in = hasRoom ? (field('room_check_in').value || date) : null;
    // row.room_nights = Math.min(90, Math.max(1, Number(field('room_nights').value) || 1));
    // row.room_price = hasRoom && field('room_price').value !== '' ? Number(field('room_price').value) : null;
    // row.room_paid = hasRoom && field('room_paid').checked;
    var cancelled = row.deposit_status === '취소';
    var btn = $('button[type=submit]', sheet);
    btn.disabled = true;
    var savedId = existing ? existing.id : null;
    try {
      if (existing) {
        // 상태를 바꿔 고객 안내가 나가는 저장: '고객에게 안내 문자 보내기' 체크를 풀었으면 안내 없이 저장한다
        var notice = changeNotice();
        var quiet = !!notice && !field('send_notice').checked;
        var toTrash = cancelled && !existing.deleted_at;
        var sendText = notice && !quiet ? '저장하면 고객에게 ' + notice + '가 ' : '';
        if (toTrash && !confirm((sendText ? sendText + '나가고, ' : '') + '예약은 휴지통으로 옮겨집니다. 취소할까요?')) return;
        if (!toTrash && sendText && !confirm(sendText + '나갑니다. 저장할까요?')) return;
        var upd = await saveReservation(existing.id, row, quiet, toTrash);
        if (upd.error) throw upd.error;
        if (existing.source === 'legacy' && liftDirty) await db.from('reservation_items').delete().eq('reservation_id', existing.id);
        toast((cancelled ? '취소해서 휴지통으로 옮겼습니다.' : '저장했습니다.') + (quiet ? ' (안내 보내지 않음)' : ''));
      } else {
        var dup = await db.from('reservations').select('id').eq('store_id', sid).eq('phone_norm', digits(row.phone)).eq('visit_date', date).is('deleted_at', null);
        if (digits(row.phone) && dup.data && dup.data.length && !confirm('같은 날 같은 전화번호 예약이 이미 있습니다. 그래도 등록할까요?')) return;
        row.source = r.source || 'staff';
        row.homepage_url = r.homepage_url || null;
        row.checked_at = new Date().toISOString();
        row.checked_by = state.me.name;
        // 강습 입금 요청 문자에 계좌가 들어가므로 그때는 입금 안내 문자를 따로 보내지 않는다
        var silent = (isNolleowa(sid) || storeSmsOn(sid)) && (!field('send_notice').checked || lessonSms);
        // 등록 뒤 확인 창에 적을 고객 안내
        var noticeText = '보내지 않음';
        if (cancelled) noticeText = '보내지 않음 (취소로 등록해 휴지통에 넣음)';
        else if (lessonSms) noticeText = '강습 입금 요청 문자';
        else if (silent) noticeText = '보내지 않음 (체크 해제)';
        else if (isNolleowa(sid)) noticeText = '예약 접수 안내(알림톡)' + (row.deposit_status === '예약 완료' ? ' · 예약 확정 안내(알림톡)' : '');
        else if (storeSmsOn(sid) && row.deposit_status === '미입금') noticeText = '입금 안내 문자(계좌 안내)';
        else if (storeSmsOn(sid) && sendsConfirmSms(sid, null, row.deposit_status)) noticeText = '예약 완료 안내 문자';
        var saved;
        if (cancelled) {
          // 처음부터 취소로 등록하면 바로 휴지통에 넣는다 (고객 알림 없음)
          row.deleted_at = new Date().toISOString();
          var insC = await db.from('reservations').insert(row).select('*').single();
          if (insC.error) throw insC.error;
          saved = insC.data;
        } else if (silent) {
          // 휴지통 상태로 저장하면 알림이 나가지 않는다. 바로 꺼낸다 (놀러와 관리자와 같은 방식).
          row.deleted_at = new Date().toISOString();
          var ins = await db.from('reservations').insert(row).select('*').single();
          if (ins.error) throw ins.error;
          savedId = ins.data.id;
          var back = await db.from('reservations').update({ deleted_at: null }).eq('id', ins.data.id);
          if (back.error) throw back.error;
          saved = Object.assign(ins.data, { deleted_at: null });
        } else {
          var ins2 = await db.from('reservations').insert(row).select('*').single();
          if (ins2.error) throw ins2.error;
          saved = ins2.data;
          savedId = saved.id;
        }
        toast(store(sid).name + ' ' + name + ' 예약을 등록했습니다.');
        if (date < state.from || date > state.to) { state.from = date; state.to = date; }
        // 다른 매장 탭을 보고 있었으면 등록한 매장 탭으로 옮겨 바로 보이게 한다
        if (state.storeFilter !== 'all' && String(state.storeFilter) !== String(sid)) {
          state.storeFilter = String(sid);
          localStorage.setItem('storeFilter', state.storeFilter);
          renderStoreTabs();
        }
      }
      if (lessonSms) await sendLessonSms(savedId, row, lessons);
      sheet.close();
      // 새 예약: 저장된 내용을 한 번 더 보여 주어 직원이 잘 들어갔는지 확인하게 한다
      if (saved) showSavedSummary(saved, noticeText);
    } catch (err) {
      fail(err);
    } finally {
      btn.disabled = false;
    }
  });
}

var FIELD_LABEL = {
  name: '이름', phone: '전화', visit_date: '이용일', visit_time: '도착시간', deposit_status: '예약상태', memo: '요청사항', admin_memo: '직원 메모',
  lift_3h_adult: '3시간 대인', lift_3h_child: '3시간 소인', lift_4h_adult: '4시간 대인', lift_4h_child: '4시간 소인', lift_6h_adult: '6시간 대인', lift_6h_child: '6시간 소인',
  nolift_adult: '리프트권 미필요 대인', nolift_child: '리프트권 미필요 소인', lift_combined: '통합권',
  comb_3h_adult: '3시간 통합권 대인', comb_3h_child: '3시간 통합권 소인', comb_4h_adult: '4시간 통합권 대인', comb_4h_child: '4시간 통합권 소인',
  comb_6h_adult: '6시간 통합권 대인', comb_6h_child: '6시간 통합권 소인',
  equip_normal: '장비', cloth_normal: '의류', equip_premium: '프리미엄 장비', cloth_premium: '프리미엄 의류', helmet_count: '헬멧', goggle_count: '고글', visor_count: '바이저',
  lesson: '강습', lessons: '강습', lesson_paid: '강습료 입금', total_price: '합계', adjust_price: '증감', checked_at: '확인', deleted_at: '휴지통',
  room_silver: '실버 객실', room_gold: '골드 객실', room_royal: '로얄 객실', room_check_in: '숙박 시작일', room_nights: '숙박 박수', room_price: '객실 금액', room_paid: '객실료 입금'
};
var LOG_HIDDEN = ['phone_norm', 'base_price', 'lift_prices', 'checked_by', 'status', 'cancelled_at', 'cancelled_by', 'helmet_own'];

// 새 예약을 등록한 뒤 저장된 내용을 창으로 보여 준다. '수정하기'를 누르면 그 예약을 바로 연다.
function showSavedSummary(r, noticeText) {
  var people = reservationLines(r, { items: {}, visits: {} }).map(function (l) { return l.label + ' ' + peopleText(l.adult, l.child); });
  if (r.nolift_adult || r.nolift_child) people.push('리프트권 미필요 ' + peopleText(r.nolift_adult, r.nolift_child));
  var items = [
    ['매장', store(r.store_id).name],
    ['이름', r.name],
    ['전화', formatPhone(r.phone) || '없음'],
    ['이용일', dateLabel(r.visit_date) + ' · ' + dayInfo(r.visit_date).label],
    ['도착시간', r.visit_time || '미정'],
    ['인원', people.join('\n') || '없음'],
    ['강습', lessonText(r) || '없음'],
    ['예약상태', r.deposit_status],
    ['요청사항', r.memo],
    ['직원 메모', r.admin_memo],
    ['고객 안내', noticeText]
  ].filter(function (it) { return it[1]; });
  var dlg = $('#done-dialog');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'done-dialog';
    dlg.className = 'ask done';
    document.body.appendChild(dlg);
  }
  dlg.innerHTML = '<form method="dialog"><h2>예약 등록 완료</h2>' +
    '<dl class="done-list">' + items.map(function (it) {
      return '<dt>' + esc(it[0]) + '</dt><dd' + (it[0] === '예약상태' ? ' class="dep ' + depClass(it[1]) + '"' : '') + '>' + esc(it[1]) + '</dd>';
    }).join('') + '</dl>' +
    '<div class="ask-foot">' + (r.deleted_at ? '' : '<button class="btn" value="edit">수정하기</button>') +
      '<button class="btn primary" value="ok" autofocus>확인</button></div></form>';
  dlg.returnValue = '';
  dlg.showModal();
  dlg.addEventListener('close', function () { if (dlg.returnValue === 'edit') openEditor(r, null); }, { once: true });
}

// 예약 이력: 예약 수정 화면 맨 위에 같은 고객(같은 매장·같은 번호)의 예약을 늘 보여 준다 (이용일 최근순, 최대 12건).
// 날짜를 이어서 예약했으면 (예: 25·26·27일) 그 기간을 제목에 적고 해당 줄을 표시한다. 다른 예약을 누르면 그 예약을 연다.
// 새 예약(r.id 없음)이면 그 고객의 이 매장 예약을 보여 주고, 등록하려는 날짜와 이어지는 예약이 있으면 연속 이용으로 표시한다.
var HISTORY_LIMIT = 12;
async function loadStay(r, sheet, formChanged) {
  var box = $('#stay-box', sheet);
  if (!box || !r.phone_norm) return;
  var isNew = !r.id;
  var res = await db.from('reservations').select('*', { count: 'exact' }).eq('store_id', r.store_id).eq('phone_norm', r.phone_norm).is('deleted_at', null)
    .order('visit_date', { ascending: false }).order('visit_time').limit(HISTORY_LIMIT);
  if (res.error) return console.warn(res.error);
  var list = res.data;
  // 오래된 예약을 열었으면 최근 12건에 없을 수 있으니 보고 있는 예약도 넣는다
  if (!isNew && !list.some(function (x) { return x.id === r.id; })) list = list.concat([r]);
  var dates = Array.from(new Set(list.map(function (x) { return x.visit_date; }).concat([r.visit_date]))).sort();
  var at = dates.indexOf(r.visit_date);
  var first = at, last = at;
  while (first > 0 && daysBetween(dates[first - 1], dates[first]) === 1) first--;
  while (last < dates.length - 1 && daysBetween(dates[last], dates[last + 1]) === 1) last++;
  var days = last - first + 1;
  var sameDay = list.filter(function (x) { return x.visit_date === r.visit_date; }).length;
  var extras = await loadExtras(list);
  if (!box.isConnected) return;
  var total = Math.max(res.count || 0, list.length);
  var emptyNote = isNew ? (list.length ? '' : '이 매장 예약 기록이 없습니다.') : (list.length === 1 ? '이 매장의 다른 예약이 없습니다.' : '');
  box.innerHTML = '<section class="panel stay"><h3>예약 이력 <span class="stay-range">' + esc(store(r.store_id).name) + ' ' + total + '건' +
      (days > 1 ? ' · 연속 이용 ' + esc(dateLabel(dates[first])) + ' ~ ' + esc(dateLabel(dates[last])) + ' (' + days + '일)' : sameDay > 1 ? ' · 같은 날 ' + sameDay + '건' : '') + '</span></h3>' +
    '<div class="stay-list">' + list.map(function (x) {
      var here = x.id === r.id;
      var inStay = days > 1 && x.visit_date >= dates[first] && x.visit_date <= dates[last];
      // 지난 시즌처럼 반년 넘게 떨어진 예약은 연도를 붙인다 (예: 25년 12월 20일)
      var yearMark = Math.abs(daysBetween(r.visit_date, x.visit_date)) > 180 ? x.visit_date.slice(2, 4) + '년 ' : '';
      return '<button type="button" class="stay-row' + (here ? ' current' : '') + (inStay ? ' in-stay' : '') + (isCancelled(x) ? ' cancelled' : '') + '" data-stay-id="' + esc(x.id) + '"' + (here ? ' aria-current="true"' : '') + '>' +
        '<span class="stay-when"><span class="stay-date' + (dayInfo(x.visit_date).weekend ? ' weekend' : '') + '">' + esc(yearMark + dateLabel(x.visit_date)) + '</span>' +
          '<span class="stay-time">' + esc(x.visit_time || '미정') + '</span>' + (here ? '<span class="stay-here">보는 중</span>' : '') + '</span>' +
        '<span class="stay-items">' + (itemChips(x, extras).join('') || '<span class="muted">항목 없음</span>') + '</span>' +
        '<span class="dep ' + depClass(x.deposit_status) + '">' + esc(x.deposit_status) + '</span>' +
      '</button>';
    }).join('') + '</div>' +
    (emptyNote ? '<p class="muted">' + emptyNote + '</p>' : '') +
    (total > list.length ? '<p class="muted">최근 ' + HISTORY_LIMIT + '건만 보여 줍니다.</p>' : '') +
    '<button type="button" class="btn small" id="stay-all">이 고객 전체 예약 내역</button></section>';
  function leaveOk(where) {
    return !formChanged() || confirm('저장하지 않은 수정 내용이 있습니다. 저장하지 않고 ' + where + '(으)로 넘어갈까요?');
  }
  $all('[data-stay-id]', box).forEach(function (b) {
    b.addEventListener('click', function () {
      var target = list.find(function (x) { return x.id === b.dataset.stayId; });
      if (target.id === r.id || !leaveOk(dateLabel(target.visit_date) + ' 예약')) return;
      openEditor(target, null);
    });
  });
  $('#stay-all', box).addEventListener('click', function () {
    if (!leaveOk('전체 예약 내역')) return;
    openCustomer({ name: r.name, phone: r.phone, phone_norm: r.phone_norm, store_id: r.store_id });
  });
}

async function loadHistory(r, sheet) {
  var jobs = [
    db.from('reservation_logs').select('*').eq('reservation_id', r.id).order('created_at', { ascending: false }).limit(50),
    db.from('staff_messages').select('body,status,error,sent_by,created_at').eq('reservation_id', r.id).order('created_at', { ascending: false }).limit(20)
  ];
  if (isNolleowa(r.store_id) || storeSmsOn(r.store_id)) jobs.push(db.from('reservation_notifications').select('kind,status,error,updated_at').eq('reservation_id', r.id));
  var results = await Promise.all(jobs);
  var logs = results[0].data || [];
  var KIND = { received: isNolleowa(r.store_id) ? '접수 안내' : '입금 안내', deposit_request: '입금 요청', confirmed: isNolleowa(r.store_id) ? '확정 안내' : '예약 완료 안내', cancelled: '취소 안내' };
  var STATUS = { pending: '발송 대기', sending: '발송 중', sent: '발송 완료', failed: '발송 실패', skipped: '보내지 않음' };
  var notices = (results[2] && results[2].data || []).map(function (n) {
    return '<div>' + esc(KIND[n.kind] || n.kind) + ': <b>' + esc(STATUS[n.status] || n.status) + '</b> <span class="muted">' + esc(new Date(n.updated_at).toLocaleString('ko-KR')) + '</span>' + (n.error ? ' ' + esc(n.error) : '') + '</div>';
  }).join('');
  var staffSms = (results[1].data || []).map(function (m) {
    return '<div>선택 문자: <b>' + esc(STATUS[m.status] || m.status) + '</b> ' + esc(m.sent_by || '') + ' <span class="muted">' + esc(new Date(m.created_at).toLocaleString('ko-KR')) + '</span>' +
      (m.error ? ' ' + esc(m.error) : '') + '<br><span class="muted">' + esc(m.body) + '</span></div>';
  }).join('');
  var lines = logs.map(function (l) {
    var c = l.changes || {};
    // 강습은 글자(lesson)와 팀 목록(lessons)이 함께 바뀌어 기록된다. 글자가 함께 바뀌었으면 글자만 보여 주고,
    // 팀 목록만 바뀐 기록(놀러와, 레벨만 바꾼 경우)은 팀 목록을 '야간스키 Lv1 2명' 같은 글자로 바꿔 보여 준다
    var changes = Object.keys(c).filter(function (k) { return LOG_HIDDEN.indexOf(k) < 0 && !(k === 'lessons' && c.lesson); }).map(function (k) {
      var v = c[k];
      function show(x) {
        if (k === 'lessons' && Array.isArray(x)) x = nolLessons({ lessons: x }).map(function (t) { return lessonLabel(t, true); }).join(', ');
        return x == null || x === '' ? '없음' : (typeof x === 'object' ? JSON.stringify(x) : String(x));
      }
      if (k === 'checked_at' || k === 'deleted_at') return (FIELD_LABEL[k] || k);
      return (FIELD_LABEL[k] || k) + ' ' + show(v[0]) + ' → ' + show(v[1]);
    }).join(', ');
    return '<div><b>' + esc(l.action) + '</b> ' + esc(l.actor || '') + ' <span class="muted">' + esc(new Date(l.created_at).toLocaleString('ko-KR')) + '</span>' + (changes ? '<br>' + esc(changes) : '') + '</div>';
  }).join('');
  var meta = '<div class="muted">등록: ' + esc(r.created_by || '') + ' ' + esc(new Date(r.created_at).toLocaleString('ko-KR')) +
    (r.checked_by ? ' · 확인: ' + esc(r.checked_by) : '') + (r.legacy_reserve_seq ? ' · 예전 예약번호 ' + r.legacy_reserve_seq : '') + '</div>';
  $('#history', sheet).innerHTML = meta + (notices || staffSms ? '<div><b>고객 안내</b></div>' + notices + staffSms : '') + (lines || '<div class="muted">수정 기록이 없습니다.</div>');
}

// ---------- 설정 ----------
async function renderSettings() {
  var main = $('#main');
  var admin = state.me.is_admin;
  main.innerHTML = '<div class="settings-grid">' +
    '<section class="panel"><h3>내 계정</h3><div>' + esc(state.me.name) + ' <span class="muted">(' + esc(state.me.login_id) + ')</span> · ' +
      esc(state.me.all_stores ? '전체 매장' : state.me.store_ids.map(function (id) { return store(id).name; }).join(', ')) + (admin ? ' · 관리자' : '') + '</div>' +
      '<form id="pw-form" class="grid2"><label>새 비밀번호<input type="password" name="pw" minlength="6" autocomplete="new-password"></label>' +
      '<label>새 비밀번호 확인<input type="password" name="pw2" minlength="6" autocomplete="new-password"></label></form>' +
      '<div class="checks"><button class="btn" id="pw-save">비밀번호 변경</button><button class="btn danger" id="logout-btn">로그아웃</button></div></section>' +
    '<section class="panel"><h3>리프트권 단가 <span class="muted">(네 매장 공통 · 예약 등록 때 자동 계산)</span></h3><div id="price-box"></div></section>' +
    (admin ? '<section class="panel"><h3>직원 관리</h3><div id="staff-box">불러오는 중...</div><button class="btn" id="staff-add">+ 직원 추가</button></section>' : '') +
    (admin ? '<section class="panel"><h3>안내 문자 <span class="muted">(국가대표·스카이·초이스 · 미입금으로 등록하면 입금 안내, 미입금에서 예약 완료·부분입금·Npay로 바꾸면 예약 완료 안내 · 스카이는 예약 완료로 등록할 때도)</span></h3><div id="sms-box"></div></section>' : '') +
    (admin ? '<section class="panel"><h3>저장 문구 <span class="muted">(선택 문자 보내기에서 골라 쓰는 문구 · {이름}·{이용일}·{매장}은 고객마다 바뀜)</span></h3><div id="tpl-box">불러오는 중...</div><button class="btn" id="tpl-add">+ 문구 추가</button></section>' : '') +
    '<section class="panel"><h3>휴지통</h3><div class="checks"><button class="btn" id="open-trash">휴지통 열기</button>' +
      '<span class="muted">취소하거나 지운 예약 (30일이 지나면 자동 삭제)</span></div></section>' +
    '<section class="panel"><h3>공휴일 <span class="muted">(주말 요금 적용, 놀러와 관리자 화면에서 편집)</span></h3><div class="muted">' +
      Object.keys(state.holidays).sort().filter(function (d) { return d >= todayKST(); }).slice(0, 12).map(function (d) { return esc(d + ' ' + state.holidays[d]); }).join(' · ') + '</div></section>' +
  '</div>';
  $('#logout-btn').addEventListener('click', logout);
  $('#open-trash').addEventListener('click', function () { setView('trash'); });
  $('#pw-save').addEventListener('click', async function () {
    var f = $('#pw-form');
    if (f.pw.value.length < 6) return toast('비밀번호는 6자 이상이어야 합니다.');
    if (f.pw.value !== f.pw2.value) return toast('두 비밀번호가 다릅니다.');
    var res = await db.auth.updateUser({ password: f.pw.value });
    if (res.error) return fail(res.error);
    f.reset();
    toast('비밀번호를 바꿨습니다.');
  });
  renderPrices(admin);
  if (admin) {
    $('#staff-add').addEventListener('click', function () { openStaff(null); });
    renderStaffList();
    renderStoreSms();
    $('#tpl-add').addEventListener('click', function () { openTemplate(null); });
    renderTemplates();
  }
}

// 저장 문구 목록 (관리자). 누르면 고치거나 지울 수 있다.
async function renderTemplates() {
  var box = $('#tpl-box');
  var res = await db.from('sms_templates').select('*').order('sort_order').order('id');
  if (res.error) return fail(res.error);
  if (!box.isConnected) return;
  var list = res.data || [];
  box.innerHTML = list.length ? '<table class="data-table"><tbody>' + list.map(function (t, i) {
    return '<tr class="cust-row" data-i="' + i + '"><td><b>' + esc(t.title) + '</b></td><td class="wrap-cell muted">' + esc(t.body) + '</td></tr>';
  }).join('') + '</tbody></table>' : '<p class="muted">저장한 문구가 없습니다.</p>';
  $all('tr[data-i]', box).forEach(function (tr) { tr.addEventListener('click', function () { openTemplate(list[Number(tr.dataset.i)]); }); });
}
function openTemplate(t) {
  var sheet = openSheet(
    '<form id="tpl-form"><div class="sheet-head"><h2>' + (t ? '저장 문구 고치기' : '저장 문구 추가') + '</h2><button type="button" class="btn" data-close>닫기</button></div>' +
    '<div class="sheet-body"><section class="panel">' +
      '<label>이름<input name="title" required value="' + esc(t ? t.title : '') + '" placeholder="예: 우천 안내"></label>' +
      '<label>내용<textarea name="body" rows="8" maxlength="1000" required>' + esc(t ? t.body : '') + '</textarea></label>' +
      '<p class="muted">{이름}·{이용일}·{매장}을 넣으면 고객마다 바뀝니다.</p>' +
    '</section></div>' +
    '<div class="sheet-foot">' + (t ? '<button type="button" class="btn danger" id="tpl-del">삭제</button>' : '') +
      '<span class="spacer"></span><button type="submit" class="btn primary">저장</button></div></form>');
  var form = $('#tpl-form', sheet);
  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    var row = { title: form.title.value.trim(), body: form.body.value.trim(), updated_by: state.me.name, updated_at: new Date().toISOString() };
    if (!row.title || !row.body) return toast('이름과 내용을 입력하세요.');
    var res = t ? await db.from('sms_templates').update(row).eq('id', t.id) : await db.from('sms_templates').insert(row);
    if (res.error) return fail(res.error);
    sheet.close();
    toast('저장 문구를 저장했습니다.');
    renderTemplates();
  });
  var del = $('#tpl-del', sheet);
  if (del) del.addEventListener('click', async function () {
    if (!confirm('\'' + t.title + '\' 문구를 지울까요?')) return;
    var res = await db.from('sms_templates').delete().eq('id', t.id);
    if (res.error) return fail(res.error);
    sheet.close();
    renderTemplates();
  });
}

// 매장별 안내 문자 설정. 발신번호는 솔라피에 등록된 번호만 쓸 수 있고, 비워 두면 그 매장은 문자를 보내지 않는다.
// 입금 계좌를 비워 두면 미입금 안내는 보내지 않고 확정 안내만 보낸다.
function renderStoreSms() {
  var box = $('#sms-box');
  box.innerHTML = '<p class="muted">발신번호는 솔라피에 등록한 번호만 넣으세요. 비워 두면 그 매장은 문자를 보내지 않습니다. 입금 계좌가 비어 있으면 미입금 안내는 보내지 않습니다.</p>' +
    [1, 2, 3].map(function (id) {
      var s = store(id);
      return '<form class="sms-store" data-store="' + id + '"><h4>' + esc(s.name) + ' <span class="tag ' + (s.sms_sender ? 'on' : '') + '">' + (s.sms_sender ? '문자 켜짐' : '문자 꺼짐') + '</span></h4>' +
        '<div class="grid2"><label>발신번호<input name="sender" inputmode="tel" value="' + esc(formatPhone(s.sms_sender || '')) + '" placeholder="솔라피 등록 후 입력"></label>' +
        '<label>문의 번호<input name="contact" value="' + esc(s.sms_contact || '') + '"></label></div>' +
        '<label>입금 계좌 (줄바꿈 가능)<textarea name="account" rows="2">' + esc(s.sms_account || '') + '</textarea></label>' +
        '<label>매장 위치<input name="address" value="' + esc(s.sms_address || '') + '"></label>' +
        '<button class="btn" type="submit">' + esc(s.name) + ' 저장</button></form>';
    }).join('');
  $all('.sms-store', box).forEach(function (f) {
    f.addEventListener('submit', async function (e) {
      e.preventDefault();
      var id = Number(f.dataset.store);
      var args = { p_store: id, p_sender: digits(f.sender.value), p_account: f.account.value, p_address: f.address.value, p_contact: f.contact.value };
      var res = await db.rpc('admin_save_store_sms', args);
      if (res.error) return fail(res.error);
      var s = state.storeById[id];
      s.sms_sender = args.p_sender || null;
      s.sms_account = args.p_account.trim() || null;
      s.sms_address = args.p_address.trim() || null;
      s.sms_contact = args.p_contact.trim() || null;
      toast(s.name + ' 안내 문자 설정을 저장했습니다.');
      renderStoreSms();
    });
  });
}

// 리프트권 단가는 네 매장이 같다. 표 하나로 보여 주고 저장하면 모든 매장에 같은 값을 넣는다.
function renderPrices(editable) {
  var box = $('#price-box');
  var refStore = state.stores[0].id;
  var html = '<table class="data-table price-table"><thead><tr><th>권종</th><th>주중 대인</th><th>주중 소인</th><th>주말·공휴일 대인</th><th>주말·공휴일 소인</th></tr></thead><tbody>';
  LIFT_TYPES.forEach(function (t) {
    html += '<tr><td>' + t[1] + '</td>';
    ['weekday', 'weekend'].forEach(function (day) {
      var p = state.prices[refStore + '|' + t[0] + '|' + day] || { adult_price: 0, child_price: 0 };
      ['adult_price', 'child_price'].forEach(function (k) {
        html += '<td class="num">' + (editable
          ? '<input class="num" inputmode="numeric" data-price="' + t[0] + '|' + day + '|' + k + '" value="' + won(p[k]) + '">'
          : won(p[k])) + '</td>';
      });
    });
    html += '</tr>';
  });
  html += '</tbody></table>' + (editable ? '<button class="btn" id="price-save">단가 저장 (네 매장 공통)</button>' : '');
  box.innerHTML = html;
  if (!editable) return;
  $('#price-save').addEventListener('click', async function () {
    var base = {};
    $all('[data-price]', box).forEach(function (input) {
      var k = input.dataset.price.split('|');
      var key = k[0] + '|' + k[1];
      base[key] = base[key] || { lift_type: k[0], day_type: k[1] };
      base[key][k[2]] = Number(digits(input.value)) || 0;
    });
    var now = new Date().toISOString();
    var list = [];
    state.stores.forEach(function (s) {
      Object.keys(base).forEach(function (key) {
        list.push({ store_id: s.id, lift_type: base[key].lift_type, day_type: base[key].day_type,
                    adult_price: base[key].adult_price, child_price: base[key].child_price, updated_at: now });
      });
    });
    var res = await db.from('ticket_prices').upsert(list, { onConflict: 'store_id,lift_type,day_type' });
    if (res.error) return fail(res.error);
    list.forEach(function (p) { state.prices[p.store_id + '|' + p.lift_type + '|' + p.day_type] = p; });
    renderPrices(true);
    toast('리프트권 단가를 저장했습니다 (네 매장 공통).');
  });
}


async function renderStaffList() {
  var res = await db.from('staff').select('*').order('created_at');
  if (res.error) return fail(res.error);
  state.staffList = res.data;
  $('#staff-box').innerHTML = '<table class="data-table"><thead><tr><th>이름</th><th>아이디</th><th>매장</th><th class="hide-m">권한</th><th>상태</th></tr></thead><tbody>' +
    res.data.map(function (s, i) {
      return '<tr class="cust-row" data-i="' + i + '"><td>' + esc(s.name) + '</td><td>' + esc(s.login_id) + '</td><td>' +
        esc(s.all_stores ? '전체' : s.store_ids.map(function (id) { return store(id).name; }).join(', ')) + '</td><td class="hide-m">' + (s.is_admin ? '관리자' : '직원') + '</td><td>' +
        (s.active ? '사용' : '<span class="muted">중지</span>') + '</td></tr>';
    }).join('') + '</tbody></table>';
  $all('#staff-box .cust-row').forEach(function (tr) { tr.addEventListener('click', function () { openStaff(state.staffList[Number(tr.dataset.i)]); }); });
}

function openStaff(s) {
  var isNew = !s;
  s = s || { name: '', login_id: '', all_stores: true, store_ids: [], is_admin: false, active: true };
  var sheet = openSheet(
    '<form id="staff-form">' +
    '<div class="sheet-head"><h2>' + (isNew ? '직원 추가' : '직원 수정') + '</h2><button type="button" class="btn" data-close>닫기</button></div>' +
    '<div class="sheet-body"><section class="panel">' +
      '<div class="grid2"><label>이름<input name="name" required value="' + esc(s.name) + '"></label>' +
      '<label>아이디 (영문 소문자·숫자)<input name="login_id" autocomplete="off" value="' + esc(s.login_id) + '"' + (isNew ? '' : ' disabled') + '></label></div>' +
      '<label>' + (isNew ? '비밀번호 (6자 이상)' : '새 비밀번호 (바꿀 때만 입력)') + '<input name="password" type="text" autocomplete="off"></label>' +
      '<div><div class="muted">매장 권한</div><div class="checks">' +
        '<label><input type="checkbox" name="all_stores"' + (s.all_stores ? ' checked' : '') + '> 전체</label>' +
        state.stores.map(function (st) {
          return '<label><input type="checkbox" name="store" value="' + st.id + '"' + (s.store_ids.indexOf(st.id) >= 0 ? ' checked' : '') + '> ' + esc(st.name) + '</label>';
        }).join('') +
      '</div></div>' +
      '<div class="checks"><label><input type="checkbox" name="is_admin"' + (s.is_admin ? ' checked' : '') + '> 관리자 (직원 관리·단가 수정)</label>' +
      '<label><input type="checkbox" name="active"' + (s.active ? ' checked' : '') + '> 사용</label></div>' +
      '<p class="error" id="staff-error" role="alert"></p>' +
    '</section></div>' +
    '<div class="sheet-foot"><span class="spacer"></span><button type="submit" class="btn primary">저장</button></div></form>');
  var f = $('#staff-form', sheet);
  function syncAll() { $all('input[name=store]', f).forEach(function (c) { c.disabled = f.all_stores.checked; }); }
  f.all_stores.addEventListener('change', syncAll);
  syncAll();
  f.addEventListener('submit', async function (e) {
    e.preventDefault();
    var stores = $all('input[name=store]:checked', f).map(function (c) { return Number(c.value); });
    if (!f.all_stores.checked && !stores.length) { $('#staff-error').textContent = '매장을 하나 이상 선택해 주세요.'; return; }
    var res = await db.rpc('admin_save_staff', {
      p_user_id: isNew ? null : s.user_id, p_login_id: f.login_id.value, p_name: f.name.value, p_password: f.password.value || null,
      p_all_stores: f.all_stores.checked, p_store_ids: stores, p_is_admin: f.is_admin.checked, p_active: f.active.checked
    });
    if (res.error) { $('#staff-error').textContent = res.error.message; return; }
    toast('직원 정보를 저장했습니다.');
    sheet.close();
    renderSettings();
  });
}

// ---------- 시작 ----------
(async function init() {
  var session = (await db.auth.getSession()).data.session;
  var last = Number(localStorage.getItem('lastActivity') || 0);
  if (session && !autoLogin() && last && Date.now() - last > IDLE_LOGOUT_MS) {
    await db.auth.signOut({ scope: 'local' });
    session = null;
  }
  if (session) await startApp().catch(function (err) { fail(err); showLogin(); });
  else showLogin();
})();




