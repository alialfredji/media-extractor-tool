"""Regression fixtures for the independent review; no live operations."""
import datetime as dt
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import controller as c


class ReviewFindings(unittest.TestCase):
    def test_restart_and_status_preserve_both_uncertain_delivery_states(self):
        import contextlib
        import sys
        record = {"sha": "a" * 40, "status": "failed", "stage": "blocked",
                  "notificationState": "sending", "notificationAttemptSha": "a" * 40,
                  "failureNotificationState": "sending", "failureNotificationAttemptSha": "b" * 40}
        self.control.state["previews"]["13"] = record
        self.control.config.update(publish_enabled=True, notifications_enabled=True)
        self.control.save()
        restarted = c.Controller(self.control.config)
        restarted.recover()
        with patch.object(restarted, "notify") as send:
            restarted.process_outbox()
        send.assert_not_called()
        output = io.StringIO()
        with patch("installation.load", return_value=self.control.config), patch.object(c, "configure", side_effect=lambda config: config), \
             patch.object(sys, "argv", ["controller", "--config", str(self.base / "fixture.json"), "status"]), contextlib.redirect_stdout(output):
            c.main()
        status = json.loads(output.getvalue())
        self.assertEqual(status["notificationState"], "uncertain")
        self.assertEqual(status["failureNotificationState"], "uncertain")
        self.assertEqual(status["failureNotificationAttemptSha"], "b" * 40)
        self.assertNotIn("Receipt", output.getvalue())

    def test_manual_deploy_rejects_ineligible_pr_before_build(self):
        import copy
        cases = [("closed", {"state": "closed"}, None),
                 ("author", {"user": {"login": "stranger"}}, None),
                 ("label", {"labels": []}, None),
                 ("retired", {}, {"status": "retired", "expiry": "2099-01-01T00:00:00+00:00"}),
                 ("expired", {}, {"status": "deployed", "expiry": "2000-01-01T00:00:00+00:00"})]
        for name, changes, prior in cases:
            pr = {**copy.deepcopy(self.pr), **changes}
            with self.subTest(name=name), patch.object(c, "run", return_value="sha256:" + "1" * 64), \
                 patch.object(c, "api", return_value=pr), patch.object(c, "probe"), patch.object(self.control, "compose") as compose:
                with self.assertRaises(ValueError):
                    self.control.deploy(pr, prior, activate=False)
                compose.assert_not_called()

    def test_activation_rechecks_eligibility_after_build(self):
        closed = {**self.pr, "state": "closed"}
        with patch.object(c, "run", return_value="sha256:" + "1" * 64), \
             patch.object(self.control, "prepare_source", return_value=self.control.root / "fixture-source"), \
             patch.object(c, "api", return_value=closed), patch.object(self.control, "compose") as compose:
            with self.assertRaises(RuntimeError):
                self.control.deploy(self.pr, None)
        self.assertFalse(any("up" in call.args for call in compose.call_args_list))

    def test_blocked_failure_outbox_retries_without_rebuilding(self):
        self.control.config.update(publish_enabled=True, notifications_enabled=True)
        record = {"sha": self.pr["head"]["sha"], "status": "failed", "stage": "blocked",
                  "expiry": (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=1)).isoformat()}
        self.control.state["previews"]["13"] = record
        with patch.object(self.control, "notify", side_effect=c.DeliveryUnsent()):
            self.control.notify_once(record, record["sha"], "fixture", failure=True)
        restarted = c.Controller(self.control.config)
        record = restarted.state["previews"]["13"]
        record["failureNotificationNextAttempt"] = 0
        with patch.object(c, "api", return_value=self.pr), patch.object(c, "run", return_value="[[]]"), \
             patch.object(restarted, "deploy") as deploy, patch.object(restarted, "notify", side_effect=c.DeliveryUnsent()) as send:
            restarted.poll()
            record["failureNotificationNextAttempt"] = 0
            restarted.poll()
            restarted.poll()
        self.assertEqual(send.call_count, 2)
        deploy.assert_not_called()
        self.assertEqual(record["failureNotificationState"], "blocked")

    def test_failure_delivery_reconciliation_never_retries_deployment(self):
        record = {"sha": "a" * 40, "status": "failed", "stage": "blocked",
                  "failureNotificationState": "uncertain", "failureNotificationAttemptSha": "b" * 40}
        self.control.state["previews"]["13"] = record
        with self.assertRaises(ValueError):
            self.control.retry(13)
        with self.assertRaises(ValueError):
            self.control.retry(13, delivery="unsent", notification_type="success")
        self.control.retry(13, delivery="sent", notification_type="failure")
        self.assertEqual(record["lastFailureNotified"], "b" * 40)
        self.assertEqual(record["stage"], "blocked")
        record["failureNotificationState"] = "uncertain"
        self.control.retry(13, delivery="unsent", notification_type="failure")
        self.assertEqual(record["failureNotificationState"], "retry_wait")
        self.assertEqual(record["stage"], "blocked")
        with patch.object(self.control, "notify", return_value={"success": True}) as send:
            self.control.process_outbox()
            self.control.process_outbox()
        self.assertEqual(send.call_count, 0)  # Publication remains disabled.
        self.control.config.update(publish_enabled=True, notifications_enabled=True)
        with patch.object(self.control, "notify", return_value={"success": True}) as send:
            self.control.process_outbox()
            self.control.process_outbox()
        self.assertEqual(send.call_count, 1)

    def test_renewal_cli_preserves_media_settings_and_explicit_options(self):
        import enroll
        import sys
        config_path = self.base / "operator.json"
        settings = {"platform": "project", "verification": "media", "provider": "youtube",
                    "smoke_url": "https://www.youtube.com/watch?v=jNQXAC9IVRw", "image_kind": "thumbnail"}
        self.control.config["previews"]["13"] = settings
        self.control.state["previews"]["13"] = {"status": "retired", "expiry": "2000-01-01T00:00:00+00:00", "host": "preview.example", "sha": "a" * 40}
        self.control.save()
        config_path.write_text(json.dumps(self.control.config))
        with patch.object(enroll, "PLATFORM", self.base), patch.object(enroll, "api", return_value=self.pr), patch.object(enroll, "run"):
            with patch.object(sys, "argv", ["enroll", "--config", str(config_path), "--pr", "13", "--renew"]):
                enroll.main()
            self.assertEqual(json.loads(config_path.read_text())["previews"]["13"], settings)
            with patch.object(sys, "argv", ["enroll", "--config", str(config_path), "--pr", "13", "--verification", "general", "--provider", "youtube"]):
                enroll.main()
            self.assertEqual(json.loads(config_path.read_text())["previews"]["13"]["verification"], "general")

    def test_project_media_profile_checks_youtube_and_image_bytes(self):
        from email.message import Message
        settings = c.preview_settings({"previews": {"13": {"platform": "project", "verification": "media", "provider": "youtube"}}}, 13)
        extraction = io.BytesIO(json.dumps({"platform": "youtube", "assets": [{"id": "fixture", "kind": "thumbnail"}]}).encode())
        image = io.BytesIO(b"image-fixture")
        image.headers = Message()
        image.headers["Content-Type"] = "image/png"
        with patch.object(c.urllib.request, "urlopen", side_effect=[extraction, image]) as request:
            c.media_probe("https://preview.example", "fixture", settings)
        self.assertEqual(request.call_count, 2)
        self.assertTrue(image.closed)
        with self.assertRaises(ValueError):
            c.preview_settings({"previews": {"13": {"platform": "project", "verification": "media", "provider": "untrusted"}}}, 13)

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.base = Path(self.tmp.name).resolve()
        self.platform = patch.object(c, "PLATFORM", self.base)
        self.platform.start()
        self.addCleanup(self.platform.stop)
        self.control = c.Controller({"root": str(self.base / "apps/media-extractor"),
                                     "allowed_prs": [13], "feedback_since": "2026-01-01T00:00:00Z",
                                     "previews": {"13": {"platform": "project"}}})
        self.pr = {"number": 13, "state": "open", "user": {"login": c.OWNER},
                   "labels": [{"name": c.LABEL}], "head": {"sha": "a" * 40,
                   "ref": "shared/preview-review-loop", "repo": {"full_name": c.REPO}}}

    def test_same_sha_candidate_cannot_replace_active_rollback_image(self):
        for interrupt in (False, True):
            with self.subTest(interrupt=interrupt), patch.object(c, "run", return_value="sha256:" + "1" * 64), \
                 patch.object(self.control, "prepare_source", return_value=self.control.root / "fixture-source"), \
                 patch.object(c, "api", return_value=self.pr), patch.object(c, "probe"), \
                 patch.object(self.control, "compose"):
                active = self.control.deploy(self.pr, None)
                original = Path(active["envFile"]).read_text()
                def inspected(args, **kwargs):
                    if interrupt and "inspect" in args:
                        raise KeyboardInterrupt()
                    return "sha256:" + "2" * 64
                with patch.object(c, "run", side_effect=inspected,
                                  return_value="sha256:" + "2" * 64):
                    try:
                        candidate = self.control.deploy(self.pr, active, activate=False)
                    except KeyboardInterrupt:
                        candidate = self.control.state["previews"]["13"]
                self.assertEqual(Path(active["envFile"]).read_text(), original)
                self.assertNotEqual(candidate["envFile"], active["envFile"])
                self.assertEqual(candidate["rollback"]["envFile"], active["envFile"])
                attempts = [a for a in self.control.state["artifacts"] if a.get("envFile") in {active["envFile"], candidate["envFile"]}]
                self.assertEqual(len(attempts), 2)
                self.assertEqual(next(a for a in attempts if a["envFile"] == active["envFile"])["image"], "sha256:" + "1" * 64)
                restarted = c.Controller(self.control.config)
                with patch.object(restarted, "compose") as compose:
                    if interrupt:
                        restarted.recover()
                    else:
                        restarted.rollback(13)
                self.assertEqual(compose.call_args.args[0]["envFile"], active["envFile"])
                self.assertIn("PREVIEW_IMAGE=sha256:" + "1" * 64, Path(compose.call_args.args[0]["envFile"]).read_text())
