# DocLang으로 문서 가져오기

## 목적

PDF, Word, 스캔 PDF의 변환 결과를 DocLang으로 받아 문서 가져오기의 읽기 규칙을 대신할 수 있는지 확인한다. 단일 경로로 바꾸려면 합성 PDF 채점과 괘선 표의 칸 값이 기존 경로 이상이어야 하고, 긴 PDF에서 가짜 제목과 본문에 남은 머리글이 각각 한 자릿수여야 한다. 숫자 변형이 없거나 모두 검출할 수 있어야 한다. Word 구조 손실 없이 긴 PDF를 GPU에서 10분 안에 처리하고 비개발자가 설치할 수 있어야 한다.

## 무엇을 만들었나

- `baseline.mjs`는 플러그인의 변환 함수와 pdf.js 글자 층을 호출한다.
- `make_scan.py`는 공개 LSR 표본 전체를 200 DPI 글자 층 없는 PDF로 만든다. 두 번째 표본에는 고정 시드의 약한 잡음과 0.5° 회전을 적용한다.
- `convert_doclang.py`는 Docling 기본 경로 또는 내장 Granite Docling V2 프리셋으로 변환한다. 읽기 전에 DocLang 파일을 저장한다. Granite가 쪽마다 낸 원문도 로컬에 보관한다.
- `adapt.py` 119줄은 저장된 XML을 `DocLangDocDeserializer`로 읽고 기존 채점 도구의 블록과 표 격자로 옮긴다. PDF 쪽 크기와 제외 쪽은 기준선에서 가져온다. 정답 내용은 어댑터에 전달하지 않는다.
- `grade.mjs`는 기존 합성 정답 채점, 표 비교, 문단 비교를 호출한다. 보호 토큰 차이와 원본 상자의 위치 비교도 저장할 수 있다.

### 실행

Windows에서 Node 24, Python 3.13, uv를 사용했다. GPU는 RTX 3070 Ti 8 GiB다. 다음 PowerShell 예시는 저장소 루트에서 실행한다.

```powershell
$root = Join-Path $env:TEMP 'doclang-spike'
$out = Join-Path $root 'out'
$spike = 'spikes/doclang-pipeline'
$plugin = 'plugins/document-import'
$lsr = "$plugin/pdf/test/fixtures/LSR-1.1-standards.pdf"
$oracle = "$plugin/pdf/test/fixtures/standards.json"
New-Item -ItemType Directory -Path $out -Force | Out-Null
$env:UV_CACHE_DIR = "$root/uv-cache"
$env:UV_PYTHON_INSTALL_DIR = "$root/python"
$env:npm_config_cache = "$root/npm-cache"
$env:HF_HOME = "$root/hf"
$env:HF_HUB_DISABLE_TELEMETRY = '1'
$env:DOCLING_CACHE_DIR = "$root/docling"
$env:TORCH_HOME = "$root/torch"
$env:XDG_CACHE_HOME = "$root/cache"
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:PYTHONUTF8 = '1'
uv venv --python 3.13 "$root/venv"
$py = "$root/venv/Scripts/python.exe"
uv pip install --python $py torch==2.14.1+cu130 torchvision==0.29.1+cu130 --index-url https://download.pytorch.org/whl/cu130
uv pip install --python $py docling==2.156.0 docling-core==2.109.0 transformers==5.25.1 pymupdf==2.2 psutil==7.2.2
if (-not (Test-Path "$plugin/node_modules")) {
    $nodeDeps = Join-Path $root 'document-import-node'
    New-Item -ItemType Directory -Path $nodeDeps -Force | Out-Null
    Copy-Item "$plugin/package.json", "$plugin/package-lock.json" -Destination $nodeDeps
    npm ci --omit=optional --prefix $nodeDeps
    New-Item -ItemType Junction -Path "$plugin/node_modules" -Target "$nodeDeps/node_modules" | Out-Null
}
node "$spike/baseline.mjs" $lsr "$out/lsr"
& $py "$spike/make_scan.py" $lsr $out
& $py "$spike/convert_doclang.py" text cuda $out $lsr
& $py "$spike/convert_doclang.py" scan cuda $out "$out/scan.pdf" "$out/scan-noisy.pdf"
$env:USE_HUB_KERNELS = '0'
& $py "$spike/convert_doclang.py" 2b cuda $out $lsr "$out/scan.pdf" "$out/scan-noisy.pdf"
& $py "$spike/adapt.py" "$out/LSR-1.1-standards-text-cuda.doclang" "$out/lsr-b.json" --baseline "$out/lsr-a.json"
node "$spike/grade.mjs" lsr "$out/lsr-a.json" "$out/lsr-b.json" $oracle > "$out/lsr-b-grade.json"
```

