// 343 Commute Assistant — Scriptable 위젯 (잠금화면/홈화면)
// bus343.html과 동일한 서울시 버스 API를 사용합니다.
// 실행 앱: Scriptable (App Store, 무료) — https://apps.apple.com/app/scriptable/id1405459188

// ====================== 아래 CONFIG만 본인 값으로 채워주세요 ======================
//
const CONFIG = {
  serviceKey: "여기에_Decoding_서비스키를_붙여넣으세요",
  // 서울시 API 도메인(ws.bus.go.kr)을 허용한 HTTPS 프록시가 있으면 입력하세요.
  proxyBase: "",
  bufferMin: 5,
  toWork: { arsId: "24411", stationName: "위례신안인스빌", walkMin: 5 },
  toHome: { arsId: "23244", stationName: "삼성역", walkMin: 5 }
};

const ROUTE_ID = "107000002";
const SEOUL_BASE = "http://ws.bus.go.kr/api/rest";

function currentMode() {
  const p = (args.widgetParameter || "").trim().toLowerCase();
  if (p === "towork" || p === "출근") return "toWork";
  if (p === "tohome" || p === "퇴근") return "toHome";

  const now = new Date();
  const m = now.getHours() * 60 + now.getMinutes();
  if (m >= 420 && m < 660) return "toWork";   // 07:00–11:00
  if (m >= 960 && m < 1380) return "toHome";  // 16:00–23:00
  if (m >= 1380 || m < 420) return "toWork";  // 23:00–07:00: 다음 출근 대비
  return "toHome";                            // 11:00–16:00: 다음 퇴근 대비
}

async function fetchItems(path, params) {
  const operation = path.startsWith("/arrive/") ? "도착 정보" : "노선 정보";
  let serviceKey = CONFIG.serviceKey.trim();
  if (!serviceKey || serviceKey.startsWith("여기에_")) {
    throw new Error("CONFIG.serviceKey에 공공데이터포털 인증키를 입력해주세요.");
  }
  try {
    serviceKey = decodeURIComponent(serviceKey);
  } catch {
    throw new Error("인증키 형식이 잘못됐습니다. 공공데이터포털에서 키를 다시 복사해주세요.");
  }
  const query = Object.entries({ serviceKey, resultType: "json", ...params })
    .map(([key, value]) => key + "=" + encodeURIComponent(value)).join("&");
  const target = SEOUL_BASE + path + "?" + query;
  const req = new Request(CONFIG.proxyBase ? CONFIG.proxyBase + encodeURIComponent(target) : target);
  req.allowInsecureRequest = !CONFIG.proxyBase;
  req.timeoutInterval = 10;
  let body;
  try {
    body = await req.loadString();
  } catch {
    throw new Error(operation + " API에 연결할 수 없습니다.");
  }
  const status = req.response && req.response.statusCode;
  if (status === 401 || status === 403) {
    throw new Error(operation + " 인증 실패 (HTTP " + status + "). 인증키와 활용 승인을 확인해주세요.");
  }
  if (status >= 400) throw new Error(operation + " API 오류 (HTTP " + status + ")");
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    throw new Error(operation + " API가 JSON 응답을 반환하지 않았습니다.");
  }
  const gatewayError = data && data.OpenAPI_ServiceResponse && data.OpenAPI_ServiceResponse.cmmMsgHeader;
  if (gatewayError) {
    const code = gatewayError.returnReasonCode;
    throw new Error(operation + " API 요청 거절" + (code ? " (코드 " + code + ")" : "") + ". 인증키와 활용 승인을 확인해주세요.");
  }
  const header = data && data.msgHeader;
  if (!header) throw new Error(operation + " API 응답에 결과 정보가 없습니다.");
  if (String(header.headerCd) === "4") return [];
  if (String(header.headerCd) !== "0") throw new Error(header.headerMsg || "서울시 버스 API 오류");
  const list = data.msgBody && data.msgBody.itemList;
  return list ? (Array.isArray(list) ? list : [list]) : [];
}

