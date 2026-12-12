"""NavHub API client. Explicit origin, bearer key or anonymous reads, no redirects."""

from contextlib import contextmanager
from http.client import HTTPException
import json
import mimetypes
import os
from pathlib import Path
import re
import secrets
import stat
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, ProxyHandler, Request

DEFAULT_ENV = Path.home() / ".navhub.env"
TEMPLATE = """# NavHub 个人 API Key。在「偏好设置 → API Key」中创建。不要提交到 Git。
NAVHUB_URL=http://127.0.0.1:8088
NAVHUB_API_KEY=
"""


class Error(Exception):
    pass


def require(condition, message):
    if not condition:
        raise Error(message)


def private_file(path):
    return os.fdopen(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "w", encoding="utf-8")


def read_env(path):
    # Open once, refuse symlinks and check the actual open file.
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), encoding="utf-8") as file:
        mode = os.fstat(file.fileno())
        require(
            stat.S_ISREG(mode.st_mode) and mode.st_uid == os.getuid() and not mode.st_mode & 0o077,
            "凭据文件必须归本人所有且不对其他用户开放，请设为 600",
        )
        env = {}
        for number, line in enumerate(file, 1):
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            key, sep, value = line.partition("=")
            key, value = key.strip(), value.strip()
            require(
                sep and key in ("NAVHUB_URL", "NAVHUB_API_KEY") and key not in env,
                f"凭据文件第 {number} 行键名无效或重复，仅支持 NAVHUB_URL 和 NAVHUB_API_KEY",
            )
            if len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"":
                value = value[1:-1]
            env[key] = value
    return env


def web_url(url):
    error = "需要不含账号密码的完整 HTTP(S) 地址"
    require(isinstance(url, str) and not re.search(r"[\s\\\x00-\x1f]", url), error)
    try:
        u = urlsplit(url)
        require(
            u.scheme in ("https", "http") and u.hostname and u.username is None and u.port != 0, error
        )
    except ValueError:
        raise Error(error) from None
    return u


def base_url(env):
    base = env.get("NAVHUB_URL", "").rstrip("/")
    u = web_url(base)
    require(not u.path and "?" not in base and "#" not in base, "NAVHUB_URL 只填站点根地址")
    require(
        u.scheme == "https" or u.hostname in ("localhost", "127.0.0.1", "::1"),
        "远程实例请使用 HTTPS，本地 HTTP 请使用回环地址",
    )
    return base


def api_path(path):
    # Route names and IDs are ASCII. Only the query string needs URL encoding.
    route = path.split("?", 1)[0]
    require(
        re.fullmatch(r"/api/[A-Za-z0-9_./-]+", route)
        and not route.startswith(("/api/auth/", "/api/me/api-keys", "/api/fleet/report"))
        and "//" not in route
        and not any(p in (".", "..") for p in route.split("/"))
        and "#" not in path,
        "仅支持本站 /api/ 业务路径，改密、个人 Key 管理须使用浏览器，设备上报使用采集器",
    )
    return path


def redact(value):
    if isinstance(value, dict):
        return {
            redact(k): (
                "[已隐藏]"
                if re.search(
                    r"(?i)(password|secret|token|api[_-]?key|credential|cookie|authorization|webhook|nh_sid|^key)$",
                    k,
                )
                else redact(v)
            )
            for k, v in value.items()
        }
    if isinstance(value, list):
        return [redact(v) for v in value]
    if isinstance(value, str):
        value = re.sub(r"nhk_[0-9a-fA-F]{64}", "[已隐藏]", value)
        return re.sub(r"((?:https?://|/api/)[^\s?#]+)[?#][^\s]+", r"\1?…", value)
    return value


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def multipart(file):
    boundary = secrets.token_hex(24)
    mime = mimetypes.guess_type(file.name)[0] or "application/octet-stream"
    filename = re.sub(r"[^a-zA-Z0-9_.-]", "_", file.name)
    head = (
        f'--{boundary}\r\nContent-Disposition: form-data; name="file"; '
        f'filename="{filename}"\r\nContent-Type: {mime}\r\n\r\n'
    )
    return (
        head.encode() + file.read_bytes() + f"\r\n--{boundary}--\r\n".encode(),
        f"multipart/form-data; boundary={boundary}",
    )


