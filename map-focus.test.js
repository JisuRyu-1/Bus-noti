const assert = require("node:assert/strict");
const vm = require("node:vm");
const source = require("node:fs").readFileSync("map-focus.js", "utf8");
function make(geolocation) { const c = { navigator: { geolocation }, setTimeout: () => 0 }; vm.createContext(c); vm.runInContext(source, c); return c.MapFocus; }
const f = make({ getCurrentPosition(ok) { ok({ coords: { latitude: 37.5, longitude: 127.1, accuracy: 10 } }); } });
const a = { stationId: "a", stationSeq: 2, lat: 37.5, lng: 127.1 };
const b = { stationId: "b", stationSeq: 5, lat: 37.506, lng: 127.1 };
const c = { stationId: "c", stationSeq: 12, lat: 37.5, lng: 127.1 };
const stations = { boarding: { work: b }, turnaroundSeq: 10, list: [b, c, a, { ...a, stationSeq: 3, lat: 37.53 }], bySeq: { 2: a, 5: b, 12: c } };
assert.deepEqual(f.candidates(stations, "work").map(s => s.stationId), ["b", "a"]);
assert.equal(f.candidates({...stations, turnaroundSeq:null}, "work")[0], b);
assert.equal(f.candidates(stations, "work", null).length, 2);
const buses = [2, 5, 6, 12].map(sectOrd => ({ sectOrd, gpsY: "37.50", gpsX: "127.10" }));
assert.equal(f.position({ sectOrd: 2, gpsY: "0", gpsX: "0" }, stations), a);
assert.equal(f.approaching(buses, stations, b).length, 2);
assert.equal(f.approaching(buses, stations, b)[0].sectOrd, 5);
assert.equal(f.allows(buses[3], stations, b), false);
f.filter = { value: "opposite" }; assert.equal(f.allows(buses[3], stations, b), true);
f.filter.value = "all"; assert.equal(f.allows(buses[0], stations, b), true);
Promise.all([f.waitLocation(), make(null).waitLocation(), make({ getCurrentPosition(ok, fail) { fail(); } }).waitLocation(), make({ getCurrentPosition(ok) { ok({ coords: { latitude: 0, longitude: 0, accuracy: 10 } }); } }).waitLocation()]).then(([loc, missing, denied, invalid]) => { assert.equal(loc.lat, 37.5); assert.equal(missing, null); assert.equal(denied, null); assert.equal(invalid, null); console.log("map-focus tests passed"); }).catch(err => { console.error(err); process.exitCode = 1; });

const vehicle = {vehId:"A", dataTm:"2026-12-31 08:00:00", rtDist:100, gpsY:37.5, gpsX:127};
const samples = f.measureSpeeds([vehicle], new Map());
assert.equal(vehicle.speedLabel, "측정 중");
function speed(fields) {
  const bus = {...vehicle, dataTm:"20261231080030", ...fields};
  f.measureSpeeds([bus], samples);
  return bus.speedLabel;
}
assert.equal(speed({rtDist:400}), "36 km/h");
assert.equal(speed({rtDist:400, stopFlag:"1"}), "정차");
assert.equal(speed({rtDist:null, gpsY:37.501}), "13 km/h");
for (const change of [{rtDist:40}, {rtDist:9000}, {vehId:"B"}, {dataTm:vehicle.dataTm},
  {dataTm:"20261231081000"}, {rtDist:null,gpsY:null}]) {
  assert.equal(speed({rtDist:400, ...change}), "측정 중");
}

const west = {lat:37.5,lng:127}, east = {lat:37.5,lng:127.01};
const road = [west, east];
const stops = {bySeq:{1:west,2:east,3:west},turnaroundSeq:1};
assert.equal(f.heading({sectOrd:1}, stops, west, road), 90);
assert.equal(f.heading({sectOrd:2}, stops, east, road), 270);
assert.equal(f.heading({sectOrd:1}, stops, west, road.slice().reverse()), 90);
assert.equal(f.heading({sectOrd:1, motion:east}, stops, west, null), 270);
assert.equal(f.heading({sectOrd:1}, stops, west, [west,{lat:37.508,lng:127.01}]), 45);
