// 9202 Commute Assistant — Scriptable 위젯 (잠금화면/홈화면)
// bus9202.html과 동일한 GBIS API + Cloudflare Worker 프록시를 사용합니다.
// 실행 앱: Scriptable (App Store, 무료) — https://apps.apple.com/app/scriptable/id1405459188

// ====================== 아래 CONFIG만 본인 값으로 채워주세요 ======================
//
// serviceKey / proxyBase는 bus9202.html에서 쓰던 값과 동일합니다.
//
// toWork / toHome 값은 bus9202.html을 브라우저에서 열어둔 상태에서
// 개발자도구 Console에 아래 두 줄을 각각 입력하면 그대로 나옵니다.
//   JSON.parse(localStorage.getItem('commute_stop_to_work'))
//   JSON.parse(localStorage.getItem('commute_stop_to_home'))
// 거기 나온 routeId / stationId / stationSeq / stationName을 그대로 옮겨 적으면 됩니다.

const CONFIG = {
  proxyBase: "https://bus-noti.ryujisu-2017.workers.dev/?url=",
  serviceKey: "여기에_Decoding_서비스키를_붙여넣으세요", // %3D%3D 아닌 == 형태 (bus9202.html과 동일)
  bufferMin: 5, // 웹앱 5번 설정의 여유 시간(분)과 맞추기 (기본: 이동시간 5분 + 여유시간 5분, 출퇴근 동일)
  toWork: {
    routeId: "여기에_routeId",
    stationId: "여기에_stationId",
    staOrder: "여기에_stationSeq",
    stationName: "여기에_정류장이름",
    walkMin: 5 // 집에서 이 정류장까지 도보 분 (직접 입력)
  },
  toHome: {
    routeId: "여기에_routeId",
    stationId: "여기에_stationId",
    staOrder: "여기에_stationSeq",
    stationName: "여기에_정류장이름",
    walkMin: 5 // 회사에서 이 정류장까지 도보 분 (직접 입력)
  }
};
// ====================== 여기까지 ======================

const GG_BASE = "https://apis.data.go.kr/6410000";

function currentMode() {
  const p = (args.widgetParameter || "").trim().toLowerCase();
  if (p === "towork" || p === "출근") return "toWork";
  if (p === "tohome" || p === "퇴근") return "toHome";

  const now = new Date();
  const m = now.getHours() * 60 + now.getMinutes();
  if (m >= 360 && m < 660) return "toWork";   // 06:00–11:00
  if (m >= 960 && m < 1320) return "toHome";  // 16:00–22:00
  if (m >= 1320 || m < 360) return "toWork";  // 22:00–06:00: 다음 출근 대비
  return "toHome";                            // 11:00–16:00: 다음 퇴근 대비
}

async function fetchArrival(stop) {
  const target = GG_BASE + "/busarrivalservice/v2/getBusArrivalItemv2" +
    "?serviceKey=" + encodeURIComponent(CONFIG.serviceKey) +
    "&format=json&stationId=" + encodeURIComponent(stop.stationId) +
    "&routeId=" + encodeURIComponent(stop.routeId) +
    "&staOrder=" + encodeURIComponent(stop.staOrder);
  const url = CONFIG.proxyBase + encodeURIComponent(target);

  const req = new Request(url);
  req.timeoutInterval = 10;
  const data = await req.loadJSON();

  if (data && data.OpenAPI_ServiceResponse) {
    const sysErr = data.OpenAPI_ServiceResponse.cmmMsgHeader || {};
    throw new Error(sysErr.returnAuthMsg || sysErr.errMsg || "인증 오류");
  }
  const item = data && data.response && data.response.msgBody && data.response.msgBody.busArrivalItem;
  return item || null;
}

function levelInfo(remain) {
  if (remain >= 2) return { emoji: "🟢", color: new Color("#16a34a") };
  if (remain >= 0) return { emoji: "🟡", color: new Color("#ca8a04") };
  return { emoji: "🔴", color: new Color("#dc2626") };
}

