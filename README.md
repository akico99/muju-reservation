# muju-reservation

국가대표·스카이·초이스·놀러와 통합 예약사이트 (직원 전용). https://akico99.github.io/muju-reservation/

- 데이터는 놀러와 Supabase 프로젝트(ffreclgubmxdznubedam)에 있습니다. 이 저장소에는 공개용 anon 키만 있고, 직원 로그인과 DB 권한(staff_can)이 접근을 막습니다.
- 직원 계정은 사이트의 설정 > 직원 관리에서 만듭니다. 아이디는 `아이디@staff.nolleowaski.com`으로 로그인 계정이 됩니다.
- 놀러와 예약은 입금상태를 바꾸면 고객에게 알림톡이 나갑니다(DB 트리거). 세 매장 예약에는 알림이 없습니다.

## 다른 곳에서 예약 화면 열기

`#new?` 뒤에 값을 붙이면 내용이 채워진 새 예약 화면이 열립니다. 저장은 직원이 확인한 뒤 직접 누릅니다.

| 값 | 뜻 |
|---|---|
| store | national, sky, choice, nolleowa |
| name, phone, memo | 이름, 전화, 요청사항 |
| date, time | YYYY-MM-DD, HH:MM |
| l3a l3c l4a l4c l6a l6c | 3·4·6시간권 대인·소인 인원 |
| nla, nlc | 리프트권 미필요 대인·소인 인원 |
| c3a c3c c4a c4c c6a c6c | 위 시간권 인원 중 통합권인 인원 (예: l4a=3&c4a=2 → 4시간권 대인 3명 중 2명 통합권) |
| eq, cl | 장비, 의류 인원 (렌탈 칸을 뺀 뒤로는 읽지 않음) |
| lessons | 강습 팀별 인원 (예: 오전스키:2,야간보드:1). 예전 형식 lesson=오전스키도 받음 |
| rooms, room_date, nights | 리조트 객실 수 (예: silver:1,gold:2), 숙박 시작일, 박수. 객실 기능을 주석 처리해 지금은 읽지 않음 |
| src | quote(견적), homepage, kakao |
| url | 원문 게시글 주소 |

홈페이지 예약글에서 링크를 만들 때는 `tools/reservation-link.mjs`를 씁니다.

