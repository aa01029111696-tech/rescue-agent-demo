// 텔레그램 도우미 (토큰은 환경변수로만 사용합니다. 코드·로그에 남기지 않습니다.)
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

async function tg(method, data) {
  const tok = process.env.TELEGRAM_BOT_TOKEN;
  if (!tok) return { ok: false, description: "no token" };
  const r = await fetch(`https://api.telegram.org/bot${tok}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data || {}),
  });
  return r.json();
}

// 보호자 chat id: 환경변수 GUARDIAN_CHAT_IDS(쉼표 구분)가 있으면 그것을, 없으면 봇에게 /start 를 보낸 개인 대화를 사용합니다.
async function guardians() {
  const env = (process.env.GUARDIAN_CHAT_IDS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (env.length) return env;
  const u = await tg("getUpdates", {});
  const ids = new Set();
  for (const x of u.result || []) {
    const c = (x.message || {}).chat;
    if (c && c.type === "private") ids.add(String(c.id));
  }
  return [...ids].slice(0, 5);
}
module.exports = { tg, guardians, esc };
