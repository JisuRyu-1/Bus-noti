const assert = require("node:assert/strict");
const vm = require("node:vm");
const source = require("node:fs").readFileSync("map-focus.js", "utf8");
function make(geolocation) { const c = { navigator: { geolocation }, setTimeout: () => 0 }; vm.createContext(c); vm.runInContext(source, c); return c.MapFocus; }
const f = make({ getCurrentPosition(ok) { ok({ coords: { latitude: 37.5, longitude: 127.1, accuracy: 10 } }); } });
const a = { stationId: "a", stationSeq: 2, lat: 37.5, lng: 127.1 };
const b = { stationId: "b", stationSeq: 5, lat: 37.51, lng: 127.1 };
const c = { stationId: "c", stationSeq: 12, lat: 37.5, lng: 127.1 };
const stations = { boarding: { work: b }, turnaroundSeq: 10, list: [b, c, a], bySeq: { 2: a, 5: b, 12: c } };
assert.equal(f.candidates(stations, "work", { lat: 37.5, lng: 127.1 })[0].stationId, "a");
assert.equal(f.candidates(stations, "work", null).length, 2);
const buses = [2, 5, 6, 12].map(sectOrd => ({ sectOrd, gpsY: "37.50", gpsX: "127.10" }));
assert.equal(f.position({ sectOrd: 2, gpsY: "0", gpsX: "0" }, stations), a);
assert.equal(f.approaching(buses, stations, b).length, 2);
assert.equal(f.approaching(buses, stations, b)[0].sectOrd, 5);
assert.equal(f.allows(buses[3], stations, b), false);
f.filter = { value: "opposite" }; assert.equal(f.allows(buses[3], stations, b), true);
f.filter.value = "all"; assert.equal(f.allows(buses[0], stations, b), true);
Promise.all([f.waitLocation(), make(null).waitLocation(), make({ getCurrentPosition(ok, fail) { fail(); } }).waitLocation(), make({ getCurrentPosition(ok) { ok({ coords: { latitude: 0, longitude: 0, accuracy: 10 } }); } }).waitLocation()]).then(([loc, missing, denied, invalid]) => { assert.equal(loc.lat, 37.5); assert.equal(missing, null); assert.equal(denied, null); assert.equal(invalid, null); console.log("map-focus tests passed"); }).catch(err => { console.error(err); process.exitCode = 1; });
