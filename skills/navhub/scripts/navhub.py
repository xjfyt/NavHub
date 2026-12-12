#!/usr/bin/env python3
"""NavHub configuration CLI. Python 3.9+, standard library only."""

import argparse
import json
from pathlib import Path
import sys
import tempfile

from client import (
    DEFAULT_ENV,
    TEMPLATE,
    Error,
    api_path,
    base_url,
    connect,
    private_file,
    read_env,
    redact,
    require,
)
from plan import CATALOG, RANGES, STYLE_OPTIONS, SWITCHES, audience, prepare


def parse():
    parser = argparse.ArgumentParser(description="配置 NavHub。sync 默认预览，api 写入须 --apply")
    parser.add_argument("--env", type=Path, default=DEFAULT_ENV, help="实例凭据文件，默认 ~/.navhub.env")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("init", help="创建 0600 模板，不覆盖已有文件")
    commands.add_parser("status", help="无需登录，核对站点、就绪及认证方式")
    catalog = commands.add_parser("catalog", help="离线查询内置组件和品牌")
    catalog.add_argument("match", nargs="?", default="")
    resources = commands.add_parser("resources", help="离线查询业务接口、权限、参数和核对方法")
    resources.add_argument("match", nargs="?", default="", help="中文资源名、路径或 HTTP 方法")
    inspect = commands.add_parser("inspect", help="查看账号、分组、场景，指定组查看条目")
    inspect.add_argument("--guest", action="store_true", help="以匿名访客查看")
    inspect.add_argument("--group", help="分组 UUID")
    sync = commands.add_parser("sync", help="增量更新桌面、场景、推送与用户角色")
    sync.add_argument("spec", help="JSON 文件，- 表示 stdin")
    sync.add_argument("--apply", action="store_true")
    sync.add_argument("--expect", help="仅当预览指纹仍相同时执行")
    sync.add_argument("--backup-dir", type=Path, default=Path.home() / ".navhub" / "backups")
    api = commands.add_parser("api", help="直接操作已授权的业务接口")
    api.add_argument("method", choices=("GET", "POST", "PUT", "PATCH", "DELETE"))
    api.add_argument("path", help="本站 /api/... 路径")
    api.add_argument("--guest", action="store_true", help="仅匿名 GET")
    data = api.add_mutually_exclusive_group()
    data.add_argument("--data", help="JSON 文件，- 表示 stdin")
    data.add_argument("--upload", type=Path, help="multipart file")
    api.add_argument("--out", type=Path, help="将原始 JSON 或图片存入新建的 0600 文件，不回显")
    api.add_argument("--apply", action="store_true", help="确认提交非 GET 请求")
    return parser.parse_args()


def load_json(path):
    def unique(pairs):
        obj = dict(pairs)
        require(len(pairs) == len(obj), "JSON 含重复字段")
        return obj

    text = sys.stdin.read() if path == "-" else Path(path).read_text(encoding="utf-8")
    try:
        data = json.loads(text, object_pairs_hook=unique)
        json.dumps(data, allow_nan=False)
        return data
    except json.JSONDecodeError as exc:
        raise Error(f"JSON 格式错误，行 {exc.lineno} 列 {exc.colno}") from None


def account(api):
    if api.me is None:
        return {"role": "anonymous"}
    return {
        k: api.me[k]
        for k in (
            "id",
            "username",
            "role",
            "apiKeyScope",
            "serviceCenterAllowed",
            "servicePublishingAllowed",
        )
        if k in api.me
    }


def inspect(api, gid):
    ws = api.workspace()
    tweaks = ws["preferences"]["tweaks"]
    groups = []
    for g in ws["groups"]:
        if gid and gid != g["id"]:
            continue
        row = {k: g[k] for k in ("id", "name", "icon", "ownerId", "readOnly")}
        row["push"] = audience(g)
        for collection in ("icons", "widgets"):
            entries = [i for i in ws[collection] if i["groupId"] == g["id"]]
            row[collection] = len(entries)
            if gid:
                row[collection] = [
                    {k: v for k, v in item.items() if k not in ("config", "folderItems", "groupId")}
                    for item in entries
                ]
        groups.append(row)
    require(not gid or groups, "未找到可见的分组")
    return {
        "site": api.origin,
        "me": account(api),
        "guest": ws["guest"],
        "activeScene": tweaks.get("activeScene"),
        "scenes": {
            k: {"name": s.get("name"), "groupIds": s.get("groupIds")}
            for k, s in tweaks.items()
            if k.startswith("scene/") and isinstance(s, dict)
        },
        "groups": groups,
    }


def describe(call, plan):
    method, path, data, ref = call
    result = {"method": method, "path": path}
    if ref:
        result["creates"] = ref
    if data:
        data = dict(data)
        if "config" in data:
            data["config"] = list(data["config"])
        if "tweakDelta" in data:
            delta = dict(data["tweakDelta"])
            for k, scene in delta.items():
                if not k.startswith("scene/"):
                    continue
                previous = plan.tweaks.get(k, {})
                delta[k] = {
                    "name": scene["name"],
                    "groupIds": scene["groupIds"],
                    "style": {
                        key: v
                        for key, v in scene["style"].items()
                        if key in (*STYLE_OPTIONS, *RANGES, *SWITCHES, "dockIds")
                        and previous.get("style", {}).get(key) != v
                    },
                    "layouts": {
                        gid: [i["id"] for i in order]
                        for gid, order in scene["layouts"].items()
                        if previous.get("layouts", {}).get(gid) != order
                    },
                }
            data["tweakDelta"] = delta
        result["changes"] = data
    return result


