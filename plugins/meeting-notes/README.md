# 회의록

녹음 파일을 이 PC에서 전사하고 녹음 옆에 리치오 회의록을 만듭니다. Windows x64와 **플러그인 SDK 0.43.0 이상**을 포함한 리치오가 필요합니다. 전사 엔진은 CrispASR 0.8.57과 Cohere Transcribe 2 Nano q4_k를 사용합니다. CPU 스레드는 코어 구성에 따라 최대 6개를 자동으로 사용하며, NVIDIA 그래픽이 감지되면 CUDA 13 가속을 시도합니다.

전사 상태 조회와 녹음 파일 읽기 오류는 해당 내용 자리에 표시합니다. 전사 작업의 실패와 GPU 경고는 알림 센터에서 확인합니다.

## 사용법

1. 리치오에서 이 플러그인을 설치하고 녹음이 든 폴더를 탐색기에 엽니다. 작업 막대의 **회의록**에서 녹음 파일을 고릅니다.
2. 파일 이름·길이를 확인하고 언어를 자동, 한국어, 영어 중에서 고른 뒤 **전사 시작**을 누릅니다. 첫 실행에 약 294 MB, NVIDIA 그래픽이 감지된 PC에서는 약 909 MB를 내려받습니다. 엔진을 받은 PC는 화면에 남은 다운로드 크기만 표시됩니다.
3. 인터넷 연결이 막혀 있으면 아래 **오프라인 준비** 순서를 따릅니다.
4. 다른 탭에서 작업하거나 회의록 탭을 닫아도 전사는 이어집니다. 화면을 다시 열면 처리 분량, 예상 남은 시간과 취소 동작이 표시됩니다. 작업은 한 번에 하나씩 실행됩니다.
5. 결과 화면의 **이 PC의 속도**에서 CPU·GPU와 음성 1분당 처리 시간을 확인하고 **문서 열기**로 회의록을 엽니다. 원본 이름과 같은 회의록이 이미 있으면 번호를 붙입니다. 문서에는 비서에게 줄 요청 예시와 5분 단위 개요, 시각이 붙은 전사 단락이 들어갑니다.

### 오프라인 준비

