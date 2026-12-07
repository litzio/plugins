# 요구사항 도출

정형화된 리치오 문서에서 요구사항을 도출해 요구사항 문서와 ReqIF를 만드는 플러그인이다. 계획은 [`docs/requirements-design/plan.md`](../../docs/requirements-design/plan.md)에 있다. 지금은 계획 4단계까지다. 규칙으로 하는 연산(후보 찾기, 제안 저장, 누락 점검, 행 검토, 확신 높은 제안 묶어 채택), 비서용 스킬(요구사항 제안), 원문 대조 검토 화면이 있고 ReqIF 내보내기(5단계)는 아직 없다. 플러그인 SDK 0.35.0 이상을 포함한 리치오가 필요하다.

## 검토 화면

탐색기에서 원문 리치오 문서(`.md`)를 우클릭해 **요구사항 검토**로 열거나, 작업 막대의 **요구사항 도출**에서 **원문 고르기**로 문서를 고른다. 원문이 없어도 **샘플 문서 저장**으로 합성 사양(`samples/obc-customer-spec.md`)을 원하는 폴더에 새 리치오 문서로 저장해 바로 원문으로 열 수 있다. 요구사항 문서 경로는 3단계 규칙(`<원문 파일 이름> 요구사항.md`)으로 자동 탐색한다.

검토 화면에서 원문을 연 채 비서에게 요구사항 제안을 부탁하면, 비서 패널 머리에 표시된 원문이 대상이다. 이 연결은 플러그인 SDK 0.36.0 이상을 포함한 리치오에서 동작한다. 이전 판에서도 검토할 수 있으며, 이 경우 비서에게 원문을 직접 지정한다.

- **머리:** 원문 이름, 작업 상태, **샘플 문서 저장**, **원문 고르기**, **요구사항 문서 열기**, **확신 높은 제안 묶어 채택** 단추. 원문이 아직 없는 빈 상태에서도 안내 안의 **샘플 문서 저장** 단추로 바로 저장해 열어 볼 수 있다.
- **도구 줄:** 원문 후보 단위의 누락 점검 수(`후보 N · 처리 M · 남음 K`), 요구사항 행 단위의 보기 고르기(`남은 것`·`확신 낮은 것`·`채택`·`제외`), **다시 읽기**.
- **왼쪽:** 원문 리치오 문서(`DocumentView`). 오른쪽에서 고른 항목의 인용문이 든 블록·표 칸·미주를 위쪽 여유와 함께 강조한다.
- **오른쪽:** 조항별로 묶은 요구사항 행 목록. 각 행에 ID, 상태, 비서 확신도(채택·제외하면 지움), 요구사항 문장을 보인다. 마우스를 올리거나 고르거나 키보드 초점이 들어간 행에서 **채택**·**고치기**·**제외**(사유 고르기: 정보성·중복·범위 밖·기타)를 실행한다.
- 요구사항 문서가 편집기에서 바뀌어 revision이 맞지 않으면 덮어쓰지 않고 경고와 함께 다시 읽기를 안내한다.

## 연산

후보 찾기와 누락 점검은 문서를 읽기만 한다. 비서는 전용 읽기 도구나 CLI로 부른다. 제안 저장은 요구사항 문서를 쓰므로 비서도 CLI로만 부른다. 플러그인은 AI를 부르지 않는다. 요구사항인지, 몇 개로 나눌지, 어떻게 쓸지, 확신도는 비서가 판단한다.

```
litzio operation invoke local.requirements.find-candidates --input <json 파일> --host <Host 주소> --json
```

