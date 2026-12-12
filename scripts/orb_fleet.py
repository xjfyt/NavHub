"""Isolated OrbStack acceptance test for scripts/test-orb-fleet.sh."""
from contextlib import ExitStack, contextmanager
from concurrent.futures import ThreadPoolExecutor
from ipaddress import IPv4Address
import json
from pathlib import Path
import signal
import subprocess
import sys

CITIES = {"ubuntu": "31.23,121.47", "debian": "39.90,116.41",
          "rocky": "22.54,114.06", "alpine": "35.68,139.69"}
PING = "/proc/sys/net/ipv4/ping_group_range"


def command(vm, root=False):
    if vm not in CITIES:
        raise ValueError("Unexpected VM")
    return ["orbctl", "run", "-m", "nh-test-" + vm, "-w", "/tmp"] + (["-u", "root"] if root else [])


def shell(vm, script, *args, data=b"", root=False):
    return subprocess.run(command(vm, root) + ["sh", "-ec", script, "lab", *args],
                          check=True, input=data, stdout=subprocess.PIPE, timeout=25).stdout.decode().strip()


def ping_range(vm):
    return tuple(map(int, shell(vm, 'cat "$1"', PING).split()))


def set_range(vm, limits):
    shell(vm, 'printf "%s %s\\n" "$2" "$3" > "$1"', PING, *map(str, limits), root=True)
    if ping_range(vm) != limits:
        raise RuntimeError(f"Could not verify ping_group_range for {vm}")


# Keep an empty working directory. Stop on request or after a bounded lifetime.
SERVER = """
import os, sys, time
from http.server import HTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
work, ip, port = sys.argv[1:]
os.chdir(work+'/empty')
with HTTPServer((ip,int(port)),SimpleHTTPRequestHandler) as http:
    http.timeout=0.2
    print(http.server_port, flush=True)
    end=time.monotonic()+90
    while time.monotonic()<end and not Path(work+'/stop').exists():
        http.handle_request()
"""


@contextmanager
def server(work, address, port=0):
    shell("ubuntu", 'if [ -e "$1/stop" ]; then unlink "$1/stop"; fi', work)
    proc = subprocess.Popen(command("ubuntu") + ["python3", "-u", "-c", SERVER, work, address, str(port)],
                            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, text=True)
    try:
        port = int(proc.stdout.readline().strip())
        # Confirm the HTTP listener serves an empty listing locally.
        shell("ubuntu", """python3 -c 'import http.client,sys
c=http.client.HTTPConnection(sys.argv[1],int(sys.argv[2]),timeout=2)
c.request("GET","/")
r=c.getresponse()
if r.status != 200 or b"<li>" in r.read(): raise RuntimeError("Unexpected listing")' "$1" "$2" """,
              address, str(port))
        yield port
    finally:
        shell("ubuntu", 'touch "$1/stop"', work)
        if proc.wait(timeout=5):
            raise RuntimeError("HTTP service failed")
        proc.stdout.close()


def run(out, binary, stack):
    out.mkdir(mode=0o700, exist_ok=True, parents=True)
    if any((out / key).exists() for key in ("round1", "round2", "round3", "restricted")):
        raise ValueError("Choose a new output directory")
    ips, paths, ranges = {}, {}, {}
    for vm in CITIES:
        address = shell(vm, """ip -4 -o addr show dev eth0 scope global | awk 'NR==1 {print $4}'""").split("/")[0]
        if not IPv4Address(address).is_private or address in ips.values():
            raise ValueError("VMs must have distinct private IPv4 addresses")
        ips[vm] = address
        ranges[vm] = ping_range(vm)
        paths[vm] = shell(vm, "mktemp -d /tmp/nh-fleet.XXXXXXXX")
        stack.callback(shell, vm, '''cd "$1"
for f in navhub-agent probes.json stop; do if [ -f "$f" ]; then unlink "$f"; fi; done
if [ -d empty ]; then rmdir empty; fi
cd /tmp
rmdir "$1"''', paths[vm])
        shell(vm, 'cd "$1"; cat > navhub-agent; chmod 700 navhub-agent; mkdir empty', paths[vm], data=binary)

    def sample(vm, phase):
        raw = shell(vm, '''cd "$1"
NAVHUB_PROBES_FILE="$1/probes.json" NAVHUB_LOCATION="$2" NAVHUB_NETWORK=eth0 ./navhub-agent sample''',
                    paths[vm], CITIES[vm])
        (out / phase / (vm + ".json")).write_text(raw + "\n")
        stats = json.loads(raw)["stats"]
        lat, lon = map(float, CITIES[vm].split(","))
        if (stats.get("interface") != "eth0" or stats.get("location") != {"lat": lat, "lon": lon}
                or not {"rxBytes", "txBytes"} <= stats.keys()):
            raise RuntimeError("Missing or unexpected host fields")
        rows = stats.get("probes", [])
        expected = {name.capitalize() for name in CITIES if name != vm}
        if phase == "restricted":
            expected &= {"Ubuntu"}
        if {row["name"] for row in rows} != expected:
            raise RuntimeError(f"{phase} {vm} unexpected probe names")
        for row in rows:
            success = not (phase == "round2" and row["name"] == "Ubuntu")
            kind = "tcp" if row["name"] == "Ubuntu" else "icmp"
            if (row["kind"] != kind or row["sent"] != 1 or row["received"] != int(success)
                    or ("latencyMs" in row) != success):
                raise RuntimeError(f"{phase} {vm} unexpected result for {row['name']}")
        print(phase, vm, "OK", flush=True)

    def capture(phase):
        (out / phase).mkdir(mode=0o700)
        with ThreadPoolExecutor(max_workers=4) as pool:
            list(pool.map(lambda vm: sample(vm, phase), CITIES))

    with server(paths["ubuntu"], ips["ubuntu"]) as port:
        for vm in CITIES:
            targets = [dict(name=name.capitalize(), kind="tcp" if name == "ubuntu" else "icmp",
                            address=f"{ip}:{port}" if name == "ubuntu" else ip)
                       for name, ip in ips.items() if name != vm]
            shell(vm, 'cat > "$1/probes.json"', paths[vm], data=json.dumps(targets).encode())
            lo, hi = ranges[vm]
            gid = int(shell(vm, "id -g"))
            if lo > hi:
                (out / "restricted").mkdir(mode=0o700, exist_ok=True)
                sample(vm, "restricted")
                stack.callback(set_range, vm, ranges[vm])
                set_range(vm, (gid, gid))
            elif not lo <= gid <= hi:
                raise RuntimeError("Unexpected ping policy. Use dedicated test VMs")
        capture("round1")
    capture("round2")
    with server(paths["ubuntu"], ips["ubuntu"], port):
        capture("round3")
    return ranges


def terminate(*_):
    raise SystemExit(1)


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, terminate)
    signal.signal(signal.SIGHUP, terminate)
    with ExitStack() as cleanup:
        initial = run(Path(sys.argv[1]), Path(sys.argv[2]).read_bytes(), cleanup)
    if any(ping_range(vm) != value for vm, value in initial.items()):
        raise RuntimeError("Temporary ping policy was not restored")
    print("All three rounds passed. HTTP service stopped and ping permissions restored.")
