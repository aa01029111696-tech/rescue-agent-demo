// 텔레그램 실제 발송 연동 (서버 /api 가 있을 때만 동작, 없으면 화면 시뮬레이션으로 대체)
async function api(path, opt) {
  try {
    const r = await fetch(path, opt);
    if (!r.ok) return { error: r.status };
    return await r.json();
  } catch (e) { return { error: "offline" }; }
}

function startFlowLive(p, j, emg) {
  const st = $("tgStatus");
  const incident = Math.random().toString(36).slice(2, 10);
  const g = { A: false, B: false, C: false };
  let resend = 0, done = false, left = DEMO_SEC, since = 0, real = null;

  const body = (n) => ({ kind: j.kind === "ref" ? "ref" : "emg", event: j.event, bat: p.bat, incident, resend: n });
  const send = async (n) => {
    const r = await api("api/notify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body(n)) });
    if (n === 0) real = r;
    return r;
  };
  const chips = () => Object.keys(g).map((k) => `<span class="pill ${g[k] ? "grn" : ""}" style="background:${g[k] ? "" : "#2a3550"};margin-right:4px">보호자 ${k}(가상) ${g[k] ? "확인됨" : "수신됨"}</span>`).join("");
  const realLine = () => !real ? `<div class="note">텔레그램 발송 중…</div>`
    : real.mode === "telegram" && real.sent > 0 ? `<div class="note">✅ 텔레그램 <b>실제 발송 ${real.sent}명</b> 완료${real.ai ? " · Solar AI 안내 포함" : ""} — 폰의 텔레그램을 확인하세요.</div>`
    : real.mode === "telegram" ? `<div class="note">⚠️ 연결된 보호자가 없습니다. 보호자가 봇에게 /start 를 보내야 합니다.</div>`
    : `<div class="note">미리보기 모드: 서버에 텔레그램 키가 없어 화면에서만 시뮬레이션합니다.</div>`;
  function paint(extra) {
    st.innerHTML = `<div>${chips()}</div>${realLine()}` +
      (done ? "" : emg ? `<div class="note">확인 대기 · 재발송 ${resend}/3 · 다음 재발송까지 ${left}초 (3분 → 데모 가속 ${DEMO_SEC}초)</div><div class="bar"><i style="width:${((DEMO_SEC - left) / DEMO_SEC) * 100}%"></i></div>`
                    : `<div class="note">낮은 등급 알림이라 재발송 없이 보호자의 확인을 기다립니다.</div>`) + (extra || "");
  }
  const finish = (msg) => { done = true; timers.forEach(clearInterval); paint(`<div class="note">${msg}</div>`); };
  $("bOk").onclick = () => { if (done) return; g.A = true; finish("보호자 확인됨 — 재발송을 멈춥니다."); };
  $("bNo").onclick = () => { if (done) return; finish("보호자가 [오해예요]를 눌러 알림을 종료했습니다. 사용자 기기에 '오경보 처리됨'이 표시되는 것으로 설명합니다."); };

  paint();
  send(0).then(() => paint());

  // 텔레그램 버튼 응답 확인 (2초마다)
  const pv = setInterval(async () => {
    if (done || !real || real.mode !== "telegram") return;
    const r = await api(`api/poll?incident=${incident}&since=${since}`);
    if (r.next) since = Math.max(since, r.next);
    for (const a of r.actions || []) {
      if (a.action === "ok") { g.A = true; return finish(`텔레그램에서 <b>${a.who}</b> 님이 [확인했어요]를 눌렀습니다 — 재발송을 멈춥니다.`); }
      if (a.action === "no") return finish(`텔레그램에서 <b>${a.who}</b> 님이 [오해예요]를 눌러 알림을 종료했습니다. 사용자 기기에 '오경보 처리됨'이 표시되는 것으로 설명합니다.`);
    }
  }, 2000);
  timers.push(pv);
  if (!emg) return;

  const iv = setInterval(async () => {
    if (done) return;
    left -= 1;
    if (left <= 0) {
      if (resend < 3) { resend += 1; left = DEMO_SEC; send(resend); }
      else {
        done = true; timers.forEach(clearInterval);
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
