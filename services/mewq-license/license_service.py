"""MewQ Motion licensing. Only the local operator CLI can change entitlements."""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import time
from contextlib import closing
from threading import Lock

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

DAY = 86400
LEASE = 7 * DAY
_lock = Lock()
_window = -1
_requests = {}


def allow_request(address):
    # Per worker, keyed only by the direct peer. A reverse proxy should limit at the edge.
    global _window
    with _lock:
        minute = int(time.monotonic() // 60)
        if minute != _window:
            _requests.clear()
            _window = minute
        if address not in _requests and len(_requests) >= 8192:
            return False
        count = _requests.get(address, 0)
        if count >= 60:
            return False
        _requests[address] = count + 1
        return True


def home():
    root = Path(os.environ["MEWQ_LICENSE_HOME"])
    if not root.is_absolute():
        raise ValueError("Set an absolute private MEWQ_LICENSE_HOME outside the web root")
    return root


def digest(value):
    return hashlib.sha256(value.encode("ascii")).hexdigest()


def generate_code():
    raw = base64.b32encode(secrets.token_bytes(20)).decode()
    return "MQ-" + "-".join(raw[i:i + 4] for i in range(0, len(raw), 4))


def key():
    return Ed25519PrivateKey.from_private_bytes((home() / "signing.key").read_bytes())


def connect():
    return sqlite3.connect(home() / "licenses.sqlite", timeout=5)


def initialize():
    root = home()
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    if (root / "licenses.sqlite").exists():
        raise FileExistsError("Existing database. Restore its original key instead.")
    with (root / "signing.key").open("xb") as out:
        out.write(Ed25519PrivateKey.generate().private_bytes_raw())
    with closing(connect()) as db:
        db.execute("""CREATE TABLE licenses (
          id TEXT PRIMARY KEY, code_hash TEXT UNIQUE NOT NULL,
          expires INTEGER, device TEXT, revoked INTEGER NOT NULL DEFAULT 0
        )""")


def issue(days=None):
    if days is not None and not 1 <= days <= 36500:
        raise ValueError("Invalid subscription duration")
    code = generate_code()
    identifier = secrets.token_hex(16)
    expires = int(time.time()) + days * DAY if days else None
    with closing(connect()) as db, db:
        db.execute("INSERT INTO licenses(id,code_hash,expires) VALUES(?,?,?)",
                   (identifier, digest(code), expires))
    return {"id": identifier, "code": code, "expires": expires}


def manage(action, identifier, days=None):
    with closing(connect()) as db, db:
        if action == "renew" and days is not None and 1 <= days <= 36500:
            result = db.execute("""UPDATE licenses SET expires=max(expires,?)+?
                WHERE id=? AND expires IS NOT NULL AND revoked=0""",
                (int(time.time()), days * DAY, identifier))
        elif action == "revoke":
            result = db.execute("UPDATE licenses SET revoked=1 WHERE id=?", (identifier,))
        elif action == "transfer":
            code = generate_code()
            result = db.execute("""UPDATE licenses SET device=NULL,code_hash=?
                WHERE id=? AND revoked=0""", (digest(code), identifier))
        else:
            raise ValueError("Invalid operation or duration")
        if result.rowcount != 1:
            raise ValueError("License missing or ineligible")
        return {"id": identifier, **({"code": code} if action == "transfer" else {})}


def grant(request):
    if not isinstance(request, dict):
        return None
    secret = request.get("secret")
    if not isinstance(secret, str) or not re.fullmatch("[0-9a-f]{64}", secret):
        return None
    device = digest(secret)
    now = int(time.time())
    with closing(connect()) as db, db:
        if "code" in request:
            code = request["code"]
            if not isinstance(code, str) or not re.fullmatch("MQ(-[A-Z2-7]{4}){8}", code):
                return None
            row = db.execute("""UPDATE licenses SET device=? WHERE code_hash=?
                AND (device IS NULL OR device=?) AND revoked=0
                AND (expires IS NULL OR expires>?) RETURNING id,expires""",
                (device, digest(code), device, now)).fetchone()
        else:
            identifier = request.get("id")
            if not isinstance(identifier, str):
                return None
            row = db.execute("""SELECT id,expires FROM licenses WHERE id=? AND device=?
                AND revoked=0 AND (expires IS NULL OR expires>?)""",
                (identifier, device, now)).fetchone()
        if row is None:
            return None
        identifier, expires = row
        payload = json.dumps({"product": "mewq-motion-v1", "id": identifier,
            "device": device, "issued": now, "expires": expires,
            "until": min(now + LEASE, expires or now + LEASE)},
            separators=(",", ":")).encode()
        return {"payload": base64.b64encode(payload).decode(),
                "signature": base64.b64encode(key().sign(payload)).decode()}


def application(environ, start_response):
    def respond(status, data):
        start_response(status, [("Content-Type", "application/json"), ("Cache-Control", "no-store")])
        return [json.dumps(data).encode()]
    if environ["REQUEST_METHOD"] != "POST" or environ["PATH_INFO"] != "/v1/license":
        return respond("404 Not Found", {})
    if os.environ.get("MEWQ_DIRECT_TLS") == "1" and not allow_request(environ.get("REMOTE_ADDR")):
        return respond("429 Too Many Requests", {})
    try:
        length = int(environ.get("CONTENT_LENGTH") or 0)
        if not 0 < length <= 1024 or environ.get("CONTENT_TYPE") != "application/json":
            return respond("400 Bad Request", {})
        data = json.loads(environ["wsgi.input"].read(length))
        result = grant(data)
    except (ValueError, RecursionError):
        return respond("400 Bad Request", {})
    return respond("200 OK", result) if result else respond("403 Forbidden", {})


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(required=True, dest="action")
    for action in ("init", "public", "buyout", "subscription", "renew", "transfer", "revoke"):
        command = sub.add_parser(action)
        if action in ("renew", "transfer", "revoke"):
            command.add_argument("id")
        if action in ("subscription", "renew"):
            command.add_argument("days", type=int)
    args = parser.parse_args()
    if args.action in ("init", "public"):
        if args.action == "init":
            initialize()
        der = key().public_key().public_bytes(serialization.Encoding.DER,
                                               serialization.PublicFormat.SubjectPublicKeyInfo)
        print(base64.b64encode(der).decode())
    elif args.action in ("buyout", "subscription"):
        print(json.dumps(issue(getattr(args, "days", None))))
    else:
        print(json.dumps(manage(args.action, args.id, getattr(args, "days", None))))
