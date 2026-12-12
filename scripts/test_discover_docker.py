"""Run with python3 -B scripts/test_discover_docker.py. No Docker daemon needed."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import discover_docker as d


class Discovery(unittest.TestCase):
    def test_allowlist(self):
        self.assertIn("label=navhub.enable=true", d.COMMAND)
        self.assertNotIn(".Labels", d.FORMAT)
        self.assertNotIn("inspect", d.COMMAND)
        self.assertEqual(d.FORMAT.count(".Label "), 5)

    def test_keep_first_and_skip_invalid(self):
        lines = [json.dumps(["文件", "", "Demo", url, ""]) for url in [
            "https://demo.lan", "https://demo.lan", "http://a:pw@demo", "http://demo/?key=s",
            "http://demo/#me", "https://bad:123456", "http://a\nb", "javascript:void(0)", ""]]
        payload, skipped = d.collect(lines)
        self.assertEqual(skipped, 8)
        self.assertEqual(json.loads(payload)["items"], [
            dict(name="文件", category="Docker", description="Demo",
                 publicUrl="https://demo.lan", localUrl="")])

    def test_atomic_and_failure_preserves_last_valid_file(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "services.json"
            args = ["discover", "--output", str(path)]
            with patch("sys.argv", args), patch.object(d.subprocess, "run") as run:
                run.return_value.stdout = b'["Demo","","","","http://a.lan"]\n'
                self.assertEqual(d.main(), 0)
                self.assertEqual(run.call_args.args[0], d.COMMAND)
                self.assertEqual(path.stat().st_mode & 0o777, 0o640)
                payload = path.read_bytes()
                run.return_value.stdout = b"non-json with secret"
                with patch("sys.stderr") as log:
                    self.assertEqual(d.main(), 1)
                    self.assertNotIn("secret", str(log.mock_calls))
                self.assertEqual(payload, path.read_bytes())

    def test_limit(self):
        with self.assertRaises(ValueError):
            d.collect([json.dumps(["Site", "", "", f"https://host{i}.lan", ""]) for i in range(129)])


if __name__ == "__main__":
    unittest.main()
