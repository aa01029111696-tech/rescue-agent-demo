// api/result.js — 새 별도 Vercel 서버리스 함수
// 흐름: 폰 앱이 POST로 충격·위치 EventData+패킷 전송 → 3단계 판단 → 텔레그램 발송 → 결과 반환
//
// 환경 변수 (Vercel 프로젝트 Settings → Environment Variables):
//   TELEGRAM_BOT_TOKEN  — 텔레그램 봇 토큰 (예: 123456:ABC-DEF...)
//   TELEGRAM_CHAT_ID    — 보호자 채팅 ID (예: 123456789)
//   (선택) LOG_LEVEL     — debug | info | silent

const TG_API = 'https://api.telegram.org/bot';

// ─── 텔레그램 발송 ──────────────────────────────────────────────────
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const CHAT_ID   = process.env.TELEGRAM_CHAT_ID   || '';
const LOG_LEVEL = (process.env.LOG_LEVEL || 'info').toLowerCase();

// (확인 기능 제거: 버튼/웹훅/저장소 없이 3통 단순 발송)

function log(level, msg) {
  if (LOG_LEVEL === 'silent') return;
  if (LOG_LEVEL === 'debug' || (LOG_LEVEL === 'info' && level === 'info')) {
    console.log(`[${level.toUpperCase()}] ${msg}`);
  }
}

