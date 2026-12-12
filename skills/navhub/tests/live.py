"""Run via scripts/test-navhub-skill-local.py. Mutates only its disposable fixture."""

import json
import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.error import HTTPError
from urllib.request import build_opener, HTTPCookieProcessor, ProxyHandler, Request

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS))
from client import Client, Error, NoRedirect, base_url, connect, read_env  # noqa: E402
from navhub import sync  # noqa: E402
from plan import grid  # noqa: E402


def verify_keys(base, env, spec, folder):
    browser = Client(base)
    browser.opener = build_opener(ProxyHandler({}), NoRedirect(), HTTPCookieProcessor())
    login = json.loads(Path(os.environ["NAVHUB_TEST_LOGIN"]).read_text())
    browser.request("POST", "/auth/password", login)
    keys = "/api/me/api-keys"
    issued = browser.request("POST", keys, {"name": "Read"})
    assert issued["scope"] == "read"
    listing = browser.get(keys)
    assert len(listing) == 2
    assert all("key" not in k and "keyHash" not in k for k in listing)
    assert issued["key"] not in json.dumps(listing)

    def denied(key, method, path, status, reason=None):
        # Test HTTP enforcement independently of client-side restrictions.
        request = Request(
            base + path,
            method=method,
            headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"},
            data=None if method == "GET" else b"{}",
        )
        try:
            with browser.opener.open(request, timeout=10):
                raise AssertionError(f"{method} {path} was permitted")
        except HTTPError as exc:
            with exc:
                assert exc.code == status, exc.code
                if reason:
                    assert json.load(exc)["error"] == reason

    with connect({**env, "NAVHUB_API_KEY": issued["key"]}) as api:
        assert api.me["apiKeyScope"] == "read"
        preview = sync(api, spec)
        assert preview["changes"] and preview["warnings"]
        try:
            sync(api, spec, True, preview["fingerprint"], folder)
            raise AssertionError("read-only apply was permitted")
        except Error as exc:
            assert "权限" in str(exc)
    denied(issued["key"], "POST", "/api/groups", 403, "api_key_read_only")
    denied(env["NAVHUB_API_KEY"], "GET", keys, 403, "session_required")
    denied(env["NAVHUB_API_KEY"], "POST", "/api/auth/password/change", 403, "session_required")
    browser.request("DELETE", keys + "/" + issued["id"])
    for route in ("/api/me", "/api/workspace"):
        denied(issued["key"], "GET", route, 401)
    assert len(browser.get(keys)) == 1
    browser.request("POST", "/auth/logout")
    print("PASS one-time issue, read-only preview, server permissions and revocation")


