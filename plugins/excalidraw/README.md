# Excalidraw

리치오 탐색기에서 편집 데이터가 들어 있는 `.excalidraw.svg`를 열고 같은 파일에 저장합니다. 저장한 SVG는 리치오 문서의 그림으로 쓸 수 있고 Excalidraw에서도 다시 편집할 수 있습니다. 플러그인 SDK 0.32.0 이상과 [화면 번들러 수정](https://github.com/litzio/litzio/pull/2153)이 포함된 리치오가 필요합니다.

## 설치와 사용

- GitHub에서 설치하려면 설정 → 플러그인 → **GitHub에서 추가…**에 `https://github.com/litzio/plugins`를 넣고 **Excalidraw**를 고릅니다.
- 로컬 폴더는 Host가 허용한 위치에 둡니다. `litzio plugins dependencies <이 폴더> --host <Host 주소> --json`으로 Host 처리 의존성을 준비하고 `litzio plugins install <이 폴더> --host <Host 주소> --json`으로 설치합니다.
- 탐색기에서 `.excalidraw.svg`를 누르고 그림을 편집합니다. 머리 줄의 **저장** 버튼이나 편집기에서 **Ctrl+S**를 사용합니다. 일반 `.svg`는 리치오 그림 미리보기로 열립니다.
- 편집 중 다른 그림을 누르면 **저장하고 열기**, **버리기**, **취소** 중 하나를 고릅니다. Esc도 취소합니다. 외부에서 파일을 바꾼 뒤 저장하면 충돌을 알리고 현재 편집을 화면에 둡니다.
- SVG에 편집 데이터가 없거나 손상되었으면 이유를 화면에 표시합니다. 입력 SVG 한도는 10 MiB입니다. 새 그림을 만들거나 한 번에 여러 그림을 편집하는 기능은 범위 밖입니다.

## 빌드

배포 폴더에는 준비된 `editor.bundle.js`와 `editor.bundle.css`가 들어 있습니다. Host가 이를 화면에 번들할 때 앱의 React를 공유합니다. 개발용으로 다시 만들려면 이 폴더에서 `npm ci`와 `npm run build`를 실행합니다. Host 쪽 번들과 정적 검증에는 `litzio plugins bundle`과 `litzio plugins validate`를 사용합니다.

빌드는 Excalidraw 0.18.1의 Mermaid 가져오기와 한국어·영어 외 번역을 뺍니다. 기본 손글씨의 한글은 시스템 글꼴로 표시합니다. Windows의 맑은 고딕을 확인했으며 macOS와 한글 글꼴이 없는 환경은 확인하지 못했습니다. 번들 라이선스는 [제3자 고지](THIRD_PARTY_NOTICES.txt)에 있습니다.

## 확인한 범위

- **격리 HTTP Host와 Windows Chrome**에서 탐색기 열기, 같은 파일 저장과 Ctrl+S, 파일 전환 대화상자의 초기 포커스·Tab·Esc·버리기·저장하고 열기, 파일 외부 변경 시 저장 거부, 손상 보고, 일반 SVG 미리보기, 저장한 SVG를 리치오 문서 그림으로 표시, 라이트·다크 전환을 확인했습니다. 외부 요청을 막은 상태에서 열기와 저장을 시험했고 외부 요청은 0건이었습니다.
- **Excalidraw.com**에서 저장한 SVG를 다시 열어 원래 한글 텍스트를 찾고 도형을 추가한 뒤 실행 취소했습니다.
- **격리 Windows Desktop 개발 빌드**에서 탐색기 열기, 편집·저장, 한글 표시와 다크 전환을 확인했습니다. 앱에서 Host 이외 주소로 나가는 요청을 막았고 외부 요청은 0건이었습니다.
- **리치오 없이 실행한 단위 검사** `npm test`는 압축·비압축·이전 형식의 편집 데이터, 손상 입력, 절대 경로와 복합 확장자, 저장 대상 기록, 외부 수정·교체 감지, 연속 저장과 임시 파일 정리를 검사합니다.
- 배포 설치본, Windows 이외 Host, 10 MiB에 가까운 실제 사용자 그림과 특수 파일시스템은 확인하지 못했습니다.
