"""Run with python3 -B scripts/test_docker_inventory.py. Never contacts Docker or SSH."""
import io
import json
from pathlib import Path
import shlex
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import docker_inventory as inv


def result(*rows):
    stdout = "\n".join(json.dumps(row) for row in rows).encode()
    return subprocess.CompletedProcess([], 0, stdout)


class Inventory(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.sites = Path(directory.name) / "sites.json"
        self.output = self.sites.with_name("services.json")
        self.snapshot = self.sites.with_name("status.json")
        self.hosts = ["--host", "lab=local", "--host", "web=ops@remote.example"]
        self.args = self.hosts + ["--map", str(self.sites), "--output", str(self.output)]
        runner = patch.object(inv.subprocess, "run")
        log = patch("sys.stderr", new_callable=io.StringIO)
        self.run, self.log = runner.start(), log.start()
        self.addCleanup(runner.stop)
        self.addCleanup(log.stop)

    def test_images(self):
        for image, app in [
            ("ghcr.io/xjfyt/navhub:v0.2.5", "NavHub"), ("1panel/openresty:1", "OpenResty"),
            ("docker.io/openlistteam/openlist:v4", "OpenList"), ("headscale/headscale", "Headscale"),
            ("ghcr.io/tale/headplane:0.8.2", "Headplane"), ("tailscale/tailscale", "Tailscale"),
            ("outlinewiki/outline", "Outline"), ("casbin/casdoor:latest", "Casdoor"),
            ("docker.io/library/postgres:18", "PostgreSQL"), ("redis:7-alpine", "Redis"),
            ("rustfs/rustfs:1.0.0", "RustFS"), ("minio/minio@sha256:" + "a" * 64, "MinIO"),
            ("private.example:5000/redis", "未知镜像"), ("evil/minio/minio", "未知镜像")
        ]:
            self.assertEqual(inv.classify(image)[0], app)

    def test_template_and_explicit_export(self):
        containers = [
            result(["app", "openlistteam/openlist"], ["db", "postgres"], ["cache", "redis"]),
            result(["app", "outlinewiki/outline"], ["agent", "tailscale/tailscale"],
                   ["private", "secret.registry/navhub"])
        ]
        self.run.side_effect = containers * 2
        self.assertEqual(inv.main(self.hosts + ["--output", str(self.sites)]), 0)
        self.assertEqual(self.sites.stat().st_mode & 0o777, 0o600)
        local, remote = self.run.call_args_list
        self.assertEqual(local.args[0], ["docker", "ps", "--filter", "status=running",
                                         "--format", "[{{json .Names}},{{json .Image}}]"])
        self.assertEqual(remote.args[0][0], "ssh")
        self.assertIn("StrictHostKeyChecking=yes", remote.args[0])
        self.assertEqual(remote.args[0][-2], "ops@remote.example")
        self.assertEqual(shlex.split(remote.args[0][-1]), local.args[0])
        self.assertFalse(remote.kwargs.get("shell"))
        self.assertNotIn("secret.registry", self.log.getvalue())
        sites = json.loads(self.sites.read_text())
        self.assertEqual(set(sites), {"lab/app", "web/app"})
        self.assertEqual(sites["web/app"]["publicUrl"], "")
        sites["lab/app"].update(name="资料", localUrl="http://[fd00::1]:8080")
        self.sites.write_text(json.dumps(sites))
        self.assertEqual(inv.main(self.args), 0)
        self.assertEqual(json.loads(self.output.read_bytes()), {"version": 1, "items": [
            dict(name="资料", category="文件管理", publicUrl="", localUrl="http://[fd00::1]:8080", description="")
        ]})

    def test_opt_in_private_snapshot(self):
        self.run.return_value = result(["db", "redis:7", "Up 2 hours (healthy)"],
                                       ["internal", "secret.registry/navhub", "Up 1 day"])
        argv = self.hosts[:2] + ["--snapshot", str(self.snapshot), "--output", str(self.sites)]
        self.assertEqual(inv.main(argv), 0)
        self.assertIn("{{json .Status}}", self.run.call_args.args[0][-1])
        self.assertEqual(json.loads(self.sites.read_text()), {})
        self.assertEqual(self.snapshot.stat().st_mode & 0o777, 0o600)
        self.assertNotIn("secret", self.snapshot.read_text())
        self.assertEqual(json.loads(self.snapshot.read_text())["lab/db"]["status"], "Up 2 hours (healthy)")
        self.assertEqual(inv.main(argv), 1)

    def test_invalid_targets_preflight(self):
        for bad in ["lab=other", "alias=-oProxyCommand", "x=ops@-V", "x=user:pw@example",
                    "x=host;echo", "x=host -p 222", "bad", "=local"]:
            self.assertEqual(inv.main(self.hosts + ["--host", bad]), 1)
        self.run.assert_not_called()

    def test_mapping_errors(self):
        sites = {"lab/app": dict(app="OpenList", name="资料", category="文件", publicUrl="", localUrl="")}
        entry = dict(app="OpenList", publicUrl="https://demo.example")
        for bad in [{"app": "Outline"}, {"publicUrl": 1}, {"token": "abc"}, {"name": " "},
                    {"category": "x" * 41}, {"name": "bad\nname"}] + [
                        {"publicUrl": url} for url in [
                            "", "https://x@host", "https://a/#auth", "http://a?x=1", "file:///tmp",
                            "http://host:0", "http://host:99999", "http://[bad]/", "http://bad%20name/",
                            "https://999.0.1.1", "http://127.1", "https://a b", "http:///bad"]
                    ]:
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                inv.manifest(sites, {"lab/app": {**entry, **bad}})
        with self.assertRaises(ValueError):
            inv.manifest(sites, {"lab/db": entry})
        with self.assertRaises(ValueError):
            inv.manifest({**sites, "web/app": sites["lab/app"]}, {
                "lab/app": entry, "web/app": dict(app="OpenList", localUrl="https://DEMO.example:443/")})

    def test_errors_do_not_replace_existing_manifest_or_echo_secrets(self):
        self.output.write_text("previous")
        self.sites.write_text('{"lab/app":{"app":"Outline","localUrl":"http://lab.example"}}')
        first = result(["app", "outlinewiki/outline"])
        for second in [subprocess.TimeoutExpired("secret", 1), subprocess.CalledProcessError(1, "secret"),
                       result(["bad\nname", "secret"]), result(["secret"]), result(["app", "secret"], ["app", "redis"])]:
            self.run.side_effect = [first, second]
            self.assertEqual(inv.main(self.args), 1)
            self.assertEqual(self.output.read_text(), "previous")
        self.assertNotIn("secret", self.log.getvalue())
        self.sites.write_text('{"lab/app":{},"lab/app":{}}')
        self.assertEqual(inv.main(self.args), 1)
        self.assertEqual(inv.main(self.args[:-1] + [str(self.sites)]), 1)
        self.snapshot.symlink_to(self.output)
        self.assertEqual(inv.main(self.args[:-1] + [str(self.snapshot)]), 1)
        self.assertEqual(self.output.read_text(), "previous")


if __name__ == "__main__":
    unittest.main()
