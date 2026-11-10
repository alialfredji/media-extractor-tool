import importlib.util
import sys
from pathlib import Path
import json
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parent))
import controller as c

spec = importlib.util.spec_from_file_location("enroll", Path(__file__).with_name("enroll.py"))
e = importlib.util.module_from_spec(spec)
spec.loader.exec_module(e)


class EnrollmentTests(unittest.TestCase):
    def test_enrollment_preserves_config_and_renewal_keeps_hostname(self):
        with tempfile.TemporaryDirectory() as temporary, patch.object(e, "PLATFORM", Path(temporary).resolve()):
            root = Path(temporary).resolve() / "apps/media-extractor"
            (root / "state").mkdir(parents=True)
            config = Path(temporary) / "private.json"
            config.write_text(json.dumps({"root": str(root), "allowed_prs": [13], "hermes_target": "preserve"}))
            state = {"previews": {"17": {"host": "existing.alfredji.com", "status": "retired", "expiry": "2020-01-01T00:00:00+00:00", "sha": "a" * 40}}, "processed": []}
            c.atomic(root / "state/controller.json", state)
            pr = {"state": "open", "user": {"login": c.OWNER}, "head": {"repo": {"full_name": c.REPO}}}
            settings = {"platform": "linkedin", "label": "LinkedIn", "smoke_url": "https://www.linkedin.com/posts/example"}
            with patch.object(e, "api", return_value=pr), patch.object(e, "run") as run:
                with self.assertRaisesRegex(ValueError, "--renew"):
                    e.enroll(config, 17, settings)
                run.assert_not_called()
                e.enroll(config, 17, settings, renew=True)
            saved = json.loads(config.read_text())
            self.assertEqual(saved["allowed_prs"], [13, 17])
            self.assertEqual(saved["hermes_target"], "preserve")
            record = json.loads((root / "state/controller.json").read_text())["previews"]["17"]
            self.assertEqual(record["host"], "existing.alfredji.com")
            self.assertEqual(record["status"], "renewing")
            self.assertEqual(config.stat().st_mode & 0o777, 0o600)

    def test_foreign_pr_is_refused_without_mutation(self):
        with tempfile.TemporaryDirectory() as temporary, patch.object(e, "PLATFORM", Path(temporary).resolve()):
            root = Path(temporary).resolve() / "apps/media-extractor"
            config = Path(temporary) / "private.json"
            original = json.dumps({"root": str(root), "allowed_prs": []})
            config.write_text(original)
            pr = {"state": "open", "user": {"login": "someone-else"}, "head": {"repo": {"full_name": c.REPO}}}
            with patch.object(e, "api", return_value=pr), patch.object(e, "run") as run:
                with self.assertRaises(ValueError):
                    e.enroll(config, 17, {"platform": "youtube"})
                run.assert_not_called()
            self.assertEqual(config.read_text(), original)
