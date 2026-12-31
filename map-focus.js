var MapFocus = {};
// Compare provider timestamps, never the browser's polling interval.
MapFocus.sampleTime = function (value) {
    var parts = String(value || "").trim().match(/^(\d{4})-?(\d\d)-?(\d\d)[ T]?(\d\d):?(\d\d):?(\d\d)(?:\.\d+)?$/);
    if (!parts) return NaN;
    return Date.UTC(+parts[1], parts[2] - 1, +parts[3], +parts[4], +parts[5], +parts[6]) / 1000;
};

MapFocus.measureSpeeds = function (buses, previous) {
    var next = new Map();
    buses.forEach(function (bus) {
        var id = String(bus.vehId || bus.plainNo || "");
        var time = MapFocus.sampleTime(bus.dataTm);
        var distance = /^\d+(\.\d+)?$/.test(String(bus.rtDist)) ? Number(bus.rtDist) : NaN;
        var point = { lat: parseFloat(bus.gpsY), lng: parseFloat(bus.gpsX) };
        var stopped = String(bus.stopFlag) === "1";
        bus.speedLabel = stopped ? "정차" : "측정 중";
        if (!id || !Number.isFinite(time)) return;
        var old = previous.get(id);
        if (old && time <= old.time) {
            bus.motion = old.motion;
            next.set(id, old);
            if (!stopped && time === old.time) bus.speedLabel = old.speed || "측정 중";
            return;
        }
        var sample = { time: time, distance: distance, point: point };
        next.set(id, sample);
        if (!old) return;
        var seconds = time - old.time;
        if (seconds < 5 || seconds > 180) return;
        if (MapFocus.valid(old.point) && MapFocus.valid(point)) {
            var moved = MapFocus.distance(old.point, point);
            if (moved >= 12 && moved / seconds < 34) sample.motion = bus.motion = old.point;
        }
        if (stopped) return;
        var meters = distance - old.distance;
        // Never substitute the nearest station for a missing vehicle coordinate.
        if ((!Number.isFinite(meters) || meters === 0) && MapFocus.valid(point) && MapFocus.valid(old.point)) {
            meters = MapFocus.distance(old.point, point);
        }
        var speed = 3.6 * meters / seconds;
        if (speed > 0 && speed <= 120) {
            sample.speed = Math.max(1, Math.round(speed)) + " km/h";
            bus.speedLabel = sample.speed;
        }
    });
    return next;
};
MapFocus.distance = function (a, b) { return 111320 * Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos(a.lat * Math.PI / 180)); };
MapFocus.valid = function (p) { return p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && p.lat > 37 && p.lat < 38 && p.lng > 126 && p.lng < 128; };
MapFocus.locate = function () { if (!MapFocus.locationPromise) MapFocus.locationPromise = new Promise(function (resolve) { if (!navigator.geolocation) return resolve(null); navigator.geolocation.getCurrentPosition(function (p) { var loc = { lat: p.coords.latitude, lng: p.coords.longitude }; resolve(MapFocus.valid(loc) && p.coords.accuracy <= 3000 ? loc : null); }, function () { resolve(null); }, { timeout: 8000, maximumAge: 60000 }); }); return MapFocus.locationPromise; };
MapFocus.side = function (seq, turn) { seq = Number(seq); turn = Number(turn); return Number.isFinite(seq) && seq > 0 && Number.isFinite(turn) && turn > 0 ? (seq <= turn ? 1 : 2) : null; };
MapFocus.candidates = function (stations, mode) {
    var base = stations.boarding[mode];
    var side = MapFocus.side(base.stationSeq, stations.turnaroundSeq);
    if (!side || !MapFocus.valid(base)) return [base];
    return stations.list.filter(function (s) {
        return s.stationId && MapFocus.valid(s) &&
            MapFocus.side(s.stationSeq, stations.turnaroundSeq) === side &&
            MapFocus.distance(base, s) <= 1000;
    }).sort(function (a, b) {
        return MapFocus.distance(base, a) - MapFocus.distance(base, b);
    });
};
MapFocus.position = function (bus, stations) { var p = { lat: parseFloat(bus.gpsY), lng: parseFloat(bus.gpsX) }; if (!MapFocus.valid(p)) p = { lat: Number(bus.tmY), lng: Number(bus.tmX) }; if (!MapFocus.valid(p)) p = stations.bySeq[bus.sectOrd]; return MapFocus.valid(p) ? p : null; };
MapFocus.approaching = function (buses, stations, stop) { var seq = Number(stop.stationSeq), side = MapFocus.side(seq, stations.turnaroundSeq); return buses.filter(function (b) { var n = Number(b.sectOrd); return n > 0 && n <= seq && (!side || MapFocus.side(n, stations.turnaroundSeq) === side) && MapFocus.position(b, stations); }).sort(function (a, b) { return Number(b.sectOrd) - Number(a.sectOrd); }).slice(0, 3); };
MapFocus.fit = function (map, maps, buses, stations, stop) { if (!MapFocus.valid(stop)) return false; var points = [stop]; MapFocus.approaching(buses, stations, stop).forEach(function (b) { var p = MapFocus.position(b, stations); if (p && !points.some(function (x) { return x.lat === p.lat && x.lng === p.lng; })) points.push(p); }); var first = new maps.LatLng(points[0].lat, points[0].lng); if (points.length === 1) { map.setCenter(first); map.setZoom(16); } else { var bounds = new maps.LatLngBounds(first, first); points.slice(1).forEach(function (p) { bounds.extend(new maps.LatLng(p.lat, p.lng)); }); map.fitBounds(bounds); } return true; };
MapFocus.allows = function (bus, stations, stop) { var filter = MapFocus.filter ? MapFocus.filter.value : "current", side = MapFocus.side(stop.stationSeq, stations.turnaroundSeq), busSide = MapFocus.side(bus.sectOrd, stations.turnaroundSeq); if (filter === "all" || !side) return true; return busSide && (filter === "current" ? busSide === side : busSide !== side); };
MapFocus.makePanel = function () {
    var panel = document.createElement("div"), stopLabel = document.createElement("label"), filterLabel = document.createElement("label");
    var select = document.createElement("select"), filter = document.createElement("select"), note = document.createElement("span");
    panel.className = "field-inline";
    stopLabel.textContent = "탑승 정류장 "; stopLabel.appendChild(select);
    filterLabel.textContent = "차량 방향 ";
    filter.add(new Option("현재 방향", "current"));
    filter.add(new Option("반대 방향", "opposite"));
    filter.add(new Option("전체 방향", "all"));
    filterLabel.appendChild(filter);
    note.className = "note";
    panel.append(stopLabel, filterLabel, note);
    document.getElementById("osm").before(panel);
    select.onchange = function () {
        MapFocus.selected = select.value;
        MapFocus.onStop();
    };
    filter.onchange = function () { MapFocus.onFilter(); };
    MapFocus.select = select;
    MapFocus.filter = filter;
    MapFocus.note = note;
};

