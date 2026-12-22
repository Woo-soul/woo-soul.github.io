# Bioimpedance Studio

## Real-time Gesture Recognition

`projects/gesture-recognition/index.html`에서 Chrome 또는 Edge로 PC 기반 Hold 테스트를 실행합니다. 기존 측정 페이지가 같은 포트를 사용 중이면 먼저 연결을 해제합니다.

- Free Mode에서 Start Free를 누르고 Neutral을 유지하면 마지막 10프레임으로 기준선을 계산합니다. 이후 매 프레임 예측하며 Calibrate Neutral로 다시 보정할 수 있습니다. 정답을 지정하지 않아 채점하지 않습니다. 정지 상태에서도 9개 중 하나가 출력됩니다. 최근 50개 예측을 표시하고 CSV에는 전체 기록을 저장합니다.
- Test Mode에서는 Target gestures에서 안내할 동작을 선택합니다. Hold time은 동작 유지 시간입니다. 선택한 동작만 라운드에 포함하며 예측 후보는 9개 그대로입니다.
- 파일에 지원 모델이 하나면 자동 선택합니다. 두 모델이 들어 있으면 선택 메뉴가 표시됩니다.

1. 기본값은 921600 baud입니다. Live UART에서 Auto는 한 줄에 숫자 51개면 Magnitude, 102개면 Magnitude와 Phase가 교대로 들어온다고 가정합니다. Magnitude 51개 다음에 Phase 51개가 오는 경우 102 Grouped를 선택하세요. 모델 없이도 수신 바이트, 유효 프레임, 오류, 원문과 최신 51채널 값을 볼 수 있습니다. 막대 높이는 프레임별 최솟값과 최댓값에 맞춰 표시됩니다.
2. Connect UART로 포트를 선택하고 Load Model로 로컬 `.tci.json`을 엽니다. 유효한 데이터가 들어오면 Start Test가 활성화됩니다.
3. Neutral 안내에 맞춰 자세를 유지합니다. 마지막 10개 프레임의 채널별 평균이 기준선입니다. 10개가 모이기 전에는 Neutral이 연장됩니다.
4. 왼쪽 Target에 맞춰 동작합니다. 오른쪽에는 매 프레임 예측이 표시됩니다. Neutral은 지시된 상태이며 모델이 검출하지 않습니다. Hold 중 움직이지 않아도 9개 중 하나가 출력됩니다.
5. 각 Hold의 첫 2개 프레임은 표시만 합니다. 이후 모든 프레임을 채점합니다. Voting을 켜면 최근 예측에서 가장 많은 표를 받은 라벨을 사용하고 동률이면 가장 최근 라벨을 사용합니다. History는 구간별 최빈 예측, 정확도와 행렬은 프레임 기준입니다. Export CSV에는 전환 구간과 중단된 구간도 포함합니다.

### 로컬 모델 생성

저장소 루트에서 Python, NumPy, scikit-learn, threadpoolctl, Node.js로 실행합니다.

```powershell
python projects/gesture-recognition/train.py "C:\data\session\Round-wise" --verify
```

Individual 810개로 학습하고 H_all에서 추출한 810개로 검증합니다. `--verify`는 JavaScript와 Python 예측을 비교합니다. 생성 파일은 Git에서 제외한 `private-models/`에 저장됩니다. 이 폴더를 웹 배포 대상에서 제외하세요.

교체 모델은 `tci-hold-1` JSON 형식을 사용합니다. 모델 출력 순서대로 labels, 51차원 mean과 scale, ANN 또는 SVM이 필요합니다. ANN은 단일 ReLU 은닉층의 scikit-learn coefs_ 및 intercept_를 w, b로 저장합니다. RBF SVM은 sv, dual, bias, gamma, counts를 사용합니다. 전처리나 구조가 달라지면 추론 코드도 변경해야 합니다.

## Impedance Analysis

Chrome 또는 Edge에서 Web Serial API로 USB Serial / UART 데이터를 직접 읽고, bioimpedance magnitude/phase 값을 time-series와 channel response로 동시에 plot하는 정적 웹앱입니다.

