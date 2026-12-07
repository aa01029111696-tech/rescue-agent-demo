// 통신 음영·의식불명 극복 3단계 자율 생존 AI 에이전트 — 시뮬레이션 데모
// 모든 수치·이름·좌표는 가상입니다. 점수표와 코드표는 시연용 설정입니다.
const LAT = 38.1193, LON = 128.4654;           // 예시 좌표(가상)
const NAME = "홍길동(가상)";
const MAP_URL = `https://maps.google.com/?q=${LAT},${LON}`;
const DEMO_SEC = 6;                             // 3분 재발송 → 데모 가속 6초

const PRESET = {
  A: { shock: 4.2, press: 0.1, still: 4,  bat: 85, fail: 0, recover: true,  sos: false },
  B: { shock: 6.1, press: 2.3, still: 90, bat: 77, fail: 0, recover: false, sos: false },
  C: { shock: 5.4, press: 1.6, still: 0,  bat: 62, fail: 2, recover: false, sos: true  },
};
const $ = (id) => document.getElementById(id);
const ids = ["shock", "press", "still", "bat", "fail"];
const vmap = { shock: "vShock", press: "vPress", still: "vStill", bat: "vBat", fail: "vFail" };
let timers = [];
let current = "A";

function setInputs(p) {
  ids.forEach((k) => { $(k).value = p[k]; $(vmap[k]).textContent = p[k]; });
  $("recover").checked = p.recover; $("sos").checked = p.sos;
}
function readInputs() {
  return { shock: +$("shock").value, press: +$("press").value, still: +$("still").value, bat: +$("bat").value,
           fail: +$("fail").value, recover: $("recover").checked, sos: $("sos").checked };
}
ids.forEach((k) => $(k).addEventListener("input", () => ($(vmap[k]).textContent = $(k).value)));
document.querySelectorAll(".sbtn").forEach((b) => b.addEventListener("click", () => {
  current = b.dataset.s;
  document.querySelectorAll(".sbtn").forEach((x) => x.classList.toggle("on", x === b));
  setInputs(PRESET[current]);
  run();
}));
$("netToggle").addEventListener("change", () => {
  $("netLabel").textContent = $("netToggle").checked ? "연결됨" : "끊김 (음영 구간)";
  if ($("result").hidden === false || $("gate").hidden === false) run();
});
$("runBtn").addEventListener("click", run);

// ---------- 판정 ----------
function score(p) {
  const rows = [];
  rows.push(["충격", `${p.shock}G`, p.shock >= 5 ? 2 : p.shock >= 3.5 ? 1 : 0]);
  rows.push(["기압 변화", `+${p.press}hPa`, p.press >= 1.0 ? 2 : 0]);
  rows.push(["미동", `${p.still}초`, p.still >= 30 ? 2 : p.still >= 10 ? 1 : 0]);
  rows.push(["직후 움직임 회복", p.recover ? "감지됨" : "없음", p.recover ? -2 : 0]);
  return { rows, total: rows.reduce((s, r) => s + r[2], 0) };
}
function judge(p, askedGo) {
  const s = score(p);
  const promote = p.sos || p.fail >= 1 || askedGo === "go";
  let kind, event, label, cls;
  if (promote) {
    kind = "emg"; event = (p.still >= 30 && !p.sos && askedGo !== "go") ? 3 : 4;
    label = "조난 확정 (사용자 승격: SOS 확인 또는 119 연결 실패)"; cls = "red";
  } else if (s.total >= 5 || askedGo === "auto") {
    kind = "emg"; event = 3; label = "조난 확정 (자동)"; cls = "red";
  } else if (s.total >= 3) {
    kind = "ask"; event = 0; label = "의식 확인 질문"; cls = "org";
  } else {
    kind = "ref"; event = 1; label = "오탐 가능성 높음"; cls = "blue";
  }
  return { s, kind, event, label, cls };
}