| 연산 | 입력 | 출력 |
| --- | --- | --- |
| `find-candidates` | `source`: 원문 리치오 문서(`.md`)의 절대 경로 | `title`: 원문 제목, `count`: 후보 수, `candidates`: `[{clause, location, path, quote}]` 문서 순서 |
| `save-proposals`(쓰기) | `source`: 원문, `requirements`: 요구사항 문서의 절대 경로(없으면 만든다), `proposals`: `[{clause, quote, requirement?, confidence, exclude?}]` | `created`: 문서를 새로 만들었는지, `added`: 더한 행 수, `skipped`: 필요한 행 수를 충족해 건너뛴 제안 수, `rejected`: 저장하지 않은 제안 `[{clause, quote, reason}]`, `lastId`: 이번에 붙인 마지막 ID(없으면 `null`), `blocked`: 누락 보충을 보류한 조항의 `missing`과 `unmatchedRows`(해당할 때만) |
| `check-coverage` | `source`: 원문, `requirements`: 요구사항 문서의 절대 경로 | `title`, `revision`(요구사항 문서의 현재 revision), `counts`: `{candidates, processed, remaining, missing}`, `remaining`: 남은 후보 `[{clause, location, path, quote}]`, `missing`: 그중 행이 하나도 없는 후보, `unmatchedRows`: 어느 후보와도 맞지 않는 행 `[{heading, table, row, id, source, quote}]`, `violations`: 표 규칙 위반 `[{rule, message, heading, table, row, id?}]` |
| `update-requirement`(쓰기) | `requirements`: 요구사항 문서 절대 경로, `id`: 대상 ID(`REQ-0001`), `action`: `accept`·`edit`·`exclude`, `expectedRevision`(필수): 읽을 때 받은 요구사항 문서 revision, `reason?`(제외 시), `requirement?`(고치기·빈 행 채택 시) | `id`, `status`, `requirement`, `revision` |
| `accept-high-confidence`(쓰기) | `requirements`: 요구사항 문서 절대 경로, `expectedRevision`(필수): 읽을 때 받은 요구사항 문서 revision | `accepted`: 채택한 행 수, `ids`: 채택한 ID 목록, `revision` |
| `save-sample`(쓰기) | `folder`: 샘플 문서를 저장할 폴더의 절대 경로 | `path`: 저장한 절대 경로, `name`: 파일 이름 |