def sync(api, spec, apply=False, expect=None, backup_dir=None):
    if apply:
        api.require_write()
    plan = prepare(api, spec)
    require(
        not expect or plan.fingerprint == expect, "预览已过期，实例、账号、请求或数据已变化，请重新预览"
    )
    result = {
        "site": api.origin,
        "me": account(api),
        "fingerprint": plan.fingerprint,
        "changes": [describe(c, plan) for c in plan.calls],
        "warnings": plan.warnings,
        "mode": "apply" if apply else "preview",
    }
    if api.me.get("apiKeyScope") == "read":
        result["warnings"].append("只读 API Key，以上为预览，不能写入")
    if not apply:
        return result
    if not plan.calls:
        result.update(verified=True, applied=[])
        return result
    backup_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    folder = Path(tempfile.mkdtemp(prefix="sync-", dir=backup_dir))
    result["backup"] = str(folder)
    with private_file(folder / "before.json") as file:
        json.dump({"site": api.origin, **plan.snapshot()}, file, ensure_ascii=False)
    print(f"变更前快照和执行记录 {folder}", file=sys.stderr)
    done = []
    with private_file(folder / "applied.jsonl") as file:

        def record(row):
            done.append(row)
            print(json.dumps(row), file=file, flush=True)

        try:
            plan.execute(api, record)
            remaining = prepare(api, spec)
            require(not remaining.calls, "回读仍存在差异，可能是版本不匹配或并发修改")
        except Exception:
            print(
                f"已确定成功 {len(done)} 步，后续已停止。请核对执行记录和当前状态，勿盲目重试",
                file=sys.stderr,
            )
            raise
    result.update(verified=True, applied=done)
    return result


def request(args, env):
    api_path(args.path)
    if args.method != "GET":
        require(not args.guest and args.apply, "直接写入需要有权写入的 API Key 并传 --apply")
    else:
        require(not args.data and not args.upload, "GET 不接受请求体")
    if args.upload:
        require(args.method == "POST" and args.upload.is_file(), "请指定有效的 POST 上传文件")
    if args.method == "POST" and args.path.startswith("/api/admin/fleet"):
        require(args.out, "设备登记或轮换会返回一次性令牌，请指定私有 --out 文件")
    data = load_json(args.data) if args.data else None
    with connect(env, args.guest) as api:
        if args.method != "GET":
            api.require_write()

        def fetch():
            if api.me and args.method == "GET" and args.path == "/api/me":
                return api.me
            return api.request(args.method, args.path, data, args.upload)

        if args.out:
            with private_file(args.out) as file:
                value = fetch()
                if isinstance(value, bytes):
                    file.buffer.write(value)
                else:
                    json.dump(value, file, ensure_ascii=False)
            return {"saved": str(args.out)}
        value = fetch()
        if isinstance(value, bytes):
            return {"imageBytes": len(value), "hint": "使用 --out 保存图片"}
        return value


def main(args):
    if args.command == "init":
        with private_file(args.env) as file:
            file.write(TEMPLATE)
        return {"created": str(args.env), "mode": "0600"}
    if args.command == "catalog":
        q = args.match.casefold()
        return {
            key: {k: v for k, v in data.items() if q in f"{k} {v}".casefold()}
            for key, data in CATALOG.items()
        }
    if args.command == "resources":
        index = Path(__file__).resolve().parents[1] / "references" / "resources.md"
        return [
            dict(zip(("methods", "path", "access", "usage"), map(str.strip, row.strip("|").split("|"))))
            for row in index.read_text(encoding="utf-8").splitlines()
            if row.startswith("| ") and " /api/" in row and args.match.casefold() in row.casefold()
        ]
    env = read_env(args.env)
    if args.command == "status":
        with connect(env, guest=True) as api:
            status = api.get("/auth/status")
            return {
                "site": base_url(env),
                "ready": api.get("/api/readyz")["status"] == 200,
                "name": status["appName"],
                "sso": status["ssoEnabled"],
                "passwordLogin": status["passwordEnabled"],
                "credentialsConfigured": bool(env.get("NAVHUB_API_KEY")),
            }
    if args.command == "api":
        return request(args, env)
    if args.command == "inspect":
        with connect(env, args.guest) as api:
            return inspect(api, args.group)
    spec = load_json(args.spec)
    with connect(env) as api:
        return sync(api, spec, args.apply, args.expect, args.backup_dir)


if __name__ == "__main__":
    try:
        print(json.dumps(redact(main(parse())), ensure_ascii=False, indent=2))
    except Error as error:
        sys.exit(redact(str(error)))
    except FileExistsError as error:
        sys.exit(f"文件已存在，未覆盖 {error.filename}")
    except FileNotFoundError as error:
        sys.exit(f"文件不存在 {error.filename}，首次配置请运行 init")
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
        sys.exit(f"请检查文件、输入格式和实例版本 ({type(error).__name__})")
