#!/usr/bin/env python3
"""Collect explicitly opted-in Docker labels. Never inspect environments or mount sockets in NavHub."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
from urllib.parse import urlsplit

FIELDS = {"name": "name", "category": "category", "description": "description",
          "publicUrl": "url", "localUrl": "local-url"}
# Docker renders and JSON-escapes individual fields. The program receives only
# these approved values, even if another container label contains a credential.
FORMAT = "[" + ",".join('{{json (.Label "navhub.' + value + '")}}' for value in FIELDS.values()) + "]"
COMMAND = ["docker", "container", "ls", "--filter", "label=navhub.enable=true", "--format", FORMAT]
MAX_BYTES = 512 * 1024


def valid_url(raw):
    if not raw:
        return True
    if len(raw.encode()) > 2048 or not raw.startswith(("https://", "http://")):
        return False
    if any(c.isspace() or c in "?#\\" for c in raw):
        return False
    try:
        parsed = urlsplit(raw)
        return bool(parsed.hostname and "@" not in parsed.netloc and parsed.port != 0)
    except ValueError:
        return False


def collect(lines):
    items, seen = [], set()
    skipped = 0
    for line in lines:
        values = json.loads(line)
        if (not isinstance(values, list) or len(values) != len(FIELDS)
                or not all(isinstance(v, str) for v in values)):
            raise ValueError("Unexpected Docker CLI output")
        name, category, description, public, local = [v.strip() for v in values]
        if (not name or len(name) > 80 or len(category) > 40 or len(description) > 300
                or not (public or local) or not valid_url(public) or not valid_url(local)
                or any(not c.isprintable() for value in values for c in value)):
            skipped += 1
            continue
        links = {url for url in (public, local) if url}
        if links & seen:
            skipped += 1
            continue
        seen.update(links)
        items.append(dict(zip(FIELDS, [name, category or "Docker", description, public, local])))
    if len(items) > 128:
        raise ValueError("Too many entries")
    payload = (json.dumps({"version": 1, "items": items}, ensure_ascii=False, indent=2) + "\n").encode()
    if len(payload) > MAX_BYTES:
        raise ValueError("Manifest exceeds limit")
    return payload, skipped


def publish(target, payload):
    # Restrictive temp file, atomic same-directory rename. Mount the directory
    # read-only in the web container so refreshes are visible across renames.
    if target is None:
        sys.stdout.buffer.write(payload)
        return
    with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as f:
        try:
            f.write(payload)
            f.flush()
            os.fsync(f.fileno())
            if target.exists():
                os.chmod(f.name, target.stat().st_mode & 0o640)
            else:
                os.chmod(f.name, 0o640)
            os.replace(f.name, target)
        finally:
            Path(f.name).unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, help="Atomic JSON output path. Defaults to stdout.")
    parser.add_argument("--watch", type=int, help="Refresh every N seconds, minimum 30.")
    args = parser.parse_args()
    if args.watch is not None and (args.watch < 30 or not args.output):
        parser.error("--watch requires --output and an interval of at least 30 seconds")
    if args.output and (args.output.suffix != ".json" or args.output.is_symlink()):
        parser.error("--output must be a regular .json path")
    while True:
        try:
            run = subprocess.run(COMMAND, check=True, capture_output=True, timeout=20)
            payload, skipped = collect(run.stdout.splitlines())
            publish(args.output, payload)
            if skipped:
                print(f"Skipped {skipped} invalid or duplicate entries", file=sys.stderr)
        except (OSError, subprocess.SubprocessError, ValueError):
            print("Discovery failed. Check Docker CLI access, labels and output permissions.", file=sys.stderr)
            if not args.watch:
                return 1
        if not args.watch:
            return 0
        time.sleep(args.watch)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(130)