// ---------- 패킷 ----------
const hex = (n, len) => n.toString(16).toUpperCase().padStart(len, "0");
function buildPacket(p, event) {
  const inj = event === 3 ? 3 : event === 4 ? 2 : 0;
  const f = [
    ["버전", hex(1, 2)], ["이벤트", hex(event, 2)],
    ["위도", hex(Math.round(LAT * 1e6), 8)], ["경도", hex(Math.round(LON * 1e6), 8)],
    ["고도", hex(p.press >= 1.0 ? 1 : 0, 2)], ["부상", hex(inj, 2)], ["배터리", hex(p.bat, 2)],
  ];
  const bytes = f.map((x) => x[1]).join("").match(/../g).map((h) => parseInt(h, 16));
  const chk = bytes.reduce((a, b) => a ^ b, 0);
  f.push(["체크섬", hex(chk, 2)]);
  return f;
}
const EVT = { 1: "충격 감지·오탐 가능성", 3: "추락·의식불명", 4: "의식 있음·구조 요청" };

// ---------- 실행 ----------
function run() {
  timers.forEach(clearInterval); timers.forEach(clearTimeout); timers = [];
  const p = readInputs();
  $("result").hidden = false;
  const gate = $("gate");
  if ($("netToggle").checked) {
    gate.hidden = false;
    gate.innerHTML = `<h2>인터넷 상태: 연결됨</h2>
      <p>이 시연은 <b>통신 음영 구간 전용</b>입니다. 인터넷이 정상일 때는 스마트폰 낙상 감지, 119 직접 통화 같은 <b>기존 방식</b>을 사용하세요.</p>
      <p class="note">LoRa·Mesh 전환과 패킷 생성은 하지 않습니다. 상단 스위치를 "끊김"으로 바꾸면 시연이 진행됩니다.</p>`;
    ["s1", "s2", "s3"].forEach((i) => ($(i).hidden = true));
    return;
  }
  gate.hidden = true; gate.innerHTML = "";
  ["s1", "s2", "s3"].forEach((i) => ($(i).hidden = false));
  const j = judge(p);
  if (j.kind === "ask") return renderAsk(p, j);
  renderAll(p, j);
}

function renderAsk(p, j) {
  renderStage1(p, j);
  $("s2").hidden = true; $("s3").hidden = true;
  const gate = $("gate"); gate.hidden = false;
  gate.innerHTML = `<div class="q"><b>💬 큰 충격이 감지됐어요. 괜찮으신가요?</b>
    <div class="note">SOS를 보내려면 [보내기]를 누르세요. 응답이 없으면 약 5분 뒤(데모 가속 ${DEMO_SEC}초) 의식불명으로 가정하고 자동 처리합니다.</div>
    <div class="bar"><i id="askBar"></i></div>
    <button class="go" id="goBtn">SOS 보내기</button><button class="no" id="noBtn">괜찮아요(취소)</button></div>`;
  let t = 0;
  const iv = setInterval(() => { t += 0.2; $("askBar").style.width = Math.min(100, (t / DEMO_SEC) * 100) + "%";
    if (t >= DEMO_SEC) { clearInterval(iv); $("gate").hidden = true; $("s2").hidden = false; $("s3").hidden = false; renderAll(p, judge(p, "auto")); } }, 200);
  timers.push(iv);
  $("goBtn").onclick = () => { clearInterval(iv); gate.hidden = true; $("s2").hidden = false; $("s3").hidden = false; renderAll(p, judge(p, "go")); };
  $("noBtn").onclick = () => { clearInterval(iv); gate.innerHTML = `<p>사용자가 괜찮다고 응답해 시연을 종료합니다. (알림 없음)</p>`; };
}

function renderStage1(p, j) {
  const rows = j.s.rows.map((r) => `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2] > 0 ? "+" : ""}${r[2]}</td></tr>`).join("");
  const extra = (p.sos || p.fail >= 1)
    ? `<tr><td>사용자 SOS·119 실패</td><td>SOS ${p.sos ? "확인" : "없음"} / 119 실패 ${p.fail}회</td><td>즉시 승격</td></tr>` : "";
  const mode = j.kind === "emg"
    ? `셀룰러(LTE/5G) OFF, 저전력 장거리 <b>LoRa·Mesh</b> 망으로 전환되는 것으로 가정합니다.`
    : `조난 확정이 아니므로 셀룰러 OFF·LoRa 전환은 하지 않는 것으로 설명합니다. 판정은 100%가 아니라서 2·3단계는 같은 틀로 진행하고 낮은 등급으로 알립니다.`;
  $("s1body").innerHTML = `<table><tr><th>항목</th><th>입력(가상값)</th><th>점수</th></tr>${rows}${extra}
    <tr><td><b>합계</b></td><td></td><td><b>${j.s.total}점</b></td></tr></table>
    <p>판정: <span class="pill ${j.cls}">${j.label}</span></p><p class="note">${mode}</p>
    <p class="note">기준값(충격 3.5G/5G, 기압 +1.0hPa, 미동 10/30초)은 시연용 설정입니다. 합계 0~2 오탐 / 3~4 확인 질문 / 5 이상 자동 조난.</p>`;
}

