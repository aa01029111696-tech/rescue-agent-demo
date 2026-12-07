// 로컬 확인용 서버 (Vercel 배포에서는 사용하지 않습니다)
const http = require("http"), fs = require("fs"), path = require("path"), url = require("url");
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".md": "text/plain" };
http.createServer(async (req, res) => {
  const u = url.parse(req.url, true);
  if (u.pathname.startsWith("/api/")) {
    const name = u.pathname.replace("/api/", "").replace(/[^a-z]/gi, "");
    let body = "";
    for await (const ch of req) body += ch;
    req.query = u.query; try { req.body = body ? JSON.parse(body) : {}; } catch (e) { req.body = {}; }
    res.status = (c) => { res.statusCode = c; return res; };
    res.json = (o) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(o)); };
    if (name !== "poll") console.log(new Date().toISOString(), req.method, "/api/" + name);
    try { return await require(`./api/${name}.js`)(req, res); }
    catch (e) { res.statusCode = 500; return res.end(JSON.stringify({ error: "server" })); }
  }
  const f = path.join(__dirname, u.pathname === "/" ? "index.html" : u.pathname);
  if (!f.startsWith(__dirname) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; return res.end("not found"); }
  res.setHeader("Content-Type", types[path.extname(f)] || "application/octet-stream");
  res.setHeader("Cache-Control", "no-store");
  fs.createReadStream(f).pipe(res);
}).listen(3000, "0.0.0.0", () => console.log("http://0.0.0.0:3000"));

// 로컬 확인용: 화면이 열려 있지 않아도 텔레그램 버튼이 즉시 응답하도록 1.5초마다 확인
setInterval(() => { if (process.env.TELEGRAM_BOT_TOKEN) require("./api/poll").processCallbacks().catch(() => {}); }, 1500);
