import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import docker_stats as d


def result(*rows):
    return subprocess.CompletedProcess([], 0, "\n".join(map(json.dumps, rows)).encode())


@patch.object(d.subprocess, "run")
class Snapshot(unittest.TestCase):
    def test_details_selected_names_and_local_tag_comparison(self, run):
        old, current = "sha256:" + "1" * 64, "sha256:" + "2" * 64
        run.side_effect = [
            result(["db", "running", "Up"], ["cache", "running", "Up"], ["omit", "paused", ""]),
            result(["/db", "work", "database", "postgres:17", 1, old],
                   ["/cache", "", "", "host.test:5000/cache", 0, current]),
            result([current, ["host.test:5000/cache:latest", "docker.io/library/postgres:17"]])
        ]
        data = d.collect({"db", "cache"}, False, True)
        self.assertEqual(data, [
            dict(name="db", state="running", project="work", service="database", image="postgres:17",
                 restartCount=1, updateAvailable=True),
            dict(name="cache", state="running", image="host.test:5000/cache",
                 restartCount=0, updateAvailable=False),
        ])
        self.assertNotIn("sha256:", json.dumps(data))
        self.assertEqual(run.call_args_list[1].args[0], d.DETAILS + ["cache", "db"])
        self.assertEqual(run.call_args_list[2].args[0], d.IMAGES + ["host.test:5000/cache", "postgres:17"])

    def test_unknown_tags_and_invalid_labels(self, run):
        image_id = "sha256:" + "3" * 64
        run.side_effect = [
            result(["db", "running", "Up"], ["job", "exited", ""]),
            result(["/db", "a/b", None, "db:missing", 4, image_id],
                   ["/job", "", "", "user:secret@host/image", -1, image_id]),
            result()
        ]
        self.assertEqual(d.collect(set(), False, True), [
            dict(name="db", state="running", image="db:missing", restartCount=4),
            dict(name="job", state="exited"),
        ])

    def test_only_status_and_opt_in_usage(self, run):
        run.side_effect = [
            result(["db", "running", "Up 4s (healthy)"], ["old", "exited", "Exited (1)"],
                   ["cache", "running", "Up 2s (health: starting)"], ["not-selected", "running", "Up"]),
            result(["db", "125.30%", "1.25MiB / 2GiB"], ["cache", "0.00%", "0B / 0B"]),
        ]
        items = d.collect({"cache", "db", "old"}, True)
        self.assertEqual(items, [
            dict(name="db", state="running", health="healthy", cpu=125.3, memoryBytes=1310720),
            dict(name="old", state="exited"),
            dict(name="cache", state="running", health="starting"),
        ])
        self.assertEqual(run.call_args_list[0].args[0], d.PS)
        self.assertEqual(run.call_args_list[1].args[0], d.STATS + ["cache", "db"])

    def test_stats_failure_does_not_fabricate_zero(self, run):
        run.side_effect = [result(["db", "running", "Up (unhealthy)"]), subprocess.TimeoutExpired("secret", 1)]
        with patch("sys.stderr") as log:
            self.assertEqual(d.collect(set(), True), [dict(name="db", state="running", health="unhealthy")])
            self.assertNotIn("secret", str(log.mock_calls))

    def test_atomic_write_retains_last_snapshot_on_failure(self, run):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "docker.json"
            run.return_value = result(["db", "running", "Up"])
            self.assertEqual(d.main(["--output", str(path)]), 0)
            run.assert_called_once()
            data = path.read_bytes()
            self.assertEqual(json.loads(data), [dict(name="db", state="running")])
            self.assertEqual(path.stat().st_mode & 0o777, 0o640)
            for bad in [result(["bad name", "running", ""]), result(["a", "unknown", ""]),
                        result(*[[f"c{i}", "paused", ""] for i in range(129)])]:
                run.return_value = bad
                with patch("sys.stderr"):
                    self.assertEqual(d.main(["--output", str(path)]), 1)
                self.assertEqual(path.read_bytes(), data)


if __name__ == "__main__":
    unittest.main()
