# muju-reservation

국가대표·스카이·초이스·놀러와 통합 예약사이트 (직원 전용). https://akico99.github.io/muju-reservation/

- 데이터는 놀러와 Supabase 프로젝트(ffreclgubmxdznubedam)에 있습니다. 이 저장소에는 공개용 anon 키만 있고, 직원 로그인과 DB 권한(staff_can)이 접근을 막습니다.
- 직원 계정은 사이트의 설정 > 직원 관리에서 만듭니다. 아이디는 `아이디@staff.nolleowaski.com`으로 로그인 계정이 됩니다.
- 놀러와 예약은 예약상태를 바꾸면 고객에게 알림톡이 나갑니다(DB 트리거).
- 국가대표·스카이·초이스는 설정 > 안내 문자에 발신번호를 넣은 매장만 문자가 나갑니다(DB 트리거 → reservation-notify Edge Function → 솔라피).
  - 미입금으로 등록하면 입금 안내(계좌), 미입금에서 예약 완료·부분입금·입금·Npay로 바꾸면 예약 완료 안내
  - 스카이는 예약금이 없어 예약 완료로 등록하거나 바꿀 때 예약 완료 안내
- 날짜별 목록에서 예약을 체크하고 '선택 문자 보내기'로 직접 쓴 문구나 저장 문구를 보낼 수 있습니다. 각 고객에게 그 예약 매장 번호로 나갑니다.
- **접수함**: 국가대표·스카이·초이스 홈페이지의 견적신청·예약확인 글 중 관리자 댓글이 없는 글과 답변 초안을 모아 보여 줍니다.
  - 원래 PC 자동화가 `inbox_sync`(토큰)로 글을 넣습니다. 10분마다 홈페이지를 확인해 댓글이 달렸거나 지워진 글은 뺍니다. 답변 초안은 1시간마다 붙입니다.
  - 전화·카톡으로 처리해서 댓글을 달지 않는 글은 카드의 '숨기기'로 뺍니다.
  - 카톡 알림 링크 `#inbox?store=sky`는 접수함을 그 매장 탭으로 엽니다.
  - DB: `board_posts`, `board_sync`, `app_tokens`(토큰 해시), 함수 `inbox_sync`·`inbox_list`·`inbox_hide`

## 다른 곳에서 예약 화면 열기

`#new?` 뒤에 값을 붙이면 내용이 채워진 예약 등록 화면이 열립니다. 저장은 직원이 확인한 뒤 직접 누릅니다. 같은 홈페이지 글(url)로 이미 저장한 예약이 있으면 그 예약을 엽니다.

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
| auto | 예전 카톡 링크에 붙던 값. 지금은 읽지 않음 |

홈페이지 예약글에서 링크를 만들 때는 `tools/reservation-link.mjs`를 씁니다.

