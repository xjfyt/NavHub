#!/usr/bin/env python3
"""Read SMART health on explicitly selected Linux drives and save a redacted JSON snapshot."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time

ALIAS = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,31}")
DEVICE = re.compile(r"/dev/(?:sd[a-z]+|nvme[0-9]+(?:n[1-9][0-9]*)?)")
MAX_SAFE = (1 << 53) - 1


def field(data, key):
    item = data.get(key)
    return item if isinstance(item, dict) else {}


def summarize(data, code):
    """Missing health, a standby disk or a failed command must never imply a pass."""
    if not isinstance(data, dict) or not 0 <= code <= 255 or code & 3:
        return {"protocol": "unknown"}
    log = field(data, "nvme_smart_health_information_log")
    protocol = str(field(data, "device").get("protocol", "")).lower()
    if log:
        protocol = "nvme"
    if protocol not in ("ata", "scsi", "nvme"):
        protocol = "unknown"
    row = {"protocol": protocol}
    passed = field(data, "smart_status").get("passed")
    if passed is False or code & 0x18:
        row["passed"] = False
    elif passed is True and not (code & 4):
        row["passed"] = True

    def include(key, value, low, high):
        if type(value) is int and low <= value <= high:
            row[key] = value

    include("temperature", field(data, "temperature").get("current", log.get("temperature")), -60, 200)
    include("hours", field(data, "power_on_time").get("hours", log.get("power_on_hours")), 0, MAX_SAFE)
    include("criticalWarning", log.get("critical_warning"), 0, 255)
    include("wear", log.get("percentage_used"), 0, 255)
    include("spare", log.get("available_spare"), 0, 100)
    include("spareThreshold", log.get("available_spare_threshold"), 0, 100)
    include("mediaErrors", log.get("media_errors"), 0, MAX_SAFE)
    return row


def collect(name, device):
    row = {"name": name, "sampledAt": int(time.time()), "protocol": "unknown"}
    # No device discovery, self-tests, SMART settings or arbitrary command arguments.
    command = ["smartctl", "-j", "-H", "-A"]
    if device.startswith("/dev/sd"):
        command += ["-n", "standby"]
    try:
        result = subprocess.run([*command, device], stdin=subprocess.DEVNULL,
                                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=8)
        if len(result.stdout) <= 512 * 1024:
            row.update(summarize(json.loads(result.stdout), result.returncode))
    except (OSError, subprocess.SubprocessError, ValueError, RecursionError):
        pass
    if "passed" not in row:
        print(f"{name}: SMART status unavailable", file=sys.stderr)
    return row


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--drive", required=True, action="append", metavar="ALIAS=/dev/DEVICE")
    args = parser.parse_args(argv)
    path = args.output
    if path.suffix != ".json" or path.is_symlink() or (path.exists() and not path.is_file()):
        parser.error("Choose a regular .json file")
    drives = {}
    for spec in args.drive:
        name, _, device = spec.partition("=")
        if (not ALIAS.fullmatch(name) or not DEVICE.fullmatch(device)
                or name in drives or device in drives.values() or len(drives) >= 32):
            parser.error("Use up to 32 unique aliases and Linux disk device paths")
        drives[name] = device
    rows = [collect(name, dev) for name, dev in drives.items()]
    try:
        with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
            try:
                f.write(json.dumps(rows, separators=(",", ":")).encode() + b"\n")
                f.flush()
                os.fsync(f.fileno())
                os.fchmod(f.fileno(), (path.stat().st_mode if path.exists() else 0o640) & 0o640)
                os.replace(f.name, path)
            finally:
                Path(f.name).unlink(missing_ok=True)
    except OSError:
        print("Failed to write SMART snapshot", file=sys.stderr)
        return 1
    return 0 if all("passed" in row for row in rows) else 2


if __name__ == "__main__":
    sys.exit(main())