// ─── 텔레그램 발송 ──────────────────────────────────────────────────
async function sendTelegramMessage(text, lat, lon, opts = {}) {
  const chatId = opts.chatId || CHAT_ID;
  if (!BOT_TOKEN || !chatId) {
    log('info', '텔레그램 환경변수 누락 — 발송 생략');
    return { ok: false, reason: 'TELEGRAM_BOT_TOKEN 또는 CHAT_ID 미설정' };
  }

  // 구글지도 링크
  const mapLink = lat != null && lon != null
    ? `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`
    : 'https://www.google.com/maps';

  const mapLine = `\n\n🗺️ <b>구글지도에서 보기</b>: ${mapLink}`;
  const payload = {
    chat_id: chatId,
    text: text + mapLine,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  };
  // 인라인 버튼(확인) — 누르면 웹훅(/api/webhook)으로 callback_query 전송
  if (opts.replyMarkup) payload.reply_markup = opts.replyMarkup;

  try {
    const res = await fetch(`${TG_API}${BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });

    const json = await res.json();
    if (json.ok) {
      log('info', '텔레그램(텍스트+구글지도 링크) 발송 성공');
      return { ok: true, result: json.result, mode: 'text' };
    } else {
      log('info', `텔레그램 발송 실패: ${json.description || JSON.stringify(json)}`);
      return { ok: false, reason: json.description || '알 수 없는 오류' };
    }
  } catch (err) {
    log('info', `텔레그램 요청 오류: ${err.message || err}`);
    return { ok: false, reason: err.message || '요청 오류' };
  }
}

// ─── 초압축 패킷 생성 (14바이트 컨셉 · 시연용) ─────────────────────
function buildPacket(data) {
  // 바이너리 직렬화 대신 개념적 헥스 덤프 생성 (데모/reference용)
  const h  = [0x52, 0x53, 0x43]; // RSC
  const t  = (data.event || 'B').charCodeAt(0) || 66;
  const s  = Math.min(Math.round((data.shock || 0) * 10), 255) & 0xFF;
  const p  = Math.min(Math.round((data.pressure || 0) * 10), 255) & 0xFF;
  const b  = Math.min((data.battery || 0) & 0xFF, 255);
  const ts = Math.floor(Date.now() / 1000) & 0xFFFF;
  // ── 위치 인코딩: 위도·경도 각각 3바이트 (총 6바이트) ─────────────────
  // 스케일링: ×10000 → 24비트(3바이트)로 위도 90°·경도 180°까지 표현
  const latScaled = Math.round((data.lat || 0) * 10000);   // 예: 38.1193 → 381193
  const lonScaled = Math.round((data.lon || 0) * 10000);   // 예: 128.4654 → 1284654
  const latB = [(latScaled >> 16) & 0xFF, (latScaled >> 8) & 0xFF, latScaled & 0xFF];
  const lonB = [(lonScaled >> 16) & 0xFF, (lonScaled >> 8) & 0xFF, lonScaled & 0xFF];

  // 체크섬: RSC + 타입 + 충격 + 기압 + 배터리 + 위도3 + 경도3 합산 → 1바이트
  const chkSum = ((h[0]+h[1]+h[2] + t + s + p + b +
                   latB[0]+latB[1]+latB[2] + lonB[0]+lonB[1]+lonB[2]) >>> 0) & 0xFF;

  // 총 14바이트 (타임스탬프는 패킷에 미포함 — 서버에서 수신 시각으로 기록)
  const bytes = [
    h[0], h[1], h[2],                      // RSC (3바이트)
    t & 0xFF,                              // 사건 유형 A/B/C (1바이트)
    s & 0xFF,                              // 충격 (×10) (1바이트)
    p & 0xFF,                              // 기압 변화 (×10) (1바이트)
    b & 0xFF,                              // 배터리 (%) (1바이트)
    latB[0], latB[1], latB[2],            // 위도 3바이트 (×10000)
    lonB[0], lonB[1], lonB[2],            // 경도 3바이트 (×10000)
    chkSum,                                // 체크섬 (1바이트)
  ];

  const rawHex = bytes.map(v => v.toString(16).padStart(2, '0').toUpperCase()).join(' ');

  // 위치 복원 (검증용) — bytes[7..9]=위도, bytes[10..12]=경도
  const latRecon = (bytes[7] << 16) | (bytes[8] << 8) | bytes[9];
  const lonRecon = (bytes[10] << 16) | (bytes[11] << 8) | bytes[12];
  const latDec = Math.round(latRecon / 10000 * 10000) / 10000;
  const lonDec = Math.round(lonRecon / 10000 * 10000) / 10000;

  return {
    header: 'RSC',
    type: data.event || 'B',
    shockByte: s,
    pressureByte: p,
    batteryByte: b,
    positionBytes: bytes.slice(7, 13).map(v => v.toString(16).padStart(2,'0').toUpperCase()).join(' '),
    position: `${latDec.toFixed(4)}°N, ${lonDec.toFixed(4)}°E`,
    checksum: chkSum.toString(16).padStart(2, '0').toUpperCase(),
    rawSizeBytes: 14,
    rawHex,
    rawBits: 14 * 8,
  };
}

// ─── AI 라우팅 후보 생성 ──────────────────────────────────────────
function getRoutingCandidates() {
  return [
    {
      priority: 1,
      name: '블루투스 → 친구 폰 → 인터넷 (근접 중계)',
      status: '✅ 현재 중계 확보 · 사용 가능',
      note: '친구 폰이 BLE로 패킷 수신 후 인터넷으로 서버 전달',
    },
    {
      priority: 2,
      name: 'LoRa 무선 — 산악 중계 노드',
      status: '⚠ 커버리지 근접, 현재 불확실',
      note: '산악 지형 LoRa 커버리지 확인 필요',
    },
    {
      priority: 3,
      name: '위성 긴급 SOS (iPhone 14+/Garmin inReach 등)',
      status: '❌ 해당 기기 미지원',
      note: '조난자 기기가 위성 SOS 미지원 시 불가',
    },
    {
      priority: 4,
      name: '직접 이동 · 구조대 발견 대기',
      status: '⚠ 시간 소요 · 불확실성 높음',
      note: '의식 있는 경우 자력 이동, 의식 없으면 구조대 의존',
    },
  ];
}

// ─── 3단계 판단 (기존 MVP 로직 참고 · 재현) ──────────────────────
function performJudgment(eventData) {
  const { event, shock, pressure, microMotion, battery, name, lat, lon } = eventData;

  // ── 1단계: 센서 융합 자율 인지 및 주파수 전환 ──────────────────
  const shockNum = shock != null ? parseFloat(shock) : 0;
  const pressureNum = pressure != null ? parseFloat(pressure) : 0;
  const microMotionSec = microMotion != null ? parseInt(microMotion, 10) : 0;
  const batteryPct = battery != null ? parseInt(battery, 10) : 100;

  let shockJudge, shockLevel, weakShock = false;
  if (shockNum >= 5.5)       { shockJudge = '위험 — 추락 추정';     shockLevel = 'high'; }
  else if (shockNum >= 3.0)  { shockJudge = '주의 — 충격 감지';     shockLevel = 'mid';  }
  else                        { shockJudge = '정상 범위 — 충격 미미'; shockLevel = 'low';  }

  // 약한 충격 감지 경고: 감지 임계(5.5G)를 살짝 넘은 약한 신호는 실제 낙하보다
  // 센서 노이즈/오탐일 가능성이 높음 → 텔레그램에 오류 가능성 경고
  const WEAK_SHOCK_MAX_G = 8.0;
  if (shockNum >= 5.5 && shockNum < WEAK_SHOCK_MAX_G) weakShock = true;
  const weakShockNote = weakShock
    ? `⚠️ 중력값이 약해(약 ${shockNum.toFixed(1)}G) 실제 낙하 충격이 아니라 센서 오류/오탐일 가능성이 높습니다. 참고용으로만 보세요.`
    : null;

  const pressureJudge = pressureNum >= 1.5
    ? `기압 급변 (${pressureNum}hPa) — 고도 변화/기상 변화 가능`
    : `기압 변화 미미 (${pressureNum}hPa)`;

  const motionJudge = microMotionSec > 60
    ? `장시간 미동 (${microMotionSec}초) — 의식 저하/움직임 제한 가능성`
    : microMotionSec > 0
      ? `단기 미동 (${microMotionSec}초)`
      : '미동 없음 또는 즉시 움직임 회복';

  const batteryJudge = batteryPct < 20
    ? `배터리 심각 (${batteryPct}%) — 통신 유지 시간 제한적`
    : batteryPct < 50
      ? `배터리 낮음 (${batteryPct}%) — 주의`
      : `배터리 양호 (${batteryPct}%)`;

  // ── 2단계: 바이트 단위 초압축 패킷 생성 ────────────────────────
  const packet = buildPacket(eventData);

  // ── 3단계: AI 지능형 라우팅 및 보호자 브리핑 ──────────────────
  const routes = getRoutingCandidates();
  const selectedRoute = routes[0]; // 부스터 패턴: 첫 번째 "사용 가능" 후보

  // 조난자 표시 이름
  const protagonist = name || '홍길동 (가상)';

  // 사건 유형 설명
  const eventLabels = {
    A: '걸려 넘어짐 · 폰 떨어뜨림',
    B: '추락 · 의식 없음',
    C: '추락 · 의식 있음 · 119 실패',
  };
  const eventType = eventLabels[event] || `사건 유형 ${event}`;

  // 현재 위치 표시
  const latStr = (lat != null ? parseFloat(lat) : 38.1193).toFixed(4);
  const lonStr = (lon != null ? parseFloat(lon) : 128.4654).toFixed(4);
  const location = `${latStr}°N, ${lonStr}°E  (폰 GPS 수신값)`;

  // 시간: 폰이 보낸 클라이언트 시간(clientTime)이 있으면 사용, 없으면 서버 현재 시각
  //  표시는 항상 한국 시간(Asia/Seoul) 기준
  const clientTime = eventData.clientTime;
  const now = clientTime ? new Date(clientTime) : new Date();
  const timeStr = now.toLocaleTimeString('ko-KR', { hour12: false, timeZone: 'Asia/Seoul' });
  const dateStr = now.toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' });

  const briefing = {
    protagonist,
    eventType,
    location,
    shock: `${shockNum.toFixed(1)}G`,
    pressureChange: `${pressureNum.toFixed(1)}hPa`,
    microMotion: `${microMotionSec}초`,
    battery: `${batteryPct}%`,
    packetSize: packet.rawSizeBytes,
    packetHex: packet.rawHex,
    routeSelected: selectedRoute.name,
    relayedBy: eventData.relayedBy || '직접 전송',
    time: timeStr,
    date: dateStr,
    weakShock,
    weakShockNote,
    source: eventData.source || 'unknown',
  };

  // 종합 판단 요약
  const summary = `조난자 ${protagonist} · ${eventType} · ${location}\n` +
    `충격 ${shockNum.toFixed(1)}G (${shockJudge}) · 기압변화 ${pressureNum.toFixed(1)}hPa · 미동 ${microMotionSec}초 · 배터리 ${batteryPct}%\n` +
    `선정 경로: ${selectedRoute.name}`;

  return { packet, briefing, summary, routes, shockLevel, sensorLevel: { shockJudge, pressureJudge, motionJudge, batteryJudge } };
}

// ─── 텔레그램 메시지 구성 ─────────────────────────────────────────
function buildTelegramMessage(briefing, summary, routes) {
  // 자동 판단 근거(왜 보냈는지) — 충격/배터리/사건유형으로 계산
  const shockNum = parseFloat(briefing.shock) || 0;
  const batteryPct = parseInt(briefing.battery, 10) || 0;
  const shockPart = shockNum >= 5.5 ? `급격한 충격(${briefing.shock})`
    : shockNum >= 3.0 ? `충격 감지(${briefing.shock})`
    : `충격 미미(${briefing.shock})`;
  const battPart = batteryPct < 20 ? `배터리 부족(${briefing.battery})`
    : batteryPct < 50 ? `배터리 낮음(${briefing.battery})`
    : null;
  const trigger = [shockPart, ...(battPart ? [battPart] : []), briefing.eventType].join(' · ');

  // 알림 창(미리보기)에 먼저 보이는 한줄 위급 요약
  const alertLine = `🚨 ${briefing.eventType} · 💥 ${briefing.shock} · 🔋 ${briefing.battery}`;

  // 약한 충격 → 센서 오류/오탐 가능성 경고 (약한 충격일 때만 표시)
  const warnLine = briefing.weakShock
    ? `\n⚠️ <b>오류 가능성 경고:</b> ${briefing.weakShockNote || '중력값이 약해 실제 충격이 아니라 센서 오류/오탐일 수 있습니다.'}\n`
    : '';

  return `📢 <b>이 메시지는 ${trigger} 때문에 자동 판단해 보낸 알림입니다.</b>` +
    warnLine + '\n' +
    `${alertLine}\n\n` +
    `🤷 <b>조난자</b>: ${briefing.protagonist}\n` +
    `📍 <b>위치</b>: ${briefing.location}\n` +
    `💥 <b>충격</b>: ${briefing.shock} · 📉 <b>기압</b>: ${briefing.pressureChange} · 🔄 <b>미동</b>: ${briefing.microMotion}\n` +
    `🔋 <b>배터리</b>: ${briefing.battery}\n` +
    `📦 <b>패킷</b>: ${briefing.packetSize}바이트 (HEX: ${briefing.packetHex.substring(0, 24)}...)\n` +
    `🕐 <b>발생 시각</b>: ${briefing.date} ${briefing.time}\n\n` +
    `※ 실제 위급 상황이면 <b>119</b>(또는 112)에 직접 신고하세요.`;
}

// ─── 메인 핸들러 ────────────────────────────────────────────────────
export default async function handler(req, res) {
  // ── CORS ────────────────────────────────────────────────────────
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  // ── POST: 데이터 수신 + 판단 + 텔레그램 발송 ──────────────────
  if (req.method === 'POST') {
    let body;
    try {
      body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    } catch {
      return res.status(400).json({
        ok: false,
        error: '잘못된 JSON 요청 바디',
      });
    }

    // 필수 필드 확인 (寛容하게)
    if (!body || !body.eventData) {
      return res.status(400).json({
        ok: false,
        error: '"eventData"가 필요합니다.',
        received: body ? Object.keys(body) : null,
      });
    }

    const eventData = body.eventData;
    const packetInput = body.packet || null;
    const relayedBy = body.relayedBy || '직접 전송';
    const source = body.source || 'jonan-sensor-api';

    log('info', `요청 수신: 사건=${eventData.event || '?'} shock=${eventData.shock || '?'}G 위치=(${eventData.lat || '?'}, ${eventData.lon || '?'})`);

    // 3단계 판단 수행
    const { packet, briefing, summary, routes, shockLevel, sensorLevel } = performJudgment(eventData);

    log('info', `판단 완료: 충격=${shockLevel} · 경로=${briefing.routeSelected}`);

    // ── 3통 단순 발송 (확인/버튼/저장소 없음) ──────────────────────────
    const latNum = eventData.lat != null ? parseFloat(eventData.lat) : null;
    const lonNum = eventData.lon != null ? parseFloat(eventData.lon) : null;
    const baseText = buildTelegramMessage(briefing, summary, routes);

    const buildText = (n) => (n === 1
      ? baseText
      : `🔁 <b>재알림 ${n}/3</b>\n\n` + baseText);

    let sentCount = 0;
    for (let n = 1; n <= 3; n++) {
      const r = await sendTelegramMessage(buildText(n), latNum, lonNum);
      if (r.ok) sentCount++;
    }

    log('info', `발송 완료: ${sentCount}/3`);

    // ── 응답 ─────────────────────────────────────────────────────
    return res.status(200).json({
      ok: true,
      received: true,
      processed: true,
      judgment: {
        shockLevel,
        sensorLevel,
        eventType: briefing.eventType,
        location: briefing.location,
        summary,
      },
      briefing,
      packet,
      routing: routes,
      telegram: {
        sent: sentCount > 0,
        sentCount,
        max: 3,
        mode: 'text',
        error: sentCount === 0 ? '발송 실패' : null,
        mapError: globalThis.__lastMapError || null,
        messagePreview: baseText.substring(0, 120) + '...',
      },
      relayedBy,
      source,
      timestamp: Date.now(),
    });
  }

  // ── GET: 저장된 기록 없음 (데모 확인용 간단 응답) ─────────────
  if (req.method === 'GET') {
    return res.status(200).json({
      ok: true,
      service: 'jonan-sensor-api',
      description: 'POST /api/result 로 충격·위치 데이터 전송 → 3단계 판단 → 텔레그램 발송',
      endpoint: '/api/result',
      requiredFields: ['eventData.event', 'eventData.shock', 'eventData.lat', 'eventData.lon'],
      example: {
        eventData: {
          event: 'B',
          shock: 6.1,
          pressure: 2.3,
          microMotion: 90,
          battery: 77,
          name: '홍길동',
          lat: 38.1193,
          lon: 128.4654,
        },
        relayedBy: '직접 전송',
        source: 'jonan-phone-app',
      },
    });
  }

  res.status(405).json({ ok: false, error: '지원하지 않는 HTTP 메서드' });
}
