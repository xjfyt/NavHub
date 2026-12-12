#!/usr/bin/env python3
"""Print a one-shot fleet host sample for local Linux or [user@]host over SSH."""
import argparse
import json
import math
from pathlib import Path
import re
import subprocess
import sys
import time

PS = ["docker", "ps", "-a", "--format", "{{.Names}}\t{{.State}}\t{{.Status}}", "--last", "128"]
STATS = ["docker", "stats", "--no-stream", "--format", "{{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}"]
STATES = {"running", "paused", "exited", "restarting", "created", "dead", "removing"}
NAME = r"[A-Za-z0-9][A-Za-z0-9_.-]{0,127}"
MAX_SAFE_INT = (1 << 53) - 1


def command(args, timeout=6):
    return subprocess.check_output(args, timeout=timeout, stdin=subprocess.DEVNULL,
                                   stderr=subprocess.DEVNULL).decode().splitlines()


def mem_bytes(usage):
    match = re.fullmatch(r"(\d+(?:\.\d+)?)\s*([kKMGTPE]?)(i?)B", usage.split("/")[0].strip())
    if match:
        value, prefix, binary = match.groups()
        power = "KMGTPE".index(prefix.upper()) + 1 if prefix else 0
        size = float(value) * (1024 if binary else 1000) ** power
        if size <= MAX_SAFE_INT:
            return round(size)


def containers():
    try:
        rows = command(PS)
    except (OSError, subprocess.SubprocessError, UnicodeError):
        return None  # An inaccessible daemon is different from an empty host.
    items = {}
    for row in rows[:128]:
        fields = row.split("\t")
        if len(fields) != 3:
            continue
        name, state, status = fields
        if not re.fullmatch(NAME, name) or state not in STATES:
            continue
        item = {"name": name, "state": state}
        health = re.search(r"\((?:health: )?(healthy|unhealthy|starting)\)", status)
        if health:
            item["health"] = health.group(1)
        items[name] = item
    if rows and not items:
        return None
    running = [name for name, item in items.items() if item["state"] == "running"]
    if running:
        try:
            # Restrict the second query to running containers from this same snapshot.
            rows = command(STATS + running)
        except (OSError, subprocess.SubprocessError, UnicodeError):
            rows = []
        for row in rows:
            fields = row.split("\t")
            if len(fields) != 3 or fields[0] not in running:
                continue
            name, cpu, memory = fields
            if re.fullmatch(r"\d+(?:\.\d+)?%", cpu) and float(cpu[:-1]) <= 1_000_000:
                items[name]["cpu"] = float(cpu[:-1])
            size = mem_bytes(memory)
            if size is not None:
                items[name]["memoryBytes"] = size
    return list(items.values())


def default_interface(proc):
    routes = []
    for line in (proc / "net/route").read_text().splitlines()[1:]:
        fields = line.split()
        if (len(fields) >= 8 and fields[1] == fields[7] == "00000000"
                and int(fields[3], 16) & 1 and fields[0] != "lo"):
            routes.append((int(fields[6]), fields[0]))
    return min(routes)[1] if routes else None


def optional(read, *args):
    try:
        return read(*args)
    except (OSError, ValueError, IndexError):
        return None


def cpu_ticks(proc):
    fields = (proc / "stat").read_text().splitlines()[0].split()
    if fields[0] != "cpu" or len(fields) < 6:
        raise ValueError("missing aggregate CPU counters")
    # Guest ticks already contribute to user and nice. Treat iowait as idle.
    ticks = list(map(int, fields[1:9]))
    return sum(ticks), ticks[3] + ticks[4]