def main():
    path = Path(os.environ["NAVHUB_TEST_ENV"])
    env = read_env(path)
    base = base_url(env)
    if not base.startswith("http://127.0.0.1:") or not re.fullmatch(
        "navhub-skill-[0-9a-f]{16}", Client(base).get("/api/config/public")["appName"]
    ):
        raise SystemExit("需要独立测试实例")
    command = [sys.executable, "-B", str(SCRIPTS / "navhub.py"), "--env", str(path)]
    folder = path.parent / "backups"
    spec = {
        "groups": [
            {
                "name": "实验室",
                "icon": "code",
                "items": [
                    {"name": "GitHub", "url": "https://github.com/", "pin": True},
                    {"widget": "clock", "config": {"timeZone": "Asia/Shanghai", "hour12": True}},
                    {"name": "文档", "url": "https://docs.example.test/"},
                    {"widget": "search"},
                ],
            }
        ]
    }

    def cli(*args):
        result = subprocess.run(
            command + list(args), input=json.dumps(spec), capture_output=True, text=True, timeout=70
        )
        assert env["NAVHUB_API_KEY"] not in result.stdout + result.stderr
        if result.returncode:
            raise RuntimeError(result.stderr)
        return json.loads(result.stdout)

    verify_keys(base, env, spec, folder)
    assert cli("status")["ready"]
    preview = cli("sync", "-")
    assert len(preview["changes"]) == 6
    assert all(g["name"] != "实验室" for g in cli("inspect")["groups"])
    result = cli("sync", "-", "--apply", "--expect", preview["fingerprint"], "--backup-dir", str(folder))
    assert result["verified"] and len(result["applied"]) == 6
    gid = result["applied"][0]["created"]
    assert cli("sync", "-")["changes"] == []
    print("PASS CLI API Key, preview, guarded apply, read-back and repeat")
    with connect(env) as api:

        def apply(change):
            before = sync(api, change)
            outcome = sync(api, change, True, before["fingerprint"], folder)
            assert outcome.get("verified") and not sync(api, change)["changes"]

        def visible():
            return gid in [g["id"] for g in Client(base).workspace()["groups"]]

        ws = api.workspace()
        icons = [i for i in ws["icons"] if i["groupId"] == gid]
        assert [i["imageUrl"] for i in icons] == ["/brands/github.svg", None]
        assert icons[1]["letter"] == "文"
        assert ws["preferences"]["tweaks"]["dockIds"] == [icons[0]["id"]]
        wid = next(w["id"] for w in ws["widgets"] if w["groupId"] == gid and w["widget"] == "clock")
        change = {
            "groups": [
                {
                    "id": gid,
                    "front": True,
                    "items": [
                        {"id": wid, "size": "medium", "config": {"hour12": False}},
                        {"id": icons[1]["id"], "name": "资料"},
                    ],
                }
            ]
        }
        old = sync(api, change)
        apply({"style": {"mode": "dark"}})
        try:
            sync(api, change, True, old["fingerprint"], folder)
            raise AssertionError("stale preview accepted")
        except Error as error:
            assert "预览已过期" in str(error)
        assert grid(api.workspace(), gid)[0]["id"] == icons[0]["id"]
        apply(change)
        ws = api.workspace()
        assert [i["id"] for i in grid(ws, gid)] == [wid, icons[1]["id"], icons[0]["id"]]
        clock = next(w for w in ws["widgets"] if w["id"] == wid)
        assert clock["wRow"] == 6 and clock["config"] == {"timeZone": "Asia/Shanghai", "hour12": False}
        print("PASS brands, letter fallback, Dock, merge, mixed order, stale preview rejection")

        apply(
            {
                "groups": [{"id": gid, "front": True, "items": [{"id": icons[0]["id"], "pin": True}]}],
                "scene": {"name": "开发", "activate": True},
                "style": {"mode": "light"},
            }
        )
        ws = api.workspace()
        t = ws["preferences"]["tweaks"]
        scene = t[t["activeScene"]]
        assert t["mode"] == "dark" and scene["style"]["mode"] == "light"
        assert scene["layouts"][gid][0]["id"] == icons[0]["id"] and grid(ws, gid)[0]["id"] == wid
        assert scene["groupIds"] == [gid] and scene["style"]["dockIds"] == [icons[0]["id"]]
        assert not visible()
        member = next(u["id"] for u in api.get("/api/admin/users") if u["username"] == "skill-member")
        for target, public in [
            ({"targetType": "user", "targetUserId": member}, False),
            ({"targetType": "role", "targetRole": "user"}, False),
            ({"targetType": "all"}, True),
            (None, False),
        ]:
            apply({"groups": [{"id": gid, "push": target}]})
            assert visible() == public
        for role in ("admin", "user"):
            apply({"roles": [{"id": member, "role": role}]})
            assert next(u["role"] for u in api.get("/api/admin/users") if u["id"] == member) == role
        print("PASS scene isolation, targeted/role/anonymous visibility, revoke, role changes")

        action = {
            "ids": [i["id"] for i in icons],
            "sourceGroupId": gid,
            "targetGroupId": gid,
            "merge": True,
        }
        merged = api.request("POST", "/api/workspace/batch", action)
        assert any(len(i["folderItems"]) == 2 for i in merged["icons"])
        api.request("POST", "/api/workspace/drop/undo", {"undoId": merged["undoId"]})
        assert grid(api.workspace(), gid) == grid(ws, gid)
        print("PASS folder merge and undo")
    draft = {
        "name": "文档",
        "description": "",
        "category": "工作",
        "publicUrl": "https://docs.example.test",
        "localUrl": "",
        "shared": False,
        "shareLocal": False,
        "maintenance": False,
        "publicTarget": "",
        "localTarget": "",
    }
    spec = draft
    saved = cli("api", "POST", "/api/services", "--apply", "--data", "-")
    spec = {**draft, "maintenance": True}
    cli("api", "PUT", "/api/services/" + saved["id"], "--apply", "--data", "-")
    out = path.parent / "services.json"
    cli("api", "GET", "/api/services", "--out", str(out))
    assert out.stat().st_mode & 0o777 == 0o600
    assert any(s["id"] == saved["id"] and s["maintenance"] for s in json.loads(out.read_text())["items"])
    print("PASS private service creation, update, protected export")


if __name__ == "__main__":
    main()
