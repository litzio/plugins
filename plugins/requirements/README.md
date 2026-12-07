# 요구사항 도출

정형화된 리치오 문서에서 요구사항을 도출해 요구사항 문서와 ReqIF를 만드는 플러그인이다. 계획은 [`docs/requirements-design/plan.md`](../../docs/requirements-design/plan.md)에 있다. 지금은 1단계의 검사 자료만 있고 플러그인 선언·화면·처리 코드는 없다.

## 합성 사양과 정답표

- `test/fixtures/obc-customer-spec.md`: 가상의 차량 탑재 충전기(OBC) 고객 사양. 리치오 정규 문서이며 `litzio check`를 통과하고 `litzio format`이 바이트를 바꾸지 않는다. 모양은 [입력 계약](../../contracts/requirements-input.md)을 따른다.
- `test/fixtures/obc-customer-spec.answers.json`: 규범 표현이 든 사양의 문장마다 한 줄. 문서 순서다.

| 필드 | 뜻 |
| --- | --- |
| `clause` | 문장이 든 조항의 번호(제목 글자 앞의 번호) |
| `location` | 놓인 곳. 값은 입력 계약의 표를 따른다. |
| `quote` | 리치오가 보여 주는 글자 그대로의 한 문장. 표 번호 참조는 `Table`, NBSP, 번호다. |
| `normative` | 요구사항 후보이면 `true`, 규범 표현이 있지만 요구사항이 아니면 `false` |
| `splittable` | 요구사항이 둘 이상 든 문장. 몇 개로 나눌지는 비서가 판단하며 정답이 아니다. |
| `crossReference` | 다른 조항·표·그림을 가리키는 문장 |
| `mixedLanguage` | 한 문장에 한국어 규범 표현과 영어 shall이 함께 있음 |

정보성으로 본 것은 용어 정의 표, NOTE(표 주석과 참고 상자), `예:`로 시작하는 예시, 경고 상자, 정보성 부록, 배경을 적은 미주다. 규범 표현은 `shall`, `must`, `should`, `may`와 `~야 한다`(`해야 한다`, `하여야 한다`, `않아야 한다` 등), `~수 있다`, `바람직하다`다.

## 검사

`npm test`는 리치오 없이 돈다. 검사 전용 읽기 도우미(`test/spec-reader.mjs`)가 합성 사양이 쓰는 문법만 읽고, 모르는 모양을 만나면 멈춘다.

- 정답표의 인용문이 사양의 한 문장과 글자 그대로 같고, 조항과 놓인 곳도 같다.
- 정답표의 조항 번호가 사양의 제목에 있다.
- 규범 표현이 든 사양의 문장이 모두 정답표에 있다.
- 장 수, 규범 문장 수, 계획의 어려운 경우가 모두 들어 있다.

읽기 도우미가 내는 블록 153개의 글자는 리치오 `inspect --format json`의 인라인 내용에서 만든 글자와 같음을 확인했다(리치오 6a8feac).
