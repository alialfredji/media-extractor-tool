import datetime as dt
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import controller as c


class LifecycleTests(unittest.TestCase):
    def test_failed_build_does_not_restart_the_healthy_runtime(self):
        with tempfile.TemporaryDirectory() as temporary, patch.object(c, "PLATFORM", Path(temporary).resolve()):
            control = c.Controller({"root": str(Path(temporary).resolve() / "apps/media-extractor")})
            prior = {"sha": "a" * 40, "status": "deployed", "host": "preview.example", "envFile": "fixture", "project": "extractor-pr-13", "expiry": "2026-11-12T12:00:00+00:00"}
            pr = {"number": 13, "state": "open", "user": {"login": c.OWNER}, "labels": [{"name": c.LABEL}], "head": {"sha": "b" * 40, "repo": {"full_name": c.REPO}}}
            control.config["allowed_prs"] = [13]
            def compose(record, *args):
                if "build" in args:
                    raise c.CommandFailure("compose", 1)
            with patch.object(c, "run"), patch.object(c, "probe"), patch.object(control, "prepare_source", return_value=control.root / "fixture-source"), patch.object(control, "compose", side_effect=compose) as commands:
                with self.assertRaises(RuntimeError):
                    control.deploy(pr, prior)
            self.assertFalse(any("up" in call.args or "down" in call.args for call in commands.call_args_list))
            self.assertEqual(control.state["previews"]["13"]["servingRollback"], prior["sha"])
    def test_interrupted_activation_restores_and_verifies_previous_revision(self):
        with tempfile.TemporaryDirectory() as temporary, patch.object(c, "PLATFORM", Path(temporary).resolve()):
            control = c.Controller({"root": str(Path(temporary).resolve() / "apps/media-extractor")})
            control.secret_dir.mkdir(parents=True)
            (control.secret_dir / "pr-13.token").write_text("fixture")
            previous = {"sha": "a" * 40, "host": "preview.example", "envFile": "fixture", "expiry": "2099-01-01T00:00:00+00:00"}
            record = {"sha": "b" * 40, "status": "deploying", "rollback": previous}
            control.state["previews"]["13"] = record
            control.save()
            restarted = c.Controller(control.config)
            with patch.object(restarted, "compose") as compose, patch.object(c, "probe") as probe:
                restarted.recover()
                restarted.recover()
            self.assertEqual(compose.call_count, 1)
            self.assertEqual(probe.call_args.args[2], previous["sha"])
            self.assertEqual(restarted.state["previews"]["13"]["servingRollback"], previous["sha"])
            self.assertEqual(restarted.state["previews"]["13"]["stage"], "blocked")

    def test_retry_requires_receipt_reconciliation_for_uncertain_delivery(self):
        with tempfile.TemporaryDirectory() as temporary, patch.object(c, "PLATFORM", Path(temporary).resolve()):
            control = c.Controller({"root": str(Path(temporary).resolve() / "apps/media-extractor")})
            control.state["previews"]["13"] = {"sha": "a" * 40, "status": "deployed", "notificationState": "uncertain"}
            with self.assertRaises(ValueError):
                control.retry(13)
            control.retry(13, delivery="unsent")
            self.assertEqual(control.state["previews"]["13"]["notificationState"], "retry_wait")
    def test_general_changes_have_no_provider_dependency(self):
        settings = c.preview_settings({"previews": {"13": {"platform": "project", "verification": "general"}}}, 13)
        self.assertEqual(settings["label"], "Media Extractor")
        with patch.object(c.urllib.request, "urlopen") as request:
            c.media_probe("https://preview.example", "fixture", settings)
        request.assert_not_called()

    def test_ci_rejects_spoofed_check_identity(self):
        sha = "a" * 40
        check = {"id": 1, "name": "check", "head_sha": sha, "status": "completed", "conclusion": "success",
                 "app": {"id": 1}, "check_suite": {"id": 9}}
        with patch.object(c, "CI", {"name": "check", "app_id": 15368, "workflow": ".github/workflows/check.yml"}), patch.object(c, "api", return_value={"check_runs": [check]}):
            self.assertFalse(c.checked(sha))

    def test_definite_unsent_retries_after_restart_but_uncertain_does_not(self):
        with tempfile.TemporaryDirectory() as temporary, patch.object(c, "PLATFORM", Path(temporary).resolve()):
            root = Path(temporary).resolve() / "apps/media-extractor"
            controller = c.Controller({"root": str(root)})
            record = {"sha": "a" * 40}
            controller.state["previews"]["13"] = record
            with patch.object(controller, "notify", side_effect=c.DeliveryUnsent()):
                controller.notify_once(record, record["sha"], "fixture")
            self.assertEqual(record["notificationState"], "retry_wait")
            restarted = c.Controller({"root": str(root)})
            record = restarted.state["previews"]["13"]
            record["notificationNextAttempt"] = 0
            with patch.object(restarted, "notify", return_value={"success": True}) as send:
                restarted.notify_once(record, record["sha"], "fixture")
                restarted.notify_once(record, record["sha"], "fixture")
                self.assertEqual(send.call_count, 1)
            record = {"sha": "b" * 40}
            with patch.object(restarted, "notify", side_effect=TimeoutError()) as send:
                restarted.notify_once(record, record["sha"], "fixture")
                restarted.notify_once(record, record["sha"], "fixture")
                self.assertEqual(send.call_count, 1)
            self.assertEqual(record["notificationState"], "uncertain")

    def test_build_records_immutable_identity_and_never_rebuilds_at_activation(self):
        with tempfile.TemporaryDirectory() as temporary, patch.object(c, "PLATFORM", Path(temporary).resolve()):
            controller = c.Controller({"root": str(Path(temporary).resolve() / "apps/media-extractor"),
                                       "previews": {"13": {"platform": "project", "verification": "general"}}})
            pr = {"number": 13, "state": "open", "user": {"login": c.OWNER}, "labels": [{"name": c.LABEL}], "head": {"sha": "b" * 40, "repo": {"full_name": c.REPO}}}
            controller.config["allowed_prs"] = [13]
            digest = "sha256:" + "c" * 64
            with patch.object(c, "run", return_value=digest), patch.object(c, "api", return_value=pr), \
                 patch.object(c, "probe"), patch.object(controller, "prepare_source", return_value=controller.root / "fixture-source"), patch.object(controller, "compose") as compose:
                record = controller.deploy(pr, None)
            self.assertEqual(record["image"], digest)
            self.assertIn("PREVIEW_IMAGE=" + digest, Path(record["envFile"]).read_text())
            activation = next(call.args for call in compose.call_args_list if "up" in call.args)
            self.assertIn("--no-build", activation)

    def test_retirement_revokes_token_and_retains_tombstone(self):
        with tempfile.TemporaryDirectory() as temporary, patch.object(c, "PLATFORM", Path(temporary).resolve()):
            controller = c.Controller({"root": str(Path(temporary).resolve() / "apps/media-extractor")})
            controller.secret_dir.mkdir(parents=True)
            token = controller.secret_dir / "pr-13.token"
            token.write_text("fixture")
            record = {"sha": "a" * 40, "host": "preview.example", "project": "extractor-pr-13"}
            with patch.object(controller, "prepare_source", return_value=controller.root / "fixture-source"), patch.object(controller, "compose"):
                controller.retire(13, record)
            self.assertFalse(token.exists())
            self.assertEqual(record["status"], "retired")