다른 PDF는 먼저 `node plugins/document-import/pdf/pdfjs-probe.mjs <PDF>`로 원본 신호를 확인한다. `grade.mjs ieee <A.json> <후보.json> <source.json>`에는 baseline이 뽑은 글자 층과 블록을 넣는다. CPU 측정은 별도 셸에서 `$env:CUDA_VISIBLE_DEVICES = '-1'`로 GPU를 숨기고 `<경로> cpu <출력> <PDF> --first-page 16 --pages 5`처럼 쪽 범위를 지정한다. Word는 `word cpu`로 변환하고 어댑터의 `--baseline`을 생략한 뒤 `grade.mjs word <A.json> <후보.json>`으로 비교한다. [DocLang 명세](https://github.com/doclang-project/doclang/blob/main/spec.md)

## 결과·관찰

공개 저장소에는 합성 표본의 결과를 싣는다. 추가 로컬 실험의 결과와 쪽별 대조 목록은 작업자 상세 보고서에 둔다.

| 공개 표본과 경로 | 제목 맞음 | 각주 맞음 | 표 격자 | 칸 범위 | 비수식 칸 글자 |
| --- | ---: | ---: | ---: | ---: | ---: |
| LSR A | 15/16 | 12/12 | 8/8 | 139/139 | 135/135 |
| LSR B | 7/16 | 1/12 | 8/8 | 137/139 | 135/135 |
| LSR C 2B | 7/16 | 1/12 | 8/8 | 130/139 | 122/135 |
| LSR C 500M | 6/16 | 0/12 | 7/8 | 138/139 | 128/135 |
| LSR 200 DPI 스캔 B | 6/16 | 0/12 | 8/8 | 139/139 | 124/135 |
| LSR 200 DPI 스캔 C 2B | 6/16 | 1/12 | 8/8 | 130/139 | 123/135 |
| LSR 회전·잡음 스캔 B | 5/16 | 0/12 | 8/8 | 139/139 | 125/135 |
| LSR 회전·잡음 스캔 C 2B | 9/16 | 1/12 | 8/8 | 129/139 | 122/135 |

LSR 글자 PDF에서 A는 독립 수식 3개를 그림으로 보존했다. B의 대응 태그 3개는 수식 본문이 비었다. C는 세 수식의 LaTeX와 원문 번호를 얻었다. 단일 첨자·지수의 중괄호와 번호 태그만 정리한 뒤 식 3개가 정답 문자열과 일치했다. C 표의 한 칸은 `18 ≤ k < 45 107`을 `18 ≤ k < 45107`로 옮겼다. `45107`은 모델의 쪽별 원시 출력에도 있었다.

같은 C 경로는 200 DPI 스캔에서 수식과 번호 3개가 일치했다. 회전·잡음 스캔에서는 3번 수식의 세제곱근을 제곱근으로, 합 기호의 상한 9를 3으로 읽었다. 2B 모델 초기화 뒤 두 스캔의 변환은 각각 69.10초와 69.57초였다.

500M은 글자 층이 있는 공개 LSR만 추가로 변환했다. 정규화 뒤 독립 수식과 번호가 3개 모두 일치했다. 모델 다운로드와 초기화를 포함해 13쪽에 123.57초가 걸렸다. 같은 입력으로 재현하려면 `convert_doclang.py`에서 `2b`를 `500m`으로 바꾼다.

합성 Word 두 표본의 이미지 바이트를 XML에서 다시 읽었다. `notes.docx`의 각주 3개와 미주 1개는 같은 `footnote` 태그로 직렬화됐고 호출 위치와 정의 사이의 연결이 빠졌다. 두 표본 모두 쪽 좌표가 없었다.

내장 Granite V2 2B 프리셋은 첫 실행에서 Triton 의존성 오류가 났다. Transformers의 Hub 커널을 끈 뒤 LSR 13쪽을 166.66초에 완료했으며 GPU 카드 사용량은 2초 간격 샘플에서 8.00 GiB에 근접했다. 저장한 파일은 DocLang 0.10을 표시했다. 모델의 쪽별 원시 출력에는 버전 표기가 없었다. 공개 모델 목록에서 V2 이미지용 GGUF 및 프로젝터 조합을 찾지 못해 Ollama와 LM Studio의 이미지 입력은 검증하지 못했다. [Docling 모델 카탈로그](https://docling-project.github.io/docling/usage/model_catalog/), [Transformers Hub 커널 설정](https://huggingface.co/docs/transformers/kernel_doc/loading_kernels)

## 검증 범위

LSR 정답 채점기는 PDF의 독립 수식을 그림 영역으로만 평가한다. 텍스트 수식은 별도 위치 대조로 계산한다. 긴 PDF에는 저자 정답이 없으므로 기존 경로의 문단과 표 격자를 비교 기준으로 삼고 표 칸 값은 pdf.js 글자 층에서 다시 읽었다. 제목과 토큰 차이는 원본 대조 후보이며, 자동 검출률로 해석할 수 없다. 위치 IoU는 같은 쪽·종류에서 가장 겹치는 A 상자를 사용하며 동점이나 중복을 제거하는 일대일 대응이 아니다.

## 현재 결정과 어긋나는 점

문서 가져오기는 현재 PDF와 Word를 플러그인에서 변환한다. 이 실험은 모델과 임시 Python 어댑터로 대체 경로를 재기 위해 기존 제품의 출력 규칙을 실험 바깥에 두었다. 관련 결정과 근거는 [문서 가져오기 README](../../plugins/document-import/README.md)와 [첫 시도의 교훈](../../docs/lessons.md)에 있다.

## 결론 및 후속

미정. 합성 표본 점수와 Word 구조 조건이 미달이므로 현재 가져오기를 유지할 것을 추천한다. DocLang은 스캔·수식·어려운 표를 보조하는 부품 후보로만 남긴다. 채택 여부는 원문 대조와 함께 소유자가 판정한다.

## 코드 위치

- 브랜치 `spike/doclang-pipeline`
- 주석 태그 `spike/2026-12-03-doclang-pipeline`가 마지막 커밋을 가리킨다.
