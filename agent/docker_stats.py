#!/usr/bin/env python3
"""Create one bounded, read-only Docker snapshot for NAVHUB_DOCKER_FILE."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

PS = ["docker", "ps", "--all", "--format", "[{{json .Names}},{{json .State}},{{json .Status}}]"]
STATS = ["docker", "stats", "--no-stream", "--format", "[{{json .Name}},{{json .CPUPerc}},{{json .MemUsage}}]"]
DETAILS = ["docker", "container", "inspect", "--format",
           '[{{json .Name}},{{json (index .Config.Labels "com.docker.compose.project")}},'
           '{{json (index .Config.Labels "com.docker.compose.service")}},{{json .Config.Image}},'
           '{{json .RestartCount}},{{json .Image}}]']
IMAGES = ["docker", "image", "inspect", "--format", "[{{json .Id}},{{json .RepoTags}}]"]
IMAGE = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.:/-]*(?:@sha256:[0-9a-f]{64})?")
IMAGE_ID = re.compile(r"sha256:[0-9a-f]{64}")
STATES = {"running", "paused", "exited", "restarting", "created", "dead", "removing"}
NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,127}")
UNITS = {"B": 1, **{u+"iB": 1024**i for i, u in enumerate("KMGTPE", 1)},
         **{u+"B": 1000**i for i, u in enumerate("kMGTPE", 1)}}


def output(command, partial=False):
    # A container or local tag may disappear between ps and inspect. Never
    # correlate records by position, since Docker may return partial results.
    result = subprocess.run(command, check=not partial, timeout=25, stdin=subprocess.DEVNULL,
                            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    for line in result.stdout.splitlines():
        yield json.loads(line)


def rows(command):
    for fields in output(command):
        if not isinstance(fields, list) or len(fields) != 3 or not all(isinstance(v, str) for v in fields):
            raise ValueError
        yield fields


def memory_bytes(raw):
    match = re.fullmatch(r"(\d+(?:\.\d+)?)\s*([a-zA-Z]+)", raw.strip())
    if not match or match[2] not in UNITS:
        return None
    size = float(match[1]) * UNITS[match[2]]
    return round(size) if size <= 2**53 - 1 else None


def canonical_tag(image):
    image = image.removeprefix("docker.io/").removeprefix("library/")
    return image if ":" in image.rsplit("/", 1)[-1] else image + ":latest"


def details(items):
    running = {}
    for name, project, service, image, count, image_id in output(DETAILS + sorted(items), partial=True):
        name = name.removeprefix("/")
        if name not in items:
            continue
        item = items[name]
        for key, label in (("project", project), ("service", service)):
            if isinstance(label, str) and NAME.fullmatch(label):
                item[key] = label
        if type(count) is int and 0 <= count < 2**53:
            item["restartCount"] = count
        if (not isinstance(image, str) or len(image) > 256 or not IMAGE.fullmatch(image)
                or "//" in image or ".." in image or IMAGE_ID.fullmatch(image)):
            continue
        item["image"] = image
        if item["state"] == "running" and "@" not in image and IMAGE_ID.fullmatch(image_id):
            running[name] = image_id
    if not running:
        return
    # Local only. No registry requests, pulls, restarts, or raw image IDs in JSON.
    refs = sorted({items[name]["image"] for name in running})
    tags = {}
    for image_id, aliases in output(IMAGES + refs, partial=True):
        if IMAGE_ID.fullmatch(image_id) and isinstance(aliases, list):
            for alias in aliases:
                tags[canonical_tag(alias)] = image_id
    for name, current in running.items():
        local = tags.get(canonical_tag(items[name]["image"]))
        if local:
            items[name]["updateAvailable"] = local != current


def collect(selected, include_stats, include_details=False):
    items = {}
    for name, state, status in rows(PS):
        if selected and name not in selected:
            continue
        if not NAME.fullmatch(name) or name in items or state not in STATES or len(items) >= 128:
            raise ValueError
        item = {"name": name, "state": state}
        match = re.search(r"\((healthy|unhealthy|health: starting)\)$", status)
        if match and state in ("running", "paused"):
            item["health"] = match[1].removeprefix("health: ")
        items[name] = item
    if include_details and items:
        try:
            details(items)
        except (OSError, subprocess.SubprocessError, ValueError, TypeError, AttributeError):
            print("Docker details unavailable. Saving available fields only.", file=sys.stderr)
    running = {name for name, item in items.items() if item["state"] == "running"}
    if include_stats and running:
        try:
            for name, cpu, memory in rows(STATS + sorted(running)):
                if name not in running:
                    continue
                used, _, limit = memory.partition("/")
                if memory_bytes(limit) == 0:
                    continue  # Docker's unavailable placeholder is 0B / 0B.
                size = memory_bytes(used)
                if size is not None:
                    items[name]["memoryBytes"] = size
                if re.fullmatch(r"\d+(?:\.\d+)?%", cpu) and float(cpu[:-1]) <= 1_000_000:
                    items[name]["cpu"] = float(cpu[:-1])
        except (OSError, subprocess.SubprocessError, ValueError):
            print("Docker stats unavailable. Saving available fields only.", file=sys.stderr)
    return list(items.values())


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--stats", action="store_true", help="Also sample running containers' CPU and memory")
    parser.add_argument("--details", action="store_true", help="Include Compose, restarts and local image changes")
    parser.add_argument("--name", action="append", default=[], help="Include only this exact name, repeatable")
    args = parser.parse_args(argv)
    path = args.output
    if path.suffix != ".json" or path.is_symlink() or (path.exists() and not path.is_file()):
        parser.error("Choose a regular .json file")
    if len(args.name) > 128 or any(not NAME.fullmatch(name) for name in args.name):
        parser.error("Choose up to 128 valid Docker names")
    try:
        payload = json.dumps(collect(set(args.name), args.stats, args.details), separators=(",", ":")).encode() + b"\n"
        with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
            try:
                f.write(payload)
                f.flush()
                os.fsync(f.fileno())
                os.chmod(f.name, (path.stat().st_mode if path.exists() else 0o640) & 0o640)
                os.replace(f.name, path)
            finally:
                Path(f.name).unlink(missing_ok=True)
    except (OSError, subprocess.SubprocessError, ValueError, RecursionError):
        print("Snapshot failed. Check Docker access, output permissions and the 128-container limit.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
