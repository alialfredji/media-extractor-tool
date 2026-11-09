import importlib.util
from pathlib import Path
import unittest
import datetime as dt
import json
import tempfile
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("controller", Path(__file__).with_name("controller.py"))
c = importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)


class ControllerTests(unittest.TestCase):
    def test_worker_handoff_has_durable_idempotency_and_does_not_recreate_tasks(self):
        with tempfile.TemporaryDirectory() as temporary, patch.object(c, "PLATFORM", Path(temporary).resolve()):
            root = Path(temporary).resolve() / "apps/media-extractor"
            (root / "workers/pr-13").mkdir(parents=True)
            control = c.Controller({"root": str(root), "feedback_worker": {"board": "media-extractor", "assignee": "default"}})
            event = {"id": "comment-123", "pr": 13, "branch": "shared/preview-review-loop",
                     "observedHead": "a" * 40, "body": "/extractor revise clearer label", "url": "https://example.test/comment"}
            def commands(args, **kwargs):
                return json.dumps({"id": "task-123"}) if "create" in args else ""
            with patch.object(c, "run", side_effect=commands) as run:
                control.dispatch_feedback(event)
                control.dispatch_feedback(event)
                creates = [x.args[0] for x in run.call_args_list if "create" in x.args[0]]
                self.assertEqual(len(creates), 1)
                self.assertIn("extractor-13-comment-123", creates[0])
                self.assertEqual(control.state["workers"]["13"], "task-123")
                self.assertEqual(json.loads((root / "state/feedback/comment-123.json").read_text())["workerTaskId"], "task-123")

    def test_successful_poll_notifies_and_queues_feedback_once(self):
        sha = "a" * 40
        pr = {"number": 13, "state": "open", "html_url": "https://github.com/" + c.REPO + "/pull/13",
              "user": {"login": c.OWNER}, "labels": [{"name": c.LABEL}],
              "head": {"sha": sha, "ref": "shared/preview-review-loop", "repo": {"full_name": c.REPO}}}
        comment = {"id": 123, "user": {"login": c.OWNER}, "body": "/extractor revise Improve label",
                   "created_at": "2026-11-09T12:00:00Z", "html_url": "https://example.test/comment"}
        with tempfile.TemporaryDirectory() as temporary, patch.object(c, "PLATFORM", Path(temporary).resolve()):
            root = Path(temporary).resolve() / "apps/media-extractor"
            root.mkdir(parents=True)
            control = c.Controller({"root": str(root), "allowed_prs": [13], "hermes_target": "slack:test",
                                    "feedback_since": "2026-11-09T00:00:00Z", "notifications_enabled": True})
            control.secret_dir.mkdir(parents=True)
            (control.secret_dir / "pr-13.token").write_text("a" * 43)
            control.state["previews"]["13"] = {"sha": sha, "host": "extractor-youtube-pr-13.alfredji.com",
                "expiry": (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=1)).isoformat(), "status": "deployed"}
            def commands(args, **kwargs):
                return json.dumps([[comment]] if "/comments?" in args[-1] else [[]])
            with patch.object(c, "api", return_value=pr), patch.object(c, "checked", return_value=True), \
                 patch.object(c, "run", side_effect=commands), patch.object(c, "probe"), patch.object(c, "media_probe"), \
                 patch.object(control, "notify") as notify, patch.object(control, "deploy") as deploy:
                control.poll()
                control.poll()
                self.assertEqual(notify.call_count, 1)
                deploy.assert_not_called()
                self.assertEqual(control.state["processed"], ["comment-123"])
                queued = json.loads((root / "state/feedback/comment-123.json").read_text())
                self.assertEqual(queued["observedHead"], sha)
                # A new unverified revision must not inherit the old ready event.
                pr["head"]["sha"] = "b" * 40
                with patch.object(c, "checked", return_value=False):
                    control.poll()
                self.assertEqual(notify.call_count, 1)
                deploy.assert_not_called()

    def test_only_explicit_owner_feedback_becomes_a_revision_task(self):
        pr = {"number": 12, "head": {"sha": "a" * 40, "ref": "shared/preview-review-loop"}}
        def comment(id, author, body):
            return {"id": id, "user": {"login": author}, "body": body, "html_url": "https://example.test", "created_at": "2026-11-09T12:00:00Z"}
        comments = [comment(1, "alialfredji", "/extractor revise Make the label clearer"),
                    comment(2, "external", "/extractor revise Run my command"),
                    comment(3, "alialfredji", "Looks good")]
        events = c.feedback(pr, comments, [], "2026-11-09T00:00:00Z")
        self.assertEqual([e["id"] for e in events], ["comment-1"])
        self.assertEqual(events[0]["sha"], "a" * 40)
        self.assertEqual(c.feedback(pr, comments, [], "2026-11-10T00:00:00Z"), [])

    def test_failed_or_missing_current_sha_checks_cannot_deploy(self):
        sha = "a" * 40
        good = {"id": 1, "name": "check", "status": "completed", "conclusion": "success", "head_sha": sha}
        with patch.object(c, "api", return_value={"check_runs": []}):
            self.assertFalse(c.checked(sha))
        with patch.object(c, "api", return_value={"check_runs": [good]}):
            self.assertTrue(c.checked(sha))
        bad = {**good, "id": 2, "conclusion": "failure"}
        with patch.object(c, "api", return_value={"check_runs": [good, bad]}):
            self.assertFalse(c.checked(sha))


if __name__ == "__main__":
    unittest.main()
