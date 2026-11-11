"""Bounded controller regressions; runtime integration only invokes --help."""
import importlib.util
import json
import os
import contextlib
import io
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("correction_controller", Path(__file__).with_name("controller.py"))
c = importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)


class LauncherTests(unittest.TestCase):
    def test_builder_resolves_owner_each_time_and_keeps_arguments_out_of_code(self):
        env = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1"}
        with patch.object(c, "run", return_value=json.dumps(["/usr/bin/python3"])) as resolve:
            command = c.private_notify_command(["--target", "synthetic-argument"], env)
            c.private_notify_command(["--help"], env)
        self.assertEqual(resolve.call_count, 2)
        self.assertEqual(resolve.call_args.args[0], [c.HERMES, "--print-runtime-command"])
        self.assertEqual(command[:4], ["/usr/bin/python3", "-I", "-B", "-c"])
        self.assertEqual(command[5:], [str(c.HERMES_ROOT), str(c.TRUSTED / "private_notify.py"), "--target", "synthetic-argument"])
        self.assertNotIn("synthetic-argument", command[4])
        self.assertNotIn(str(c.TRUSTED), command[4])
        for value in [[], ["relative/python"], ["/no-such-owner/python"], {}, [None]]:
            with self.subTest(value=value), patch.object(c, "run", return_value=json.dumps(value)):
                with self.assertRaises(c.CommandFailure):
                    c.private_notify_command(["--help"], env)

    def test_actual_runtime_bridge_help_without_message(self):
        # This is a live installed-runtime probe, not a portable fixture. CI has
        # no mac13 Hermes installation; the mocked builder tests still run there.
        if not Path(c.HERMES).is_file() or not c.HERMES_ROOT.is_dir():
            self.skipTest("mac13 installed-Hermes runtime probe")
        env = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1"}
        command = c.private_notify_command(["--help"], env)
        result = subprocess.run(command, stdin=subprocess.DEVNULL, capture_output=True,
                                text=True, timeout=60, env=env, cwd=c.TRUSTED)
        # Do not include runtime output in assertion diagnostics.
        self.assertTrue(result.returncode == 0)
        self.assertTrue("--target" in result.stdout and "usage:" in result.stdout)
        self.assertTrue(not result.stderr)