서버, Python, Node.js 없이 정적 파일만으로 동작합니다. Plot 라이브러리는 CDN에서 uPlot을 불러옵니다.

## File Structure

```text
index.html                         # main hub page
style.css                          # main hub style
README.md
projects/
  bioimpedance/
    index.html                     # Impedance Analysis
    style.css
    app.js
    baseline.js                   # magnitude grouping and display transforms
    correlation.js                # analysis controls, comparison plots, CSV
    correlation-worker.js         # Pearson calculations in a Web Worker
  channel-response/
    index.html                     # redirects to the unified Impedance Analysis page
    app.js                         # legacy file, not linked by the current hub
```

GitHub Pages 주소로 접속하면 먼저 main hub가 열립니다. `Impedance Analysis` 카드를 누르면 시간에 따른 impedance plot과 최신 frame의 채널별 magnitude/phase profile을 한 화면에서 볼 수 있습니다.

## Important Architecture

GitHub 서버가 serial 데이터를 받는 구조가 아닙니다.

```text
MCU / USB Serial / UART
        ↓
사용자의 Chrome 또는 Edge 브라우저
        ↓
Web Serial API로 로컬 COM port 읽기
        ↓
브라우저 안에서 parsing, plot, CSV 저장
```

GitHub Pages는 HTML/CSS/JS 파일을 HTTPS 웹사이트로 배포할 뿐입니다. Serial 데이터는 사용자의 브라우저와 로컬 컴퓨터 안에서 처리됩니다.

## MCU Serial Output Format

MCU는 newline으로 끝나는 CSV 한 줄을 계속 출력해야 합니다.

Channel count는 사용자가 직접 설정합니다. `Magnitude + Phase` 모드에서는 한 줄에 `channel_count * 2`개의 숫자가 필요하고, `Magnitude only` 또는 `Phase only` 모드에서는 한 줄에 `channel_count`개의 숫자가 필요합니다.

기본 interleaved format:

```text
ch1_mag,ch1_phase,ch2_mag,ch2_phase,...,ch12_mag,ch12_phase
```

예:

```text
67.451,0.048,67.428,0.067,67.434,0.060,67.500,0.055,67.481,0.052,67.490,0.050,67.455,0.049,67.438,0.064,67.470,0.058,67.462,0.053,67.477,0.051,67.468,0.056
```

grouped format:

```text
ch1_mag,ch2_mag,...,ch12_mag,ch1_phase,ch2_phase,...,ch12_phase
```

Output mode:

- `Magnitude + Phase`: 한 줄에 `channel_count * 2`개 숫자를 보냅니다. `Input format`에서 interleaved 또는 grouped를 고릅니다.
- `Magnitude only`: 한 줄에 `channel_count`개 magnitude 숫자만 보냅니다. 예: `ch1_mag,ch2_mag,...,chN_mag`
- `Phase only`: 한 줄에 `channel_count`개 phase 숫자만 보냅니다. 예: `ch1_phase,ch2_phase,...,chN_phase`

빈 줄, header line, 문자 포함 line, 값 개수 mismatch, `NaN`, `Infinity`, `-Infinity`가 들어간 line은 invalid line으로 버리고 parsing error count만 증가시킵니다.

## GUI Layout

상세 GUI는 다음 구조입니다.

```text
top control panel
compact serial status strip
time-series magnitude plot | time-series phase plot
channel magnitude profile | channel phase profile
formula plot
```

Time-series plot은 수신된 sample들을 선으로 이어서 표시하고, channel response plot은 최신 valid frame을 channel 축 기준으로 표시합니다.

상단에는 Connect와 Disconnect가 있고 상태 표시줄 아래에는 Pause/Resume, Clear, Logging, Stopwatch가 있습니다. 단일 출력 모드에서는 해당 신호의 두 그래프가 각각 가용 너비 전체를 사용합니다.

## Baseline

Magnitude를 수신하는 상태에서 안정 구간에 `Capture baseline`을 누릅니다. 이후 Duration(기본 3초) 동안 받은 유효 프레임의 채널별 평균을 Z₀로 고정합니다. MCU의 Magnitude 단위는 Ω으로 가정합니다. Pause 또는 연결 종료는 캡처를 취소합니다. 다시 연결하거나 Clear, 출력 형식 변경, Baseline Reset을 실행하면 기준값이 초기화됩니다.