async function buildData() {
  const mode = currentMode();
  const stop = CONFIG[mode];
  const modeLabel = mode === "toWork" ? "출근" : "퇴근";
  try {
    const arrival = await fetchArrival(stop);
    if (!arrival || arrival.predictTime1 === "" || arrival.predictTime1 == null) {
      return { modeLabel, stop, ok: false, message: "도착 정보 없음" };
    }
    const etaMin = Number(arrival.predictTime1);
    const remain = etaMin - stop.walkMin - CONFIG.bufferMin;
    return { modeLabel, stop, ok: true, etaMin, walkMin: stop.walkMin, remain };
  } catch (e) {
    return { modeLabel, stop, ok: false, message: "조회 실패: " + (e.message || "") };
  }
}

function addRectangular(widget, data) {
  if (!data.ok) {
    widget.addText("🚌 9202 · " + data.modeLabel).font = Font.boldSystemFont(13);
    widget.addText(data.message).font = Font.systemFont(11);
    return;
  }
  const lvl = levelInfo(data.remain);
  widget.addText(lvl.emoji + " " + data.modeLabel + " · " + data.etaMin + "분 후").font = Font.boldSystemFont(13);
  widget.addText("도보" + data.walkMin + "·여유" + data.remain.toFixed(1) + "분").font = Font.systemFont(11);
  const stopLine = widget.addText(data.stop.stationName);
  stopLine.font = Font.systemFont(10);
  stopLine.textOpacity = 0.7;
}

function addCircular(widget, data) {
  if (!data.ok) {
    widget.addText("–").font = Font.boldSystemFont(20);
    return;
  }
  const t = widget.addText(String(Math.max(0, Math.round(data.remain))));
  t.font = Font.boldSystemFont(22);
  t.centerAlignText();
  const sub = widget.addText("분여유");
  sub.font = Font.systemFont(9);
  sub.centerAlignText();
}

function addInline(widget, data) {
  if (!data.ok) { widget.addText("9202 정보없음"); return; }
  const lvl = levelInfo(data.remain);
  widget.addText(lvl.emoji + " " + data.etaMin + "분 후 · 여유" + data.remain.toFixed(0) + "분");
}

function addHomeScreen(widget, data) {
  widget.backgroundColor = new Color("#111827");
  const title = widget.addText("🚌 9202 · " + data.modeLabel);
  title.textColor = Color.white();
  title.font = Font.boldSystemFont(15);
  widget.addSpacer(6);

  if (!data.ok) {
    const msg = widget.addText(data.message);
    msg.textColor = Color.white();
    return;
  }
  const lvl = levelInfo(data.remain);
  const eta = widget.addText(lvl.emoji + " 다음 버스 " + data.etaMin + "분 후");
  eta.textColor = Color.white();
  eta.font = Font.systemFont(13);
  widget.addSpacer(2);
  const detail = widget.addText("도보 " + data.walkMin + "분 · 여유 " + data.remain.toFixed(1) + "분");
  detail.textColor = Color.white();
  detail.font = Font.systemFont(12);
  detail.textOpacity = 0.85;
  widget.addSpacer(4);
  const stopName = widget.addText(data.stop.stationName);
  stopName.textColor = Color.white();
  stopName.font = Font.systemFont(11);
  stopName.textOpacity = 0.6;
}

async function run() {
  const data = await buildData();
  const widget = new ListWidget();
  const family = config.widgetFamily;

  if (family === "accessoryRectangular") addRectangular(widget, data);
  else if (family === "accessoryCircular") addCircular(widget, data);
  else if (family === "accessoryInline") addInline(widget, data);
  else addHomeScreen(widget, data);

  Script.setWidget(widget);

  if (config.runsInWidget) {
    Script.complete();
  } else {
    // Scriptable 앱 안에서 직접 실행(재생 버튼)했을 때의 미리보기
    if (family === "accessoryRectangular") await widget.presentAccessoryRectangular();
    else if (family === "accessoryCircular") await widget.presentAccessoryCircular();
    else if (family === "accessoryInline") await widget.presentAccessoryInline();
    else await widget.presentMedium();
  }
}

await run();
