"""Run python3 -B scripts/test_host_sample.py. No SSH or Docker access required."""
from contextlib import redirect_stderr, redirect_stdout
import io
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import call, patch

import host_sample as h


class Sampling(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.proc = Path(temp.name) / "proc"
        self.block = Path(temp.name) / "block"
        (self.proc / "net").mkdir(parents=True)
        (self.proc / "stat").write_text("cpu 100 0 0 300 10 0 0 0 80 0\n")
        (self.proc / "meminfo").write_text("MemTotal: 4096 kB\nMemFree: 7 kB\nMemAvailable: 1024 kB\n")
        self.df = ["Filesystem 1024-blocks Used Available Capacity Mounted on",
                   "/dev/vda1 10000 4500 5000 48% /"]

    def sample(self, update):
        with patch.object(h.time, "sleep", side_effect=update), \
                patch.object(h.time, "monotonic", side_effect=[100, 101.25]), \
                patch.object(h, "command", side_effect=[self.df, FileNotFoundError()]) as run:
            result = h.sample(self.proc, self.block)
            self.assertEqual(run.call_args_list, [call(["df", "-Pk", "/"]), call(h.PS)])
            return result

    def tick(self, seconds):
        self.assertEqual(seconds, 1)
        # 60 user, 20 idle, 20 iowait. Guest time is already included.
        (self.proc / "stat").write_text("cpu 160 0 0 320 30 0 0 0 110 0\n")

    def test_linux_snapshot(self):
        (self.proc / "uptime").write_text("12345.67 9000\n")
        (self.proc / "loadavg").write_text("1.2 1.9 2.4 1/288 1200\n")
        (self.proc / "net/route").write_text(
            "Iface Destination Gateway Flags RefCnt Use Metric Mask\n"
            "lo 00000000 ignored 0001 0 0 0 00000000\n"
            "eth1 00000000 ignored 0003 0 0 10 00000000\n"
            "eth0 00000000 ignored 0003 0 0 1 00000000\n")
        (self.block / "vda/device").mkdir(parents=True)
        (self.block / "dm-0").mkdir(parents=True)
        (self.proc / "net/dev").write_text("eth0: 100 0 0 0 0 0 0 0 550\n")
        (self.proc / "diskstats").write_text("8 0 vda 1 2 100 0 0 0 300\n")

        def update(seconds):
            self.tick(seconds)
            (self.proc / "net/dev").write_text(
                "eth0: 1350 0 0 0 0 0 0 0 800\neth1: 1 2 3 4 5 6 7 8 9\n")
            (self.proc / "diskstats").write_text(
                "8 0 vda 1 2 105 0 0 0 310\n8 1 vda1 1 2 105 0 0 0 310\n"
                "6 0 dm-0 1 2 105 0 0 0 310\n")

        self.assertEqual(self.sample(update), {
            "cpu": 60, "memory": 75, "disk": 45,
            "stats": {"rxBps": 1000, "txBps": 200, "readBps": 2048, "writeBps": 4096,
                      "memoryBytes": 4194304, "diskBytes": 10240000, "uptimeSecs": 12345, "load1": 1.2}})

    def test_missing_is_not_zero(self):
        (self.proc / "loadavg").write_text("NaN")
        self.assertEqual(self.sample(self.tick)["stats"], {"memoryBytes": 4194304, "diskBytes": 10240000})
        with self.assertRaises(ValueError):
            self.sample(lambda _: None)

    def test_resets_route_change_and_hotplug(self):
        start = (0, (100, 20), "eth0", {"sda"}, {"rxBps": 10, "txBps": 12, "readBps": 8})
        end = (1, (200, 40), "eth0", {"sdb"}, {"rxBps": 5, "txBps": 12, "readBps": 20})
        self.assertEqual(h.rates(start, end)[1], {"txBps": 0})
        self.assertEqual(h.rates(start, (1, (200, 40), "eth1", *end[3:]))[1], {})


class Docker(unittest.TestCase):
    def test_fields_health_units_and_multicore(self):
        ps = ["web\trunning\tUp (healthy)", "db\trunning\tUp (health: starting)",
              "paused\tpaused\tUp (unhealthy)", "old\texited\tExited (1)",
              "bad name\trunning\tUp", "-x\trunning\tUp", "unknown\tbogus\tUp"]
        stats = ["web\t205.10%\t1.5MiB / 4GiB", "db\t--\t120kB / 256MB", "other\t1%\t2B"]
        with patch.object(h, "command", side_effect=[ps, stats]) as run:
            self.assertEqual(h.containers(), [
                dict(name="web", state="running", health="healthy", cpu=205.1, memoryBytes=1572864),
                dict(name="db", state="running", health="starting", memoryBytes=120000),
                dict(name="paused", state="paused", health="unhealthy"),
                dict(name="old", state="exited")])
            self.assertEqual(run.call_args_list, [call(h.PS), call(h.STATS + ["web", "db"])])
        self.assertEqual(h.mem_bytes("0B / 1GiB"), 0)
        self.assertIsNone(h.mem_bytes("-- / 1GiB"))

    def test_empty_unavailable_and_stats_timeout(self):
        with patch.object(h, "command", side_effect=[[], PermissionError(), ["web\trunning\tUp"],
                                                     subprocess.TimeoutExpired("docker", 6)]):
            self.assertEqual(h.containers(), [])
            self.assertIsNone(h.containers())
            self.assertEqual(h.containers(), [dict(name="web", state="running")])
        with patch.object(h, "command", return_value=["n%d\texited\tExited" % n for n in range(140)]):
            self.assertEqual(len(h.containers()), 128)


class Cli(unittest.TestCase):
    def test_strict_one_shot_and_local(self):
        data = {"cpu": 23, "memory": 46, "disk": 15}
        output = io.StringIO()
        with patch.object(h.subprocess, "check_output", return_value=json.dumps(data)) as ssh, \
                patch.object(h, "sample", return_value=data) as local, redirect_stdout(output):
            self.assertEqual(h.main(["root@demo.test"]), 0)
            self.assertEqual(h.main(["local"]), 0)
            local.assert_called_once_with()
            ssh.assert_called_once()
            args = ssh.call_args.args[0]
            self.assertEqual(args[-2:], ["root@demo.test", "python3 -IBS - local"])
            for flag in ("StrictHostKeyChecking=yes", "BatchMode=yes", "ForwardAgent=no"):
                self.assertIn(flag, args)
            self.assertEqual(ssh.call_args.kwargs["input"], Path(h.__file__).read_bytes())
        self.assertEqual([json.loads(line) for line in output.getvalue().splitlines()], [data, data])

    def test_invalid_targets_and_failure_produce_no_report(self):
        out = io.StringIO()
        with patch.object(h.subprocess, "check_output", side_effect=OSError()) as ssh, \
                redirect_stderr(io.StringIO()), redirect_stdout(out):
            for target in ("-o", "user@-option", "user@host extra", "foo;bar", "host\n"):
                with self.assertRaises(SystemExit):
                    h.main(["--", target])
            ssh.assert_not_called()
            self.assertEqual(h.main(["demo.test"]), 1)
        self.assertEqual(out.getvalue(), "")


if __name__ == "__main__":
    unittest.main()
