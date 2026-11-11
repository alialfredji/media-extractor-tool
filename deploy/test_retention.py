import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import controller as c


class RetentionTests(unittest.TestCase):
    def test_retired_owned_worker_requires_terminal_clean_state(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(c, "PLATFORM", Path(directory).resolve()):
            control = c.Controller({"root": str(Path(directory).resolve() / "apps/media-extractor")})
            path = control.root / "workers/pr-13"
            path.mkdir(parents=True)
            control.state.update(previews={"13": {"status": "retired"}}, workers={"13": "task-13"},
                                 workerWorktrees={"13": {"path": str(path), "branch": "feedback/pr-13"}})
            c.atomic(control.root / "state/feedback/comment-1.json", {"id": "comment-1", "pr": 13, "status": "completed", "revisedSha": "a" * 40, "queueSequence": 1})
            for dirty, diverged in ((True, False), (False, True), (False, False)):
                def commands(args, **kwargs):
                    if "status" in args:
                        return " M work" if dirty else ""
                    if "branch" in args:
                        return "feedback/pr-13"
                    if "rev-parse" in args:
                        return ("b" if diverged else "a") * 40
                    return ""
                with patch.object(control, "board_status", return_value="done"), patch.object(c, "run", side_effect=commands) as run:
                    control.cleanup()
                removed = any("remove" in call.args[0] for call in run.call_args_list)
                self.assertEqual(removed, not dirty and not diverged)
    def test_history_is_globally_bounded_across_retired_previews(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(c, "PLATFORM", Path(directory).resolve()):
            control = c.Controller({"root": str(Path(directory).resolve() / "apps/media-extractor"), "history_limit": 1})
            control.state["artifacts"] = [{"pr": n, "sha": str(n) * 40, "source": str(control.root / f"worktrees/pr-{n}-{str(n) * 40}")} for n in range(1, 5)]
            control.state["previews"] = {str(n): {"sha": str(n) * 40, "status": "retired"} for n in range(1, 5)}
            control.cleanup()
            self.assertEqual(len(control.state["artifacts"]), 1)
    def test_owned_logs_rotate_but_unrelated_logs_are_preserved(self):
        from install_schedule import BoundedLog
        with tempfile.TemporaryDirectory() as directory, patch.object(c, "PLATFORM", Path(directory).resolve()):
            control = c.Controller({"root": str(Path(directory).resolve() / "apps/media-extractor")})
            state = control.root / "state"
            state.mkdir(parents=True)
            log = state / "controller.stdout.log"
            log.write_bytes(b"x" * (5 * 1024 * 1024 + 1))
            other = state / "unrelated.log"
            other.write_text("preserve")
            with BoundedLog(log) as writer:
                writer.write(b"next write")
            control.cleanup()
            self.assertTrue(log.exists())
            self.assertTrue(log.with_suffix(".log.1").exists())
            self.assertEqual(other.read_text(), "preserve")
    def test_cleanup_protects_active_rollback_dirty_and_unowned_resources(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(c, "PLATFORM", Path(directory).resolve()):
            control = c.Controller({"root": str(Path(directory).resolve() / "apps/media-extractor"), "history_limit": 1})
            artifacts = []
            for i in range(6):
                sha = str(i) * 40
                path = control.root / f"worktrees/pr-13-{sha}"
                path.mkdir(parents=True)
                artifacts.append({"pr": 13, "sha": sha, "source": str(path), "image": "sha256:" + str(i) * 64})
            outside = Path(directory) / "unowned"
            outside.mkdir()
            artifacts.append({"pr": 13, "sha": "a" * 40, "source": str(outside), "image": "sha256:" + "a" * 64})
            control.state["artifacts"] = artifacts
            control.state["previews"]["13"] = {"sha": "5" * 40, "rollback": {"sha": "4" * 40}}
            removed = []
            def commands(args, **kwargs):
                if "status" in args:
                    return " M user-work" if "2" * 40 in str(kwargs.get("cwd")) else ""
                if "rev-parse" in args:
                    return Path(kwargs["cwd"]).name.rsplit("-", 1)[1]
                if "remove" in args:
                    removed.append(str(args[-1]))
                return ""
            with patch.object(c, "run", side_effect=commands):
                control.cleanup()
            self.assertEqual(len(removed), 2)
            self.assertTrue(all(any(str(i) * 40 in p for i in (0, 1)) for p in removed))
            self.assertTrue(outside.exists())
            self.assertEqual(len(control.state["artifacts"]), 5)
