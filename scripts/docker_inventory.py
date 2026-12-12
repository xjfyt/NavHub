#!/usr/bin/env python3
"""Inventory running Docker apps. Supply --map to export explicitly selected site URLs."""
import argparse
import ipaddress
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys
from urllib.parse import urlsplit

import discover_docker as discovery

DOCKER = ["docker", "ps", "--filter", "status=running", "--format", "[{{json .Names}},{{json .Image}}]"]
WITH_STATUS = DOCKER[:-1] + ["[{{json .Names}},{{json .Image}},{{json .Status}}]"]
IDENTIFIER = r"[a-zA-Z0-9][a-zA-Z0-9_.-]*"
DESTINATION = rf"(?:{IDENTIFIER}@)?{IDENTIFIER}"
# Recommendations stay on stderr. Only explicit site links enter the v1 manifest.
APPS = {
    "ghcr.io/xjfyt/navhub": ("NavHub", "导航", "navhub /api/readyz"),
    "openresty/openresty": ("OpenResty", "网关", "HTTP(S) 自定义健康页"),
    "1panel/openresty": ("OpenResty", "网关", "HTTP(S) 自定义健康页"),
    "openlistteam/openlist": ("OpenList", "文件管理", "openlist /api/public/settings"),
    "headscale/headscale": ("Headscale", "网络", "headscale /health"),
    "ghcr.io/tale/headplane": ("Headplane", "网络", "HTTP(S) 管理页"),
    "tailscale/tailscale": ("Tailscale", "网络", None),
    "outlinewiki/outline": ("Outline", "协作", "outline /_health"),
    "casbin/casdoor": ("Casdoor", "身份认证", "casdoor /.well-known/openid-configuration"),
    "postgres": ("PostgreSQL", "数据库", None),
    "redis": ("Redis", "缓存", None),
    "rustfs/rustfs": ("RustFS", "对象存储", "HTTP(S) /health/ready"),
    "minio/minio": ("MinIO", "对象存储", "HTTP(S) /minio/health/ready"),
    "quay.io/minio/minio": ("MinIO", "对象存储", "HTTP(S) /minio/health/ready"),
}


def classify(image):
    repo = image.partition("@")[0]
    if ":" in repo.rsplit("/", 1)[-1]:
        repo = repo.rsplit(":", 1)[0]
    repo = repo.removeprefix("docker.io/")
    if repo in ("library/redis", "library/postgres"):
        repo = repo.removeprefix("library/")
    return APPS.get(repo, ("未知镜像", "其他", None))


def hosts(specs):
    result = {}
    for spec in specs:
        alias, _, destination = spec.partition("=")
        if (not re.fullmatch(IDENTIFIER, alias) or alias in result
                or not re.fullmatch(DESTINATION, destination)):
            raise ValueError("主机格式应为 别名=local 或 别名=[用户@]主机，别名不能重复")
        result[alias] = destination
    return result


def inventory(targets, with_status=False):
    template, snapshot = {}, {}
    docker = WITH_STATUS if with_status else DOCKER
    for alias, dest in targets.items():
        command = docker if dest == "local" else [
            "ssh", "-T", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
            "-o", "ConnectTimeout=8", "--", dest, shlex.join(docker)]
        try:
            run = subprocess.run(command, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                 stderr=subprocess.DEVNULL, timeout=20, check=True)
            for line in run.stdout.splitlines():
                row = json.loads(line)
                if (not isinstance(row, list) or len(row) != (3 if with_status else 2)
                        or not all(isinstance(s, str) and s and s.isprintable() for s in row)
                        or not re.fullmatch(IDENTIFIER, row[0])):
                    raise ValueError
                key = alias + "/" + row[0]
                if key in snapshot:
                    raise ValueError
                app, category, hint = classify(row[1])
                snapshot[key] = dict(app=app, category=category, status=row[2] if with_status else "")
                print(key, app, category, hint or "仅清点", sep="\t", file=sys.stderr)
                if hint:
                    template[key] = dict(app=app, name=app, category=category, publicUrl="", localUrl="")
        except (OSError, subprocess.SubprocessError, ValueError, RecursionError):
            raise ValueError(f"{alias} 清点失败，检查 SSH、Docker 权限和输出格式") from None
    return template, snapshot


def unique_object(pairs):
    fields = dict(pairs)
    if len(fields) != len(pairs):
        raise ValueError("映射中存在重复字段")
    return fields


