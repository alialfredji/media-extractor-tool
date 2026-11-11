"""Baseline-shaped persisted state with real linked Git sources; no live writes."""
import copy
import datetime as dt
import json
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch
import controller as c
import test_source_integrity


class LegacyOwnershipTests(unittest.TestCase):
    git = test_source_integrity.SourceIntegrityTests.git

    def setUp(self):
        test_source_integrity.SourceIntegrityTests.setUp(self)
        self.git("remote", "add", "origin", f"https://github.com/{c.REPO}.git")
        self.expiry = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=2)).isoformat()
        self.control.secret_dir.mkdir(parents=True, exist_ok=True)
        self.control.secret_dir.chmod(0o700)
        self.token = self.control.secret_dir / "pr-13.token"
        self.token.write_text("fixture-only")
        self.token.chmod(0o600)
        self.rollback_source = self.source.with_name(f"pr-13-{self.other}")
        self.git("worktree", "add", "--detach", self.rollback_source, self.other)
        self.record = self.legacy_record(self.sha)
        self.record["rollback"] = self.legacy_record(self.other)
        self.control.state = {"previews": {"13": self.record}, "processed": []}
        self.control.save()
        self.control = c.Controller(self.control.config)
        self.before = {p: p.read_bytes() for p in self.control.secret_dir.iterdir()}

    def legacy_record(self, sha):
        path = self.control.secret_dir / f"pr-13-{sha}.env"
        values = {"PREVIEW_PROJECT": "extractor-pr-13", "PREVIEW_IMAGE": f"media-extractor:{sha}",
                  "PREVIEW_DOCKERFILE": str(c.TRUSTED / "Dockerfile"),
                  "PREVIEW_SOURCE": str(self.source.with_name(f"pr-13-{sha}")),
                  "PREVIEW_TOKEN_FILE": str(self.token), "PREVIEW_HOST": "preview.example",
                  "PREVIEW_SHA": sha, "PREVIEW_PR": "13", "PREVIEW_PLATFORM": "YouTube",
                  "PREVIEW_EXPIRES_AT": self.expiry, "PREVIEW_UID": str(os.getuid()), "PREVIEW_GID": str(os.getgid())}
        path.write_text("".join(f"{k}={v}\n" for k, v in values.items()))
        path.chmod(0o600)
        return {"sha": sha, "host": "preview.example", "envFile": str(path), "expiry": self.expiry,
                "project": "extractor-pr-13", "status": "deployed"}

    def test_migrate_restart_rebuild_and_recovery_without_new_fields(self):
        with patch("installation.load", return_value=self.control.config), \
             patch.object(c, "configure", side_effect=lambda config: config), \
             patch.object(sys, "argv", ["controller", "--config", str(self.base / "operator.json"), "reconcile-legacy", "--pr", "13"]):
            c.main()
        self.control = c.Controller(self.control.config)
        self.assertEqual(len(self.control.state["artifacts"]), 2)
        self.assertEqual(self.control.prepare_source(13, self.sha), self.source)
        self.assertEqual(self.control.prepare_source(13, self.other), self.rollback_source)
        self.control.reconcile_legacy(13)
        self.assertEqual(len(self.control.state["artifacts"]), 2)
        for path, contents in self.before.items():
            self.assertEqual(path.read_bytes(), contents)
        record = self.control.state["previews"]["13"]
        self.assertNotIn("image", record)
        c.renew_record(record)
        self.assertEqual(record["expiry"], self.expiry)
        real_run = c.run
        def candidate_run(args, **kwargs):
            return real_run(args, **kwargs) if args[0] == c.GIT else "sha256:" + "c" * 64
        with patch.object(c, "run", side_effect=candidate_run), patch.object(c, "api", return_value=self.pr), \
             patch.object(c, "probe"), patch.object(c, "media_probe"), patch.object(self.control, "compose"):
            built = self.control.deploy(self.pr, record, activate=False)
            self.assertEqual(built["expiry"], self.expiry)
            self.assertEqual(built["active"]["sha"], self.sha)
            built["status"] = "deploying"
            self.control.save()
            restarted = c.Controller(self.control.config)
            with patch.object(restarted, "compose") as compose:
                restarted.recover()
            self.assertEqual(compose.call_args.args[0]["sha"], self.sha)
            self.assertFalse(restarted.state["previews"]["13"].get("rollbackFailed"))

    def test_reconciliation_is_atomic_and_rejects_invalid_rollback(self):
        path = self.rollback_source / "ignored-input"
        path.write_text("preserve")
        before = self.control.state_path.read_bytes()
        with self.assertRaises(ValueError):
            self.control.reconcile_legacy(13)
        self.assertEqual(self.control.state_path.read_bytes(), before)
        self.assertNotIn("artifacts", self.control.state)
        self.assertEqual(path.read_text(), "preserve")

    def test_environment_controls_rejected_atomically_before_adoption(self):
        path = Path(self.record["rollback"]["envFile"])
        original = path.read_bytes()
        state = self.control.state_path.read_bytes()
        for key in ("COMPOSE_PROJECT_NAME", "COMPOSE_FILE", "DOCKER_HOST", "DOCKER_CONFIG", "UNKNOWN"):
            with self.subTest(key=key):
                path.write_bytes(original + f"{key}=unrelated-app\n".encode())
                with self.assertRaises(ValueError):
                    self.control.reconcile_legacy(13)
                self.assertEqual(self.control.state_path.read_bytes(), state)
                self.assertNotIn("artifacts", self.control.state)
        path.write_bytes(original)

    def test_inherited_git_controls_cannot_hide_dirty_owned_source(self):
        (self.source / "untracked-input").write_text("must block adoption")
        with patch.dict(os.environ, {"GIT_DIR": str(self.control.root / "repo/.git"),
                                     "GIT_WORK_TREE": str(self.control.root / "repo"),
                                     "DOCKER_HOST": "tcp://unrelated:2375",
                                     "COMPOSE_PROJECT_NAME": "unrelated-app"}):
            restarted = c.Controller(self.control.config)
        self.assertFalse(any(k.startswith(("GIT_", "DOCKER_", "COMPOSE_")) for k in restarted.env))
        with self.assertRaises(ValueError):
            restarted.reconcile_legacy(13)
        self.assertNotIn("artifacts", restarted.state)

    def test_reconcile_rejects_bad_sources_and_metadata(self):
        for kind in ("tracked", "untracked", "ignored", "head", "attached", "symlink", "source_symlink", "linkage", "env", "expiry", "project", "origin", "unreferenced", "permissions"):
            with self.subTest(kind=kind):
                record = self.control.state["previews"]["13"]
                saved = copy.deepcopy(record)
                env = Path(record["envFile"])
                data = env.read_bytes()
                if kind in {"tracked", "untracked", "ignored"}:
                    path = self.source / {"tracked": "input", "untracked": "extra", "ignored": "ignored-input"}[kind]
                    old = path.read_bytes() if path.exists() else None
                    path.write_text("preserve")
                elif kind == "head":
                    self.git("checkout", "--detach", self.other, cwd=self.source)
                elif kind == "attached":
                    self.git("checkout", "-b", "migration-attached", cwd=self.source)
                elif kind == "symlink":
                    env.rename(env.with_suffix(".saved"))
                    env.symlink_to(env.with_suffix(".saved"))
                elif kind == "source_symlink":
                    self.source.rename(self.source.with_name("saved-source"))
                    self.source.symlink_to(self.source.with_name("saved-source"), target_is_directory=True)
                elif kind == "linkage":
                    pointer = (self.source / ".git").read_bytes()
                    (self.source / ".git").write_bytes((self.rollback_source / ".git").read_bytes())
                elif kind == "env":
                    env.write_text(data.decode() + "PREVIEW_SHA=bad\n")
                elif kind in {"expiry", "project"}:
                    record[kind] = "malformed"
                elif kind == "origin":
                    self.git("remote", "set-url", "origin", "https://github.com/other/repo.git")
                elif kind == "unreferenced":
                    self.control.state["previews"] = {}
                elif kind == "permissions":
                    env.chmod(0o644)
                with self.assertRaises(ValueError):
                    self.control.reconcile_legacy(13)
                self.assertNotIn("artifacts", self.control.state)
                self.control.state["previews"] = {"13": saved}
                if kind in {"tracked", "untracked", "ignored"}:
                    path.write_bytes(old) if old is not None else path.unlink()
                if kind in {"head", "attached"}:
                    self.git("checkout", "--detach", self.sha, cwd=self.source)
                if kind == "symlink":
                    env.unlink()
                    env.with_suffix(".saved").rename(env)
                if kind == "source_symlink":
                    self.source.unlink()
                    self.source.with_name("saved-source").rename(self.source)
                if kind == "linkage":
                    (self.source / ".git").write_bytes(pointer)
                env.write_bytes(data)
                env.chmod(0o600)
                self.git("remote", "set-url", "origin", f"https://github.com/{c.REPO}.git")

    def test_blocked_renewal_preserves_served_expiry(self):
        record = self.control.state["previews"]["13"]
        c.renew_record(record)
        with self.assertRaises(ValueError):
            self.control.deploy(self.pr, record)
        self.assertEqual(record["expiry"], self.expiry)
        self.assertGreater(record["requestedExpiry"], self.expiry)
        for path, contents in self.before.items():
            self.assertEqual(path.read_bytes(), contents)

    def test_failed_activation_and_recovery_do_not_advertise_requested_expiry(self):
        self.control.reconcile_legacy(13)
        record = self.control.state["previews"]["13"]
        c.renew_record(record)
        real_run = c.run
        def candidate_run(args, **kwargs):
            return real_run(args, **kwargs) if args[0] == c.GIT else "sha256:" + "c" * 64
        with patch.object(c, "run", side_effect=candidate_run), patch.object(c, "api", return_value=self.pr), \
             patch.object(self.control, "compose", side_effect=RuntimeError("blocked compose")):
            with self.assertRaises(RuntimeError):
                self.control.deploy(self.pr, record)
        failed = self.control.state["previews"]["13"]
        self.assertTrue(failed["rollbackFailed"])
        self.assertEqual(failed["expiry"], self.expiry)
        self.assertEqual(failed["active"]["expiry"], self.expiry)
        failed["status"] = "deploying"
        self.control.save()
        restarted = c.Controller(self.control.config)
        with patch.object(restarted, "compose", side_effect=RuntimeError("blocked compose")):
            restarted.recover()
        self.assertEqual(restarted.state["previews"]["13"]["expiry"], self.expiry)
        self.assertEqual(restarted.state["previews"]["13"]["active"]["expiry"], self.expiry)

    def test_successful_renewal_rebuild_uses_migrated_current_source(self):
        self.control.reconcile_legacy(13)
        record = self.control.state["previews"]["13"]
        c.renew_record(record)
        requested = record["requestedExpiry"]
        real_run = c.run
        def candidate_run(args, **kwargs):
            return real_run(args, **kwargs) if args[0] == c.GIT else "sha256:" + "c" * 64
        with patch.object(c, "run", side_effect=candidate_run), patch.object(c, "api", return_value=self.pr), \
             patch.object(c, "probe"), patch.object(c, "media_probe"), patch.object(self.control, "compose"):
            deployed = self.control.deploy(self.pr, record)
        self.assertEqual(deployed["expiry"], requested)
        self.assertNotIn("requestedExpiry", deployed)
        self.assertEqual(deployed["rollback"]["sha"], self.sha)
        self.assertIn("PREVIEW_SOURCE=" + str(self.source), Path(deployed["envFile"]).read_text())
        self.assertEqual(self.token.read_bytes(), self.before[self.token])
