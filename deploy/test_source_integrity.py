"""Real local Git fixtures; Docker and provider calls are never executed."""
import subprocess
import unittest
from pathlib import Path
from unittest.mock import patch
import test_review_findings
import controller as c


class SourceIntegrityTests(unittest.TestCase):
    def git(self, *args, cwd=None):
        return subprocess.check_output(["git", *map(str, args)], cwd=cwd or self.repo, stderr=subprocess.DEVNULL, text=True).strip()

    def setUp(self):
        test_review_findings.ReviewFindings.setUp(self)
        self.repo = self.control.root / "repo"
        self.repo.mkdir(parents=True)
        self.git("init")
        self.git("config", "user.email", "fixture@example.invalid")
        self.git("config", "user.name", "Fixture")
        (self.repo / "input").write_text("one")
        (self.repo / ".gitignore").write_text("ignored-input\n")
        self.git("add", ".")
        self.git("commit", "-m", "fixture one")
        self.sha = self.git("rev-parse", "HEAD")
        (self.repo / "input").write_text("two")
        self.git("commit", "-am", "fixture two")
        self.other = self.git("rev-parse", "HEAD")
        self.source = self.control.root / f"worktrees/pr-13-{self.sha}"
        self.source.parent.mkdir()
        self.git("worktree", "add", "--detach", self.source, self.sha)
        self.pr["head"]["sha"] = self.sha
        self.control.state["artifacts"] = [{"pr": 13, "sha": self.sha, "source": str(self.source)}]
        original_run = c.run
        def git_only(args, **kwargs):
            if args[0] != c.GIT:
                raise AssertionError("Only local Git commands are permitted in this fixture")
            return original_run(args, **kwargs)
        guard = patch.object(c, "run", side_effect=git_only)
        guard.start()
        self.addCleanup(guard.stop)

    def test_rejects_dirty_wrong_head_attached_symlink_and_untracked_before_build(self):
        for kind in ("dirty", "wrong_head", "attached", "symlink", "untracked", "ignored", "unowned", "fake_link"):
            with self.subTest(kind=kind):
                if kind == "dirty":
                    (self.source / "input").write_text("dirty")
                elif kind == "wrong_head":
                    self.git("checkout", "--detach", self.other, cwd=self.source)
                elif kind == "attached":
                    self.git("checkout", "-b", "fixture-branch", cwd=self.source)
                elif kind == "symlink":
                    self.source.rename(self.source.with_name("saved"))
                    self.source.symlink_to(self.source.with_name("saved"), target_is_directory=True)
                elif kind in {"untracked", "ignored"}:
                    (self.source / ("ignored-input" if kind == "ignored" else "Dockerfile.extra")).write_text("unexpected")
                elif kind == "unowned":
                    self.control.state["artifacts"] = []
                elif kind == "fake_link":
                    pointer = (self.source / ".git").read_text()
                    (self.source / ".git").unlink()
                    self.git("init", cwd=self.source)
                for prepared in (False, True):
                    prior = {"sha": self.sha, "status": "built", "image": "sha256:" + "1" * 64,
                             "host": "preview.example", "expiry": "2099-01-01T00:00:00+00:00"} if prepared else None
                    with patch.object(self.control, "compose") as compose, self.assertRaises(ValueError):
                        self.control.deploy(self.pr, prior, activate=False)
                    compose.assert_not_called()
                # Restore only this disposable fixture, never application source.
                if kind == "symlink":
                    self.source.unlink()
                    self.source.with_name("saved").rename(self.source)
                elif kind == "fake_link":
                    import shutil
                    shutil.rmtree(self.source / ".git")
                    (self.source / ".git").write_text(pointer)
                elif kind in {"untracked", "ignored"}:
                    (self.source / ("ignored-input" if kind == "ignored" else "Dockerfile.extra")).unlink()
                elif kind == "unowned":
                    self.control.state["artifacts"] = [{"pr": 13, "sha": self.sha, "source": str(self.source)}]
                else:
                    self.git("checkout", "--detach", "-f", self.sha, cwd=self.source)

    def test_clean_owned_detached_worktree_is_accepted(self):
        self.assertEqual(self.control.prepare_source(13, self.sha), self.source)

    def test_rejects_crosslinked_worktree_pointer(self):
        other = self.source.with_name("other-linked-worktree")
        self.git("worktree", "add", "--detach", other, self.sha)
        (self.source / ".git").write_text((other / ".git").read_text())
        with patch.object(self.control, "compose") as compose, self.assertRaises(ValueError):
            self.control.deploy(self.pr, None, activate=False)
        compose.assert_not_called()