function renderAll(p, j) {
  renderStage1(p, j);
  const f = buildPacket(p, j.event);
  const hexStr = f.map((x) => x[1]).join("");
  const spans = f.map((x, i) => `<span class="f${i}" title="${x[0]}">${x[1]}</span>`).join("");
  $("s2body").innerHTML = `<div class="hex">${spans}</div>
    <table style="margin-top:10px"><tr>${f.map((x) => `<th>${x[0]}</th>`).join("")}</tr>
    <tr>${f.map((x, i) => `<td>${x[1]}${i === 1 ? "<br><small>" + EVT[j.event] + "</small>" : ""}</td>`).join("")}</tr></table>
    <p class="note">14바이트 (${hexStr.length}자리 Hex) · 체크섬은 앞 13바이트 XOR ✅ · 좌표는 예시 좌표(가상, 실제 위치 아님) · 규격은 시연용이며 실제 LoRa 표준이 아닙니다.</p>`;

  // 라우팅
  const cands = [
    { n: "등산객 A", rssi: -92, dir: "하산 중", bonus: 25 },
    { n: "등산객 B", rssi: -78, dir: "음영지역 안쪽", bonus: -15 },
    { n: "대피소 게이트웨이", rssi: -105, dir: "고정", bonus: 0 },
  ].map((c) => ({ ...c, sc: Math.round((110 + c.rssi) * 0.5 + c.bonus) }));
  const best = cands.reduce((a, b) => (b.sc > a.sc ? b : a));
  $("routeTable").innerHTML = `<table><tr><th>후보</th><th>RSSI</th><th>방향</th><th>점수</th></tr>` +
    cands.map((c) => `<tr><td>${c === best ? "✅ " : ""}${c.n}</td><td>${c.rssi}dBm</td><td>${c.dir}</td><td>${c.sc}</td></tr>`).join("") +
    `</table><p class="note">선정: <b>${best.n}</b> — 하산 방향이라 인터넷 구간에 가장 빨리 닿는다고 가정합니다. (모든 수치 시뮬레이션 가상값)</p>`;
  $("mapBox").innerHTML = mapSvg(best.n);
  renderTelegram(p, j);
  renderKakao(j);
}

function mapSvg(sel) {
  return `<svg viewBox="0 0 400 250" xmlns="http://www.w3.org/2000/svg">
  <rect width="400" height="250" fill="#0e1a2b"/>
  <g fill="none" stroke="#1f3350" stroke-width="1.2"><path d="M0 200 Q100 150 200 190 T400 160"/><path d="M0 160 Q110 110 210 150 T400 120"/><path d="M0 120 Q120 70 220 110 T400 80"/><path d="M0 80 Q130 30 230 70 T400 40"/></g>
  <rect x="300" y="10" width="95" height="85" rx="10" fill="#12392b" opacity=".6"/><text x="347" y="28" fill="#3ecf8e" font-size="10" text-anchor="middle">인터넷 구간</text>
  <circle cx="350" cy="62" r="8" fill="#3ecf8e"/><text x="350" y="84" fill="#9fe9c6" font-size="9" text-anchor="middle">서버·텔레그램</text>
  <circle cx="150" cy="70" r="7" fill="#8d9ab8"/><text x="150" y="58" fill="#8d9ab8" font-size="9" text-anchor="middle">등산객 B</text>
  <circle cx="215" cy="130" r="8" fill="${sel.includes("A") ? "#4da3ff" : "#8d9ab8"}"/><text x="215" y="118" fill="#9ccaff" font-size="9" text-anchor="middle">등산객 A ✅</text>
  <rect x="255" y="180" width="14" height="14" fill="#8d9ab8"/><text x="262" y="208" fill="#8d9ab8" font-size="9" text-anchor="middle">대피소</text>
  <path d="M85 190 L215 130 L350 62" fill="none" stroke="#4da3ff" stroke-width="2" stroke-dasharray="6 5"/>
  <circle cx="85" cy="190" r="14" fill="#ff4d4f" opacity=".25"><animate attributeName="r" values="8;22;8" dur="2s" repeatCount="indefinite"/></circle>
  <circle cx="85" cy="190" r="7" fill="#ff4d4f"/><text x="85" y="222" fill="#ff9a9b" font-size="10" text-anchor="middle">${NAME} (예시 좌표)</text>
  <text x="8" y="14" fill="#8d9ab8" font-size="9">시뮬레이션 지도 · LoRa/Mesh 중계 경로(가정)</text></svg>`;
}

