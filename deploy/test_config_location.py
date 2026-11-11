"""Real Git boundary fixtures matching the operator's platform/secrets layout."""
import contextlib
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import installation
import test_installation


class ConfigLocationTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.base = Path(self.tmp.name).resolve()
        self.platform = self.base / "personal-server"
        self.platform.mkdir()
        self.git = shutil.which("git")
        self.command("init", "-q")
        (self.platform / ".gitignore").write_text("/secrets/\n/apps/\n")
        self.config = test_installation.InstallationTests().fixture(self.base)
        self.config.update(platform_root=str(self.platform), root=str(self.platform / "apps/media-extractor"),
                           secret_dir=str(self.platform / "secrets/apps/media-extractor"))
        self.config["tools"]["git"] = self.git
        self.path = Path(self.config["secret_dir"]) / "controller.json"
        self.path.parent.mkdir(parents=True, mode=0o700)
        for directory in (self.platform / "secrets", self.platform / "secrets/apps", self.path.parent):
            directory.chmod(0o700)
        self.write()

    def command(self, *args):
        return subprocess.run([self.git, "-C", str(self.platform), *args], check=True, capture_output=True, text=True)

    def write(self):
        self.path.write_text(json.dumps(self.config))
        self.path.chmod(0o600)

    def test_ignored_private_platform_config_loads_and_migrates_in_place(self):
        before = self.path.read_bytes()
        self.assertEqual(installation.load(self.path)["secret_dir"], self.config["secret_dir"])
        legacy = self.base / "legacy.json"
        state = self.base / "state.json"
        legacy.write_bytes(before)
        state.write_text(json.dumps({"previews": {"13": {"host": "existing.example", "expiry": "unchanged"}}}))
        state_before = state.read_bytes()
        with patch.object(sys, "argv", ["installation", "--config", str(self.path), "--legacy", str(legacy), "--state", str(state)]), contextlib.redirect_stdout(io.StringIO()):
            installation.main()
        self.assertEqual(self.path.read_bytes(), before)
        self.assertEqual(state.read_bytes(), state_before)

    def test_tracked_even_if_ignored_config_is_rejected(self):
        self.command("add", "-f", "--", str(self.path))
        with self.assertRaises(ValueError):
            installation.load(self.path)

    def test_unignored_config_is_rejected(self):
        (self.platform / ".gitignore").write_text("")
        with self.assertRaises(ValueError):
            installation.load(self.path)

    def test_ignored_pr_source_and_unrelated_checkouts_are_rejected(self):
        for child in ("repo", "worktrees/pr-13", "workers/pr-13"):
            with self.subTest(child=child):
                path = Path(self.config["root"]) / child / "controller.json"
                path.parent.mkdir(parents=True, mode=0o700)
                path.write_bytes(self.path.read_bytes())
                path.chmod(0o600)
                with self.assertRaises(ValueError):
                    installation.load(path)
        subprocess.run([self.git, "init", "-q", str(self.path.parent)], check=True, capture_output=True)
        (self.path.parent / ".gitignore").write_text("controller.json\n")
        with self.assertRaises(ValueError):
            installation.load(self.path)

    def test_private_directory_and_operator_ownership_required(self):
        self.path.parent.chmod(0o755)
        with self.assertRaises(ValueError):
            installation.load(self.path)
        self.path.parent.chmod(0o700)
        with patch.object(installation.os, "getuid", return_value=os.getuid() + 1), self.assertRaises(ValueError):
            installation.load(self.path)

    def test_inherited_git_environment_cannot_hide_tracking(self):
        other = self.base / "other"
        subprocess.run([self.git, "init", "-q", str(other)], check=True, capture_output=True)
        self.command("add", "-f", "--", str(self.path))
        with patch.dict(os.environ, {"GIT_DIR": str(other / ".git"), "GIT_WORK_TREE": str(other)}), self.assertRaises(ValueError):
            installation.load(self.path)

    def test_git_failure_is_closed(self):
        self.config["tools"]["git"] = "/usr/bin/false"
        self.write()
        with self.assertRaises(ValueError):
            installation.load(self.path)