def counters(proc, block):
    values = {}
    interface = optional(default_interface, proc)
    if interface:
        network = optional((proc / "net/dev").read_text)
        for line in (network or "").splitlines():
            name, _, data = line.partition(":")
            if name.strip() == interface:
                fields = data.split()
                values["rxBps"] = optional(lambda: int(fields[0]))
                values["txBps"] = optional(lambda: int(fields[8]))
    # Whole backing devices only. Exclude partitions and virtual layers (dm, loop, md).
    disks = optional((proc / "diskstats").read_text)
    devices = set()
    read = written = 0
    for line in (disks or "").splitlines():
        fields = line.split()
        if len(fields) >= 10 and (block / fields[2] / "device").exists():
            if not (fields[5].isdigit() and fields[9].isdigit()):
                continue
            devices.add(fields[2])
            # Linux diskstats always counts sectors of 512 bytes.
            read += int(fields[5]) * 512
            written += int(fields[9]) * 512
    if devices:
        values.update(readBps=read, writeBps=written)
    return time.monotonic(), cpu_ticks(proc), interface, devices, values


def rates(before, after):
    start, (total0, idle0), iface0, disks0, initial = before
    end, (total, idle), iface, disks, latest = after
    elapsed = end - start
    if elapsed <= 0 or total <= total0 or not 0 <= idle - idle0 <= total - total0:
        raise ValueError("invalid sampling interval")
    cpu = 100 * (1 - (idle - idle0) / (total - total0))
    stats = {}
    for key, value in latest.items():
        unchanged = iface == iface0 if key in ("rxBps", "txBps") else disks == disks0
        previous = initial.get(key)
        if unchanged and value is not None and previous is not None and value >= previous >= 0:
            rate = round((value - previous) / elapsed)
            if rate <= MAX_SAFE_INT:
                stats[key] = rate
    return round(cpu, 2), stats


def sample(proc=Path("/proc"), block=Path("/sys/block")):
    before = counters(proc, block)
    time.sleep(1)
    cpu, stats = rates(before, counters(proc, block))
    for key, filename, limit in (("load1", "loadavg", 1_000_000), ("uptimeSecs", "uptime", 100 * 366 * 86400)):
        value = optional(lambda: float((proc / filename).read_text().split()[0]))
        if value is not None and math.isfinite(value) and 0 <= value <= limit:
            stats[key] = int(value) if key == "uptimeSecs" else value

    mem = {line.split(":")[0]: int(line.split()[1]) for line in (proc / "meminfo").read_text().splitlines()
           if line.startswith(("MemTotal:", "MemAvailable:"))}
    total, available = mem["MemTotal"], mem["MemAvailable"]
    size, used, free = map(int, command(["df", "-Pk", "/"])[-1].split()[-5:-2])
    if not (total > 0 and 0 <= available <= total and size > 0 and 0 <= used <= size and free >= 0):
        raise ValueError("missing or invalid resource totals")
    for key, kib in (("memoryBytes", total), ("diskBytes", size)):
        if kib * 1024 <= MAX_SAFE_INT:
            stats[key] = kib * 1024
    docker = containers()
    if docker is not None:
        stats["docker"] = docker
    return {"cpu": cpu, "memory": round(100 * (total - available) / total, 2),
            "disk": round(100 * used / size, 2), "stats": stats}


def remote(target):
    # One connection. Isolated Python reads this same script from stdin, without
    # importing user packages, creating bytecode, or installing an agent.
    args = ["ssh", "-T", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
            "-o", "ForwardAgent=no", "-o", "ClearAllForwardings=yes", "-o", "ConnectTimeout=8",
            "-o", "UpdateHostKeys=no",
            "--", target, "python3 -IBS - local"]
    result = subprocess.check_output(args, input=Path(__file__).read_bytes(), timeout=32)
    return json.loads(result)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("target", help="local or [user@]host")
    args = parser.parse_args(argv)
    if not re.fullmatch(r"(?:[a-zA-Z0-9_][a-zA-Z0-9_.-]*@)?[a-zA-Z0-9][a-zA-Z0-9_.-]*", args.target):
        parser.error("expected local or [user@]host")
    try:
        result = sample() if args.target == "local" else remote(args.target)
        print(json.dumps(result, separators=(",", ":"), allow_nan=False))
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, IndexError, OverflowError):
        print("Sampling failed. Check Linux /proc, df and SSH access with Python 3.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
