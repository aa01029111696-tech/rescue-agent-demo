// 보호자의 [확인했어요]/[오해예요] 버튼 응답을 처리합니다. (웹훅 없이 getUpdates 로 확인)
// - 어떤 사건의 버튼이든 눌리는 즉시 응답(answerCallbackQuery)해서 텔레그램 버튼이 멈춰 보이지 않게 합니다.
// - 웹 화면이 물어본 사건(incident)과 일치하는 응답만 화면에 돌려줍니다.
const { tg } = require("./_tg");

const handled = new Set();   // 이미 처리한 update_id
const log = [];              // 최근 응답 기록 {update_id, incident, action, who}

async function processCallbacks() {
  const u = await tg("getUpdates", {});
  for (const x of u.result || []) {
    const cq = x.callback_query;
    if (!cq || !cq.data || handled.has(x.update_id)) continue;
    handled.add(x.update_id);
    const [act, id] = cq.data.split(":");
    if (!["ok", "no"].includes(act)) {
      await tg("answerCallbackQuery", { callback_query_id: cq.id });
      continue;
    }
    log.push({ update_id: x.update_id, incident: id, action: act, who: (cq.from && cq.from.first_name) || "보호자" });
    if (log.length > 50) log.shift();
    await tg("answerCallbackQuery", { callback_query_id: cq.id, text: act === "ok" ? "확인했습니다. 재발송을 멈춥니다." : "오경보로 처리했습니다." });
    if (cq.message) {
      await tg("editMessageReplyMarkup", {
        chat_id: cq.message.chat.id, message_id: cq.message.message_id,
        reply_markup: { inline_keyboard: [[{ text: act === "ok" ? "✅ 보호자 확인됨" : "❌ 오경보 처리됨", callback_data: "done:x" }]] },
      });
    }
  }
}

async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const incident = String(req.query.incident || "").replace(/[^a-z0-9]/gi, "").slice(0, 12);
  const since = +req.query.since || 0;
  if (!process.env.TELEGRAM_BOT_TOKEN) return res.status(200).json({ actions: [], next: since });
  try { await processCallbacks(); } catch (e) { /* 다음 호출에서 다시 시도 */ }
  const actions = log.filter((l) => l.incident === incident && l.update_id > since)
                     .map((l) => ({ action: l.action, who: l.who }));
  const next = log.reduce((m, l) => Math.max(m, l.update_id), since);
  res.status(200).json({ actions, next });
}
module.exports = handler;
module.exports.processCallbacks = processCallbacks;
