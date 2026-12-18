# 이슈 작성 규칙

[이슈 양식](../../.github/ISSUE_TEMPLATE)에서 유형을 고르고 제목은 `영역: 구체적인 증상 또는 원하는 결과`로 쓴다. 예를 들어 `document-import: PDF 표에서 마지막 행이 누락됨`처럼 적는다.

영역은 `can-log`, `document-import`, `engineering-lifecycle`, `jira-dashboard`, `meeting-notes`, `requirements`, `catalog`, `docs`, `contracts` 중 하나를 고른다. CLI로 등록할 때도 `gh issue create --repo litzio/plugins`를 사용하고 본문에 `### 영역`과 아래 유형별 필수 절을 같은 제목으로 쓴다.

| 유형 | 필수 절 | 선택 절 |
| --- | --- | --- |
| `type:bug` | 문제, 발생 상황 / 근거, 기대 동작 | 환경, 근거 / 관련 자료 |
| `type:enhancement` | 문제, 기대하는 사용 경험 | 근거 / 관련 자료 |
| `type:task` | 문제, 목표와 범위, 완료 기준 | 근거 / 관련 자료 |
| `type:decision` | 검토 배경, 결정할 사항, 검토 상태 | 근거 / 관련 자료 |

사용자 보고와 직접 확인한 결과를 구분한다. 재현하지 못한 경우 그 사실을 밝히고 원인을 추측하지 않는다. 공개할 수 있는 자료만 첨부한다.

- 양식은 유형 라벨을 붙인다. 제목과 본문에 맞는 `area:<영역>` 라벨은 직접 붙인다. CLI에서는 유형 라벨도 직접 지정한다.
- 검토 상태가 결정 필요이면 기본 라벨 `status:needs-decision`을 쓰고 향후 검토이면 `status:deferred`로 바꾼다. 검토 이슈 등록만으로 구현을 승인하지 않는다.
- 필수 정보가 부족하면 `status:needs-info`를 붙이고 보완 후 제거한다.
