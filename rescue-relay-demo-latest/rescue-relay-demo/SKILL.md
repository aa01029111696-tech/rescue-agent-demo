---
name: 스마트폰 센서 기반 3단계 자율 조난 대응 AI 에이전트
description: >
  스마트폰 가속도계(G센서) + GPS 로 실제 충격·위치를 측정하고,
  14바이트 초압축 패킷으로 서버에 전송하여 3단계 자율 판단(센서 융합·패킷·AI 라우팅)을
  수행한 뒤 텔레그램 봇으로 보호자 브리핑을 발송하는 구현 스킬.
  인터넷 끊김 상황을 가정한 로컬 저장 옵션을 포함하며,
  데모 시연 페이지(rescue-relay-demo) 와 별도 API 서버(jonan-sensor-api) 로 구성된다.
---

# 스마트폰 센서 기반 3단계 자율 조난 대응 AI 에이전트

## 1. 전체 흐름

```
[내 스마트폰]                        [서버 (jonan-sensor-api)]       [텔레그램]
 가속도계(G센서) + GPS 실제 측정        3단계 자율 판단                봇 API
 ↓ 충격값(G) + 위치(lat,lon)            ↓ 계산·판단                  ↓ 보호자에게
 ↓ 14바이트 초압축 패킷 생성            ↓ 보호자 브리핑 생성           ↓ 메시지 발송
 ↓ 서버로 POST 전송                      ↓ 텔레그램 발송 준비
```

### 단계 상세

1. **스마트폰 센서 측정 (실제)**
   - `DeviceMotionEvent` / `Accelerometer API`로 3축 가속도 측정
   - 가속도 크기(magnitude) = √(x² + y² + z²) 가 임계값(데모 기준 5.5G) 초과 시 "충격 이벤트" 판정
   - 충격 시점의 `Geolocation API`로 현재 위치(위도, 경도) 획득
   - 배터리 잔량(Battery API) 확인 (옵션)

2. **초압축 패킷 생성**
   - 14바이트 크기 패킷 (개념 시뮬레이션 + 실제 바이너리 인코딩)
   - 포함 정보: 사건 유형(A/B/C), 충격값(×10), 기압변화(×10), 배터리, 위도(×10000, 3바이트), 경도(×10000, 3바이트), 체크섬(1바이트)
   - 타임스탬프는 패킷에서 제외 — 서버에서 수신 시각으로 기록

3. **서버 전송 및 3단계 자율 판단**
   - 새 API 서버(`jonan-sensor-api`) 의 `POST /api/result` 엔드포인트로 패킷 + 이벤트 데이터 전송
   - 서버 측 3단계 판단:
     - ① 센서 융합 자율 인지 (충격 magnitude × 기압 변화 × 미동 융합)
     - ② 바이트 단위 초압축 패킷 생성 및 해석
     - ③ AI 지능형 라우팅 및 보호자 브리핑 생성
   - 판단 완료 후 텔레그램 봇 API 로 보호자 메시지 발송

4. **보호자 알림 (텔레그램)**
   - 텔레그램 봇 토큰(`TELEGRAM_BOT_TOKEN`) 사용
   - 보호자 채팅 ID(`TELEGRAM_CHAT_ID`) 로 HTML 메시지 발송
   - 메시지 내용: 위치, 사건 유형, 충격값, 기압 변화, 미동, 배터리, 전송 방식 등

---

## 2. 구성 파일 (현재 구현)

### 2-1. 폰 앱 / 데모 페이지
- **경로:** `rescue-relay-demo/public/index.html`
- **역할:**
  - 모바일 웹페이지 (반응형, 모바일 우선, 다크 테마)
  - 사건 유형 선택(A/B/C), 충격(G)·기압(hPa)·배터리(%) 수동 입력 + 시연 값
  - "▶ 시뮬레이션 실행" 버튼 → 5단계 흐름 자동 진행
  - **실제 센서 연동 버튼:**
    - "📱 실제 충격·위치 측정 시작" → DeviceMotion + Geolocation + Battery 실제 측정
    - "iOS 권한 요청 (필요 시)" → iOS 모션 권한 사전 요청
  - 초압축 패킷 생성 (14바이트 헥스 덤프 표시)
  - 서버(API) 연동 → 결과(보호자 브리핑 + AI 라우팅 후보) 표시
  - 이벤트 로그 표시 (60개까지, 최신 먼저)