- Similar baselines는 가까운 그룹부터 병합하며 그룹 내 최고·최저 기준값 차이가 Max spread(기본 8 Ω)를 넘지 않게 합니다. 허용 폭을 변경하면 재측정 없이 그룹을 다시 만듭니다. 버튼에 표시된 수치는 반올림한 범위와 채널 수입니다.
- Fixed intervals는 0을 기준으로 일정 간격으로 묶습니다(하한 포함, 상한 제외). Custom range와 Reference channel은 양 끝을 포함하며 Apply로 선택합니다.
- Custom range에서 `+ Add group`을 누르면 현재 브라우저에 Ω 범위만 저장됩니다. 그룹 버튼으로 전환하고 Combine groups로 여러 범위를 함께 선택합니다. ×는 저장된 범위만 삭제합니다. 새 기준값을 캡처하면 각 그룹의 채널 목록을 다시 계산하고, 해당 채널이 없는 그룹은 비활성화합니다.
- 그룹 버튼으로 Magnitude 시계열 채널을 선택합니다. Combine groups로 여러 그룹을 함께 선택하거나 제거하고 범례로 개별 채널을 조정합니다.
- Magnitude display에서 Absolute, ΔZ(현재 크기 − Z₀), 상대 변화율(100 × ΔZ / Z₀)을 고릅니다. 변화율은 Min Z₀(기본 0.1 Ω) 미만인 채널을 제외합니다. Channel Response, Formula, CSV, Pearson에는 원본 값이 사용됩니다.

## Live correlation

Time-Series 옆의 `Live correlation`을 켜면 별도 Web Worker에서 동시 수신된 유효 프레임으로 Pearson 상관계수를 계산합니다. localhost 또는 HTTPS에서 사용하세요. 측정 시작부터 누적하려면 연결 전 켜 두세요.

- `Recent`는 최근 Window 구간(기본 10초), `Cumulative`는 분석 시작 이후 전체를 사용합니다. 갱신 주기는 기본 1초입니다. 최근 구간을 늘리면 이미 버린 데이터는 복원되지 않고 새 프레임으로 채워집니다.
- 분석을 끄면 연산이 중단되고 분석 기록이 사라집니다. 연결 시작, Clear, 채널 수·입력 형식·출력 모드 변경도 분석을 초기화합니다. 패널의 Reset은 분석만 초기화합니다. Pause 동안 프레임을 건너뜁니다. 재개하면 최근 구간은 경과 시간을 반영합니다.
- Source로 Magnitude 또는 Phase를 선택합니다. Phase는 수신 숫자로 계산하므로 위상 경계에서 생기는 급변에 주의하세요.
- 전체 조합, 선택 채널끼리(예: `1,3,5-8`), 기준 채널 대 나머지 중 선택합니다. 기본값은 숨긴 채널도 포함합니다. Analyze visible channels only를 켜면 선택한 Source의 Time-Series에 표시되는 채널로 결과를 제한합니다. 전체 누적 통계는 유지됩니다.
- 기본 순위는 양의 r이 0.90 이상인 상위 10쌍입니다. Negative는 음수만, Both는 부호를 유지하며 절댓값 순으로 표시합니다. 최소 3개 샘플부터 계산하며 값이 일정한 채널은 제외합니다.
- 결과를 클릭하면 두 채널의 최근 Time-Series 표시 구간을 비교합니다. Normalize는 그 구간에서 채널별 평균을 빼고 표준편차로 나눕니다. Export pairs CSV는 현재 순위에 표시된 결과를 저장합니다.
- `Pairs CSV filename`에서 상관계수 결과의 파일명을 지정합니다. 확장자 .csv는 자동으로 붙고, 비워두면 기존처럼 correlation-타임스탬프.csv로 저장됩니다. 측정 데이터의 CSV filename과는 별개입니다.
- 높은 양의 상관은 중복 후보를 찾는 단서입니다. 클래스별 분류 성능이나 채널 제거 효과를 직접 측정하지 않습니다.

## Formula Plot

