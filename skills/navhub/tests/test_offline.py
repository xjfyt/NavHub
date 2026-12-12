"""Run with python3 -B -m unittest discover -s skills/navhub/tests.

The real CLI parser and JSON client use an in-memory transport. No server,
existing account, user configuration or local NavHub installation is needed.
"""

from contextlib import redirect_stderr, redirect_stdout
from copy import deepcopy
from email.message import Message
from io import BytesIO, StringIO
import json
from pathlib import Path
import re
import runpy
import stat
import sys
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS))
import client  # noqa: E402
from plan import Plan  # noqa: E402


def workspace():
    return {
        "guest": False,
        "iframeWhitelist": [".Example.org"],
        "preferences": {"ownerId": "u", "tweaks": {"mode": "light", "other": 42}},
        "groups": [
            {
                "id": "g",
                "name": "研发",
                "ownerId": "u",
                "icon": "code",
                "readOnly": False,
                "pushed": False,
            }
        ],
        "icons": [
            {
                "id": "i",
                "groupId": "g",
                "name": "GitHub",
                "url": "https://github.com/",
                "sortOrder": 0,
                "gridX": 3,
                "gridY": 5,
                "folderItems": [],
            }
        ],
        "widgets": [
            {"id": "s", "groupId": "g", "widget": "search", "sortOrder": -1},
            {
                "id": "w",
                "groupId": "g",
                "widget": "clock",
                "sortOrder": 1,
                "wSpan": 6,
                "wRow": 3,
                "config": {"timeZone": "Asia/Shanghai", "hour12": True},
            },
        ],
    }


def group(*items, **extra):
    return {"groups": [{"id": "g", "items": list(items), **extra}]}