def url_key(raw):
    if not discovery.valid_url(raw) or not raw.isprintable():
        raise ValueError("地址必须为不含凭据、查询串和锚点的 HTTP(S) 链接")
    url = urlsplit(raw)
    host = url.hostname
    if ":" in host:
        try:
            if "%" in host or url.netloc.lower() not in (f"[{host}]", f"[{host}]:{url.port}"):
                raise ValueError
            host = str(ipaddress.IPv6Address(host))
        except ValueError:
            raise ValueError("IPv6 地址格式错误") from None
    else:
        host = host.encode("idna").decode("ascii").lower()
        if (not re.fullmatch(IDENTIFIER, host) or ".." in host or "[" in url.netloc or url.netloc.endswith(":")
                or len(host.rstrip(".")) > 253):
            raise ValueError("站点主机名格式错误")
        if re.fullmatch(r"[0-9]+|0x[0-9a-f]*", host.rstrip(".").split(".")[-1]):
            try:
                host = str(ipaddress.IPv4Address(host))
            except ValueError:
                raise ValueError("IPv4 地址格式错误") from None
    return url.scheme, host, url.port or (443 if url.scheme == "https" else 80), url.path or "/"


def manifest(template, mapping):
    if not isinstance(mapping, dict):
        raise ValueError("映射应为 JSON 对象")
    lines, seen = [], set()
    for i, (key, entry) in enumerate(mapping.items(), 1):
        default = template.get(key)
        if (not default or not isinstance(entry, dict) or entry.keys() - default.keys()
                or entry.get("app") != default["app"]
                or not all(isinstance(v, str) and v.isprintable() for v in entry.values())):
            raise ValueError(f"第 {i} 项与当前清点结果不符或字段无效，请核对映射")
        row = {**default, **entry}
        links = {url_key(row[k]) for k in ("publicUrl", "localUrl") if row[k]}
        if not links:
            continue
        if links & seen:
            raise ValueError(f"第 {i} 项入口重复")
        seen.update(links)
        lines.append(json.dumps([row["name"], row["category"], "", row["publicUrl"], row["localUrl"]]))
    if not lines:
        raise ValueError("未填写任何站点地址")
    payload, skipped = discovery.collect(lines)
    if skipped:
        raise ValueError("存在无效的名称、分类或地址")
    return payload


def private_json(path, data):
    payload = (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode()
    if path:
        with open(path, "xb", opener=lambda name, flags: os.open(name, flags, 0o600)) as f:
            f.write(payload)
    else:
        sys.stdout.buffer.write(payload)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--host", action="append", required=True, help="alias=local or alias=[user@]host")
    parser.add_argument("--map", type=Path, help="Edited JSON template. Only entries with URLs are exported.")
    parser.add_argument("--output", type=Path, help="JSON file. Defaults to stdout.")
    parser.add_argument("--snapshot", type=Path, help="Also save Docker status to a new private JSON file.")
    args = parser.parse_args(argv)
    target = args.output
    try:
        targets = hosts(args.host)
        if target and (target.suffix != ".json" or target.is_symlink()
                       or (target.exists() and (not target.is_file() or not args.map or target.samefile(args.map)))):
            raise ValueError("请指定独立的普通 .json 输出文件，模板不能覆盖已有文件")
        if args.snapshot and (args.snapshot.suffix != ".json" or args.snapshot.is_symlink()
                              or args.snapshot.exists() or (target and target.resolve() == args.snapshot.resolve())):
            raise ValueError("请指定独立且不存在的 .json 快照文件")
        if args.map:
            if not args.map.is_file() or args.map.stat().st_size > discovery.MAX_BYTES:
                raise ValueError("映射必须是 512 KiB 以内的普通文件")
            mapping = json.loads(args.map.read_text(encoding="utf-8"), object_pairs_hook=unique_object)
        template, snapshot = inventory(targets, bool(args.snapshot))
        payload = manifest(template, mapping) if args.map else None
        if args.snapshot:
            private_json(args.snapshot, snapshot)
        if args.map:
            discovery.publish(target, payload)
        else:
            private_json(target, template)
    except (OSError, UnicodeError, json.JSONDecodeError, RecursionError):
        print("请检查 JSON 格式、文件路径和读写权限", file=sys.stderr)
        return 1
    except ValueError as error:
        print(error, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