- **실제 센서 연동:** `DeviceMotion` + `Geolocation` + `Battery API` 활성화 (아래 3절 참고)

### 2-2. 새 API 서버 (jonan-sensor-api)
- **경로:** `jonan-sensor-api/api/result.js`
- **역할:** Vercel 서버리스 함수
  - `POST /api/result` : 폰 앱이 보낸 패킷 + 이벤트 데이터 수신
    - 3단계 자율 판단 수행 (`performJudgment()`)
    - 보호자 브리핑 HTML 생성 (`buildTelegramMessage()`)
    - 텔레그램 봇 API 로 메시지 발송 (`sendTelegramMessage()`)
    - JSON 응답 반환 (판단 결과, 브리핑, 패킷, 라우팅, 텔레그램 발송 결과)
  - `GET /api/result` : 저장 기록 없음 — 데모 확인용 간단 응답
  - CORS 허용 (`Access-Control-Allow-Origin: *`)
- **환경 변수:**
  - `TELEGRAM_BOT_TOKEN` — 텔레그램 봇 토큰
  - `TELEGRAM_CHAT_ID` — 보호자 채팅 ID
  - `LOG_LEVEL` (선택) — `debug` | `info` | `silent`

### 2-3. Vercel 설정 (rescue-relay-demo)
- **경로:** `rescue-relay-demo/vercel.json`
- **역할:** Vercel 빌드·라우팅 설정
  - `public/**` → 정적 파일 (`@vercel/static`)
  - `api/**` → 서버리스 함수 (`@vercel/node`)
  - `/` → `/public/index.html`
  - `/api/relay` → `/api/relay.js`

### 2-4. 중계 API (보조)
- **경로:** `rescue-relay-demo/api/relay.js`
- **역할:** Vercel 서버리스 함수 (보조)
  - `POST /api/relay` : 패킷 수신·기록(인메모리) + 기존 MVP 로 포워딩 시도
  - `GET /api/relay` : 저장된 중계 기록 조회 (데모 확인용)
  - 환경 변수 `MVP_TARGET_URL` 으로 포워딩 대상 변경 가능

---

## 3. 실제 폰 센서 연동 방법

### 3-1. 가속도 (DeviceMotion)

```js
// 권한 요청 (iOS 필수 — 사용자 제스처 후)
function requestMotionPermission() {
  return new Promise((resolve) => {
    if (typeof DeviceMotionEvent !== 'undefined' &&
        typeof DeviceMotionEvent.requestPermission === 'function') {
      DeviceMotionEvent.requestPermission()
        .then(state => resolve(state === 'granted'))
        .catch(() => resolve(false));
    } else {
      resolve(true); // Android 등 (권한 팝업 없는 경우)
    }
  });
}

// 리스너 등록 및 충격 감지
let shockDetected = false;
let lastShockTime = 0;
const SHOCK_THRESHOLD_G = 5.5; // 데모 기준 (실제 사용 시 환경별 조정)

function startMotionListeners() {
  if (motionListenersActive) return;
  if (!motionPermissionGranted) return;
  window.addEventListener('devicemotion', onDeviceMotion);
  motionListenersActive = true;
}

function stopMotionListeners() {
  window.removeEventListener('devicemotion', onDeviceMotion);
  motionListenersActive = false;
}

function onDeviceMotion(event) {
  const acc = event.accelerationIncludingGravity || event.acceleration;
  if (!acc) return;
  const { x, y, z } = acc;
  const gX = x / 9.81, gY = y / 9.81, gZ = z / 9.81;
  const magnitude = Math.sqrt(gX*gX + gY*gY + gZ*gZ);

  if (magnitude > SHOCK_THRESHOLD_G && !shockDetected) {
    shockDetected = true;
    lastShockTime = Date.now();
    // 충격 이벤트 처리 (위치 획득 → 패킷 생성 → 전송)
  }
}
```

**주의:**
- Android Chrome: 별도 권한 요청 없이 리스너 등록 가능
- iOS Safari: 반드시 사용자 제스처(버튼 탭) 후 `DeviceMotionEvent.requestPermission()` 호출 필요
- 백그라운드 동작은 OS 제한 있음 (데모/프로토타입 수준)
- 임계값 5.5G 는 시연용. 실제 폰·환경에 따라 보정 필요

### 3-2. 위치 (Geolocation)

