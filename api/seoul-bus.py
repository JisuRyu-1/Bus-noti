from time import monotonic
from http.client import HTTPException
from http.server import BaseHTTPRequestHandler
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import urlopen


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        path = urlsplit(self.path)
        query = parse_qs(path.query)
        endpoint = path.path.removeprefix("/seoul-api") if path.path.startswith("/seoul-api/") else query.get("endpoint", [""])[0]
        endpoints = {
            "/busRouteInfo/getStaionByRoute",
            "/busRouteInfo/getRoutePath",
            "/arrive/getArrInfoByRoute",
            "/buspos/getBusPosByRtid",
        }
        if endpoint not in endpoints:
            return self.send_error(404)
        key = self.headers.get("X-Seoul-Service-Key")
        if not key:
            return self.send_error(401)
        params = {"serviceKey": key, "resultType": "json", "busRouteId": "107000002"}
        if endpoint == "/arrive/getArrInfoByRoute":
            for name in ("stId", "ord"):
                value = query.get(name, [""])[0]
                if not value.isascii() or not value.isdecimal():
                    return self.send_error(400)
                params[name] = value
        started = monotonic()
        try:
            response = urlopen("http://ws.bus.go.kr/api/rest" + endpoint + "?" + urlencode(params), timeout=8)
        except HTTPError as error:
            print(f"seoul_bus upstream_http_error endpoint={endpoint} status={error.code} elapsed_ms={round((monotonic() - started) * 1000)}", flush=True)
            response = error
        except (OSError, HTTPException) as error:
            reason = getattr(error, "reason", error)
            print(f"seoul_bus upstream_error endpoint={endpoint} error={type(error).__name__} reason={type(reason).__name__} errno={getattr(reason, 'errno', None)} elapsed_ms={round((monotonic() - started) * 1000)}", flush=True)
            return self.send_error(504 if isinstance(reason, TimeoutError) else 502)
        try:
            with response:
                body = response.read()
        except (OSError, HTTPException) as error:
            print(f"seoul_bus read_error endpoint={endpoint} error={type(error).__name__}", flush=True)
            return self.send_error(504 if isinstance(error, TimeoutError) else 502)
        self.send_response(response.code)
        self.send_header("Content-Type", response.headers.get("Content-Type", "application/json"))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)
