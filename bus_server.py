from http.client import HTTPException
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen


class BusHandler(SimpleHTTPRequestHandler):
    endpoints = {
        "/busRouteInfo/getStaionByRoute",
        "/busRouteInfo/getRoutePath",
        "/arrive/getArrInfoByRoute",
        "/buspos/getBusPosByRtid",
    }

    def log_request(self, code="-", size="-"):
        self.log_message("%s %s %s", self.command, urlsplit(self.path).path, code)

    def do_GET(self):
        path = urlsplit(self.path)
        if not path.path.startswith("/seoul-api/"):
            return super().do_GET()
        endpoint = path.path.removeprefix("/seoul-api")
        if endpoint not in self.endpoints:
            return self.send_error(404)
        upstream = Request("http://ws.bus.go.kr/api/rest" + endpoint + "?" + path.query)
        try:
            response = urlopen(upstream, timeout=10)
        except HTTPError as error:
            response = error
        except (OSError, HTTPException) as error:
            reason = getattr(error, "reason", error)
            return self.send_error(504 if isinstance(reason, TimeoutError) else 502)
        try:
            with response:
                body = response.read()
        except (OSError, HTTPException) as error:
            return self.send_error(504 if isinstance(error, TimeoutError) else 502)
        self.send_response(response.code)
        self.send_header("Content-Type", response.headers.get("Content-Type", "application/json"))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 8000), BusHandler) as server:
        server.serve_forever()