```js
function getLocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Geolocation 미지원'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      pos => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy }),
      err => reject(err),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }
    );
  });
}
```

### 3-3. 배터리 잔량 (옵션)

```js
async function getBatteryLevel() {
  if ('getBattery' in navigator) {
    const bat = await navigator.getBattery();
    return Math.round(bat.level * 100);
  }
  return 77; // 기본 시연값
}
```

### 3-4. 전체 충격 이벤트 처리 흐름 (데모 구현 참고)

```js
async function runFromSensor() {
  // 1. 권한 확인/요청
  if (!motionPermissionGranted) {
    const granted = await requestMotionPermission();
    if (!granted) { /* 수동 입력 폴백 */ return startSim(); }
  }
  // 2. 리스너 시작
  startMotionListeners();
  // 3. 충격 감지 대기 (15초 타임아웃)
  const result = await shockPromise; // 충격 감지 또는 타임아웃
  stopMotionListeners();
  // 4. 위치 획득
  let location = null;
  try { location = await getLocation(); } catch (e) { /* 위치 실패 처리 */ }
  // 5. 배터리 확인
  const battery = await getBatteryLevel();
  // 6. 측정값으로 입력 필드 갱신
  document.getElementById('inpShock').value = shockValue.toFixed(1);
  document.getElementById('inpBattery').value = battery;
  // 7. 시뮬레이션 실행
  return startSim();
}
```

---

## 4. 초압축 패킷 (14바이트)

### 4-1. 패킷 구조

| 바이트 | 의미 | 인코딩 |
|--------|------|--------|
| 0~2 | RSC 헤더 | `0x52 0x53 0x43` (고정) |
| 3 | 사건 유형 | A=65, B=66, C=67 (charCode) |
| 4 | 충격 (×10) | `Math.round(shock * 10) & 0xFF` |
| 5 | 기압 변화 (×10) | `Math.round(pressure * 10) & 0xFF` |
| 6 | 배터리 (%) | `battery & 0xFF` |
| 7~9 | 위도 (×10000, 3바이트 big-endian) | `Math.round(lat * 10000)` → 바이트 3개 |
| 10~12 | 경도 (×10000, 3바이트 big-endian) | `Math.round(lon * 10000)` → 바이트 3개 |
| 13 | 체크섬 | 전체 13바이트 합산 & 0xFF |

**총 14바이트** (타임스탬프 제외 — 서버에서 수신 시각으로 기록)

### 4-2. encode/decode 예시 (데모 구현 참고)

```js
function buildPacket(data) {
  const h = [0x52, 0x53, 0x43];            // RSC
  const t = (data.event || 'B').charCodeAt(0) || 66;
  const s = Math.min(Math.round((data.shock || 0) * 10), 255) & 0xFF;
  const p = Math.min(Math.round((data.pressure || 0) * 10), 255) & 0xFF;
  const b = Math.min((data.battery || 0) & 0xFF, 255);

  const latScaled = Math.max(0, Math.min(9000000, Math.round((data.lat || 0) * 10000)));
  const lonScaled = Math.max(0, Math.min(18000000, Math.round((data.lon || 0) * 10000)));
  const latB = [(latScaled >> 16) & 0xFF, (latScaled >> 8) & 0xFF, latScaled & 0xFF];
  const lonB = [(lonScaled >> 16) & 0xFF, (lonScaled >> 8) & 0xFF, lonScaled & 0xFF];

  const chkSum = ((h[0]+h[1]+h[2] + t + s + p + b +
                   latB[0]+latB[1]+latB[2] + lonB[0]+lonB[1]+lonB[2]) >>> 0) & 0xFF;

  const bytes = [
    h[0], h[1], h[2], t, s, p, b,
    latB[0], latB[1], latB[2],
    lonB[0], lonB[1], lonB[2],
    chkSum,
  ];

  // 위치 복원 (검증용)
  const latRecon = (bytes[7] << 16) | (bytes[8] << 8) | bytes[9];
  const lonRecon = (bytes[10] << 16) | (bytes[11] << 8) | bytes[12];
  const latDec = Math.round(latRecon / 10000 * 10000) / 10000;
  const lonDec = Math.round(lonRecon / 10000 * 10000) / 10000;

  return {
    header: 'RSC',
    type: data.event || 'B',
    shockByte: s, pressureByte: p, batteryByte: b,
    positionBytes: bytes.slice(7, 13).map(v => v.toString(16).padStart(2,'0').toUpperCase()).join(' '),
    position: `${latDec.toFixed(4)}°N, ${lonDec.toFixed(4)}°E`,
    checksum: chkSum.toString(16).padStart(2,'0').toUpperCase(),
    rawSizeBytes: 14,
    rawHex: bytes.map(v => v.toString(16).padStart(2,'0').toUpperCase()).join(' '),
    rawBits: 14 * 8,
  };
}
```

