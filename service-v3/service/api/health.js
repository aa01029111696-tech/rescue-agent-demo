const { guardians } = require("./_tg");
module.exports = async (req, res) => {
  const hasToken = !!process.env.TELEGRAM_BOT_TOKEN;
  let n = 0;
  if (hasToken) { try { n = (await guardians()).length; } catch (e) { n = 0; } }
  res.setHeader("Cache-Control", "no-store");
  res.status(200).json({ telegram: hasToken, guardians: n, solar: !!process.env.UPSTAGE_API_KEY });
};