async function fetchArrival(stop) {
  const stations = await fetchItems("/busRouteInfo/getStaionByRoute", { busRouteId: ROUTE_ID });
  const station = stations.find(item => String(item.arsId || item.stationNo).trim() === stop.arsId);
  if (!station) throw new Error("343번 노선에서 정류장 " + stop.arsId + "을 찾지 못했습니다.");
  const [arrival] = await fetchItems("/arrive/getArrInfoByRoute", {
    stId: station.station, busRouteId: ROUTE_ID, ord: station.seq
  });
  const message = String(arrival && arrival.arrmsg1 || "");
  const minutes = message.match(/(\d+)분/);
  const seconds = message.match(/(\d+)초/);
  const stops = message.match(/(\d+)\s*(?:번\s*째|정류장|정거장|정류소)\s*전/);
  const etaMin = minutes ? Number(minutes[1]) : seconds ? 1 : /곧\s*도착|도착\s*임박/.test(message) ? 0 : null;
  let stopsLabel = stops ? Number(stops[1]) + "정류장 전" : "";
  if (!stopsLabel && etaMin !== null) {
    const busOrder = Number(arrival.sectOrd1);
    const stopOrder = Number(station.seq);
    if (Number.isInteger(busOrder) && busOrder > 0 && Number.isInteger(stopOrder) && stopOrder > busOrder) {
      stopsLabel = "약 " + (stopOrder - busOrder) + "정류장 전";
    }
  }
  return { etaMin, stopsLabel };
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
    const { etaMin, stopsLabel } = await fetchArrival(stop);
    if (etaMin == null) {
      return { modeLabel, stop, ok: false, message: "도착 정보 없음" };
    }
    const remain = etaMin - stop.walkMin - CONFIG.bufferMin;
    return { modeLabel, stop, ok: true, etaMin, stopsLabel, walkMin: stop.walkMin, remain };
  } catch (e) {
    return { modeLabel, stop, ok: false, message: "조회 실패: " + (e.message || "") };
  }
}

function pretendard(size, bold = false) {
  try {
    return new Font(bold ? "Pretendard-Bold" : "Pretendard-Regular", size);
  } catch {
    return bold ? Font.boldSystemFont(size) : Font.systemFont(size);
  }
}

function pretendardBold(size) {
  return pretendard(size, true);
}

function addRectangular(widget, data) {
  if (!data.ok) {
    widget.addText("🚌 343 · " + data.modeLabel).font = pretendardBold(13);
    widget.addText(data.message).font = pretendard(11);
    return;
  }
  const lvl = levelInfo(data.remain);
  const etaLine = widget.addText([lvl.emoji + " " + data.etaMin + "분 후", data.stopsLabel].filter(Boolean).join(" · "));
  etaLine.font = pretendardBold(13);
  etaLine.lineLimit = 1;
  etaLine.minimumScaleFactor = 0.7;
  widget.addText("도보" + data.walkMin + "·여유" + data.remain.toFixed(1) + "분").font = pretendard(11);
  const stopLine = widget.addText(data.modeLabel + " · " + data.stop.stationName);
  stopLine.font = pretendard(10);
  stopLine.textOpacity = 0.7;
}

function addCircular(widget, data) {
  if (!data.ok) {
    widget.addText("–").font = pretendardBold(20);
    return;
  }
  const t = widget.addText(String(Math.max(0, Math.round(data.remain))));
  t.font = pretendardBold(22);
  t.centerAlignText();
  const sub = widget.addText("분여유");
  sub.font = pretendard(9);
  sub.centerAlignText();
  if (data.stopsLabel) {
    const stops = widget.addText(data.stopsLabel);
    stops.font = pretendard(8);
    stops.lineLimit = 1;
    stops.minimumScaleFactor = 0.6;
    stops.centerAlignText();
  }
}

function addInline(widget, data) {
  if (!data.ok) { widget.addText("343 정보없음").font = pretendard(12); return; }
  const lvl = levelInfo(data.remain);
  const detail = data.stopsLabel || "여유" + data.remain.toFixed(0) + "분";
  widget.addText(lvl.emoji + " " + data.etaMin + "분 후 · " + detail).font = pretendard(12);
}

function addHomeScreen(widget, data) {
  widget.backgroundColor = new Color("#111827");
  const title = widget.addText("🚌 343 · " + data.modeLabel);
  title.textColor = Color.white();
  title.font = pretendardBold(15);
  widget.addSpacer(6);

  if (!data.ok) {
    const msg = widget.addText(data.message);
    msg.font = pretendard(13);
    msg.textColor = Color.white();
    return;
  }
  const lvl = levelInfo(data.remain);
  const eta = widget.addText([lvl.emoji + " " + data.etaMin + "분 후", data.stopsLabel].filter(Boolean).join(" · "));
  eta.textColor = Color.white();
  eta.font = pretendard(13);
  widget.addSpacer(2);
  const detail = widget.addText("도보 " + data.walkMin + "분 · 여유 " + data.remain.toFixed(1) + "분");
  detail.textColor = Color.white();
  detail.font = pretendard(12);
  detail.textOpacity = 0.85;
  widget.addSpacer(4);
  const stopName = widget.addText(data.stop.stationName);
  stopName.textColor = Color.white();
  stopName.font = pretendard(11);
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