**위치 인코딩 검증:**
- 위도 38.1193° → ×10000 → 381193 → 바이트 `[0x05, 0xD1, 0x09]` → 복원 시 38.1193° ✓
- 경도 128.4654° → ×10000 → 1284654 → 바이트 `[0x13, 0x9A, 0x2E]` → 복원 시 128.4654° ✓

---

## 5. 서버 3단계 자율 판단 (jonan-sensor-api/api/result.js)

서버 측 3단계 판단 로직 (`performJudgment()`):

1. **① 센서 융합 자율 인지**
   - 충격 magnitude × 기압 변화 × 미동(microMotion) 융합
   - 충격 ≥ 5.5G → "위험(추락 추정)", ≥ 3.0G → "주의(충격 감지)", 그 외 "정상 범위"
   - 기압 변화 ≥ 1.5hPa → "기압 급변 (고도 변화/기상 변화 가능)"
   - 미동 ≥ 60초 → "장시간 미동 (의식 저하/움직임 제한 가능성)"

2. **② 바이트 단위 초압축 패킷 생성/해석**
   - 클라이언트에서 보낸 패킷 또는 서버 측 `buildPacket()` 으로 패킷 생성
   - 패킷에서 위치 복원 (위도·경도 3바이트씩 디코딩)

3. **③ AI 지능형 라우팅 및 보호자 브리핑**
   - 라우팅 후보: 인터넷 직접 전송, 오프라인 저장 후 재송출 등
   - 보호자 브리핑 생성: 조난자, 사건 유형, 위치, 충격, 기압 변화, 미동, 배터리, 전송 방식, 패킷 정보, 사건 발생 시각
   - 텔레그램 HTML 메시지 생성 (`buildTelegramMessage()`)

### 텔레그램 발송 (`sendTelegramMessage()`)

```js
async function sendTelegramMessage(text) {
  if (!BOT_TOKEN || !CHAT_ID) {
    return { ok: false, reason: 'TELEGRAM_BOT_TOKEN 또는 CHAT_ID 미설정' };
  }
  const url = `https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: CHAT_ID,
      text: text,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    }),
    signal: AbortSignal.timeout(8000),
  });
  const json = await res.json();
  return json.ok
    ? { ok: true, result: json.result }
    : { ok: false, reason: json.description || '알 수 없는 오류' };
}
```

---

## 6. 텔레그램 봇 설정 (실제 발송용)

### 6-1. 봇 생성
1. 텔레그램 `@BotFather` → `/newbot` → 봇 이름·username 설정
2. BotFather 가 주는 **API 토큰** 복사 → 환경 변수 `TELEGRAM_BOT_TOKEN`

### 6-2. 보호자 채팅 ID 확인
1. 봇을 보호자에게 추가 → 보호자가 봇에게 메시지 발송
2. `GET https://api.telegram.org/bot<토큰>/getUpdates` → `message.chat.id` 확인
3. 또는 `@userinfobot` 활용

### 6-3. 테스트 발송
```bash
curl -X POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/sendMessage" \
  -H "Content-Type: application/json" \
  -d '{"chat_id":"<채팅ID>","text":"테스트"}'
```

### 6-4. 보안 주의
- 봇 토큰 유출 주의 (공개 저장소·클라이언트 측 코드 하드코딩 금지)
- 서버 측(서버리스 함수) 에서만 토큰 사용
- 실제 위급 상황이라면 텔레그램보다 **119 우선**

---

## 7. 시연 / 테스트 방법

### 7-1. 데모 페이지 (현재 구현)
1. `rescue-relay-demo/public/index.html` 열기 (모바일 브라우저 권장)
2. 사건 유형 선택(A/B/C), 충격값·기압·배터리 확인/조정
3. **"📱 실제 충격·위치 측정 시작"** → 실제 센서 측정 (DeviceMotion+Geolocation+Battery)
   - iOS: 먼저 **"iOS 권한 요청 (필요 시)"** 로 권한 요청 후 시작
   - Android: 바로 리스너 시작
