"""Optional test with cryptography and the repository's mock provider.

python3 scripts/test-navhub-skill-local.py -- python3 -B skills/navhub/tests/oidc.py
"""

from http.server import ThreadingHTTPServer
import importlib.util
import os
from pathlib import Path
import re
import secrets
import sys
from threading import Thread
from unittest.mock import patch
from urllib.parse import urlencode, urlsplit
from urllib.request import build_opener, HTTPCookieProcessor, HTTPRedirectHandler, ProxyHandler

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "skills/navhub/scripts"))
from client import Client, Error, base_url, connect, read_env  # noqa: E402
from navhub import sync  # noqa: E402


def sign_in(base, provider):
    class LocalRedirect(HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, url):
            if not url.startswith((base + "/", provider.ISSUER + "/")):
                raise RuntimeError("Unexpected redirect outside the local fixture")
            return super().redirect_request(req, fp, code, msg, headers, url)

    member = Client(base)
    member.opener = build_opener(ProxyHandler({}), LocalRedirect(), HTTPCookieProcessor())
    with member.opener.open(base + "/auth/login", timeout=15) as page:
        assert page.url.startswith(provider.ISSUER + "/login?")
        form = urlencode(
            {
                "username": provider.USER["preferred_username"],
                "password": provider.PASSWORD,
                "resume": urlsplit(page.url).query,
            }
        )
    with member.opener.open(provider.ISSUER + "/login", form.encode(), timeout=15) as page:
        assert page.url.startswith(base + "/")
    member.me = member.get("/api/me")
    assert member.me["role"] == "user" and member.get("/auth/status")["ssoSession"]
    return member


def expect_denied(code, func, *args):
    try:
        func(*args)
        raise AssertionError("expected denial")
    except Error as exc:
        assert f"HTTP {code}" in str(exc), str(exc)


def verify(admin, member, folder):
    expect_denied(403, member.get, "/api/admin/users")
    personal = {
        "groups": [{"name": "我的分组", "items": [{"widget": "clock"}]}],
        "style": {"mode": "dark"},
    }
    preview = sync(member, personal)
    assert sync(member, personal, True, preview["fingerprint"], folder)["verified"]
    own = next(g for g in member.workspace()["groups"] if g["name"] == "我的分组")
    assert own["ownerId"] == member.me["id"] and not own["readOnly"]
    assert not any(g["id"] == own["id"] for g in Client(member.origin).workspace()["groups"])

    def apply(group):
        spec = {"groups": [group]}
        preview = sync(admin, spec)
        result = sync(admin, spec, True, preview["fingerprint"], folder)
        assert result["verified"]
        return result["applied"]

    gid = apply(
        {
            "name": "SSO 共享测试",
            "items": [{"name": "资料", "url": "https://docs.example.test/"}, {"widget": "clock"}],
        }
    )[0]["created"]

    def check(read_only):
        ws = member.workspace()
        for key, field in (("groups", "id"), ("icons", "groupId"), ("widgets", "groupId")):
            flags = [item["readOnly"] for item in ws[key] if item[field] == gid]
            assert flags == ([] if read_only is None else [read_only]), key

    check(None)
    target = {"targetType": "user", "targetUserId": member.me["id"]}
    apply({"id": gid, "push": target})
    check(True)
    expect_denied(403, member.request, "PATCH", "/api/groups/" + gid, {"name": "未授权修改"})
    apply({"id": gid, "push": {**target, "pushAllowEdit": True}})
    check(False)
    member.request("PATCH", "/api/groups/" + gid, {"name": "成员已修改"})
    assert next(g["name"] for g in admin.workspace()["groups"] if g["id"] == gid) == "成员已修改"
    apply({"id": gid, "push": None})
    check(None)
    print("PASS ordinary SSO member, private group, read-only share, shared edit and revocation")


def main():
    path = Path(os.environ["NAVHUB_TEST_ENV"])
    env = read_env(path)
    base = base_url(env)
    if not re.fullmatch(r"http://127\.0\.0\.1:\d+", base) or not re.fullmatch(
        "navhub-skill-[0-9a-f]{16}", Client(base).get("/api/config/public")["appName"]
    ):
        raise SystemExit("Run only with scripts/test-navhub-skill-local.py")
    spec = importlib.util.spec_from_file_location("mock_oidc", ROOT / "scripts/mock-oidc/server.py")
    provider = importlib.util.module_from_spec(spec)
    with patch.dict(
        os.environ,
        {"MOCK_CLIENT_SECRET": secrets.token_hex(24), "MOCK_PASSWORD": secrets.token_hex(20)},
        clear=True,
    ):
        spec.loader.exec_module(provider)

    class QuietHandler(provider.Handler):
        def log_message(self, fmt, *args):
            pass

    with ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler) as server, connect(env) as admin:
        provider.ISSUER = f"http://127.0.0.1:{server.server_port}"
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            admin.request(
                "PATCH",
                "/api/admin/sso",
                {
                    "enabled": True,
                    "issuer": provider.ISSUER,
                    "clientId": provider.CLIENT_ID,
                    "clientSecret": provider.CLIENT_SECRET,
                    "redirectUri": base + "/auth/callback",
                },
            )
            assert admin.get("/api/admin/sso")["issuer"] == provider.ISSUER
            member = sign_in(base, provider)
            try:
                issued = member.request("POST", "/api/me/api-keys", {"name": "SSO", "scope": "write"})
                assert [item["id"] for item in member.get("/api/me/api-keys")] == [issued["id"]]
                with connect({**env, "NAVHUB_API_KEY": issued["key"]}) as api:
                    assert api.me["id"] == member.me["id"] and api.me["role"] == "user"
                    verify(admin, api, path.parent / "backups")
                    admin.request("PATCH", "/api/admin/users/" + api.me["id"], {"role": "admin"})
                    expect_denied(401, api.get, "/api/me")
                    print("PASS role change invalidates the old key")
            finally:
                member.request("POST", "/auth/logout")
        finally:
            server.shutdown()
            thread.join()


if __name__ == "__main__":
    main()