// ---------- 알림 문구 ----------
function copyFor(j) {
  if (j.kind === "ref") return { grade: "ℹ️ 참고", cls: "blue", push: `ℹ️ [참고] ${NAME}님 충격 감지, 오탐 가능성이 높습니다. 확인해 주세요.`, sum: "충격 후 움직임 회복 (오탐 가능성 높음)" };
  if (j.event === 4) return { grade: "🚨 긴급", cls: "red", push: `🚨 [조난 위험] ${NAME}님이 설악산에서 추락 후 본인이 직접 SOS를 보냈습니다. 통신이 끊긴 지역입니다. 지금 확인해 주세요.`, sum: "의식 있음 · 거동 곤란 · 119 연결 실패 (본인 SOS)" };
  return { grade: "🚨 긴급", cls: "red", push: `🚨 [조난 위험] ${NAME}님이 설악산에서 추락 후 움직임이 없습니다. 통신이 끊긴 지역입니다. 지금 확인해 주세요.`, sum: "추락 후 움직임 없음 (의식불명 가정)" };
}
function rowsHtml(p, c) {
  return `<div class="row"><i>👤 대상</i><span>${NAME}</span></div>
  <div class="row"><i>📍 위치</i><span>설악산 인근 (예시 좌표)</span></div>
  <div class="row"><i>🕒 감지</i><span>14:52 (가상)</span></div>
  <div class="row"><i>🔋 배터리</i><span>${p.bat}%</span></div>
  <div class="row"><i>📝 상황</i><span>${c.sum}</span></div>`;
}

function renderTelegram(p, j) {
  const c = copyFor(j);
  const emg = j.kind === "emg";
  $("tgView").innerHTML = `<div class="phone">
   <div class="push" id="pushBox"><small>텔레그램 · 지금 (보호자 A/B/C(가상) 동시 수신)</small>${c.push}</div>
   <div class="chat">
    <div class="msg"><div class="hd ${c.cls}">${c.grade} | ${emg ? "조난 위험" : "충격 감지"}</div><hr>
      ${rowsHtml(p, c)}<hr>
      <div class="warn">⚠️ 자동 생성된 알림이며 확정된 사실이 아닙니다. 지금 바로 119에 신고해 주세요.</div>
      <div class="demo">시뮬레이션 데모 · 실제 국가 재난문자가 아닙니다</div>
      <div class="btns"><button id="bMap">📍 지도에서 보기</button><button class="c119" id="b119">☎️ 119 신고</button>
        <button id="bOk">✅ 확인했어요</button><button id="bNo">❌ 오해예요</button></div></div>
    <div class="pin"><svg viewBox="0 0 300 120"><rect width="300" height="120" fill="#16263d"/>
      <path d="M0 90 Q80 50 150 80 T300 60" stroke="#27456b" fill="none"/><path d="M0 60 Q90 20 160 50 T300 30" stroke="#27456b" fill="none"/>
      <circle cx="150" cy="60" r="16" fill="#ff4d4f" opacity=".25"/><path d="M150 72 L141 52 A10 10 0 1 1 159 52 Z" fill="#ff4d4f"/><circle cx="150" cy="49" r="4" fill="#fff"/></svg>
      <div>📍 현재 위치 (예시 좌표 ${LAT}, ${LON})<br><small>${MAP_URL}</small></div></div>
    <div class="status" id="tgStatus"></div></div></div>`;
  $("pushBox").onclick = () => $("tgView").querySelector(".chat").scrollIntoView({ behavior: "smooth", block: "center" });
  $("bMap").onclick = () => window.open(MAP_URL, "_blank");
  $("b119").onclick = () => alert("실제 앱에서는 119 전화 화면으로 연결됩니다. 데모에서는 연결하지 않습니다.");
  ($("realSend") && $("realSend").checked && window.startFlowLive ? startFlowLive : startFlow)(p, j, emg);
}

