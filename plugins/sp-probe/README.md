# SharePoint API 확인

Microsoft Graph API를 쓰지 않고 SharePoint REST API만으로 OneDrive, 팀 사이트, 목록, 검색, 사람 정보에 어디까지 접근되는지 항목별로 확인하는 플러그인이다. 공식 카탈로그에는 넣지 않은 확인용 도구다.

## 설치

Windows와 Microsoft Edge, 플러그인 SDK 0.58.0 이상을 포함한 리치오가 필요하다.

1. 리치오의 **설정 → 플러그인 → 기타 배포처 → 다른 방식으로 추가 → GitHub에서 추가…**를 연다.
2. `https://github.com/litzio/plugins/tree/main/plugins/sp-probe`를 넣고 등록·신뢰·활성화한다. CLI에서는 `litzio plugins install <주소>`를 쓴다.
3. 작업 막대에서 **SharePoint API 확인**을 연다. 업무용 OneDrive를 하나 찾으면 바로 **읽기 확인**을 누른다. 여러 개이거나 찾지 못하면 **주소 넣기**에서 고르거나 브라우저 주소를 붙여 넣는다. 팀 사이트는 **주소**에서 같은 조직의 사이트를 선택하거나 직접 넣을 수 있다.

## 화면에서 할 수 있는 일

- **읽기 확인**은 기본, 내 OneDrive, 팀 사이트, 목록, 검색, 사람 항목을 한 번에 확인한다. 자료를 바꾸지 않는다.
- **쓰기 확인**은 내 OneDrive에 `litzio-sp-probe-<시각>` 폴더와 목록을 만들어 확인하고 휴지통으로 보낸다. 팀 사이트에는 쓰지 않는다. 정리하지 못하면 남은 이름을 화면에 알린다.
- 항목을 누르면 보낸 주소와 응답을 본다. 주소를 고쳐 GET으로 바로 호출할 수 있다.
- **결과 요약**은 이름, 파일명, 주소를 뺀 결과표를 복사한다.

결과표에서 `*`가 붙은 항목은 Microsoft 공식 문서에서 주소나 호출 형식을 다 확인하지 못한 것이다. "없음"이나 "실패"가 나와도 기능이 막힌 것이 아니라 주소가 다를 수 있다.

## 로그인과 자료

- 플러그인 전용 Edge 프로필로 Windows 계정에 자동 로그인하고, SharePoint 로그인 쿠키를 읽어 요청에 쓴다. 자동 로그인이 안 되면 **로그인 창 열기**로 직접 로그인한다. 조직의 정책이 Edge 원격 제어나 이런 로그인 방식을 막을 수 있으니 조직의 규정을 먼저 확인한다.
- 쿠키는 메모리에만 두고 같은 조직의 `sharepoint.com`에만 보낸다. 전용 프로필에는 Edge의 로그인 상태가 남으며, 플러그인을 제거하면 함께 지워진다.
- Windows에서 `HKCU\Software\Microsoft\OneDrive\Accounts\Business*`의 `ServiceEndpointUri`로 내 OneDrive를 찾는다. `HKCU\Software\SyncEngines\Providers\OneDrive\*`의 `UrlNamespace`에서 팀 사이트를 찾고, 업무 계정 주소가 없을 때만 `LibraryType`이 `mysite`인 주소를 내 OneDrive 후보로 쓴다. 주소 창을 열 때마다 다시 찾는다.
- 자동으로 정했거나 직접 저장한 OneDrive 주소와 선택한 팀 사이트 주소만 저장한다. 다음부터는 저장한 주소가 우선이다. 확인 결과는 리치오를 끄면 사라진다.
- 로그인한 계정의 권한으로만 접근한다. 비서도 확인과 GET 호출을 할 수 있으며, 그때는 응답 내용이 비서에게 전달된다.

## 검증 범위

`npm test`는 가짜 SharePoint 서버로 요청, 결과 분류, 정리 동작을 검사한다. 조직마다 다른 정책과 권한은 실제 환경에서만 확인할 수 있다.
