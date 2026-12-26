import base64
import io
import json
import os
import secrets
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

import license_service as service


class LicenseTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        env = patch.dict(os.environ, MEWQ_LICENSE_HOME=folder.name)
        env.start()
        self.addCleanup(env.stop)
        service.initialize()
        self.secret = secrets.token_hex(32)

    def post(self, data, expected=200):
        raw = json.dumps(data).encode()
        status = []
        result = service.application({
            "REQUEST_METHOD": "POST", "PATH_INFO": "/v1/license", "CONTENT_TYPE": "application/json",
            "CONTENT_LENGTH": str(len(raw)), "wsgi.input": io.BytesIO(raw),
        }, lambda value, headers: status.append(value))
        self.assertEqual(int(status[0].split()[0]), expected)
        if expected == 200:
            token = json.loads(result[0])
            body = base64.b64decode(token["payload"])
            service.key().public_key().verify(base64.b64decode(token["signature"]), body)
            return json.loads(body)

    @patch.dict(os.environ, MEWQ_DIRECT_TLS="1")
    @patch.object(service, "_requests", {})
    @patch.object(service.time, "monotonic", return_value=60)
    def test_direct_rate_limit(self, clock):
        for _ in range(60):
            self.post({}, 403)
        self.post({}, 429)
        self.assertTrue(service.allow_request("another-client"))
        clock.return_value = 120
        self.post({}, 403)

    def test_bind_refresh_transfer_revoke(self):
        item = service.issue()
        data = {"secret": self.secret, "code": item["code"]}
        grant = self.post(data)
        self.assertIsNone(grant["expires"])
        self.assertEqual(grant["until"] - grant["issued"], 7 * service.DAY)
        self.assertEqual(self.post(data)["id"], item["id"])
        refresh = {"id": item["id"], "secret": self.secret}
        self.post(refresh)
        other = secrets.token_hex(32)
        self.post({**data, "secret": other}, 403)
        self.post({**refresh, "secret": other}, 403)
        replacement = service.manage("transfer", item["id"])
        self.post(refresh, 403)
        self.post(data, 403)
        self.post({"code": replacement["code"], "secret": other})
        service.manage("revoke", item["id"])
        self.post({"code": replacement["code"], "secret": other}, 403)
        self.post({**refresh, "secret": other}, 403)
        self.post({"code": "bad", "secret": self.secret}, 403)

    def test_expiry_and_renew(self):
        with patch("license_service.time.time", return_value=100000):
            item = service.issue(1)
            data = {"secret": self.secret, "code": item["code"]}
            self.assertEqual(self.post(data)["until"], item["expires"])
        with patch("license_service.time.time", return_value=item["expires"]):
            self.post(data, 403)
            service.manage("renew", item["id"], 30)
            self.assertEqual(self.post(data)["expires"], item["expires"] + 30 * service.DAY)

    def test_concurrent_registration(self):
        item = service.issue()
        with ThreadPoolExecutor(4) as pool:
            results = list(pool.map(service.grant, [
                {"code": item["code"], "secret": secrets.token_hex(32)} for _ in range(4)
            ]))
        self.assertEqual(sum(bool(value) for value in results), 1)