function startFlow(p, j, emg) {
  const st = $("tgStatus");
  const g = { A: false, B: false, C: false };
  let resend = 0, done = false, left = DEMO_SEC;
  const chips = () => Object.keys(g).map((k) => `<span class="pill ${g[k] ? "grn" : ""}" style="background:${g[k] ? "" : "#2a3550"};margin-right:4px">보호자 ${k}(가상) ${g[k] ? "확인됨" : "수신됨"}</span>`).join("");
  function paint(extra) {
    const anyOk = Object.values(g).some(Boolean);
    st.innerHTML = `<div>${chips()}</div>` +
      (done ? "" : emg ? `<div class="note">확인 대기 · 재발송 ${resend}/3 · 다음 재발송까지 ${left}초 (3분 → 데모 가속 ${DEMO_SEC}초)</div><div class="bar"><i style="width:${((DEMO_SEC - left) / DEMO_SEC) * 100}%"></i></div>`
                    : `<div class="note">낮은 등급 알림이라 재발송 없이 보호자의 확인을 기다립니다.</div>`) + (extra || "");
  }
  const finish = (msg) => { done = true; timers.forEach(clearInterval); paint(`<div class="note">${msg}</div>`); };
  $("bOk").onclick = () => { if (done) return; g.A = true; finish("보호자 확인됨 — 재발송을 멈춥니다."); };
  $("bNo").onclick = () => { if (done) return; finish("보호자가 [오해예요]를 눌러 알림을 종료했습니다. 사용자 기기에 '오경보 처리됨'이 표시되는 것으로 설명합니다."); };
  paint();
  if (!emg) return;
  const iv = setInterval(() => {
    if (done) return;
    left -= 1;
    if (left <= 0) {
      if (resend < 3) { resend += 1; left = DEMO_SEC; }
      else {
        done = true; clearInterval(iv);
        paint(`<div class="big119">🚨 지금 바로 119에 신고하세요<small>3회 재발송에도 확인이 없습니다. 위치(예시 좌표 ${LAT}, ${LON})와 상황 요약을 전달하세요.</small></div>
          <div class="note"><button class="tab" id="cpBtn" style="margin-top:6px">📋 신고용 요약 복사</button></div>`);
        $("cpBtn").onclick = () => { navigator.clipboard && navigator.clipboard.writeText(`${NAME} 설악산 인근 추락, 의식 상태 ${p.sos ? "있음(거동 곤란)" : "불명 추정"}, 위치 ${LAT},${LON} (예시 좌표), 배터리 ${p.bat}%`); $("cpBtn").textContent = "복사됨 ✅"; };
        return;
      }
    }
    paint();
  }, 1000);
  timers.push(iv);
}

function renderKakao(j) {
  const c = copyFor(j);
  $("kkView").innerHTML = `<div class="kk"><div class="bub"><span class="ybar">알림톡 도착 (미리보기)</span>
    <div style="font-weight:800;margin-bottom:6px">${c.grade} ${j.kind === "emg" ? "조난 위험" : "충격 감지"}</div>
    ${rowsHtml(readInputs(), c).replace(/class="row"/g, 'class="row"')}
    <div style="color:#b36b00;font-size:12px;margin-top:6px">자동 생성된 알림이며 확정된 사실이 아닙니다. 지금 바로 119에 신고해 주세요.</div>
    <span class="btn">📍 지도에서 보기</span><span class="btn">☎️ 119 신고</span></div>
    <div class="kknote">시뮬레이션·확장 계획 — 실제로 발송되지 않습니다. 도입에는 사업자 등록과 템플릿 심사가 필요합니다.</div></div>`;
}
document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => {
  document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("on", x === t));
  $("tgView").hidden = t.dataset.t !== "tg"; $("kkView").hidden = t.dataset.t !== "kk";
}));

// 첫 화면: 시나리오 B 입력값을 채워 둡니다.
document.querySelector('.sbtn[data-s="B"]').classList.add("on");
current = "B"; setInputs(PRESET.B);
