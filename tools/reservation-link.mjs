// 홈페이지 예약글 → 예약사이트 "새 예약" 링크
// 원래 PC의 카톡 알림 폴더(ㅊㅇㅅ)에 kgrc_check.mjs, kgrc_kakao.mjs와 함께 둔다.
//  - kgrc_check.mjs가 예약확인 글을 찾으면 링크를 만들어 reservation_links.json에 적어 둔다.
//  - kgrc_kakao.mjs가 그 글 알림을 보낼 때 "게시글 열기" 버튼 대신 "예약사이트에 바로 등록" 버튼을 단다.
// 버튼을 누르면 예약사이트가 "새 접수"로 바로 저장한다(auto=1). 직원이 새 접수 탭에서 확인 처리한다.
// 같은 글을 다시 누르면 새로 만들지 않고 저장된 예약을 연다.
// 단독 실행: node reservation-link.mjs '<kgrc_check 결과의 글 하나 JSON>'
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const SITE = 'https://akico99.github.io/muju-reservation/';
const KEEP_LINKS = 300;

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
  // 카톡 버튼 주소가 너무 길어지지 않게 요청사항은 300자까지만 (원문은 예약사이트의 '원문 보기'로 확인)
  // 기타사항 칸과 본문에 같은 글이 들어 있는 경우가 많아 겹치는 글은 한 번만 넣는다
  const texts = [];
  for (const t of [f['기타사항'], post.content]) {
    const v = String(t || '').trim();
    if (v && !/전달하실 말씀/.test(v) && !texts.some((x) => x.includes(v) || v.includes(x))) texts.push(v);
  }
  const memo = texts.join('\n').slice(0, 300);
  if (memo) params.set('memo', memo);
  params.set('src', 'homepage');
  if (post.url) params.set('url', post.url);
  params.set('auto', '1');
  return SITE + '#new?' + params.toString();
}

async function readLinks(file) {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { return {}; }
}

// kgrc_check.mjs에서: 예약확인 글마다 링크를 만들어 붙이고 파일에 적어 둔다
export async function rememberReservationLinks(posts, file) {
  const links = await readLinks(file);
  for (const post of posts) {
    if (post.board !== '예약확인' || !post.url) continue;
    post.reservationLink = reservationLink(post);
    delete links[post.url];
    links[post.url] = post.reservationLink;
  }
  const kept = Object.entries(links).slice(-KEEP_LINKS);
  await writeFile(file, JSON.stringify(Object.fromEntries(kept), null, 1), 'utf8');
}

// kgrc_kakao.mjs에서: 알림 본문 링크(게시글 주소)에 해당하는 예약사이트 링크
export async function reservationLinkFor(postUrl, file) {
  return (await readLinks(file))[postUrl] || null;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href && process.argv[2]) {
  console.log(reservationLink(JSON.parse(process.argv[2])));
}

