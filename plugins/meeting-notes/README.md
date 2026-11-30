# 회의록

녹음 파일을 이 PC에서 전사하고 녹음 옆에 리치오 회의록을 만듭니다. Windows x64와 **플러그인 SDK 0.31.0 이상**을 포함한 리치오가 필요합니다. 전사 엔진은 whisper.cpp 1.8.6 CPU 4스레드, Whisper large-v3-turbo Q5_0, Silero VAD를 사용합니다.

## 사용법

1. 리치오에서 이 플러그인을 설치하고 녹음이 든 폴더를 탐색기에 엽니다. 작업 막대의 **회의록**에서 녹음 파일을 고릅니다.
2. 파일 이름·길이를 확인하고 언어를 자동, 한국어, 영어 중에서 고른 뒤 **전사 시작**을 누릅니다. 첫 실행에서 전사 엔진 약 580 MB를 내려받습니다.
3. 연결이 막힌 환경에서는 해당 폴더를 탐색기에 열고 **고급 → 전사 엔진 파일 위치 지정**으로 아래 세 공식 배포 파일이 든 폴더를 고릅니다. 원본 파일명 그대로 두면 내려받을 때와 같은 SHA-256 검증을 거칩니다.
4. 다른 탭에서 작업하거나 회의록 탭을 닫아도 전사는 이어집니다. 화면을 다시 열면 처리 분량, 예상 남은 시간과 취소 동작이 표시됩니다. 작업은 한 번에 하나씩 실행됩니다.
5. **문서 열기**로 회의록을 엽니다. 원본 이름과 같은 회의록이 이미 있으면 번호를 붙입니다. 문서에는 비서에게 줄 요청 예시와 5분 단위 개요, 시각이 붙은 전사 단락이 들어갑니다. 이전 전사 목록은 최근 완료 결과의 문서, 녹음 길이, 전사 시간과 음성 1분당 처리 시간을 보여 줍니다.

- [whisper-bin-x64.zip](https://github.com/ggml-org/whisper.cpp/releases/download/v1.8.6/whisper-bin-x64.zip)
- [ggml-large-v3-turbo-q5_0.bin](https://huggingface.co/ggerganov/whisper.cpp/resolve/98aa99a0a9db05ae2342309f5096248665f7cba3/ggml-large-v3-turbo-q5_0.bin)
- [ggml-silero-v6.2.0.bin](https://huggingface.co/ggml-org/whisper-vad/resolve/9ffd54a1e1ee413ddf265af9913beaf518d1639b/ggml-silero-v6.2.0.bin)

## 지원 범위

- MP3, AAC-LC M4A, PCM WAV(8·16·24·32비트 정수 또는 32비트 float), 8~96 kHz 모노·스테레오. HE-AAC와 ALAC는 파일 선택 단계에서 안내합니다. Windows PC에 Python이나 FFmpeg를 설치할 필요가 없습니다.
- 로컬 Host와 로컬 디스크에 저장된 파일을 사용합니다. 처리 코드의 외부 네트워크 호출은 버전이 고정된 세 엔진 파일의 다운로드뿐입니다. 녹음·전사 내용은 처리 코드에서 파일로 읽고 써서 외부로 전송하지 않습니다. 플러그인이 비서를 호출하지 않습니다.
- 다운로드를 다시 시작하면 검증 전 임시 파일에서 이어받습니다. Host가 종료되면 다음 기동에서 진행 중이던 전사를 중단으로 표시합니다. 다시 전사는 처음부터 시작합니다. 공식 문서 저장 중에는 원자적 생성의 결과를 기다립니다.
- 직접 실행한 속도는 CPU, 발화 분량, 녹음 조건에 따라 달라집니다. 화면의 속도는 현재 파일의 디코딩과 전사 경과 시간으로 계산합니다. 설치형 Desktop, HE-AAC·ALAC 변형 전체, 실제 업무 녹음은 이 검증 범위에 포함되지 않습니다.

## 공개 작업과 검사

- `local.meeting-notes.current`와 `local.meeting-notes.recent`는 비서와 CLI에서 읽을 수 있습니다. 최근 결과에는 리치오 문서 경로가 포함됩니다.
- CLI에서 `operation invoke local.meeting-notes.start --input <JSON 파일> --host <로컬 Host 주소> --json`으로 전사를 접수할 수 있습니다. 입력은 `path`(로컬 절대 경로), `language`(`auto`, `ko`, `en`), 선택 `sourceFolder`입니다. 결과의 작업 ID로 `current`를 조회하고 `cancel`로 취소합니다.
- `npm ci`와 `npm test`로 엔진 다운로드 없이 단위 검사를 실행합니다. 코덱 검사는 44.1 kHz 합성 사인파로 만든 AAC-LC·HE-AAC·ALAC 표본을 씁니다.
- 디코더의 배포 조건은 [mpg123-decoder](https://github.com/eshaz/wasm-audio-decoders), [Mediabunny](https://github.com/Vanilagy/mediabunny), [ts-audio](https://github.com/stacksjs/ts-audio)를 따릅니다.

## 1시간 합성 표본 측정

공개 영어 음성 15초와 무음 165초를 20회 반복한 44.1 kHz 스테레오 AAC-LC M4A를 Ryzen 5 5600X의 CPU 4스레드로 끝까지 전사했습니다. 디코딩 24.4초, 엔진 실행 697.0초, 전체 723.2초(녹음 1분당 12.1초)였습니다. 최대 작업 집합은 Node 158 MiB, 구간 전사 엔진 750 MiB였습니다. 파일 길이에는 약 55분의 합성 무음이 포함되며 전사 속도는 업무 회의에 그대로 적용할 수 없습니다.

같은 PCM을 같은 엔진 설정으로 한 번에 입력하면 123.3초, 최대 980 MiB였고, 20개 발화 중 3개 문장만 반환했습니다. 구간 전사는 20개 발화 위치에서 결과를 생성했습니다. 두 실행의 결과 범위가 달라 경과 시간만으로 구간 처리의 순수 비용을 비교할 수 없습니다. [공개 표본 출처와 엔진 설정](https://github.com/litzio/litzio/blob/master/docs/spikes/2026-11-30-whisper-speed.md)

별도의 122초 표본에서 발화가 60초 경계를 가로지르도록 배치했습니다. 침묵을 찾을 수 없는 경계는 양쪽에 각각 3초의 문맥을 더합니다. 이 표본에서 단일 실행 25.3초와 구간 실행 55.7초의 정규화 문장은 같았고, 구간 방식도 문장을 한 번만 기록했습니다.
