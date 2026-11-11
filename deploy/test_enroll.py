import importlib.util
import sys
from pathlib import Path
import datetime as dt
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
    def test_only_explicit_renew_resets_notification_attempts_for_same_sha(self):
        sha = "a" * 40
        attempt_keys = (
            "lastNotified", "commentedSha", "lastFailureNotified",
            "notificationAttemptSha", "notificationState", "notificationReceipt",
            "failureNotificationAttemptSha", "failureNotificationState", "failureNotificationReceipt",
        )
        for delivery_state in ("sent", "sending"):
            with self.subTest(delivery_state=delivery_state), tempfile.TemporaryDirectory() as temporary, \
                    patch.object(e, "PLATFORM", Path(temporary).resolve()):
                root = Path(temporary).resolve() / "apps/media-extractor"
                (root / "state").mkdir(parents=True)
                config = Path(temporary) / "private.json"
                config.write_text(json.dumps({"root": str(root), "allowed_prs": [17]}))
                token_file = Path(temporary) / "secrets/apps/media-extractor/pr-17.token"
                token_file.parent.mkdir(parents=True)
                token_file.write_bytes(b"fixture-token")
                old_expiry = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=1)).isoformat()
                record = {
                    "sha": sha, "host": "existing.alfredji.com", "status": "deployed",
                    "expiry": old_expiry, "rollback": {"sha": "b" * 40},
                    "lastNotified": sha, "commentedSha": sha, "lastFailureNotified": sha,
                    "notificationAttemptSha": sha, "notificationState": delivery_state,
                    "notificationReceipt": {"message_id": "fixture-receipt"},
                    "failureNotificationAttemptSha": sha, "failureNotificationState": "sending",
                    "failureNotificationReceipt": {"message_id": "fixture-failure-receipt"},
                }
                state = {"previews": {"17": record}, "processed": ["comment-1"],
                         "workers": {"17": "fixture-task"}}
                state_path = root / "state/controller.json"
                c.atomic(state_path, state)
                pr = {"state": "open", "user": {"login": c.OWNER},
                      "head": {"repo": {"full_name": c.REPO}}}
                with patch.object(e, "api", return_value=pr), patch.object(e, "run"):
                    e.enroll(config, 17, {"platform": "youtube"})
                    self.assertEqual(json.loads(state_path.read_text()), state)
                    e.enroll(config, 17, {"platform": "youtube"}, renew=True)
                renewed = json.loads(state_path.read_text())
                current = renewed["previews"]["17"]
                self.assertTrue(all(key not in current for key in attempt_keys))
                self.assertEqual(current["status"], "renewing")
                self.assertEqual(current["expiry"], old_expiry)
                self.assertGreater(dt.datetime.fromisoformat(current["requestedExpiry"]),
                                   dt.datetime.fromisoformat(old_expiry))
                for key in ("sha", "host", "rollback"):
                    self.assertEqual(current[key], record[key])
                self.assertEqual(renewed["processed"], state["processed"])
                self.assertEqual(renewed["workers"], state["workers"])
                self.assertEqual(token_file.read_bytes(), b"fixture-token")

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
