# Litzio plugins

[리치오](https://github.com/litzio/litzio) 위에서 도는 플러그인을 두는 공개 저장소다. 라이선스는 MIT(`LICENSE`)이며, 포함된 제3자 코드와 표본은 각자의 라이선스 파일을 따른다.

[문서 가져오기](plugins/document-import/README.md)는 PDF와 워드 문서(.docx)를 리치오 문서로 옮기고 원본과 결과를 나란히 보여 준다. 첫 시도의 교훈은 [다시 만들기 기록](docs/lessons.md)에, 플랫폼에서 막힌 점은 [리치오에 모자란 것](docs/platform-gaps.md)에 적는다. 첫 시도의 코드는 태그 `archive/2026-11-16-first-attempt`에 있다.

[Jira Dashboard](plugins/jira-dashboard/README.md)는 Jira Data Center 이슈의 기한과 추이를 보여 준다.

[CAN 로그](plugins/can-log/README.md)는 BLF 로그를 DBC 정의로 풀어 내장 시계열 뷰어에 표시한다.

[리츠매스](plugins/litzmath/README.md)는 단위가 있는 계산식과 계산 표를 기술 문서처럼 읽고 그 자리에서 고친다.

[SharePoint API 확인](plugins/sp-probe/README.md)은 SharePoint REST API로 어디까지 접근되는지 항목별로 확인하는 도구다. 공식 카탈로그에는 넣지 않고 GitHub 주소로 설치한다.

[SharePoint 이슈](plugins/sp-issues/README.md)는 SharePoint 목록에서 이슈와 조치 일정을 조회하고 수정한다. 공식 카탈로그에는 넣지 않고 GitHub 주소로 설치한다.

2026-12-22에 보관한 플러그인 여섯 개는 [보관 태그 `archive/2026-12-22-six-plugins`](https://github.com/litzio/plugins/tree/archive/2026-12-22-six-plugins)에 있다. 이 중 Jira Dashboard, CAN 로그, 리츠매스를 복구했다.

[리츠심](https://github.com/litzio/litzsim)은 회로를 편집하고 시뮬레이션해 파형을 보여 준다. Windows x64 전용이다. 필요한 최소 플러그인 SDK 버전은 [외부 묶음 목록](catalog-external.txt)의 `local.litzsim` 행에서 확인한다.

작업 규칙은 [AGENTS.md](AGENTS.md)에 있다.

## 공식 배포처

CAN 로그는 플러그인 SDK 0.66.0 이상을 포함한 리치오가 필요하다.
문서 가져오기, Jira Dashboard, 리츠매스는 플러그인 SDK 0.63.0 이상을 포함한 리치오가 필요하다. 새 알림과 대상 상태는 [공용 화면 계약](https://github.com/litzio/litzio/blob/main/docs/design/plugin-screens-v1.md#피드백의-세-자리-2206)을 따른다.

배포처 주소는 [GitHub Release의 최신 첨부 파일](https://github.com/litzio/plugins/releases/latest/download/)이다. 최신 Release 하나에 `plugins.json`과 두 목록의 꾸러미를 모두 둔다. 각 목록에는 공백으로 구분해 한 줄에 하나씩 적는다.

- [저장소 안의 플러그인](catalog-plugins.txt)은 `폴더명 최소SDK 플랫폼` 순으로 적는다. 플랫폼은 `any` 또는 `win32-x64`다.
- [외부 묶음](catalog-external.txt)은 `id 소유자/저장소 v버전 자산명.zip SHA-256 최소SDK 플랫폼` 순으로 적는다. 원 저장소의 GitHub Release에서 ZIP을 받아 SHA-256을 확인한 뒤 목록에 추가하거나 기존 줄을 바꾸는 PR을 연다. 최신 버전을 자동으로 따라가지 않는다.

외부 ZIP 최상위의 `litzio-plugin.json`에는 목록과 같은 `id`, 태그에서 `v`를 뺀 `version`, `https://github.com/소유자/저장소` 형식의 `repository`가 있어야 한다.

이 저장소의 모든 Release는 배포처용이다. 다른 용도의 Release를 만들면 최신 배포처 주소가 그 Release를 가리킬 수 있다.

배포할 때 `gh workflow run publish-catalog.yml -f release=true`를 실행한다. `release`를 생략하면 Actions artifact에 산출물만 올린다. 빌드에 사용할 리치오 ref는 `-f litzio_ref=<ref>`로 지정할 수 있으며 기본값은 `main`이다.