1. 인터넷에 연결된 PC에서 아래 공식 배포 파일을 받습니다.

   - 실행 파일 · 9,898,428바이트 · [crispasr-windows-x86_64-cpu.zip](https://github.com/CrispStrobe/CrispASR/releases/download/v0.8.57/crispasr-windows-x86_64-cpu.zip)
   - 음성 모델 · 283,641,920바이트 · [cohere-transcribe-2-nano-q4_k.gguf](https://huggingface.co/cstr/cohere-transcribe-2.0-nano-GGUF/resolve/9a191d6b52e9f34aeb69411cb801c0ec4931f857/cohere-transcribe-2-nano-q4_k.gguf)
   - 그래픽 가속 파일(선택) · 615,068,799바이트 · NVIDIA 그래픽이 있는 PC는 이 파일도 함께 두면 빠르게 전사할 수 있습니다. [crispasr-windows-x86_64-cuda13.zip](https://github.com/CrispStrobe/CrispASR/releases/download/v0.8.57/crispasr-windows-x86_64-cuda13.zip)

2. 파일 이름과 ZIP 형식을 그대로 두고 전사할 PC의 한 폴더로 옮깁니다. 리치오 탐색기에서 그 폴더를 엽니다.
3. 회의록 화면에서 녹음 파일을 고른 뒤 **고급 → 전사 엔진 파일 위치 지정**에서 엔진 폴더를 선택하고 **전사 시작**을 누릅니다. 플러그인이 SHA-256을 검증하고 엔진을 준비합니다.

## 지원 범위

- MP3, AAC-LC M4A, PCM WAV(8·16·24·32비트 정수 또는 32비트 float), 8~96 kHz 모노·스테레오. HE-AAC와 ALAC는 파일 선택 단계에서 안내합니다. Windows PC에 Python이나 FFmpeg를 설치할 필요가 없습니다.
- 로컬 Host와 로컬 디스크에 저장된 파일을 사용합니다. 처리 코드의 외부 네트워크 호출은 버전이 고정된 엔진 파일 다운로드에 한합니다. 녹음·전사 내용은 로컬 파일로 처리합니다.
- CUDA 가속에는 호환 NVIDIA 드라이버가 필요합니다. 가속 파일을 받지 못하면 CPU로 완료하고 결과에 원인을 표시하며, 다음 온라인 전사에서 다시 받습니다. CUDA 실행이 실패한 구간부터 CPU로 처리합니다. 오프라인 폴더에 선택 파일이 없으면 CPU로 전사합니다.
- 다운로드를 다시 시작하면 검증 전 임시 파일에서 이어받습니다. Host가 종료되면 다음 기동에서 진행 중이던 전사를 중단으로 표시합니다. 다시 전사는 처음부터 시작합니다. 공식 문서 저장 중에는 원자적 생성의 결과를 기다립니다.
- Ryzen 5 5600X CPU 4스레드에서 모델을 불러오는 시간을 포함해 공개 AMI 영어 10분을 약 23초에 전사했습니다. 실제 속도는 PC와 녹음 조건에 따라 달라집니다.

## 공개 작업과 검사

- `local.meeting-notes.current`와 `local.meeting-notes.recent`는 비서와 CLI에서 읽을 수 있습니다. 최근 결과에는 리치오 문서 경로가 포함됩니다.
- CLI에서 `operation invoke local.meeting-notes.start --input <JSON 파일> --host <로컬 Host 주소> --json`으로 전사를 접수할 수 있습니다. 입력은 `path`(로컬 절대 경로), `language`(`auto`, `ko`, `en`), 선택 `sourceFolder`입니다. 결과의 작업 ID로 `current`를 조회하고 `cancel`로 취소합니다.
- `npm ci`와 `npm test`로 엔진 다운로드 없이 단위 검사를 실행합니다. 코덱 검사는 44.1 kHz 합성 사인파로 만든 AAC-LC·HE-AAC·ALAC 표본을 씁니다.
- 디코더의 배포 조건은 [mpg123-decoder](https://github.com/eshaz/wasm-audio-decoders), [Mediabunny](https://github.com/Vanilagy/mediabunny), [ts-audio](https://github.com/stacksjs/ts-audio)를 따릅니다.

## 업무 흐름 단계

업무 흐름을 지원하는 리치오 Host에서 `local.meeting-notes.start`를 플러그인 단계로 쓸 수 있습니다. 입력 `path`에는 로컬 녹음 파일의 절대 경로를, `language`에는 `auto`, `ko`, `en` 중 하나를 넘깁니다. 오프라인 엔진 파일을 사용할 때는 `sourceFolder`에 해당 폴더의 로컬 절대 경로를 넘길 수 있습니다. 전사가 이미 진행 중이면 이 단계는 실패합니다.

성공하면 단계 결과의 `path`에 만들어진 회의록의 절대 경로가 들어갑니다. 다음 단계는 아래 예시에서 `{{steps.transcribe.path}}`로 경로를 받을 수 있습니다.

```json
{
  "id": "meeting-transcription",
  "name": "회의 녹음 전사",
  "steps": [
    {
      "id": "transcribe",
      "kind": "plugin",
      "operation": "local.meeting-notes.start",
      "input": {"path": "{{trigger.file}}", "language": "auto"}
    }
  ]
}
```

이 예시를 `litzio workflows register <흐름 파일> --host <로컬 Host 주소> --json`으로 등록합니다. `file`에 녹음 파일의 절대 경로를 담은 JSON 입력 파일을 준비한 뒤 `litzio workflows start meeting-transcription --input <입력 파일> --host <로컬 Host 주소> --json`으로 실행합니다.

## 구간과 단락의 경계

처리 구간은 4분 30초를 목표로 합니다. 구간 시작 후 4~5분 범위에서 PCM 음량이 낮게 유지되는 300 ms 이상의 가장 긴 틈의 가운데에서 자릅니다. 길이가 같으면 목표에 가까운 쪽을 고릅니다. 해당 범위에 침묵이 없으면 5분에서 자르고, 양쪽 실행에 경계 앞뒤 5초씩을 포함합니다. 겹침에서 두 전사 결과의 시각이 겹치면 더 넓은 원본 음성 범위를 담은 발화 묶음을 남깁니다. 진행률에는 중복 문맥을 빼고 처리한 원본 길이만 셉니다.

JSON 본문의 공백을 보존하고 단어별 시각을 사용합니다. 단락은 30초가 지난 뒤 처음 나오는 문장 끝, 2초 이상 침묵, 또는 60초를 넘기는 다음 단어 앞에서 끊습니다. 문장이 5분 경계를 지나면 그 단락은 문장이 시작된 소제목 아래에 둡니다.