MapFocus.choose = function (stations, mode, loc, onStop, onFilter) {
    var base = stations.boarding[mode];
    if (!base) return base;
    if (MapFocus.mode !== mode) {
        MapFocus.mode = mode;
        MapFocus.selected = null;
        if (MapFocus.filter) MapFocus.filter.value = "current";
    }
    if (!MapFocus.select) MapFocus.makePanel();
    MapFocus.onStop = onStop; MapFocus.onFilter = onFilter; MapFocus.loc = loc;
    var list = MapFocus.candidates(stations, mode);
    var stop = list.find(function (s) { return String(s.stationSeq) === String(MapFocus.selected); });
    if (!stop) stop = base;
    if (list.indexOf(stop) === -1) list.unshift(stop);
    MapFocus.select.replaceChildren();
    list.forEach(function (s) {
        var label = (s === base ? "기본 · " : "") + s.stationName + " (" + s.arsId + ")";
        if (loc && MapFocus.valid(s)) label += " · " + Math.round(MapFocus.distance(loc, s)) + "m (현재 위치)";
        MapFocus.select.add(new Option(label, String(s.stationSeq)));

    });
    MapFocus.select.value = String(stop.stationSeq);
    MapFocus.note.textContent = mode + " · 기본 정류장 반경 1km 이내 같은 방향" +
        (loc ? "" : " · 위치 사용 불가, 직접 선택 가능");
    if (loc && MapFocus.valid(stop) && MapFocus.distance(loc, stop) >= 1000) {
        MapFocus.note.textContent += " · 현재 위치에서 1km 이상";
    }
    return stop;

};
MapFocus.waitLocation = function () {
    if (MapFocus.waitPromise) return MapFocus.waitPromise;
    var deadline = new Promise(function (resolve) { setTimeout(function () { resolve(null); }, 8000); });
    return MapFocus.waitPromise = Promise.race([MapFocus.locate(), deadline]);

};

// Orient the nearest road segment using travel order, even on shared two-way roads.
MapFocus.heading = function (bus, stations, point, path) {
    var seq = Number(bus.sectOrd);
    var start = bus.motion || stations.bySeq[seq];
    var end = bus.motion ? point : stations.bySeq[seq + 1];
    if (!MapFocus.valid(end)) {
        start = stations.bySeq[seq - 1];
        end = stations.bySeq[seq];
    }
    if (!MapFocus.valid(start) || !MapFocus.valid(end) || MapFocus.distance(start, end) < 1) {
        return MapFocus.side(seq, stations.turnaroundSeq) === 2 ? 180 : 0;
    }
    var scale = Math.cos(point.lat * Math.PI / 180);
    var east = (end.lng - start.lng) * scale, north = end.lat - start.lat;
    var angle = Math.atan2(east, north), best = 60;
    for (var i = 1; path && i < path.length; i++) {
        var a = path[i - 1], b = path[i];
        var dx = (b.lng - a.lng) * scale, dy = b.lat - a.lat;
        var len2 = dx * dx + dy * dy;
        if (len2 < 1e-10) continue;
        var x = (point.lng - a.lng) * scale, y = point.lat - a.lat;
        var t = Math.max(0, Math.min(1, (x * dx + y * dy) / len2));
        var distance = 111320 * Math.hypot(x - t * dx, y - t * dy);
        var dot = dx * east + dy * north;
        var alignment = Math.abs(dot) / Math.sqrt(len2 * (east * east + north * north));
        var score = distance + 15 * (1 - alignment);
        if (alignment < 0.2 || score >= best) continue;
        best = score;
        angle = dot < 0 ? Math.atan2(-dx, -dy) : Math.atan2(dx, dy);
    }
    return (Math.round(angle * 180 / Math.PI) + 360) % 360;
};
