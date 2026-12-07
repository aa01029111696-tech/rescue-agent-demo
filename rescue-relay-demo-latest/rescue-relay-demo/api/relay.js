// api/relay.js — Vercel 서버리스 함수 (친구 폰 중계 기록 + MVP 포워딩)
// GET  → 저장된 중계 기록 조회
// POST → 친구 폰이 보낸 패킷을 중계 기록 + (시도) 실제 MVP로 포워딩

const MVP_TARGET = process.env.MVP_TARGET_URL || 'https://rescue-agent-demo.vercel.app/api/result';

// 인메모리 저장 (데모용. 프로덕션은 DB 연동)
const store = new Map();
let seq = 0;

// CORS 헤더 설정
function corsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Requested-With');
}

export default async function handler(req, res) {
  corsHeaders(res);

  // OPTIONS 프리플라이트
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  // ── GET: 저장 기록 조회 ───────────────────────────────────────
  if (req.method === 'GET') {
    const records = [];
    store.forEach((v) => records.push(v));

    return res.status(200).json({
      ok: true,
      count: records.length,
      records: records.map((r) => ({
        id: r.id,
        receivedAt: r.receivedAt,
        forwarded: r.forwarded,
        packetSize: r.packet?.rawSizeBytes ?? null,
        eventType: r.eventData?.event ?? null,
      })),
    });
  }

  // ── POST: 친구 폰 릴레이 ──────────────────────────────────────
  if (req.method === 'POST') {
    try {
      let body;
      try {
        body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      } catch {
        return res.status(400).json({ ok: false, error: '잘못된 JSON 바디' });
      }

      if (!body || !body.packet || !body.eventData) {
        return res.status(400).json({
          ok: false,
          error: '"packet"과 "eventData"가 필수입니다.',
        });
      }

      seq += 1;
      const id = 'REL-' +
        String(seq).padStart(4, '0') + '-' +
        nowHex(6).toUpperCase();

      const record = {
        id,
        receivedAt: new Date().toISOString(),
        source: body.source || 'rescue-relay-demo',
        relayedBy: body.relayedBy || '친구 폰 (BLE)',
        eventData: body.eventData,
        packet: body.packet,
        forwarded: false,
        forwardResult: null,
        forwardError: null,
      };

      store.set(id, record);

      // ── 실제 MVP 서버로 포워딩 시도 ──────────────────────────
      try {
        const mvpRes = await fetchWithTimeout(MVP_TARGET, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            source: 'rescue-relay-middleware',
            packet: body.packet,
            eventData: body.eventData,
            relayedBy: body.relayedBy,
            timestamp: Date.now(),
            relayId: id,
          }),
        }, 5000);

        if (mvpRes.ok) {
          const json = await mvpRes.json();
          record.forwarded = true;
          record.forwardResult = json;
        } else {
          record.forwarded = false;
          record.forwardError = `MVP 응답 오류: HTTP ${mvpRes.status}`;
        }
      } catch (err) {
        record.forwarded = false;
        record.forwardError = err.message || '포워딩 타임아웃/오류';
      }

      // 저장 최종 갱신
      store.set(id, record);

      return res.status(200).json({
        ok: true,
        id,
        stored: true,
        mvpForwarded: record.forwarded,
        mvpResult: record.forwardResult ?? null,
        mvpError: record.forwardError ?? null,
        note: record.forwarded
          ? '중계 저장 + 실제 MVP 응답 수신 완료'
          : '중계 저장 완료 (MVP 응답 없음 → 클라이언트에서 시연 결과 생성)',
      });

    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: err.message || '서버 내부 오류',
      });
    }
  }

  // 지원하지 않는 메서드
  res.status(405).json({ ok: false, error: '지원하지 않는 HTTP 메서드' });
}

// ─── 헬퍼 ────────────────────────────────────────────────────────
function nowHex(len) {
  let s = '';
  for (let i = 0; i < len; i++) s += '0123456789abcdef' [Math.floor(Math.random() * 16)];
  return s;
}

function fetchWithTimeout(url, opts = {}, timeoutMs = 5000) {
  return Promise.race([
    fetch(url, opts),
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`요청 타임아웃 (${timeoutMs}ms)`)), timeoutMs)
    ),
  ]);
}
