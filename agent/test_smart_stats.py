"""Synthetic smartctl fixtures only. Unit tests never access physical devices."""
import contextlib
import io
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from smart_stats import main, summarize


class SmartTest(unittest.TestCase):
    def test_nvme_whitelist(self):
        raw = {
            "serial_number": "private", "model_name": "private",
            "device": {"protocol": "NVMe", "name": "/dev/nvme0"},
            "smart_status": {"passed": True},
            "nvme_smart_health_information_log": {
                "critical_warning": 0, "temperature": 47, "percentage_used": 102,
                "power_on_hours": 999, "media_errors": 3, "available_spare": 85,
                "available_spare_threshold": 10, "temperature_sensors": [41],
            }
        }
        self.assertEqual(summarize(raw, 0), {
            "protocol": "nvme", "passed": True, "temperature": 47, "wear": 102,
            "criticalWarning": 0, "hours": 999, "mediaErrors": 3, "spare": 85,
            "spareThreshold": 10,
        })

    def test_incomplete_is_not_healthy(self):
        sample = {"device": {"protocol": "ATA"}, "smart_status": {"passed": True},
                  "temperature": {"current": 0}, "power_on_time": {"hours": 0}}
        for code in (-1, 1, 2, 4):
            self.assertNotIn("passed", summarize(sample, code))
        for code in (8, 16, 12):
            self.assertFalse(summarize(sample, code)["passed"])
        self.assertEqual(summarize(sample, 0),
                         {"passed": True, "protocol": "ata", "temperature": 0, "hours": 0})
        self.assertEqual(summarize({"smart_status": {"passed": False}}, 0)["passed"], False)

    def test_invalid_fields(self):
        sample = {"smart_status": {"passed": "true"}, "temperature": {"current": 201},
                  "power_on_time": {"hours": True}, "nvme_smart_health_information_log": {
                      "percentage_used": 256, "critical_warning": -1, "available_spare": 110,
                      "media_errors": 1 << 53}}
        self.assertEqual(summarize(sample, 0), {"protocol": "nvme"})

    @patch("smart_stats.subprocess.run")
    def test_partial_and_private(self, run):
        run.side_effect = [
            subprocess.CompletedProcess([], 0, b'{"smart_status":{"passed":true},"serial_number":"redact"}'),
            subprocess.TimeoutExpired("private", 8),
        ]
        with tempfile.TemporaryDirectory() as out, contextlib.redirect_stderr(io.StringIO()) as err:
            path = Path(out) / "smart.json"
            self.assertEqual(main(["--output", str(path), "--drive", "data=/dev/sda",
                                   "--drive", "fast=/dev/nvme0n1"]), 2)
            a, b = json.loads(path.read_text())
            self.assertTrue(a["passed"])
            self.assertEqual(b["protocol"], "unknown")
            self.assertNotIn("passed", b)
            self.assertNotIn("redact", path.read_text())
            self.assertNotIn("/dev/", path.read_text())
            self.assertNotIn("private", err.getvalue())
            self.assertEqual(path.stat().st_mode & 0o777, 0o640)
            self.assertEqual(run.call_args_list[0].args[0],
                             ["smartctl", "-j", "-H", "-A", "-n", "standby", "/dev/sda"])
            self.assertEqual(run.call_args_list[1].args[0][-1], "/dev/nvme0n1")

    @patch("smart_stats.subprocess.run")
    def test_invalid_paths_rejected_before_execution(self, run):
        with tempfile.TemporaryDirectory() as out, contextlib.redirect_stderr(io.StringIO()):
            for item in ("test=/dev/sda", "ok=/dev/sdb", "bad=/dev/sda1", "no=--scan",
                         "evil=/dev/sdb;echo", "invalid name=/dev/sdb"):
                with self.assertRaises(SystemExit):
                    main(["--output", out+"/smart.json", "--drive", "ok=/dev/sda", "--drive", item])
        run.assert_not_called()


if __name__ == "__main__":
    unittest.main()