4. **"▶ 시뮬레이션 실행"** → 5단계 자동 진행 확인
5. 결과 화면(보호자 브리핑 + AI 라우팅 후보) 확인
6. 이벤트 로그로 흐름 추적

### 7-2. 실제 폰 센서 테스트
1. 모바일 브라우저에서 페이지 열기
2. "iOS 권한 요청" (iOS) 또는 바로 "실제 충격·위치 측정 시작" (Android)
3. 폰을 흔들거나 최대 가속도 확인 (실제 떨어뜨리지 않고 테스트)
4. 임계(5.5G) 초과 시 위치 획득 → 패킷 생성 → 서버 전송 흐름 확인
5. 서버 응답(브리핑) 확인

### 7-3. 텔레그램 수신 테스트
1. API 서버(`jonan-sensor-api`) 가 텔레그램 발송 수행
2. 보호자의 텔레그램에서 메시지 수신 확인
3. 메시지 내용: 위치, 사건 유형, 충격값, 기압 변화, 미동, 배터리, 전송 방식 등

---

## 8. 환경 변수 / 설정

| 변수 | 용도 | 예시 |
|------|------|------|
| `TELEGRAM_BOT_TOKEN` | 텔레그램 봇 토큰 | `123456:ABC-DEF1234...` (Vercel Environment Variables) |
| `TELEGRAM_CHAT_ID` | 보호자 채팅 ID | `123456789` |
| `LOG_LEVEL` (선택) | 로깅 레벨 | `debug` | `info` | `silent` |

---

## 9. 한계 / 주의

| 항목 | 설명 |
|------|------|
| **실제 센서 값** | 임계 5.5G 는 시연 기준. 폰 모델·환경에 따라 실제 값 다름. 실제 사용 시 환경별 보정 필요 |
| **위치 정확도** | 실내·산속 음영 구간에선 GPS 정확도 저하 가능. 네트워크 위치 병행 또는 마지막 위치 사용 고려 |
| **iOS 권한** | iOS Safari 는 사용자 제스처(버튼 탭) 후 `DeviceMotionEvent.requestPermission()` 호출 필수. 백그라운드 동작 제한 |
| **배터리 API** | 일부 브라우저·OS 에서 미지원 가능 (폴백 값 사용) |
| **인터넷 두절 시 서버 전송** | 인터넷 없으면 직접 서버 전송 불가. 로컬 저장 후 복구 시 전송 (현재 데모는 시연 수준) |
| **백그라운드 동작** | 모바일 OS 가 백그라운드 센서/네트워크 제한. 실제 상용급 구현은 별도 고려 필요 |
| **기존 MVP API** | 기존 MVP(`rescue-agent-demo.vercel.app`) 에 `/api/result` endpoint 존재 여부 확인 필요. 없으면 추가 또는 별도 서버 사용 |
| **실제 구조 아님** | 이 구현·시연은 실제 구조 요청이 아님. 실제 위급 시 119/112 직접 신고 |

---

## 10. 향후 확장 아이디어

- [ ] 실제 폰 가속도 임계값 환경별 보정 데이터 수집
- [ ] BLE 기반 친구 폰 중계 실제 구현 (Android 먼저, Web Bluetooth API)
- [ ] 기존 MVP 에 텔레그램 발송 endpoint 추가 + 환경 변수 연동
- [ ] 인터넷 끊김 시 로컬 저장 + 복구 시 자동 전송 로직
- [ ] 사건 유형 자동 판별 (충격 패턴 + 미동 + 기압 변화 조합)
- [ ] 여러 친구 폰 후보 중 최적 중계 선택 (AI 라우팅 확장)
- [ ] 기압계(barometer) 있는 폰에서 실제 기압 측정 연동

---

## 11. 현재 배포 상태

| 항목 | 상태 |
|------|------|
| 데모 페이지 (`rescue-relay-demo`) | Vercel 임시 배포 중: `https://fleet-bayou-wtbifxp.tmp.now` (60분 만료) |
| API 서버 (`jonan-sensor-api`) | 로컬 테스트 완료 (포트 4000). Vercel 배포 필요 |
| 환경 변수 | 미설정 (Vercel 프로젝트 생성 후 설정 필요) |
| 텔레그램 봇 | 미설정 (BotFather 에서 생성 + 채팅 ID 확인 필요) |
