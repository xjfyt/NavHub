#!/usr/bin/env python3
"""Run the NavHub skill smoke test or a custom command against a disposable local instance.

    python3 scripts/test-navhub-skill-local.py [-- command arg ...]

Requires Cargo and a local Docker daemon. The command runs in the repository root
and reads NAVHUB_TEST_ENV, a temporary 0600 file. Object storage is not provisioned.
"""

import http.client
import json
import os
from pathlib import Path
import secrets
import signal
import socket
import subprocess
import sys
import tempfile
import time
from urllib.request import build_opener, HTTPCookieProcessor, ProxyHandler

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
HOST = "127.0.0.1"
sys.path.insert(0, str(ROOT / "skills/navhub/scripts"))
from client import Client, NoRedirect  # noqa: E402


def docker(*args, **kwargs):
    return subprocess.check_output(["docker", *args], text=True, **kwargs).strip()


def start(name, image, port, *args, **env):
    docker(
        "run",
        "-d",
        "--rm",
        "--name",
        name,
        "-p",
        f"{HOST}::{port}",
        *args,
        image,
        env={**os.environ, **env},
    )
    host, published = docker("port", name, f"{port}/tcp").rsplit(":", 1)
    if host != HOST:
        raise RuntimeError("Docker did not publish on loopback")
    return int(published)


def private_file(path, contents):
    with open(path, "x", opener=lambda p, flags: os.open(p, flags, 0o600)) as f:
        f.write(contents)
    return path


def wait_ready(proc, port, name):
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            raise RuntimeError(f"NavHub exited during startup ({proc.returncode})")
        conn = http.client.HTTPConnection(HOST, port, timeout=2)
        try:
            conn.request("GET", "/api/config/public")
            if json.load(conn.getresponse())["appName"] != name:
                raise RuntimeError("Unexpected instance on the selected port")
            conn.request("GET", "/api/readyz")
            if conn.getresponse().status == 200:
                return
        except (OSError, http.client.HTTPException):
            pass
        finally:
            conn.close()
        time.sleep(0.2)
    raise RuntimeError("Timed out waiting for NavHub readiness")


def run(work, name, command):
    db_password, password = secrets.token_hex(20), secrets.token_hex(24)
    pg = start(
        name + "-db",
        "postgres:15-alpine",
        5432,
        "-e",
        "POSTGRES_USER=navhub",
        "-e",
        "POSTGRES_PASSWORD",
        POSTGRES_PASSWORD=db_password,
    )
    redis = start(name + "-redis", "redis:7-alpine", 6379)
    docker(
        "exec",
        name + "-db",
        "sh",
        "-c",
        "until pg_isready -h 127.0.0.1 -U navhub; do sleep 1; done",
        timeout=60,
    )
    with socket.socket() as sock:
        sock.bind((HOST, 0))
        port = sock.getsockname()[1]
    url = f"http://{HOST}:{port}"
    # dotenvy searches parent directories when no .env is present.
    private_file(work / ".env", "")
    config = private_file(
        work / "config.toml",
        f"""
[server]
host = "{HOST}"
port = {port}
public_url = "{url}"
[database]
host = "{HOST}"
port = {pg}
user = "navhub"
database = "navhub"
password = "{db_password}"
[redis]
host = "{HOST}"
port = {redis}
[superadmin]
username = "superadmin"
password = "{password}"
email = "admin@example.test"
force_change_password = false
[sso]
enabled = false
issuer = ""
client_id = ""
client_secret = ""
redirect_uri = ""
[app]
site_name = "{name}"
log_level = "error"
[storage.s3]
endpoint = "http://127.0.0.1:1"
bucket = "unused"
access_key = "unused"
secret_key = "unused"
[frontend]
dist_dir = {json.dumps(str(ROOT / "frontend/dist"))}
""",
    )
    login = {"username": "superadmin", "password": password}
    credentials = private_file(work / "login.json", json.dumps(login))
    app_env = {"HOME": str(work), "NAVHUB_CONFIG": str(config), "AWS_EC2_METADATA_DISABLED": "true"}
    proc = subprocess.Popen(
        [BACKEND / "target/debug/navhub"],
        cwd=work,
        env=app_env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        wait_ready(proc, port, name)
        browser = Client(url)
        browser.opener = build_opener(ProxyHandler({}), NoRedirect(), HTTPCookieProcessor())
        browser.request("POST", "/auth/password", login)
        issued = browser.request("POST", "/api/me/api-keys", {"name": "fixture", "scope": "write"})
        browser.request("POST", "/auth/logout")
        env_file = private_file(work / "test.env", f"NAVHUB_URL={url}\nNAVHUB_API_KEY={issued['key']}\n")
        # Only seed the disposable DB. NavHub creates ordinary users via SSO.
        docker(
            "exec",
            name + "-db",
            "psql",
            "-X",
            "-U",
            "navhub",
            "-v",
            "ON_ERROR_STOP=1",
            "-c",
            "INSERT INTO users(username,email,role) VALUES ('skill-member','member@example.test','user')",
        )
        env = {k: v for k, v in os.environ.items() if not k.startswith("NAVHUB_")}
        env["NAVHUB_TEST_LOGIN"] = str(credentials)
        env["NAVHUB_TEST_ENV"] = str(env_file)
        return subprocess.run(command, cwd=ROOT, env=env).returncode
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()


def main(args):
    if args and args[0] in ("-h", "--help"):
        print(__doc__)
        return 0
    if args and args[0] == "--":
        args = args[1:]
    endpoint = docker("context", "inspect", "--format", "{{.Endpoints.docker.Host}}")
    if not endpoint.startswith("unix://") or not os.environ.get("DOCKER_HOST", endpoint).startswith(
        "unix://"
    ):
        raise RuntimeError("A local Docker Unix socket is required")
    subprocess.run(["cargo", "build", "--locked", "--target-dir", "target"], cwd=BACKEND, check=True)
    name = "navhub-skill-" + secrets.token_hex(8)
    with tempfile.TemporaryDirectory(prefix=name) as temp:
        try:
            return run(Path(temp), name, args or [sys.executable, "-B", "skills/navhub/tests/live.py"])
        finally:
            subprocess.run(
                ["docker", "rm", "-fv", name + "-db", name + "-redis"],
                stdout=subprocess.DEVNULL,
                check=False,
            )


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, signal.default_int_handler)
    try:
        sys.exit(main(sys.argv[1:]))
    except KeyboardInterrupt:
        sys.exit(130)
    except (OSError, RuntimeError, subprocess.SubprocessError) as exc:
        sys.exit(str(exc))
