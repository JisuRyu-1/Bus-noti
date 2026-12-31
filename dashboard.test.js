const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");
const fs = require("node:fs");
// Observe the actual async function through finally, including stale returns.
const html = fs.readFileSync(path.join(__dirname, "bus343.html"), "utf8")
  .replace("async function runCheck() {", `
    window.checks = [];
    function runCheck() {
      const completion = trackedRunCheck();
      window.checks.push(completion);
      return completion;
    }
    async function trackedRunCheck() {`);
const origin = "https://bus.test";
const stations = ["24411", "11111", "23244", "22222"].map((arsId, i) => ({
  station: String(101 + i), stationNm: "Stop" + i, arsId, seq: i + 1,
  gpsY: 37.50 + Math.min(i, 3 - i) * 0.005, gpsX: 127.1, transYn: i === 1 ? "Y" : "N"
}));

for (const allowed of [true, false]) {
  test("location " + (allowed ? "allowed" : "denied") + ", selection, race and recovery", async t => {
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const page = await browser.newPage({
      permissions: allowed ? ["geolocation"] : [],
      geolocation: { latitude: 37.505, longitude: 127.1, accuracy: 10 }
    });
    page.setDefaultTimeout(4000);
    const faults = [];
    page.on("pageerror", e => faults.push(e.message));
    await page.addInitScript(() => {
      localStorage.setItem("seoul_bus_service_key", "test");
      localStorage.setItem("commute_settings", JSON.stringify({autoMode:false}));
      // Simulate a transport that delivers one response despite cancellation.
      const fetch = window.fetch.bind(window);
      window.fetch = (url, options) => {
        if (window.delayArrival && String(url).includes("/arrive/")) {
          window.delayArrival = false;
          window.oldSignal = options.signal;
          return fetch(url, {...options, signal: undefined});
        }
        return fetch(url, options);
      };
    });
    let sample = 0, arrivalError = false, fleetError = false, hold;
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/bus343.html") return route.fulfill({contentType:"text/html; charset=utf-8", body:html});
      if (!url.pathname.startsWith("/seoul-api/")) {
        return route.fulfill({path:path.join(__dirname, url.pathname)});
      }
      assert.equal(route.request().headers()["x-seoul-service-key"], "test");
      let itemList = stations;
      if (url.pathname.includes("/arrive/")) {
        if (hold) await hold;
        if (arrivalError) return route.fulfill({status:502});
        itemList = [{arrmsg1:url.searchParams.get("ord") + "분 후"}];
      }
      if (url.pathname.includes("/buspos/")) {
        if (fleetError) return route.fulfill({status:502});
        sample++;
        itemList = [1, 3].map(sectOrd => ({
          sectOrd, plainNo:"BUS"+sectOrd, gpsY:37.50, gpsX:127.1,
          dataTm:"202612311400" + String(sample * 5).padStart(2,"0"),
          rtDist:sample * 50, stopFlag:sectOrd === 3 ? 1 : 0
        }));
      }
      return route.fulfill({json:{msgHeader:{headerCd:0},msgBody:{itemList}}});
    });
    const first = "1", other = "2";
    async function done(ord, action) {
      const index = await page.evaluate(() => window.checks?.length || 0);
      const [arrival, fleet] = await Promise.all([
        page.waitForResponse(r => r.url().includes("/arrive/") && new URL(r.url()).searchParams.get("ord") === ord),
        page.waitForResponse("**/buspos/**"),
        action()
      ]);
      assert.equal(arrival.status(), arrivalError ? 502 : 200);
      assert.equal(fleet.status(), fleetError ? 502 : 200);
      await Promise.all([arrival.finished(), fleet.finished()]);
      await page.waitForFunction(i => window.checks.length > i, index);
      await page.evaluate(i => window.checks[i], index);
      assert.equal(await page.getAttribute("#status", "data-state"), arrivalError || fleetError ? "error" : "ok");
      assert.ok((await text("status")).includes(stations[Number(ord)-1].stationNm));
      assert.equal(await text("metricEta"), arrivalError ? "-" : ord + "분");
      assert.match(await text("fleetStatus"), fleetError ? /위치 조회 실패/ : /차량 좌표 1대/);
    }
    assert.equal(await page.evaluate(async () =>
      (await navigator.permissions.query({name:"geolocation"})).state), allowed ? "granted" : "denied");
    const stop = page.locator("label select").filter({has:page.locator('option[value="1"],option[value="3"]')});
    const text = id => page.textContent("#" + id);
    const cleared = async () => {
      for (const id of ["banner","metrics","updatedAt"]) assert.equal(await page.isVisible("#"+id), false);
      assert.equal(await text("metricEta"), "-");
    };
    await done(first, () => page.goto(origin + "/bus343.html"));
    assert.equal(await stop.inputValue(), first);
    assert.equal(await text("metricEta"), first+"분");
    assert.match(await text("updatedAt"), /갱신 .*\d+:\d+/);
    assert.match(await text("fleetStatus"), /차량 좌표 1대/);
    let release;
    hold = new Promise(resolve => { release = resolve; });
    const oldIndex = await page.evaluate(() => {
      window.delayArrival = true;
      return window.checks.length;
    });
    const pending = page.waitForRequest("**/arrive/**");
    const previousFleet = page.waitForResponse("**/buspos/**");
    await stop.selectOption(other);
    const oldRequest = await pending;
    await (await previousFleet).finished();
    await cleared();
    hold = null;
    await done(first, () => stop.selectOption(first));
    assert.equal(await page.evaluate(() => window.oldSignal.aborted), true);
    const latest = await Promise.all(["status", "updatedAt", "bannerSub", "metricEta"].map(text));
    const late = page.waitForResponse(r => r.request() === oldRequest);
    release();
    assert.equal((await (await late).json()).msgBody.itemList[0].arrmsg1, other + "분 후");
    await page.evaluate(i => window.checks[i], oldIndex);
    assert.deepEqual(await Promise.all(["status", "updatedAt", "bannerSub", "metricEta"].map(text)), latest);
    assert.equal(await stop.inputValue(), first);
    assert.equal(await text("metricEta"), first+"분");
    arrivalError = true;
    await done(other, () => stop.selectOption(other));
    await cleared();
    assert.match(await text("status"), /도착 정보 조회 실패.*502/);
    assert.equal(await text("checkNowBtn"), "다시 시도");
    arrivalError = false;
    fleetError = true;
    await done(other, () => page.click("#checkNowBtn"));
    assert.equal(await stop.inputValue(), other);
    assert.equal(await text("metricEta"), other+"분");
    assert.match(await text("fleetStatus"), /위치 조회 실패.*502/);
    assert.equal(await page.locator("tbody tr").count(), 0);
    arrivalError = true;
    await done(other, () => page.click("#checkNowBtn"));
    await cleared();

    assert.match(await text("status"), /도착 정보 조회 실패.*502/);
    assert.match(await text("status"), /차량 위치 조회 실패.*502/);
    arrivalError = false;
    fleetError = false;
    await done(other, () => page.click("#checkNowBtn"));
    assert.match(await text("fleetStatus"), /차량 좌표 1대/);
    assert.equal(await stop.inputValue(), other);
    const choices = () => stop.locator("option").evaluateAll(items => items.map(item => item.value));
    assert.deepEqual(await choices(), ["1","2"]);
    assert.match(await text("busTable"), /⬆️.*압구정역 방향/);
    assert.equal(await page.textContent(".fleet-marker .speed"), "⬆️ 36 km/h");
    assert.doesNotMatch(await page.textContent(".fleet-marker"), /343/);
    assert.equal((await page.locator(".fleet-marker svg").boundingBox()).width, 48);
    assert.equal((await page.locator(".fleet-marker").boundingBox()).width, 60);
    assert.equal(await page.getAttribute(".fleet-marker svg g", "transform"), "rotate(0 30 30)");
    const checkBeam = async south => {
      const beam = await page.locator(".fleet-marker").evaluate(marker => {
        const style = getComputedStyle(marker, "::before");
        return {
          direction: new DOMMatrix(style.transform).d,
          background: style.backgroundImage, shape: style.clipPath, events: style.pointerEvents,
          labelAbove: marker.querySelector(".speed").getBoundingClientRect().bottom <=
            marker.querySelector("svg").getBoundingClientRect().top + 2
        };
      });
      assert.equal(beam.direction, south ? -1 : 1);
      assert.match(beam.background, /linear-gradient/);
      assert.match(beam.shape, /polygon/);
      assert.equal(beam.events, "none");
      assert.equal(beam.labelAbove, south);
    };
    await checkBeam(false);
    assert.match(await text("busTable"), /36 km\/h/);
    assert.doesNotMatch(await text("busTable"), /BUS1/);
    assert.equal(await page.locator(".fleet-marker svg").count(), 1);
    await page.locator(".fleet-marker").click();
    assert.match(await page.textContent(".leaflet-popup-content"), /BUS1/);
    await done("3", () => page.click("#toggleModeBtn"));
    assert.deepEqual(await choices(), ["3","4"]);
    assert.match(await text("busTable"), /⬇️.*복정역 방향/);
    assert.equal(await page.textContent(".fleet-marker .speed"), "⬇️ 정차");
    assert.equal(await page.getAttribute(".fleet-marker svg g", "transform"), "rotate(180 30 30)");
    await checkBeam(true);
    assert.equal(await stop.inputValue(), "3");
    assert.match(await text("modeTitle"), /위례신안인스빌 방향/);
    await done("4", () => stop.selectOption("4"));
    await done("1", () => page.click("#toggleModeBtn"));
    assert.match(await text("modeTitle"), /삼성역 방향/);
    assert.deepEqual(faults, []);
  });
}

test("automatic commute windows use local time with exclusive end times", () => {
  const vm = require("node:vm");
  const fn = html.slice(html.indexOf("function computeAutoMode()"), html.indexOf("function refreshCurrentMode()"));
  for (const [hour, minute, expected] of [
    [6,59,null], [7,0,"출근"], [10,59,"출근"], [11,0,null],
    [15,59,null], [16,0,"퇴근"], [22,59,"퇴근"], [23,0,null]
  ]) {
    const clock = class extends Date { constructor() { super(2027, 0, 2, hour, minute); } };
    assert.equal(vm.runInNewContext(fn + "computeAutoMode()", {Date:clock}), expected);
  }
});