Formula Plot에서는 channel 값을 조합해서 새로운 trace를 만들 수 있습니다.

지원 문법:

- `ch1`, `ch2`, ..., `chN`
- 숫자
- 괄호
- `+`, `-`, `*`, `/`

예:

```text
ch1 - ch2
(ch1 + ch2) / 2
ch3 / ch4
ch1 * 0.5
```

사용 방법:

1. Source에서 `Magnitude` 또는 `Phase`를 고릅니다.
2. Formula에 `ch1 - ch2` 같은 식을 입력합니다.
3. Label은 비워도 되고 원하는 이름을 넣어도 됩니다.
4. `Add trace`를 누르면 아래 Formula Plot에 추가됩니다.
5. `Clear formulas`를 누르면 formula trace가 모두 삭제됩니다.

Formula는 임의 JavaScript를 실행하지 않습니다. 앱 내부 parser가 channel, 숫자, 괄호, 사칙연산만 허용합니다.

## Basic Use

1. Chrome 또는 Edge에서 페이지를 엽니다.
2. Baudrate를 MCU 설정과 맞춥니다.
3. Channel count를 실제 channel 수로 설정합니다. 선택 전 기본값은 비어 있습니다.
4. Input format을 `interleaved` 또는 `grouped`로 선택합니다.
5. Display window seconds를 설정합니다. 기본값은 최근 `10`초입니다.
6. `Connect`를 누르고 브라우저 팝업에서 MCU가 연결된 COM port를 직접 선택합니다.

Web Serial API 보안 정책상 앱이 자동으로 COM port를 선택할 수 없습니다. 사용자가 반드시 `Connect` 버튼을 누르고 직접 port를 선택해야 합니다.

## Baudrate / Channel Count

Baudrate 후보:

- `115200`
- `230400`
- `460800`
- `921600`
- `1000000`

Baudrate는 serial port를 열 때 적용됩니다. 연결 중 baudrate를 바꾸려면 disconnect 후 다시 connect하세요.

Channel count는 실제 MCU가 출력하는 channel 수와 일치해야 하며, 앱에서는 최대 168 channel까지 설정할 수 있습니다. 예를 들어 12 channel일 때 `Magnitude + Phase`는 24개 숫자, `Magnitude only`와 `Phase only`는 12개 숫자를 한 줄에 출력해야 합니다.

## CSV Logging

`CSV filename`에 파일명을 입력한 뒤 `Start logging`을 누르면 이후 수신되는 valid frame이 브라우저 메모리에 저장됩니다. 파일명이 비어 있으면 앱이 timestamp 기반 기본 파일명을 만듭니다.

`Stop logging`을 누르면 Chrome/Edge에서는 가능한 경우 저장 대화상자가 열리고, 그렇지 않으면 입력한 파일명으로 CSV 다운로드가 시작됩니다.

스톱워치는 CSV logging과 독립적으로 동작합니다. `Start stopwatch`, `Stop stopwatch`, `Reset stopwatch` 버튼으로 원하는 측정 구간 시간을 따로 잴 수 있습니다.

CSV header:

```text
timestamp_ms,ch1_mag,ch1_phase,ch2_mag,ch2_phase,...,chN_mag,chN_phase
```

CSV 저장은 브라우저에서만 수행됩니다. 서버로 업로드되지 않습니다.

## GitHub Pages Deployment

1. GitHub에서 새 repository를 만듭니다.
2. 이 폴더의 파일을 repository에 올립니다.
   - `index.html`
   - `style.css`
   - `README.md`
   - `projects/bioimpedance/index.html`
   - `projects/bioimpedance/style.css`
   - `projects/bioimpedance/app.js`
   - `projects/bioimpedance/baseline.js`
   - `projects/bioimpedance/correlation.js`
   - `projects/bioimpedance/correlation-worker.js`
3. GitHub repository에서 `Settings`로 이동합니다.
4. 왼쪽 메뉴의 `Pages`를 엽니다.
5. `Build and deployment`에서 `Deploy from a branch`를 선택합니다.
6. Branch는 보통 `main`, folder는 `/root`를 선택합니다.
7. 저장 후 잠시 기다리면 GitHub Pages URL이 생깁니다.

