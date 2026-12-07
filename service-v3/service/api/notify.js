// 보호자 알림 발송 (텔레그램). 입력은 정해진 값만 받아 고정 템플릿으로 보냅니다. 자유 문장은 받지 않습니다.
const { tg, guardians, esc } = require("./_tg");

const LAT = 38.1193, LON = 128.4654; // 예시 좌표(가상)
const NAME = "홍길동(가상)";
const last = new Map();               // 간단한 연속 발송 제한(인스턴스 메모리)

function copy(kind, event) {
  if (kind === "ref") return { grade: "ℹ️ 참고", title: "충격 감지",
    push: `ℹ️ [참고] ${NAME}님 충격 감지, 오탐 가능성이 높습니다. 확인해 주세요.`, sum: "충격 후 움직임 회복 (오탐 가능성 높음)" };
  if (event === 4) return { grade: "🚨 긴급", title: "조난 위험",
    push: `🚨 [조난 위험] ${NAME}님이 설악산에서 추락 후 본인이 직접 SOS를 보냈습니다. 통신이 끊긴 지역입니다. 지금 확인해 주세요.`,
    sum: "의식 있음 · 거동 곤란 · 119 연결 실패 (본인 SOS)" };
  return { grade: "🚨 긴급", title: "조난 위험",
    push: `🚨 [조난 위험] ${NAME}님이 설악산에서 추락 후 움직임이 없습니다. 통신이 끊긴 지역입니다. 지금 확인해 주세요.`,
    sum: "추락 후 움직임 없음 (의식불명 가정)" };
}

async function solarLine(c) {
  const key = process.env.UPSTAGE_API_KEY;
  if (!key) return null;
  try {
    const r = await fetch("https://api.upstage.ai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.UPSTAGE_MODEL || "solar-pro2",
        temperature: 0.2, max_tokens: 80,
        messages: [
          { role: "system", content: "보호자에게 보낼 조난 알림의 '한 줄 안내'를 쓴다. 주어진 사실만 사용하고 새로운 사실(병명, 원인, 시간)을 만들지 않는다. 40자 이내 한국어 한 문장, 쉬운 말." },
          { role: "user", content: `대상: ${NAME}\n상황: ${c.sum}\n등급: ${c.grade}` },
        ],
      }),
    });
    const j = await r.json();
    const t = j.choices && j.choices[0] && j.choices[0].message.content;
    return t ? t.trim().slice(0, 80) : null;
  } catch (e) { return null; }
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const b = req.body || {};
  const kind = b.kind === "ref" ? "ref" : "emg";
  const event = [1, 3, 4].includes(+b.event) ? +b.event : 3;
  const bat = Math.min(100, Math.max(1, Math.round(+b.bat || 50)));
  const resend = Math.min(3, Math.max(0, Math.round(+b.resend || 0)));
  const incident = String(b.incident || "x").replace(/[^a-z0-9]/gi, "").slice(0, 12) || "x";
  if (!process.env.TELEGRAM_BOT_TOKEN) return res.status(200).json({ mode: "preview", sent: 0 });

  const now = Date.now();
  if (resend === 0 && now - (last.get("first") || 0) < 8000) return res.status(429).json({ error: "too fast" });
  if (resend === 0) last.set("first", now);

  const ids = await guardians();
  if (!ids.length) return res.status(200).json({ mode: "telegram", sent: 0, note: "보호자가 봇에게 /start 를 보내야 합니다." });
  const c = copy(kind, event);
  const ai = await solarLine(c);
  const mapUrl = `https://maps.google.com/?q=${LAT},${LON}`;
  const head = resend > 0 ? `🔁 <b>재발송 ${resend}/3</b> · 아직 확인되지 않았습니다\n\n` : "";
  const card = head +
    `<b>${c.grade} | ${c.title}</b>\n━━━━━━━━━━━━━━\n` +
    `👤 대상　${NAME}\n📍 위치　설악산 인근 (예시 좌표)\n🕒 감지　14:52 (가상)\n🔋 배터리　${bat}%\n📝 상황　${esc(c.sum)}\n` +
    (ai ? `🤖 AI 안내　${esc(ai)}\n` : "") +
    `━━━━━━━━━━━━━━\n⚠️ 자동 생성된 알림이며 확정된 사실이 아닙니다. 지금 바로 119에 신고해 주세요.\n\n` +
    `<i>시뮬레이션 데모 · 실제 국가 재난문자가 아닙니다</i>` +
    (resend === 3 && kind === "emg" ? `\n\n🚨 <b>3회 재발송에도 확인이 없습니다. 지금 바로 119에 신고하세요.</b>` : "");
  const keyboard = { inline_keyboard: [
    [{ text: "📍 지도에서 보기", url: mapUrl }],
    [{ text: "✅ 확인했어요", callback_data: `ok:${incident}` }, { text: "❌ 오해예요", callback_data: `no:${incident}` }],
  ] };

  let sent = 0;
  for (const id of ids) {
    if (resend === 0) await tg("sendMessage", { chat_id: id, text: c.push });
    const r = await tg("sendMessage", { chat_id: id, text: card, parse_mode: "HTML", reply_markup: keyboard, disable_web_page_preview: true });
    if (r.ok) sent += 1;
    if (resend === 0) await tg("sendLocation", { chat_id: id, latitude: LAT, longitude: LON });
  }
  res.status(200).json({ mode: "telegram", sent, total: ids.length, ai: !!ai });
};