- **후보 찾기**는 원문의 본문 문단·목록 항목(중첩 포함)·표 칸(머리 행 포함)·표 캡션·표 주석·그림 캡션·알림 상자·미주에서 규범 표현이 든 문장을 모두 낸다. 제목 글자는 보지 않는다. 규범/정보성 판단, 복합 문장 나누기, 다시 쓰기는 하지 않는다(비서의 일). 조항, 놓인 곳(`location`), 글자, 문장 나누기는 [입력 계약](../../contracts/requirements-input.md)을 따른다.
- **누락 점검**은 원문의 후보를 다시 찾고 요구사항 문서의 표와 맞춰 센다. 처리의 정의와 표 규칙 위반은 [요구사항 문서 계약](../../contracts/requirements-document.md)을 따른다. `table`은 문서 안 표의 차례(1부터), `row`는 머리 행을 뺀 행 차례(1부터), `heading`은 표 바로 위 제목 글자다.
- **제안 저장**은 제안 하나를 요구사항 문서의 한 행으로 더한다. 규칙은 [요구사항 문서 계약](../../contracts/requirements-document.md#제안-저장)을 따른다.
  - `clause`·`quote`는 `find-candidates`가 낸 후보의 것을 글자 그대로 쓴다. 한 후보를 여러 요구사항으로 나누면 같은 `clause`·`quote`로 제안을 여러 개 낸다.
  - `confidence`: `high`, `low`. 상태 칸에 `제안(확신 높음)`, `제안(확신 낮음)`으로 쓴다.
  - `exclude`: 요구사항이 아니라는 판단의 사유. `informative`, `duplicate`, `out-of-scope`, `other`이며 상태 칸에 `제외 제안(정보성, 확신 높음)`처럼 쓴다. 사람이 `제외(정보성)`으로 바꾸기 전에는 처리로 세지 않는다. `exclude`가 없으면 `requirement`가 있어야 한다.
  - 새 행에만 ID를 붙인다. 본문의 ID 기록과 표의 ID 중 큰 번호 다음부터 매기고 기록을 갱신한다. 기존 문서의 기록이 없거나 형식이 다르면 `invalid_id_record`로 기록 복구를 요청한다.
  - 같은 조항·인용의 후보 수에 비해 행이 모자라면 보충한다. 해당 조항에 원문 후보와 맞지 않는 기존 행이 있으면 누락 후보와 맞지 않는 행을 함께 반환한다. 원문 후보에 없는 제안은 거절한다.
  - 새 문서는 공식 CLI의 `create`(플러그인 처리 코드가 받는 `context.cli`)로 한 번에 만든다. 있는 문서는 공개 SDK의 `readDocument` → 표 연산 → `writeDocument`(revision 확인)로 고친다. SDK에 표의 행 넣기가 없어서 행을 더할 표는 기존 칸 내용 그대로에 새 행을 붙인 표로 바꿔 넣는다. 쓰기 전에 원래 Markdown 줄이 모두 바이트 그대로 남는지 확인하고, 아니면 `unsafe_write`로 쓰지 않는다.
  - 그 밖의 오류: 요구사항 문서가 원문과 같은 파일이면 `invalid_path`, 읽은 뒤 문서가 바뀌었으면 `document_changed`, 새 문서를 만들지 못하면 `write_failed`.
- **검토 쓰기(`update-requirement`, `accept-high-confidence`)**는 읽을 때 받은 `expectedRevision`을 필수로 받는다(생략하면 `missing_revision`, 그 사이 문서가 바뀌었으면 `document_changed`로 거부). CLI에서는 `check-coverage` 출력의 `result.revision`(또는 `litzio inspect <요구사항 문서> --format json`의 `revision`)을 `expectedRevision`에 넣어 호출한다. 공개 SDK의 `readDocument` → `updateTableCell` → `writeDocument`(revision 확인)로 대상 행의 상태·요구사항 칸만 바꾸며, ID 기록 문단 검사와 대상 행 외 원래 Markdown 줄 보존 확인을 거친다. 기존 상태가 계약 밖이면 채택·제외를 거절하고, 요구사항 칸에 서식·링크·수식 등이 있으면 고치기를 거절해 편집기에서 바로잡도록 안내한다. `accept-high-confidence`는 `제안(확신 높음)`이면서 요구사항 문장이 비어 있지 않고 중복 ID·ID 서식 문제가 없는 유효한 행만 채택하며 `제외 제안`은 건드리지 않는다.
- **샘플 문서 저장(`save-sample`)**은 `samples/obc-customer-spec.md`의 바이트를 고른 폴더에 고정 이름(`OBC 고객 사양 샘플.md`)으로 배타적으로 만든다. 같은 이름이 이미 있으면 기존 파일을 덮어쓰지 않고 `OBC 고객 사양 샘플 (2).md`, `(3)`… 순으로 비어 있는 다음 이름을 시도하며(상한 50회, 모두 차 있으면 `already_exists`), 만든 경로를 돌려준다. CLI(`litzio operation invoke local.requirements.save-sample`)로도 부를 수 있다.
- 경로가 절대 경로의 `.md`가 아니면 `invalid_path`, 리치오 문서로 읽지 못하면 `document_unreadable` 오류다. 문서는 저장된 파일을 읽고 쓴다(편집기의 저장하지 않은 내용은 보지 않는다). 요구사항 문서를 편집기에서 고치는 중이면 저장한 뒤 제안을 저장한다.

## 비서 스킬

`skills/propose-requirements/SKILL.md`(요구사항 제안). 사용자가 원문 문서의 요구사항 도출을 부탁하면 비서가 후보 찾기 → 후보마다 판단 → 제안 저장 → 누락 점검(`missing` 0 확인) 순서로 일한다. 판단 기준은 원문에 규범 표현의 뜻을 정한 절이 있으면 그것을, 없으면 합성 사양 1.2절의 표와 같은 기본 표를 쓴다. 원문 인용은 바꾸지 않고, 큰 문서는 조항 몇 개씩 나눠 저장하게 한다.

규범 표현은 `candidates.mjs`의 `NORMATIVE_EXPRESSIONS` 한 곳에 있다. 합성 사양 1.2절의 표와 정답표에서 정했다.

| 표현 | 예 |
| --- | --- |
| `shall`, `must`, `should`, `may`(영어 낱말, 대소문자 무관) | The OBC shall … |
| `~야 한다` 꼴(`야` 뒤에 `한다`·`함`·`하며`·`하고`·`합니다`) | 해야 한다, 하여야 한다, 않아야 한다, 250 V여야 한다, 지원해야 하며 |
| `~수 있다` | 할 수 있다 |
| `바람직하다` | 하는 것이 바람직하다 |

## 합성 사양과 정답표

- `samples/obc-customer-spec.md`: 가상의 차량 탑재 충전기(OBC) 고객 사양. 리치오 정규 문서이며 `litzio check`를 통과하고 `litzio format`이 바이트를 바꾸지 않는다. 모양은 [입력 계약](../../contracts/requirements-input.md)을 따른다.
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

정보성으로 본 것은 용어 정의 표, NOTE(표 주석과 참고 상자), `예:`로 시작하는 예시, 경고 상자, 정보성 부록, 배경을 적은 미주다.

## 검사

`npm test`는 리치오 없이 돈다. 처리 코드는 리치오의 공개 노드 투영(SDK `machineNodes`, CLI `inspect --format json`의 `nodes`)을 받으므로, 검사는 리치오로 만들어 고정해 둔 `inspect` 결과를 쓴다.

| 고정 자료 | 만든 곳 |
| --- | --- |
| `obc-customer-spec.inspect.json` | `samples/obc-customer-spec.md` |
| `requirements-by-table.inspect.json` | 1단계의 [조항마다 표 예시](../../docs/requirements-design/examples/requirements-by-table.md) |
| `requirements-altered.inspect.json` | `test/fixtures/requirements-altered.md`: 위 예시를 일부러 고친 것(틀린 상태, 중복 ID, ID 모양, 빠진 행, 인용 오타, 확신도 표기, 열 머리가 틀린 표) |

SDK 통합 검사(`test/save-host.test.mjs`)는 `REQUIREMENTS_TEST_CLI_ARGS`가 있을 때만 돈다. CI의 SDK 통합 검사가 리치오 master를 받아 공개 SDK와 공식 CLI로 실제 파일을 만들고 고친다. 사람이 공식 쓰기 경로로 고친 행 셋(서식·`|`·줄바꿈)과 지운 행 둘이 있는 문서에 다시 저장해도 원래 줄이 바이트 그대로 순서대로 남고, ID가 겹치거나 다시 쓰이지 않으며, `litzio check`를 통과하는지 본다. 공식 작성과 행 더하기가 499행에서 표를 이어 두는지도 본다.

원본 문서를 고치면 `litzio inspect <문서> --format json > <고정 자료>`로 다시 만든다. 지금 자료는 리치오 b856437로 만들었다.

- 후보 찾기: 고정한 `inspect` 결과의 블록이 지금의 합성 사양과 같고, 후보가 정답표 81문장과 문서 순서까지 같다. 링크·참조·서식·줄바꿈·중첩 목록·부록 번호·번호 없는 제목·미주 조항을 따로 확인한다.
- 누락 점검: 표 예시와 고친 문서의 수, 남은 후보, 맞지 않는 행, 위반. 모든 후보를 처리한 문서(499행 표에 이어 둔 표 포함)와 499행을 넘는 표 하나. 같은 인용의 후보 둘. 조항 없는 출처.
- 제안 저장(`test/proposals.test.mjs`): 정답표로 정해 둔 제안 목록(규범 문장은 요구사항, 나눌 수 있으면 둘, 정보성은 제외 제안)을 새 문서로 저장하면 원문 순서의 조항 표, 연속 ID, 허용 상태, 누락 점검 81 / 0 / 81 / missing 0. 제외 제안을 사람이 제외로 바꾸면 처리로 센다. 사람이 일부 행을 채택·고치고(서식과 `|` 포함) 가장 큰 ID의 행을 지운 문서에 다시 저장하면 그 행들은 그대로이고 지운 행의 후보만 새 ID(지운 번호 다음)로 들어온다. 후보와 맞지 않는 제안(빈칸 하나가 바뀐 인용, 없는 조항)과 빈 요구사항 제안 거절. 499행 이어 두기, 새 조항의 자리, 쓰기 전 줄 보존 확인.
- 검토 화면과 쓰기 연산(`test/review.test.mjs`, `test/save-host.test.mjs`): 화면의 누락 점검 수가 정답표(81문장)와 맞고 같은 인용의 두 후보가 서로 다른 원문 표 칸 경로를 가리키는지 확인한다. 채택·고치기·제외·묶어 채택이 대상 칸만 바꾸고 다른 행·ID·사람이 고친 서식(`**...**`, `|`)과 ID 기록을 보존하는지, `expectedRevision` 불일치 시 덮어쓰지 않고 `document_changed`로 거절하는지, 모든 행을 처리하면 남은 후보가 0이 되고 `litzio check`를 통과하는지 확인한다.
- 샘플 문서 저장(`test/sample.test.mjs`, `test/save-host.test.mjs`): `samples/obc-customer-spec.md`를 고른 폴더에 바이트 그대로 배타 저장하고, 같은 이름이 이미 있으면 기존 파일을 보존하며 `(2)`, `(3)`… 다음 이름으로 저장하는지(동시 저장·상한 초과·잘못된 폴더 경로 포함) 확인한다. SDK 통합 검사에서 저장한 문서가 `litzio check`, `litzio format --dry-run`, SDK `serialize` 왕복을 바이트 그대로 통과하고 검토 화면의 빈 상태로 열리는지 확인한다.
- 1단계 검사: 정답표의 인용문이 사양의 한 문장과 글자 그대로 같고 조항과 놓인 곳도 같다. 정답표의 조항 번호가 사양의 제목에 있다. 규범 표현이 든 사양의 문장이 모두 정답표에 있다. 장 수, 규범 문장 수, 계획의 어려운 경우가 모두 들어 있다. 검사 전용 읽기 도우미(`test/spec-reader.mjs`)가 합성 사양이 쓰는 문법만 읽고, 모르는 모양을 만나면 멈춘다.