가장 짧은 추천 주소:

```text
https://woo-soul.github.io/index.html
```

이 주소를 쓰려면 GitHub username이 `woo-soul`이어야 하고, repository 이름을 `woo-soul.github.io`로 만들면 됩니다.

GitHub username이 다른 경우에는 repository 이름을 원하는 이름으로 만들어 다음 형태를 쓰는 것이 가장 단순합니다.

```text
https://YOUR_ID.github.io/REPOSITORY_NAME/
```

Main hub:

```text
https://YOUR_ID.github.io/REPOSITORY_NAME/
```

Impedance Analysis:

```text
https://YOUR_ID.github.io/REPOSITORY_NAME/projects/bioimpedance/index.html
```

Legacy Channel Response URL, redirects to Impedance Analysis:

```text
https://YOUR_ID.github.io/REPOSITORY_NAME/projects/channel-response/index.html
```

GitHub Pages에서는 `/projects/bioimpedance/`도 보통 `index.html`로 열리지만, 로컬에서 파일을 직접 열 때 폴더 목록이 뜨는 일을 피하려면 `index.html`까지 명시하는 편이 안전합니다.

## Recommended Browser

Web Serial API는 모든 브라우저에서 안정적으로 지원되는 기능이 아닙니다. Chrome 또는 Edge 최신 버전에서 테스트하는 것을 권장합니다.

## Troubleshooting

### `navigator.serial` is undefined

원인:

- Chrome/Edge가 아닌 브라우저를 사용 중입니다.
- HTTPS 또는 localhost가 아닌 환경에서 열었습니다.
- 브라우저/OS 정책으로 Web Serial이 막혀 있습니다.

해결:

- Chrome 또는 Edge 최신 버전을 사용하세요.
- GitHub Pages의 `https://...github.io/...` 주소에서 여세요.
- 로컬 테스트는 `http://localhost` 또는 `http://127.0.0.1` 서버로 여세요.

### COM port busy

하나의 COM port는 보통 여러 프로그램이 동시에 열 수 없습니다.

Tera Term, Arduino Serial Monitor, SerialPlot, Python script, 다른 GUI 프로그램이 같은 port를 열고 있으면 이 웹앱이 연결하지 못할 수 있습니다.

### Connected인데 plot이 비어 있음

상단 status strip의 `RX bytes`, `Lines`, `Buffered`, `Errors`를 확인하세요.

```text
RX bytes = 0
```

브라우저가 실제 serial byte를 받지 못하고 있습니다. wrong COM port, MCU 출력 중지, USB/드라이버 문제, baudrate 문제 등을 확인하세요.

```text
RX bytes > 0, Lines = 0, Buffered 증가
```

바이트는 들어오지만 newline으로 끝나는 완성된 줄이 오지 않는 상태입니다. MCU가 각 frame 끝에 `\n` 또는 `\r\n`을 보내는지 확인하세요.

```text
Lines > 0, Errors 증가, Frames = 0
```

줄은 들어오지만 CSV 형식이 앱 설정과 맞지 않습니다. Channel count, interleaved/grouped 설정, 값 개수, 문자/header, `NaN`/`Infinity` 포함 여부를 확인하세요.

### Baudrate mismatch

MCU baudrate와 웹앱 baudrate가 다르면 값이 깨지거나 parsing error가 증가합니다. MCU firmware의 baudrate와 앱의 baudrate를 동일하게 맞추고 reconnect하세요.

### Value count mismatch

예를 들어 channel count가 `12`이면 한 줄에 숫자가 정확히 `24`개 있어야 합니다.

### `file://`로 열었을 때 동작하지 않음

Web Serial은 보안 컨텍스트에서 동작해야 합니다. GitHub Pages처럼 HTTPS로 열거나, 로컬 테스트는 `localhost` 서버로 여는 것을 권장합니다.

간단한 로컬 테스트 예:

```bash
python -m http.server 8000
```

그 다음 브라우저에서:

```text
http://127.0.0.1:8000/
```

## References

- [MDN Web Serial API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Serial_API)
- [Chrome Web Serial API guide](https://developer.chrome.com/docs/capabilities/serial)
- [GitHub Pages docs](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)