class Client:
    def __init__(self, origin, key=None):
        self.origin = origin
        self.opener = build_opener(ProxyHandler({}), NoRedirect())
        self._key = key
        self.me = None

    def request(self, method, path, data=None, upload=None):
        body, headers = None, {"Accept": "application/json"}
        if self._key:
            api_path(path)
            if method != "GET":
                self.require_write()
            headers["Authorization"] = "Bearer " + self._key
        if upload:
            body, headers["Content-Type"] = multipart(upload)
        elif data is not None:
            body = json.dumps(data, allow_nan=False).encode()
            headers["Content-Type"] = "application/json"
        req = Request(self.origin + path, body, headers, method=method)
        label = method + " " + path.split("?", 1)[0]
        try:
            with self.opener.open(req, timeout=30) as res:
                if res.status == 204:
                    return None
                if path in ("/api/readyz", "/api/healthz"):
                    return {"status": res.status}
                if res.headers.get_content_maintype() == "image":
                    return res.read()
                if res.headers.get("Content-Length") == "0" and method != "GET":
                    return None
                require(
                    res.headers.get_content_type() == "application/json",
                    f"{label} 未返回 JSON，请检查部署版本和 API 根地址",
                )
                return json.load(res)
        except HTTPError as exc:
            try:
                code = json.load(exc).get("error", "")
            except (ValueError, AttributeError):
                code = ""
            hint = {
                401: "请检查 API Key 是否有效、过期或已撤销，以及实例版本",
                403: "没有权限，请检查 Key 范围、角色及目标资源归属",
                409: "数据已改变，请重新读取",
                429: "请求受限，请稍后再试",
            }.get(exc.code, "")
            if code == "session_required":
                hint = "该操作仅限浏览器登录会话"
            elif code == "api_key_read_only":
                hint = "只读 API Key 仅能查询"
            elif code == "must_change_password":
                hint = "请在浏览器完成改密，再创建新的 API Key"
            if exc.code == 403 and self.me:
                hint += f"（角色 {self.me.get('role')}，Key 范围 {self.me.get('apiKeyScope')}）"
            if re.fullmatch("[a-z_]{1,64}", str(code)):
                hint = f"{code} {hint}"
            raise Error(f"{label} HTTP {exc.code} {hint}") from None
        except (URLError, HTTPException, OSError, ValueError) as exc:
            raise Error(f"{label} 无法连接或响应异常 ({type(exc).__name__})，请核对实例并回读") from None

    def require_write(self):
        require(
            self.me and self.me.get("apiKeyScope") == "write" and self.me.get("role") != "guest",
            "没有写入权限，当前 API Key 或角色仅可查询和预览",
        )

    def get(self, path):
        return self.request("GET", path)

    def workspace(self):
        ws = self.get("/api/workspace")
        if self.me:
            require(
                ws.get("guest") is False
                and ws["preferences"].get("ownerId", self.me["id"]) == self.me["id"],
                "工作区账号与当前 API Key 不符，请重读",
            )
        return ws


@contextmanager
def connect(env, guest=False):
    origin = base_url(env)
    if guest:
        yield Client(origin)
        return
    key = env.get("NAVHUB_API_KEY")
    require(key, "请在 NavHub 偏好设置中创建个人 API Key，再在本机填写 NAVHUB_API_KEY")
    require(re.fullmatch(r"nhk_[0-9a-f]{64}", key), "NAVHUB_API_KEY 格式无效，请填写完整原值")
    api = Client(origin, key)
    api.me = api.get("/api/me")
    require(
        api.me.get("id") and api.me.get("apiKeyScope") in ("read", "write"),
        "未确认个人 API Key 权限，请检查实例版本和认证配置",
    )
    yield api
