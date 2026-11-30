# 시험 표본

`sample.docx`는 `make-sample.mjs`가 만든 작은 합성 워드 문서입니다(`node test/fixtures/make-sample.mjs`). 자동 번호 제목 3단계와 목차, 서식 든 문단, 2단계 목록, 가로·세로 병합과 두 행 머리글 및 칸 안 문단·번호 목록이 있는 표, 단순 표, 번호·서식·링크가 있는 1행 2칸 Note 표, 캡션, PNG 그림과 EMF 그림, 제목·표·그림을 가리키는 REF 필드와 대상이 없는 REF, 바깥 주소 링크, 수식, 글상자, 쪽마다 되풀이되는 머리글과 쪽 번호 바닥글을 담습니다. Word에서 열리고 PDF로 내보낼 수 있습니다.

글과 표의 값, 그림은 모두 지어낸 것이며 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/legalcode)으로 씁니다. 만드는 스크립트는 저장소의 MIT 라이선스를 따릅니다.

`node test/fixtures/make-sample.mjs --notes`는 같은 본문에 각주 3개와 로마 숫자 미주 1개를 추가한 `notes.docx`를 만듭니다. 각주는 2부터 시작하며 표 칸 호출과 여러 문단 정의를 포함합니다.
