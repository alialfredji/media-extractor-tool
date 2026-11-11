"""Pure unit red/green checks; no notification or server operations."""
import importlib.util
import io
import json
from pathlib import Path
import unittest
import contextlib
from unittest.mock import Mock, patch

spec = importlib.util.spec_from_file_location("hardening_controller", Path(__file__).with_name("controller.py"))
c = importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)


class HardeningTests(unittest.TestCase):
    def control(self):
        control = c.Controller.__new__(c.Controller)
        control.config = {"hermes_target": "slack:D0CB18KLQJ2"}
        control.root = Path("/unused")
        control.env = {}
        control.state = {"previews": {}, "processed": []}
        control.save = Mock()
        return control

    def test_shared_or_malformed_target_refused_before_message_file(self):
        control = self.control()
        for target in ["slack:C0ANKRRUZ2S", "slack:test", "slack:D123:thread", "slack:D123\n", "slack:U123", "slack:"]:
            control.config["hermes_target"] = target
            with self.subTest(target=target), patch.object(c.tempfile, "mkstemp") as temporary:
                with self.assertRaises(ValueError):
                    control.notify("synthetic confidential body")
                temporary.assert_not_called()

    def test_other_valid_dm_refused_before_runtime_resolution_or_send(self):
        control = self.control()
        control.config["hermes_target"] = "slack:D0CB18KLQJ3"
        with patch.object(c, "private_notify_command", return_value=["synthetic"]) as runtime, \
             patch.object(c, "run", return_value=json.dumps({"success": True, "target": "slack:D0CB18KLQJ3"})) as send:
            with self.assertRaises(ValueError):
                control.notify("synthetic confidential body")
        runtime.assert_not_called()
        send.assert_not_called()

    def test_command_failure_never_persists_raw_output(self):
        result = c.subprocess.CompletedProcess([], 7, stdout="sensitive-marker", stderr="sensitive-marker")
        with patch.object(c.subprocess, "run", return_value=result), patch.object(c.os, "open", return_value=42), patch.object(c.os, "fdopen", return_value=io.StringIO()) as output, patch.object(Path, "is_dir", return_value=True):
            with self.assertRaises(RuntimeError) as error:
                c.run(["unexpected-sensitive-marker", "sensitive-marker"])
            self.assertFalse("sensitive-marker" in str(error.exception))
            output.assert_not_called()

    def test_private_adapter_launch_uses_supported_runtime_and_stdin_with_safe_receipt(self):
        control = self.control()
        body = "confidential-marker"
        with patch.object(c, "private_notify_command", return_value=["/usr/bin/python3", "synthetic-bridge"]) as builder, patch.object(c, "run", return_value=json.dumps({"success": True, "target": "slack:D0CB18KLQJ2", "message_id": "1730000000.123456", "body": body})) as run:
            receipt = control.notify(body)
        command = run.call_args.args[0]
        self.assertEqual(command, builder.return_value)
        self.assertEqual(builder.call_args.args[0], ["--target", "slack:D0CB18KLQJ2", "--approved-target", "slack:D0CB18KLQJ2"])
        self.assertEqual(builder.call_args.args[1]["PYTHONDONTWRITEBYTECODE"], "1")
        self.assertEqual(run.call_args.kwargs["cwd"], c.TRUSTED)
        self.assertTrue(run.call_args.kwargs["input_text"] == body)
        self.assertTrue(body not in " ".join(map(str, command)) + json.dumps(receipt))

    def test_publication_disabled_by_default(self):
        control = self.control()
        with patch.object(c, "run", return_value="[]") as run, patch.object(c.tempfile, "mkstemp", return_value=(42, "unused")), patch.object(c.os, "fdopen", return_value=io.StringIO()), patch.object(c.os, "unlink"):
            control.publish_ready({"number": 13}, {"sha": "a" * 40, "host": "preview.example", "expiry": "future"}, {"label": "YouTube"})
            run.assert_not_called()

    def test_media_smoke_is_inside_rollback_transaction(self):
        control = self.control()
        control.secret_dir = Path("/unused-secret")
        prior = {"sha": "a" * 40, "status": "deployed", "host": "preview.example", "expiry": "2026-11-12T12:00:00+00:00", "envFile": "/old.env", "project": "extractor-pr-13"}
        pr = {"number": 13, "state": "open", "user": {"login": c.OWNER}, "labels": [{"name": c.LABEL}], "head": {"sha": "b" * 40, "repo": {"full_name": c.REPO}}}
        control.config["allowed_prs"] = [13]
        control.compose = Mock()
        with patch.object(control, "prepare_source", return_value=control.root / "fixture-source"), patch.object(Path, "exists", return_value=True), patch.object(Path, "mkdir"), patch.object(Path, "write_text"), patch.object(Path, "chmod"), patch.object(Path, "read_text", return_value="a" * 43), patch.object(c, "run", return_value="sha256:" + "c" * 64), patch.object(c, "api", return_value=pr), patch.object(c, "probe"), patch.object(c, "media_probe", side_effect=RuntimeError("sensitive-marker")):
            with self.assertRaises(RuntimeError):
                control.deploy(pr, prior)
        self.assertEqual(control.state["previews"]["13"]["status"], "failed")
        self.assertTrue(any(call.args[0] is prior or call.args[0].get("sha") == prior["sha"] for call in control.compose.call_args_list))
        self.assertFalse(any("logs" in call.args for call in control.compose.call_args_list))

    def test_notification_failure_is_distinct_and_not_retried_as_deployment_failure(self):
        control = self.control()
        control.secret_dir = Path("/unused-secret")
        control.config.update(allowed_prs=[13], feedback_since="2026-01-01", publish_enabled=True, notifications_enabled=True)
        sha = "a" * 40
        record = {"sha": sha, "host": "preview.example", "expiry": "2099-01-01T00:00:00+00:00", "status": "deployed"}
        control.state["previews"]["13"] = record
        pr = {"number": 13, "state": "open", "user": {"login": c.OWNER}, "labels": [{"name": c.LABEL}], "html_url": "https://example.test/pr", "head": {"sha": sha, "ref": "shared/preview-review-loop", "repo": {"full_name": c.REPO}}}
        control.publish_ready = Mock()
        control.notify = Mock(side_effect=RuntimeError("sensitive-marker"))
        control.deploy = Mock()
        output = io.StringIO()
        import contextlib
        with patch.object(c, "api", return_value=pr), patch.object(c, "checked", return_value=True), patch.object(c, "run", return_value="[[]]"), patch.object(c, "probe"), patch.object(c, "media_probe"), patch.object(Path, "read_text", return_value="a" * 43), contextlib.redirect_stdout(output):
            control.poll()
            control.poll()
        self.assertEqual(control.notify.call_count, 1)
        self.assertEqual(record["status"], "deployed")
        self.assertEqual(record["notificationState"], "uncertain")
        self.assertFalse("sensitive-marker" in output.getvalue())
        control.deploy.assert_not_called()

    def test_worker_completion_race_merges_only_handoff_metadata(self):
        control = self.control()
        control.config["feedback_worker"] = {"board": "media-extractor", "assignee": "default"}
        event = {"id": "comment-123", "pr": 13, "branch": "shared/preview-review-loop", "observedHead": "a" * 40, "url": "https://example.test/comment", "body": "/extractor revise label", "status": "queued"}
        stored = dict(event)
        creates = []
        def commands(args, **kwargs):
            if "create" in args:
                creates.append(args)
                stored.update(status="completed", owner="worker", revisedSha="b" * 40)
                return json.dumps({"id": "task-123"})
            return "{}"
        def atomic(path, value):
            stored.clear()
            stored.update(value)
        with patch.object(Path, "exists", return_value=True), patch.object(Path, "mkdir"), patch.object(Path, "read_text", side_effect=lambda: json.dumps(stored)), patch.object(c.os, "open", return_value=42), patch.object(c.os, "fdopen", return_value=io.StringIO()), patch.object(c, "atomic", side_effect=atomic), patch.object(c, "feedback_lock", side_effect=lambda directory: contextlib.nullcontext(), create=True), patch.object(c, "run", side_effect=commands):
            control.dispatch_feedback(event)
        self.assertEqual(stored["status"], "completed")
        self.assertEqual(stored["owner"], "worker")
        self.assertEqual(stored["revisedSha"], "b" * 40)
        self.assertEqual(stored["workerTaskId"], "task-123")
        self.assertEqual(creates[0][creates[0].index("--completion-contract") + 1], "local-only")
        self.assertNotIn("--parent", creates[0])

    def test_worker_text_scopes_project_guidance_and_requires_codex(self):
        control = self.control()
        control.config["feedback_worker"] = {"board": "media-extractor", "assignee": "default"}
        event = {"id": "comment-123", "pr": 13, "branch": "shared/preview-review-loop", "observedHead": "a" * 40, "url": "https://example.test/comment", "body": "/extractor revise label", "status": "queued", "queueSequence": 1}
        class Buffer(io.StringIO):
            def close(self):
                pass
        body = Buffer()
        with patch.object(Path, "exists", return_value=True), patch.object(Path, "mkdir"), patch.object(Path, "glob", return_value=[]), patch.object(Path, "read_text", return_value=json.dumps(event)), patch.object(c.os, "open", return_value=42), patch.object(c.os, "fdopen", return_value=body), patch.object(c, "atomic"), patch.object(c, "feedback_lock", side_effect=lambda directory: contextlib.nullcontext(), create=True), patch.object(c, "run", return_value=json.dumps({"id":"task-123"})):
            control.dispatch_feedback(event)
        text = body.getvalue()
        for required in ["gpt-6.1-sol", "medium", "Codex CLI", "local-only", "before marking the board task done", "not a container security sandbox", "Do not execute PR controller", "scoped guidance", "dirty"]:
            self.assertIn(required, text)

    def test_blocked_predecessor_reports_recovery_without_spawning_or_parent_dependency(self):
        control = self.control()
        control.config["feedback_worker"] = {"board": "media-extractor", "assignee": "default"}
        control.state["workers"] = {"13": "task-old"}
        event = {"id": "comment-124", "pr": 13, "branch": "shared/preview-review-loop", "observedHead": "a" * 40, "url": "https://example.test/comment", "body": "/extractor revise label", "status": "queued"}
        old = {**event, "id": "comment-123", "status": "claimed", "workerTaskId": "task-old"}
        def read(path, *args, **kwargs):
            return json.dumps(old if path.name == 'comment-123.json' else event)
        with patch.object(Path, "exists", return_value=True), patch.object(Path, "mkdir"), patch.object(Path, "glob", return_value=[Path('/unused/comment-123.json')]), patch.object(Path, "read_text", new=read), patch.object(c.os, "open", return_value=42), patch.object(c.os, "fdopen", return_value=io.StringIO()), patch.object(c, "atomic"), patch.object(c, "feedback_lock", side_effect=lambda directory: contextlib.nullcontext(), create=True), patch.object(c, "run", return_value=json.dumps({"task":{"id":"task-old","status":"blocked"}})) as run:
            control.dispatch_feedback(event)
        self.assertFalse(any("create" in call.args[0] or "dispatch" in call.args[0] for call in run.call_args_list))
        self.assertEqual(control.state["feedbackBlocked"]["13"]["reason"], "manual_recovery_required")

    def test_orphaned_previous_board_task_requires_explicit_recovery(self):
        control = self.control()
        control.config["feedback_worker"] = {"board": "media-extractor", "assignee": "default"}
        control.state["workers"] = {"13": "task-missing"}
        event = {"id": "comment-124", "pr": 13, "branch": "shared/preview-review-loop", "observedHead": "a" * 40, "url": "https://example.test/comment", "body": "/extractor revise label", "status": "queued", "queueSequence": 2}
        with patch.object(Path, "exists", return_value=True), patch.object(Path, "mkdir"), patch.object(Path, "glob", return_value=[]), patch.object(Path, "read_text", return_value=json.dumps(event)), patch.object(c.os, "open", return_value=42), patch.object(c.os, "fdopen", return_value=io.StringIO()), patch.object(c, "atomic"), patch.object(c, "feedback_lock", side_effect=lambda directory: contextlib.nullcontext()), patch.object(c, "run", return_value=json.dumps({"id":"task-new"})) as run:
            control.dispatch_feedback(event)
        self.assertFalse(any("create" in call.args[0] for call in run.call_args_list))
        self.assertEqual(control.state["feedbackBlocked"]["13"]["reason"], "manual_recovery_required")

    def test_next_task_requires_both_durable_completion_and_terminal_board(self):
        for durable, board, allowed in [("claimed", "done", False), ("completed", "running", False), ("completed", "done", True)]:
            with self.subTest(durable=durable, board=board):
                control = self.control()
                control.config["feedback_worker"] = {"board": "media-extractor", "assignee": "default"}
                control.state["workers"] = {"13": "task-old"}
                event = {"id": "comment-124", "pr": 13, "branch": "shared/preview-review-loop", "observedHead": "a" * 40, "url": "https://example.test/comment", "body": "/extractor revise label", "status": "queued", "queueSequence": 2}
                old = {**event, "id": "comment-123", "queueSequence": 1, "status": durable, "workerTaskId": "task-old"}
                def read(path, *args, **kwargs):
                    return json.dumps(old if path.name == "comment-123.json" else event)
                with patch.object(Path, "exists", return_value=True), patch.object(Path, "mkdir"), patch.object(Path, "glob", return_value=[Path('/unused/comment-123.json')]), patch.object(Path, "read_text", new=read), patch.object(c.os, "open", return_value=42), patch.object(c.os, "fdopen", return_value=io.StringIO()), patch.object(c, "atomic"), patch.object(c, "feedback_lock", side_effect=lambda directory: contextlib.nullcontext()), patch.object(control, "board_status", side_effect=lambda identifier: board if identifier == "task-old" else "ready"), patch.object(c, "run", return_value=json.dumps({"id":"task-new"})) as run:
                    control.dispatch_feedback(event)
                creates = [call.args[0] for call in run.call_args_list if "create" in call.args[0]]
                self.assertEqual(bool(creates), allowed)
                if creates:
                    self.assertNotIn("--parent", creates[0])

    def test_create_before_save_crash_reuses_key_without_git_reset_or_lock_during_spawn(self):
        control = self.control()
        control.config["feedback_worker"] = {"board": "media-extractor", "assignee": "default"}
        event = {"id": "comment-123", "pr": 13, "branch": "shared/preview-review-loop", "observedHead": "a" * 40, "url": "https://example.test/comment", "body": "/extractor revise label", "status": "queued", "queueSequence": 1}
        stored, registry, locked = dict(event), {}, []
        first = [True]
        @contextlib.contextmanager
        def lock(directory):
            locked.append(True)
            try:
                yield
            finally:
                locked.pop()
        def atomic(path, value):
            if first[0]:
                first[0] = False
                raise OSError("simulated handoff save crash")
            stored.clear()
            stored.update(value)
        def command(args, **kwargs):
            self.assertFalse(bool(locked))
            self.assertNotIn("git", args)
            if "create" in args:
                key = args[args.index("--idempotency-key") + 1]
                registry.setdefault(key, "task-123")
                return json.dumps({"id": registry[key]})
            return "{}"
        class Buffer(io.StringIO):
            def close(self):
                pass
        with patch.object(Path, "exists", return_value=True), patch.object(Path, "mkdir"), patch.object(Path, "glob", return_value=[]), patch.object(Path, "read_text", side_effect=lambda: json.dumps(stored)), patch.object(c.os, "open", return_value=42), patch.object(c.os, "fdopen", side_effect=lambda *args: Buffer()), patch.object(c, "atomic", side_effect=atomic), patch.object(c, "feedback_lock", side_effect=lock), patch.object(control, "board_status", return_value="ready"), patch.object(c, "run", side_effect=command):
            with self.assertRaises(OSError):
                control.dispatch_feedback(event)
            control.dispatch_feedback(event)
        self.assertEqual(len(registry), 1)
        self.assertEqual(stored["workerTaskId"], "task-123")
        self.assertEqual(stored["status"], "queued")

    def test_legacy_queue_is_ordered_once_without_mutating_lifecycle(self):
        control = self.control()
        base = {"pr": 13, "status": "queued", "branch": "shared/preview-review-loop"}
        records = {"comment-123.json": {**base, "id": "comment-123"}, "comment-124.json": {**base, "id": "comment-124"}}
        def read(path, *args, **kwargs):
            return json.dumps(records[path.name])
        def atomic(path, value):
            records[path.name] = dict(value)
        with patch.object(Path, "exists", return_value=True), patch.object(Path, "glob", return_value=[Path('/unused/comment-124.json'), Path('/unused/comment-123.json')]), patch.object(Path, "read_text", new=read), patch.object(c, "atomic", side_effect=atomic), patch.object(c, "feedback_lock", side_effect=lambda directory: contextlib.nullcontext()):
            current = control.queue_feedback(records["comment-123.json"])
        self.assertTrue(current["queueSequence"] < records["comment-124.json"].get("queueSequence", 0))
        self.assertTrue(all(row["status"] == "queued" for row in records.values()))

    def test_blocked_current_card_reports_once_without_automatic_retry(self):
        control = self.control()
        control.config["feedback_worker"] = {"board": "media-extractor", "assignee": "default"}
        event = {"id": "comment-123", "pr": 13, "branch": "shared/preview-review-loop", "status": "claimed", "workerTaskId": "task-123", "queueSequence": 1}
        output = io.StringIO()
        with patch.object(Path, "exists", return_value=True), patch.object(Path, "glob", return_value=[]), patch.object(Path, "read_text", return_value=json.dumps(event)), patch.object(c, "feedback_lock", side_effect=lambda directory: contextlib.nullcontext()), patch.object(control, "board_status", return_value="blocked"), patch.object(c, "run") as run, contextlib.redirect_stdout(output):
            control.dispatch_feedback(event)
            control.dispatch_feedback(event)
        run.assert_not_called()
        self.assertEqual(output.getvalue().count("feedback blocked"), 1)


if __name__ == "__main__":
    unittest.main()