class PollTests(unittest.TestCase):
    def setup_control(self, temporary, **flags):
        root = Path(temporary).resolve() / "apps/media-extractor"
        root.mkdir(parents=True)
        control = c.Controller({"root": str(root), "allowed_prs": [13],
                                "feedback_since": "2026-01-01", **flags})
        pr = {"number": 13, "state": "open", "html_url": "https://example.test/pr",
              "user": {"login": c.OWNER}, "labels": [{"name": c.LABEL}],
              "head": {"sha": "a" * 40, "repo": {"full_name": c.REPO}}}
        # Source integrity has separate real-Git regressions; these fixtures model build/delivery.
        source = patch.object(control, "prepare_source", return_value=root / "fixture-source")
        source.start()
        self.addCleanup(source.stop)
        return control, pr

    def test_poll_flag_matrix_gates_publication_and_all_notifications(self):
        for publish in [False, True]:
            for notifications in [False, True]:
                for healthy in [False, True]:
                    with self.subTest(publish=publish, notifications=notifications, healthy=healthy), \
                         tempfile.TemporaryDirectory() as temporary, patch.object(c, "PLATFORM", Path(temporary).resolve()):
                        control, pr = self.setup_control(temporary, publish_enabled=publish, notifications_enabled=notifications)
                        def compose(record, *args):
                            if not healthy and "build" in args:
                                raise c.CommandFailure("compose", 1)
                        with patch.object(c, "api", return_value=pr), patch.object(c, "checked", return_value=True), \
                             patch.object(c, "run", side_effect=lambda args, **kwargs: "sha256:" + "c" * 64 if "inspect" in args else "[[]]") as run, patch.object(c, "probe"), \
                             patch.object(c, "media_probe"), patch.object(control, "compose", side_effect=compose), \
                             patch.object(control, "publish_ready", wraps=control.publish_ready) as publication, \
                             patch.object(control, "notify", return_value={"success": True}) as notify, \
                             contextlib.redirect_stdout(io.StringIO()):
                            control.poll()
                            control.poll()
                        enabled = publish and notifications
                        self.assertEqual(notify.call_count, int(enabled))
                        self.assertEqual(publication.call_count, int(enabled and healthy))
                        writes = [call for call in run.call_args_list if "--method" in call.args[0]]
                        self.assertEqual(len(writes), int(enabled and healthy))

    def test_publish_ready_itself_requires_both_flags(self):
        with tempfile.TemporaryDirectory() as temporary, patch.object(c, "PLATFORM", Path(temporary).resolve()):
            control, pr = self.setup_control(temporary, publish_enabled=True, notifications_enabled=False)
            (control.root / "state").mkdir()
            with patch.object(c, "run", side_effect=lambda args, **kwargs: "sha256:" + "c" * 64 if "inspect" in args else "[[]]") as run:
                control.publish_ready(pr, {"sha": "a" * 40, "host": "preview.example", "expiry": "future"}, {"label": "YouTube"})
            run.assert_not_called()

    def test_failed_deploy_retry_retains_sent_or_ambiguous_failure_attempt(self):
        for ambiguous in [False, True]:
            with self.subTest(ambiguous=ambiguous), tempfile.TemporaryDirectory() as temporary, \
                 patch.object(c, "PLATFORM", Path(temporary).resolve()):
                control, pr = self.setup_control(temporary, notifications_enabled=True, publish_enabled=True)
                receipt = {"success": True, "target": "synthetic", "message_id": "1730000000.123456"}
                def failed_build(record, *args):
                    if "build" in args:
                        raise c.CommandFailure("compose", 1)
                with patch.object(c, "api", return_value=pr), patch.object(c, "checked", return_value=True), \
                     patch.object(c, "run", side_effect=lambda args, **kwargs: "sha256:" + "c" * 64 if "inspect" in args else "[[]]"), patch.object(c, "probe"), patch.object(c, "media_probe"), \
                     patch.object(control, "compose", side_effect=failed_build), \
                     patch.object(control, "publish_ready"), \
                     patch.object(control, "notify", side_effect=RuntimeError("synthetic") if ambiguous else None,
                                  return_value=receipt) as notify, contextlib.redirect_stdout(io.StringIO()):
                    # Exercise actual deploy replacement twice, including durable reload.
                    control.poll()
                    control.state = json.loads(control.state_path.read_text())
                    control.poll()
                    self.assertEqual(notify.call_count, 1)
                    record = control.state["previews"]["13"]
                    self.assertEqual(json.loads(control.state_path.read_text())["previews"]["13"]["status"], "failed")
                    self.assertEqual(record["failureNotificationAttemptSha"], "a" * 40)
                    self.assertEqual(record["failureNotificationState"], "uncertain" if ambiguous else "sent")
                    if not ambiguous:
                        self.assertEqual(record["failureNotificationReceipt"], receipt)
                    # A new healthy revision has its own ready event.
                    pr["head"]["sha"] = "b" * 40
                    notify.side_effect = None
                    with patch.object(control, "compose"):
                        control.poll()
                        control.poll()
                    self.assertEqual(notify.call_count, 2)
                    self.assertEqual(control.state["previews"]["13"]["notificationState"], "sent")

    def test_redeploy_preserves_ready_attempt_and_receipt(self):
        with tempfile.TemporaryDirectory() as temporary, patch.object(c, "PLATFORM", Path(temporary).resolve()):
            control, pr = self.setup_control(temporary)
            prior = {"sha": "a" * 40, "host": "preview.example", "expiry": "2099-01-01T00:00:00+00:00",
                     "status": "failed", "notificationAttemptSha": "a" * 40,
                     "notificationState": "failed", "notificationReceipt": {"success": True}}
            with patch.object(c, "run", return_value="sha256:" + "c" * 64), patch.object(c, "api", return_value=pr), patch.object(c, "probe"), \
                 patch.object(c, "media_probe"), patch.object(control, "compose"):
                record = control.deploy(pr, prior)
            for key in ["notificationAttemptSha", "notificationState", "notificationReceipt"]:
                self.assertEqual(record.get(key), prior[key])


if __name__ == "__main__":
    unittest.main()
