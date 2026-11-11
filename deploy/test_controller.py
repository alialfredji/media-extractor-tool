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
    def test_notification_failure_never_logs_private_output(self):
        with tempfile.TemporaryDirectory() as temporary, patch.object(c, "PLATFORM", Path(temporary).resolve()):
            root = Path(temporary).resolve() / "apps/media-extractor"
            (root / "state").mkdir(parents=True)
            control = c.Controller({"root": str(root), "hermes_target": "slack:D0CB18KLQJ2"})
            message = "sensitive-fixture-marker"
            result = c.subprocess.CompletedProcess([], 1, stdout=message, stderr=message)
            with patch.object(c.subprocess, "run", return_value=result):
                with self.assertRaises(RuntimeError):
                    control.notify(message)
            self.assertFalse((root / "state/last-command-error.log").exists())
            self.assertEqual(list((root / "state").glob("*.message")), [])

    def test_worker_handoff_has_durable_idempotency_and_does_not_recreate_tasks(self):
        with tempfile.TemporaryDirectory() as temporary, patch.object(c, "PLATFORM", Path(temporary).resolve()):
            root = Path(temporary).resolve() / "apps/media-extractor"
            (root / "workers/pr-13").mkdir(parents=True)
            control = c.Controller({"root": str(root), "feedback_worker": {"board": "media-extractor", "assignee": "default"}})
            event = {"id": "comment-123", "pr": 13, "branch": "shared/preview-review-loop",
                     "observedHead": "a" * 40, "body": "/extractor revise clearer label", "url": "https://example.test/comment", "status": "queued"}
            def commands(args, **kwargs):
                return json.dumps({"id": "task-123"}) if "create" in args else json.dumps({"task": {"id": "task-123", "status": "ready"}})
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
            control = c.Controller({"root": str(root), "allowed_prs": [13], "hermes_target": "slack:D0CB18KLQJ2",
                                    "feedback_since": "2026-11-09T00:00:00Z", "notifications_enabled": True, "publish_enabled": True})
            control.secret_dir.mkdir(parents=True)
            (control.secret_dir / "pr-13.token").write_text("a" * 43)
            control.state["previews"]["13"] = {"sha": sha, "host": "extractor-youtube-pr-13.alfredji.com",
                "expiry": (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=1)).isoformat(), "status": "deployed"}
            def commands(args, **kwargs):
                return json.dumps([[comment]] if "/comments?" in args[-1] else [[]])
            with patch.object(c, "api", return_value=pr), patch.object(c, "checked", return_value=True), \
                 patch.object(c, "run", side_effect=commands), patch.object(c, "probe"), patch.object(c, "media_probe"), \
                 patch.object(control, "publish_ready"), patch.object(control, "notify", return_value={"success": True, "target": "slack:D0CB18KLQJ2"}) as notify, patch.object(control, "deploy") as deploy:
                control.poll()
                control.poll()
                self.assertEqual(notify.call_count, 1)
                message = notify.call_args.args[0]
                # Boolean assertions keep credential-bearing strings out of failure output.
                self.assertTrue(("https://" + control.state["previews"]["13"]["host"] + "/#access=" + "a" * 43) in message)
                self.assertFalse("password" in message)
                deploy.assert_not_called()
                self.assertEqual(control.state["processed"], ["comment-123"])
                queued = json.loads((root / "state/feedback/comment-123.json").read_text())
                self.assertEqual(queued["observedHead"], sha)
                # Feedback recorded before bridge activation must still reach a worker.
                control.config["feedback_worker"] = {"board": "media-extractor", "assignee": "default"}
                with patch.object(control, "dispatch_feedback") as dispatch:
                    control.poll()
                    dispatch.assert_called_once()
                    queued["status"] = "completed"
                    c.atomic(root / "state/feedback/comment-123.json", queued)
                    control.poll()
                    dispatch.assert_called_once()
                # A new unverified revision must not inherit the old ready event.
                pr["head"]["sha"] = "b" * 40
                with patch.object(c, "checked", return_value=False):
                    control.poll()
                self.assertEqual(notify.call_count, 1)
                deploy.assert_not_called()

    def test_rebuild_preserves_absolute_expiry_and_secret(self):
        with tempfile.TemporaryDirectory() as temporary, patch.object(c, "PLATFORM", Path(temporary).resolve()):
            root = Path(temporary).resolve() / "apps/media-extractor"
            root.mkdir(parents=True)
            control = c.Controller({"root": str(root)})
            control.secret_dir.mkdir(parents=True)
            secret = control.secret_dir / "pr-13.token"
            secret.write_text("a" * 43)
            expiry = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=1)).isoformat()
            prior = {"host": "preview.example", "expiry": expiry, "status": "renewing", "sha": "a" * 40}
            pr = {"number": 13, "state": "open", "user": {"login": c.OWNER}, "labels": [{"name": c.LABEL}], "head": {"sha": "b" * 40, "repo": {"full_name": c.REPO}}}
            control.config["allowed_prs"] = [13]
            with patch.object(c, "run", return_value="sha256:" + "c" * 64), patch.object(c, "probe"), patch.object(c, "media_probe"), patch.object(c, "api", return_value=pr), patch.object(control, "prepare_source", return_value=control.root / "fixture-source"), patch.object(control, "compose"):
                record = control.deploy(pr, prior)
            self.assertEqual(record["expiry"], expiry)
            self.assertTrue(secret.read_text() == "a" * 43)
            self.assertIn("PREVIEW_EXPIRES_AT=" + expiry, Path(record["envFile"]).read_text())
            # A normal later head preserves credentials and the rollback expiry.
            pr["head"]["sha"] = "c" * 40
            with patch.object(c, "run", return_value="sha256:" + "c" * 64), patch.object(c, "probe"), patch.object(c, "media_probe"), patch.object(c, "api", return_value=pr), patch.object(control, "prepare_source", return_value=control.root / "fixture-source"), patch.object(control, "compose"):
                rebuilt = control.deploy(pr, record)
            self.assertEqual(rebuilt["expiry"], expiry)
            self.assertEqual(rebuilt["rollback"]["expiry"], expiry)
            self.assertTrue(secret.read_text() == "a" * 43)

    def test_platform_settings_require_a_real_sample_and_preserve_youtube_defaults(self):
        self.assertEqual(c.preview_settings({}, 13)["platform"], "youtube")
        with self.assertRaises(ValueError):
            c.preview_settings({"previews": {"17": {"platform": "linkedin"}}}, 17)
        settings = c.preview_settings({"previews": {"17": {"platform": "linkedin", "label": "LinkedIn",
                    "smoke_url": "https://www.linkedin.com/posts/example"}}}, 17)
        self.assertEqual(settings["label"], "LinkedIn")
        self.assertEqual(settings["image_kind"], "image")

    def test_ready_comment_updates_existing_marker_and_deduplicates_revision(self):
        with tempfile.TemporaryDirectory() as temporary, patch.object(c, "PLATFORM", Path(temporary).resolve()):
            root = Path(temporary).resolve() / "apps/media-extractor"
            (root / "state").mkdir(parents=True)
            control = c.Controller({"root": str(root), "publish_enabled": True, "notifications_enabled": True})
            record = {"sha": "b" * 40, "host": "extractor-linkedin-pr-17.alfredji.com", "expiry": "2026-11-12T12:00:00Z"}
            settings = {"label": "LinkedIn"}
            existing = {"id": 432, "user": {"login": c.OWNER}, "body": "<!-- media-extractor-preview --> old SHA"}
            written = []
            def commands(args, **kwargs):
                if "--input" in args:
                    written.append((args, json.loads(Path(args[-1]).read_text())))
                    return "{}"
                return json.dumps([[existing]])
            with patch.object(c, "run", side_effect=commands):
                control.publish_ready({"number": 17}, record, settings)
                control.publish_ready({"number": 17}, record, settings)
            self.assertEqual(len(written), 1)
            self.assertIn("PATCH", written[0][0])
            self.assertIn("LinkedIn", written[0][1]["body"])
            self.assertIn("b" * 40, written[0][1]["body"])
            self.assertIn("/extractor revise", written[0][1]["body"])
            self.assertFalse("#access=" in written[0][1]["body"])
            self.assertFalse("password" in written[0][1]["body"])

    def test_media_smoke_checks_platform_and_fetches_actual_image(self):
        settings = {"platform": "linkedin", "smoke_url": "https://www.linkedin.com/posts/example", "image_kind": "image"}
        class Reply:
            def __init__(self, data):
                self.data = data
                self.headers = type("Headers", (), {"get_content_type": lambda _: "image/jpeg"})()
            def __enter__(self):
                return self
            def __exit__(self, *args):
                pass
            def read(self, *args):
                return self.data
        extraction = {"platform": "linkedin", "assets": [{"id": "asset-1", "kind": "image"}]}
        with patch.object(c.urllib.request, "urlopen", side_effect=[Reply(json.dumps(extraction).encode()), Reply(b"jpeg-bytes")]) as fetch:
            c.media_probe("https://preview.example", "private", settings)
            self.assertEqual(json.loads(fetch.call_args_list[0].args[0].data)["url"], settings["smoke_url"])
            self.assertTrue(fetch.call_args_list[1].args[0].full_url.endswith("/api/assets/asset-1"))
        with patch.object(c.urllib.request, "urlopen", return_value=Reply(json.dumps({**extraction, "platform": "youtube"}).encode())):
            with self.assertRaisesRegex(RuntimeError, "wrong platform"):
                c.media_probe("https://preview.example", "private", settings)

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
