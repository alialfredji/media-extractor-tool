"""Installation fixtures never read or modify the installed operator configuration."""
import copy
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path
from installation import validate, migrate, load
import controller as c


class InstallationTests(unittest.TestCase):
    def test_speech_configuration_is_checked_before_installation(self):
        with tempfile.TemporaryDirectory() as directory:
            config = self.fixture(Path(directory))
            for speech in ({"concurrency": 21}, {"concurrency": True}, {"daily_budget_usd": float("nan")},
                           {"max_duration_seconds": 14401}, {"key": "fixture-only"}, []):
                with self.subTest(speech=speech), self.assertRaises(ValueError):
                    validate({**config, "speech": speech})
    def test_cli_rejects_preservation_mismatches(self):
        import json
        import installation
        import sys
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            for key, value in (("previews", {"13": {"platform": "project"}}),
                               ("publish_enabled", True), ("notifications_enabled", True)):
                candidate = self.fixture(base)
                legacy = copy.deepcopy(candidate)
                legacy[key] = value
                for name, data in (("config", candidate), ("legacy", legacy), ("state", {})):
                    path = base / name
                    path.write_text(json.dumps(data))
                    path.chmod(0o600)
                with self.subTest(key=key), patch.object(sys, "argv", ["installation", "--config", str(base / "config"), "--legacy", str(base / "legacy"), "--state", str(base / "state")]):
                    with self.assertRaises(ValueError):
                        installation.main()

    def test_operator_file_rejects_source_location_and_nonregular(self):
        import json
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            config = self.fixture(base)
            for child in ("repo", "worktrees", "workers"):
                path = Path(config["root"]) / child / "operator.json"
                path.parent.mkdir(parents=True)
                path.write_text(json.dumps(config))
                path.chmod(0o600)
                with self.subTest(child=child), self.assertRaises(ValueError):
                    load(path)
            base.chmod(0o700)
            with self.assertRaises(ValueError):
                load(base)
    def test_source_clone_must_match_the_operator_repository(self):
        with tempfile.TemporaryDirectory() as directory:
            control = c.Controller(self.fixture(Path(directory)))
            with patch.object(c, "REPO", "example/project"), patch.object(c, "run", return_value="git@github.com:other/repository.git"):
                with self.assertRaises(ValueError):
                    control.validate_source()
            with patch.object(c, "REPO", "example/project"), patch.object(c, "run", return_value="git@github.com:example/project.git"):
                control.validate_source()
    def test_operator_file_requires_private_permissions(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "operator.json"
            import json
            path.write_text(json.dumps(self.fixture(Path(directory))))
            path.chmod(0o644)
            with self.assertRaises(ValueError):
                load(path)
            path.chmod(0o600)
            self.assertEqual(load(path)["repository"], "example/project")
    def fixture(self, base):
        return {"schema_version": 1, "repository": "example/project",
                "feedback_actors": ["maintainer"], "hostname_suffix": "preview.example.org",
                "platform_root": str(base / "host"), "root": str(base / "host/apps/extractor"),
                "secret_dir": str(base / "host/secrets/extractor"),
                "trusted_dir": str(base / "trusted"), "hermes_root": str(base / "hermes"),
                "tools": {name: "/usr/bin/true" for name in ("git", "gh", "docker", "hermes", "python", "node", "npm")},
                "feedback_worker": {"board": "extractor", "assignee": "default"},
                "approved_private_target": "slack:D123456789", "hermes_target": "slack:D123456789",
                "allowed_prs": [13], "branches": {"13": "shared/review"},
                "feedback_since": "2026-11-01T00:00:00+00:00",
                "ci": {"name": "check", "app_id": 15368, "workflow": ".github/workflows/check.yml"}}

    def test_portable_configuration_and_rejection(self):
        with tempfile.TemporaryDirectory() as directory:
            config = self.fixture(Path(directory))
            self.assertEqual(validate(config)["repository"], "example/project")
            invalid = [("hostname_suffix", "https://evil.example/path"), ("repository", "a/b/../../c"),
                       ("hermes_target", "slack:C123456789"), ("secret_dir", config["root"]),
                       ("trusted_dir", config["root"] + "/worktrees/controller"),
                       ("branches", {"13": "../main"}), ("allowed_prs", [True])]
            for key, value in invalid:
                with self.subTest(key=key):
                    changed = copy.deepcopy(config)
                    changed[key] = value
                    with self.assertRaises(ValueError):
                        validate(changed)

    def test_migration_is_pure_and_preserves_review_window(self):
        with tempfile.TemporaryDirectory() as directory:
            installation = self.fixture(Path(directory))
            legacy = {"root": installation["root"], "allowed_prs": [13],
                      "hermes_target": installation["hermes_target"],
                      "feedback_since": installation["feedback_since"],
                      "previews": {"13": {"platform": "youtube"}}}
            original = copy.deepcopy(legacy)
            state = {"previews": {"13": {"host": "existing.example.org", "expiry": "unchanged", "sha": "a" * 40}}}
            migrated = migrate(legacy, installation, state)
            self.assertEqual(legacy, original)
            self.assertEqual(migrated["previews"], legacy["previews"])
            self.assertEqual(state["previews"]["13"]["expiry"], "unchanged")
            installation["root"] += "-moved"
            with self.assertRaises(ValueError):
                migrate(legacy, installation, state)

    def test_migration_rejects_repository_and_secret_location_changes(self):
        with tempfile.TemporaryDirectory() as directory:
            config = self.fixture(Path(directory))
            legacy = copy.deepcopy(config)
            for key, value in (("repository", "different/repository"), ("secret_dir", str(Path(directory) / "host/secrets/other")), ("feedback_actors", ["stranger"])):
                changed = copy.deepcopy(config)
                changed[key] = value
                with self.subTest(key=key), self.assertRaises(ValueError):
                    migrate(legacy, changed, {})
