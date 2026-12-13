// 홈페이지 예약글 → 예약사이트 "새 예약" 링크
// kgrc_check.mjs가 출력한 글 하나(JSON)를 받아, 내용이 채워진 예약사이트 주소를 만든다.
// 사용법 (카톡 알림 자동화에서):
//   node reservation-link.mjs '<kgrc_check 결과의 글 하나 JSON>'
//   → https://akico99.github.io/muju-reservation/#new?store=choice&name=...
// 이 링크를 카톡 알림의 "예약사이트에 등록" 버튼 주소로 쓴다. 예약은 직원이 화면에서 확인하고 저장할 때만 들어간다.

const SITE = 'https://akico99.github.io/muju-reservation/';

// "4시간 / 대인 : 4 명 / 소인 : 0 명" → { hours: '4', adult: 4, child: 0 }
function parseLift(text) {
  const m = String(text || '').match(/(\d)\s*시간[\s\S]*?대인\s*:\s*(\d*)[\s\S]*?소인\s*:\s*(\d*)/);
  return m ? { hours: m[1], adult: Number(m[2]) || 0, child: Number(m[3]) || 0 } : null;
}
// "4 명" 또는 "스키 : 2 명 / 보드 : 2 명" → 4
function sumPeople(text) {
  return (String(text || '').match(/\d+(?=\s*명)/g) || []).reduce((s, n) => s + Number(n), 0);
}

export function reservationLink(post) {
  const f = post.fields || {};
  const params = new URLSearchParams();
  params.set('store', post.shop);
  // 국가대표 예약글은 '예약자명' 칸에 제목이 들어가고 실제 이름은 '입금자명'에 있다
  const name = post.shop === 'national' ? (f['입금자명'] || f['예약자명']) : (f['예약자명'] || f['입금자명']);
  if (name) params.set('name', name);
  if (f['연락처']) params.set('phone', f['연락처']);
  const date = (f['이용예정일'] || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) params.set('date', date);
  const hour = (f['방문예정시간'] || f['이용예정시간'] || '').match(/\d{1,2}/);
  if (hour) params.set('time', hour[0].padStart(2, '0') + ':00');
  const lift = parseLift(f['리프트권']);
  if (lift) {
    if (lift.adult) params.set('l' + lift.hours + 'a', lift.adult);
    if (lift.child) params.set('l' + lift.hours + 'c', lift.child);
  }
  const equip = sumPeople(f['장비렌탈']);
  const cloth = sumPeople(f['의류렌탈']);
  if (equip) params.set('eq', equip);
  if (cloth) params.set('cl', cloth);
  const memo = [f['기타사항'], post.content].filter((t) => t && t.trim() && !/전달하실 말씀/.test(t)).join('\n').slice(0, 900);
  if (memo) params.set('memo', memo);
  params.set('src', 'homepage');
  if (post.url) params.set('url', post.url);
  return SITE + '#new?' + params.toString();
}

if (process.argv[2]) {
  console.log(reservationLink(JSON.parse(process.argv[2])));
}