class OfflineCLI(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        self.env = self.home / "test.env"
        self.secret = "nhk_" + "ab" * 32
        self.env.write_text(f'NAVHUB_URL=https://navhub.invalid\nNAVHUB_API_KEY="{self.secret}"\n')
        self.env.chmod(0o600)
        self.ws = workspace()
        self.me = {"id": "u", "role": "user", "username": "fixture", "apiKeyScope": "write"}
        self.guest = False
        self.fail_status = 409
        self.calls = []
        self.fail_at = None
        transport = patch.object(client, "build_opener", return_value=self)
        transport.start()
        self.addCleanup(transport.stop)

    def open(self, request, timeout):
        path = request.selector
        self.calls.append((request.method, path))
        self.assertEqual(request.host, "navhub.invalid")
        self.assertEqual(
            request.get_header("Authorization"), None if self.guest else "Bearer " + self.secret
        )
        self.assertIsNone(request.get_header("Cookie"))
        data = json.loads(request.data) if request.data else None
        if path == self.fail_at:
            raw = json.dumps({"error": "denied", "detail": self.secret}).encode()
            raise HTTPError(request.full_url, self.fail_status, "", {}, BytesIO(raw))
        if path == "/auth/status":
            value = {"ssoEnabled": True, "appName": "NavHub", "passwordEnabled": False}
        elif path == "/api/readyz":
            value = {}
        elif path == "/api/me":
            value = self.me
        elif path == "/api/workspace":
            value = self.ws
        elif path == "/api/widgets/w":
            self.ws["widgets"][1].update(data)
            value = self.ws["widgets"][1]
        elif path == "/api/me/preferences":
            self.assertEqual(data["ownerId"], self.me["id"])
            self.ws["preferences"]["tweaks"].update(data["tweakDelta"])
            value = self.ws["preferences"]
        elif path == "/api/wallpapers/w/preview":
            response = BytesIO(b"test image")
            response.headers = Message()
            response.headers["Content-Type"] = "image/jpeg"
            response.status = 200
            return response
        elif path == "/api/example":
            value = {
                self.secret: True,
                "items": [
                    {
                        "accessToken": self.secret,
                        "key": self.secret,
                        "echo": "Bearer " + self.secret,
                        "password": self.secret,
                        "url": "https://example.org/?q=" + self.secret,
                    }
                ],
            }
        else:
            self.fail(f"Unexpected request: {request.method} {path}")
        response = BytesIO(json.dumps(value).encode())
        response.headers = Message()
        response.headers["Content-Type"] = "application/json"
        response.status = 204 if value is None else 200
        return response

    def cli(self, *args, data=None, ok=True):
        output, errors = StringIO(), StringIO()
        argv = [str(SCRIPTS / "navhub.py"), "--env", str(self.env), *map(str, args)]
        if isinstance(data, dict):
            data = json.dumps(data)
        code = None
        with (
            patch.object(Path, "home", return_value=self.home),
            patch.object(sys, "argv", argv),
            patch.object(sys, "stdin", StringIO(data or "")),
            redirect_stdout(output),
            redirect_stderr(errors),
        ):
            try:
                runpy.run_path(argv[0], run_name="__main__")
            except SystemExit as exc:
                code = exc.code
        messages = output.getvalue() + errors.getvalue() + str(code)
        self.assertNotIn(self.secret, messages)
        self.assertEqual(code is None, ok, messages)
        if not ok:
            return str(code)
        if ok:
            return json.loads(output.getvalue())

    def test_init_is_private_and_never_overwrites(self):
        self.env.unlink()
        self.cli("init")
        self.assertEqual(stat.S_IMODE(self.env.stat().st_mode), 0o600)
        self.assertEqual(
            client.read_env(self.env), {"NAVHUB_URL": "http://127.0.0.1:8088", "NAVHUB_API_KEY": ""}
        )
        self.env.write_text(self.secret)
        self.cli("init", ok=False)
        self.assertEqual(self.env.read_text(), self.secret)

    def test_rejects_exposed_or_ambiguous_credentials_before_request(self):
        self.env.chmod(0o644)
        self.cli("inspect", ok=False)
        self.env.chmod(0o600)
        self.env.write_text(self.env.read_text() + "NAVHUB_API_KEY=other\n")
        self.cli("inspect", ok=False)
        target = self.env.rename(self.home / "target")
        self.env.symlink_to(target)
        self.cli("inspect", ok=False)
        self.assertEqual(self.calls, [])

    def test_legacy_credentials_and_malformed_keys_never_reach_the_server(self):
        for data in ("NAVHUB_USERNAME=user\nNAVHUB_PASSWORD=legacy", "NAVHUB_API_KEY=nhk_" + "AB" * 32):
            self.env.write_text(f"NAVHUB_URL=https://navhub.invalid\n{data}\n")
            self.cli("inspect", ok=False)
        self.assertEqual(self.calls, [])

    def test_resources_cover_business_routes(self):
        rows = self.cli("resources")
        methods = set()
        for row in rows:
            self.assertTrue(row["access"] and row["usage"])
            route = row["path"]
            # Every advertised operation must pass path validation after ID substitution.
            client.api_path(re.sub(r"\{\w+\}", "example", route))
            for method in row["methods"].split("/"):
                self.assertNotIn((method, route), methods)
                methods.add((method, route))
        self.assertIn("/api/wallpapers", [r["path"] for r in self.cli("resources", "壁纸")])
        self.assertEqual(self.calls, [])
        backend = SCRIPTS.parents[2] / "backend" / "src"
        if not backend.is_dir():
            self.skipTest("仅在 NavHub 仓库内校验后端路由")
        expected = set()
        for module in ("routes.rs", "integrations/mod.rs", "resources/mod.rs"):
            source = (backend / module).read_text(encoding="utf-8")
            for block in source.split(".route(")[1:]:
                route = re.match(r'\s*"([^"]+)"', block)[1].removeprefix("/api")
                if route.startswith(("/auth/", "/status/", "/uploads/", "/me/api-keys", "/fleet/report")):
                    continue
                handler = re.split(r"\.(?:layer|merge|route_layer)\(|;\s*\n|\n\}", block, 1)[0]
                for method in re.findall(r"\b(get|post|patch|put|delete)\(", handler):
                    expected.add((method.upper(), "/api" + route))
        self.assertEqual(methods, expected)

    def test_api_hides_secret_values_but_allows_private_export(self):
        self.cli("api", "GET", "/api/example")
        out = self.home / "export.json"
        self.cli("api", "GET", "/api/example", "--out", out)
        self.assertEqual(stat.S_IMODE(out.stat().st_mode), 0o600)
        self.assertEqual(json.loads(out.read_text())["items"][0]["accessToken"], self.secret)
        self.cli("api", "GET", "/api/example", "--out", out, ok=False)
        self.assertEqual(self.calls.count(("GET", "/api/example")), 2)

    def test_guest_inspection_uses_only_public_workspace_and_omits_contents(self):
        self.guest = True
        self.ws["guest"] = True
        self.ws["widgets"][1]["config"]["private"] = self.secret
        self.ws["icons"][0]["folderItems"] = [{"name": self.secret}]
        value = self.cli("inspect", "--guest", "--group", "g")
        self.assertTrue(value["guest"])
        self.assertEqual(self.calls, [("GET", "/api/workspace")])

    def test_status_and_public_workspace_need_no_key_or_password(self):
        self.guest = True
        self.env.write_text("NAVHUB_URL=https://navhub.invalid\n")
        status = self.cli("status")
        self.assertTrue(status["sso"] and status["ready"])
        self.assertFalse(status["passwordLogin"] or status["credentialsConfigured"])
        self.cli("inspect", "--guest")
        self.cli("inspect", ok=False)
        self.assertEqual(
            self.calls, [("GET", "/auth/status"), ("GET", "/api/readyz"), ("GET", "/api/workspace")]
        )

    def test_rejects_unknown_key_scope_without_workspace_access(self):
        self.me.pop("apiKeyScope")
        self.cli("inspect", ok=False)
        self.assertEqual(self.calls, [("GET", "/api/me")])

    def test_identity_is_checked_once_and_includes_key_scope(self):
        self.assertEqual(self.cli("api", "GET", "/api/me"), self.me)
        self.assertEqual(self.calls, [("GET", "/api/me")])

    def test_read_key_allows_preview_but_cannot_write_even_as_superadmin(self):
        self.me.update(role="superadmin", apiKeyScope="read")
        spec = group({"id": "w", "size": "medium"})
        before = deepcopy(self.ws)
        result = self.cli("sync", "-", data=spec)
        self.assertEqual(result["me"]["apiKeyScope"], "read")
        self.assertEqual(len(result["changes"]), 1)
        self.cli("sync", "-", "--apply", data=spec, ok=False)
        self.cli("api", "DELETE", "/api/icons/i", "--apply", ok=False)
        self.assertEqual(self.ws, before)
        self.assertTrue(all(m == "GET" for m, _ in self.calls))
        self.assertFalse((self.home / ".navhub").exists())

    def test_rejects_invalid_key_and_reports_actor_denials_without_retry(self):
        self.fail_at = "/api/me"
        self.fail_status = 401
        msg = self.cli("inspect", ok=False)
        self.assertIn("401", msg)
        self.assertEqual(self.calls, [("GET", "/api/me")])
        self.fail_at = "/api/admin/settings"
        self.fail_status = 403
        msg = self.cli("api", "GET", self.fail_at, ok=False)
        self.assertIn("403", msg)
        self.assertIn("没有权限", msg)
        self.assertIn("user", msg)
        self.assertIn("write", msg)
        self.assertEqual(self.calls.count(("GET", self.fail_at)), 1)

    def test_binary_export_only_to_private_file(self):
        out = self.home / "preview.jpg"
        self.cli("api", "GET", "/api/wallpapers/w/preview", "--out", out)
        self.assertEqual(out.read_bytes(), b"test image")
        self.assertEqual(stat.S_IMODE(out.stat().st_mode), 0o600)

    def test_member_can_pin_read_only_link_and_reorder_personal_scene(self):
        self.ws["groups"][0].update(ownerId=None, readOnly=True)
        self.ws["icons"][0]["readOnly"] = True
        self.ws["widgets"][1]["readOnly"] = True
        spec = {
            **group({"id": "w"}, {"id": "i", "pin": True}, front=True),
            "scene": {"name": "个人", "activate": True},
        }
        before = deepcopy(self.ws)
        result = self.cli("sync", "-", "--apply", "--backup-dir", self.home, data=spec)
        self.assertTrue(result["verified"])
        self.assertEqual([c for c in self.calls if c[0] != "GET"], [("PATCH", "/api/me/preferences")])
        tweaks = self.ws["preferences"]["tweaks"]
        self.assertEqual(tweaks[tweaks["activeScene"]]["style"]["dockIds"], ["i"])
        for k in ("groups", "widgets", "icons"):
            self.assertEqual(self.ws[k], before[k])

    def test_preview_hides_note_body_and_url_query(self):
        spec = group(
            {"widget": "notes", "config": {"text": self.secret}},
            {"name": "Docs", "url": "https://docs.example.org/?q=" + self.secret},
        )
        self.assertEqual(len(self.cli("sync", "-", data=spec)["changes"]), 2)
        self.assertFalse(any(m != "GET" and p.startswith("/api/") for m, p in self.calls))

    def test_invalid_commands_do_not_contact_server(self):
        for args in [
            ("POST", "/api/groups"),
            ("POST", "/api/groups", "--apply", "--guest"),
            ("GET", "/api/groups", "--data", "-"),
            ("GET", "https://example.org/api/me"),
            ("GET", "%2Fapi/me"),
            ("GET", "/api/me/api-keys"),
            ("POST", "/api/auth/password/change", "--apply"),
            ("POST", "/api/fleet/report", "--apply"),
            ("POST", "/api/admin/fleet", "--apply"),
        ]:
            with self.subTest(args=args):
                self.cli("api", *args, ok=False)
        for text in ('{"style":{"mode":"dark","mode":"light"}}', '{"style":', '{"x":NaN}'):
            self.cli("sync", "-", data=text, ok=False)
        self.assertEqual(self.calls, [])

    def test_wrong_owner_and_read_only_abort_before_writing(self):
        self.ws["preferences"]["ownerId"] = "different"
        self.cli("sync", "-", "--apply", data={"style": {"mode": "dark"}}, ok=False)
        self.ws["preferences"]["ownerId"] = "u"
        self.ws["groups"][0]["readOnly"] = True
        self.cli("sync", "-", "--apply", data=group({"id": "w", "size": "large"}), ok=False)
        self.assertFalse(any(m != "GET" and p.startswith("/api/") for m, p in self.calls))

    def test_preview_stale_check_apply_private_backup_and_noop(self):
        spec = {**group({"id": "w", "config": {"hour12": False}}), "style": {"mode": "dark"}}
        before = deepcopy(self.ws)
        preview = self.cli("sync", "-", data=spec)
        self.assertEqual(self.ws, before)
        args = ("sync", "-", "--apply", "--backup-dir", self.home, "--expect", preview["fingerprint"])
        self.ws["preferences"]["tweaks"]["other"] += 1
        self.cli(*args, data=spec, ok=False)
        self.assertEqual(list(self.home.glob("sync-*")), [])
        self.ws["preferences"]["tweaks"]["other"] -= 1
        result = self.cli(*args, data=spec)
        self.assertTrue(result["verified"])
        self.assertEqual(self.ws["widgets"][1]["config"], {"timeZone": "Asia/Shanghai", "hour12": False})
        self.assertEqual(self.ws["preferences"]["tweaks"], {"mode": "dark", "other": 42})
        directory = Path(result["backup"])
        for name in ("before.json", "applied.jsonl"):
            self.assertEqual(stat.S_IMODE((directory / name).stat().st_mode), 0o600)
        snapshot = json.loads((directory / "before.json").read_text())
        self.assertEqual(snapshot["widgets"], before["widgets"])
        self.assertEqual(snapshot["tweaks"], {"mode": "light"})
        self.assertEqual(self.cli("sync", "-", data=spec)["changes"], [])

    def test_failed_step_stops_sequence_and_records_only_confirmed_writes(self):
        self.fail_at = "/api/me/preferences"
        self.me["role"] = "admin"
        spec = group({"id": "w", "size": "large"}, push={"targetType": "all"})
        self.cli(
            "sync",
            "-",
            "--apply",
            "--backup-dir",
            self.home,
            data={**spec, "style": {"mode": "dark"}},
            ok=False,
        )
        self.assertEqual(self.calls.count(("PATCH", self.fail_at)), 1)
        self.assertNotIn(("POST", "/api/admin/groups/g/push"), self.calls)
        (log,) = self.home.glob("sync-*/applied.jsonl")
        self.assertEqual(
            [json.loads(row)["path"] for row in log.read_text().splitlines()], ["/api/widgets/w"]
        )


class Planner(unittest.TestCase):
    def setUp(self):
        self.ws = workspace()
        self.me = {"id": "u", "role": "admin", "username": "fixture"}
        self.users = [
            self.me,
            {"id": "v", "role": "user", "username": "reader"},
            {"id": "a", "role": "superadmin", "username": "root"},
        ]

    def plan(self, spec):
        return Plan(spec, self.me, self.ws, self.users)

    def test_ambiguous_group_widget_and_duplicate_link(self):
        self.ws["groups"].append({**self.ws["groups"][0], "id": "other"})
        self.ws["widgets"].append({**self.ws["widgets"][1], "id": "other-clock"})
        self.ws["icons"][0]["folderItems"] = [{"url": "https://example.org/nested"}]
        for spec in (
            {"groups": [{"name": "研发"}]},
            group({"widget": "clock"}),
            group({"name": "child", "url": "https://example.org/nested"}),
            group({"name": "A", "url": "https://a.org"}, {"name": "B", "url": "https://A.org/"}),
            group({"id": "i"}, {"url": "https://github.com/"}),
        ):
            with self.subTest(spec=spec), self.assertRaises(client.Error):
                self.plan(spec)
        self.assertFalse(self.plan(group({"id": "w", "size": "small"})).calls)

    def test_rename_and_create_cannot_claim_the_same_name_or_link(self):
        rename = {"id": "g", "name": "新组"}
        create = {"name": "新组"}
        change_url = {"id": "i", "url": "https://new.example.org/"}
        add_url = {"name": "New", "url": "https://NEW.example.org"}
        for spec in (
            {"groups": [rename, create]},
            {"groups": [create, rename]},
            group(change_url, add_url),
            group(add_url, change_url),
        ):
            with self.subTest(spec=spec), self.assertRaises(client.Error):
                self.plan(spec)

    def test_url_edit_cannot_duplicate_an_existing_link(self):
        self.ws["icons"].append(
            {**self.ws["icons"][0], "id": "other", "url": "https://docs.example.org/"}
        )
        with self.assertRaises(client.Error):
            self.plan(group({"id": "i", "url": "https://DOCS.example.org"}))

    def test_rejects_unowned_name_and_unauthorized_role_changes(self):
        self.ws["groups"][0]["ownerId"] = "v"
        with self.assertRaises(client.Error):
            self.plan({"groups": [{"name": "研发"}]})
        for uid, role in (("u", "user"), ("a", "user"), ("v", "superadmin"), ("unknown", "user")):
            with self.subTest(uid=uid, role=role), self.assertRaises(client.Error):
                self.plan({"roles": [{"id": uid, "role": role}]})
        self.me["role"] = "user"
        with self.assertRaises(client.Error):
            self.plan(group(push={"targetType": "all"}))

    def test_invalid_inputs_and_iframe_host_matching(self):
        for item in (
            {"widget": "unknown"},
            {"id": "w", "widget": "weather"},
            {"widget": "iframe", "config": {"url": "https://notexample.org"}},
            {"id": "i", "imageUrl": "/brands/nonexistent.svg"},
            {"id": "i", "size": "large"},
        ):
            with self.subTest(item=item), self.assertRaises(client.Error):
                self.plan(group(item))
        iframe = {"widget": "iframe", "config": {"url": "https://stats.example.org"}}
        self.assertEqual(self.plan(group(iframe)).calls[0][2]["wSpan"], 12)
        self.ws["iframeWhitelist"] = []
        with self.assertRaises(client.Error):
            self.plan(group(iframe))

    def test_mixed_order_preserves_untouched_coordinates_and_excludes_search(self):
        plan = self.plan(group({"id": "w"}, front=True))
        self.assertEqual(
            plan.calls,
            [
                (
                    "POST",
                    "/api/groups/g/reorder-items",
                    {
                        "order": [
                            {"id": "w", "type": "widget", "x": None, "y": None},
                            {"id": "i", "type": "icon", "x": 3, "y": 5},
                        ]
                    },
                    None,
                )
            ],
        )

    def test_active_scene_order_and_pins_leave_base_intact(self):
        scene = {"name": "专注", "style": {"theme": "ocean"}, "groupIds": ["g"], "layouts": {}}
        self.ws["preferences"]["tweaks"].update({"activeScene": "scene/1", "scene/1": scene})
        original = deepcopy(self.ws)
        spec = {**group({"id": "w"}, {"id": "i", "pin": True}, front=True), "style": {"mode": "dark"}}
        (call,) = self.plan(spec).calls
        self.assertEqual(call[1], "/api/me/preferences")
        delta = call[2]["tweakDelta"]
        self.assertEqual(list(delta), ["scene/1"])
        self.assertEqual(delta["scene/1"]["style"], {"mode": "dark", "dockIds": ["i"], "theme": "ocean"})
        self.assertEqual([item["id"] for item in delta["scene/1"]["layouts"]["g"]], ["w", "i"])
        self.assertEqual(self.ws, original)
        base = self.plan({"scene": "base", "style": {"mode": "dark"}})
        self.assertEqual(base.calls[0][2]["tweakDelta"], {"mode": "dark"})

    def test_new_scene_binds_created_ids_without_interpolating_user_text(self):
        spec = {
            "scene": {"name": "专注", "activate": True},
            "groups": [
                {
                    "name": "新组",
                    "front": True,
                    "push": {"targetType": "user", "targetUserId": "v"},
                    "items": [{"name": "@new1", "url": "https://gist.github.com", "pin": True}],
                }
            ],
        }
        requests = []

        class Sink:
            def request(self, method, path, data):
                requests.append((method, path, data))
                return {"id": f"saved-{len(requests)}"}

        self.plan(spec).execute(Sink(), lambda row: None)
        icon = requests[1][2]
        self.assertEqual(
            (icon["groupId"], icon["name"], icon["imageUrl"]), ("saved-1", "@new1", "/brands/github.svg")
        )
        delta = requests[2][2]["tweakDelta"]
        scene = delta[delta["activeScene"]]
        self.assertEqual(scene["groupIds"], ["saved-1"])
        self.assertEqual(scene["style"]["dockIds"], ["saved-2"])
        self.assertEqual(scene["layouts"]["saved-1"][0]["id"], "saved-2")
        self.assertEqual(
            requests[3],
            (
                "POST",
                "/api/admin/groups/saved-1/push",
                {"targetType": "user", "targetUserId": "v", "pushAllowEdit": False},
            ),
        )

    def test_scene_review_is_stable_and_never_overwrites_a_renamed_scene(self):
        spec = {**group({"id": "i"}), "scene": {"name": "私人", "activate": True}}
        preview = self.plan(spec)
        self.assertEqual(self.plan(spec).calls, preview.calls)
        self.ws["preferences"]["tweaks"][preview.scene_key] = {**preview.scene, "name": "改名后"}
        self.assertNotEqual(self.plan(spec).scene_key, preview.scene_key)

    def test_audience_transition_does_not_publish_content_to_previous_readers(self):
        self.ws["groups"][0].update(pushed=True, pushTargetType="all", pushAllowEdit=False)
        target = {"targetType": "user", "targetUserId": "v"}
        with self.assertRaises(client.Error):
            self.plan(group({"name": "私人链接", "url": "https://private.example.org"}, push=target))
        self.assertEqual(self.plan(group(push=None)).calls[0][:2], ("DELETE", "/api/admin/groups/g/push"))


if __name__ == "__main__":
    unittest.main()
