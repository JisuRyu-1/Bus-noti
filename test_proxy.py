import importlib
import unittest
from unittest.mock import MagicMock, patch
from urllib.error import URLError
from http.client import IncompleteRead


class ProxyTests(unittest.TestCase):
    def test_upstream_failures(self):
        for module_name, handler_name in [
            ("api.seoul-bus", "handler"), ("bus_server", "BusHandler")
        ]:
            module = importlib.import_module(module_name)
            for connect, read, expected in [
                (URLError(TimeoutError()), None, 504),
                (ConnectionResetError(), None, 502),
                (None, TimeoutError(), 504),
                (None, IncompleteRead(b""), 502),
            ]:
                with self.subTest(module=module_name, connect=connect, read=read):
                    request = MagicMock()
                    request.endpoints = getattr(getattr(module, handler_name), "endpoints", set())
                    request.path = "/seoul-api/buspos/getBusPosByRtid"
                    request.headers = {"X-Seoul-Service-Key": "test"}
                    with patch.object(module, "urlopen", side_effect=connect) as upstream:
                        upstream.return_value.read.side_effect = read
                        getattr(module, handler_name).do_GET(request)
                    request.send_error.assert_called_once_with(expected)
