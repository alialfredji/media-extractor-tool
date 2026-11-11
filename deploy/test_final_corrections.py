"""Bounded correction fixtures; never contact live providers or services."""
import contextlib
import copy
import datetime as dt
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import controller as c
import enroll


class FinalCorrections(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.base = Path(self.tmp.name).resolve()
        platform = patch.object(c, "PLATFORM", self.base)
        platform.start()
        self.addCleanup(platform.stop)
        self.control = c.Controller({"root": str(self.base / "apps/media-extractor"), "allowed_prs": [13],
                                     "history_limit": 2, "previews": {"13": {"platform": "project"}}})
        self.pr = {"number": 13, "state": "open", "user": {"login": c.OWNER}, "labels": [{"name": c.LABEL}],
                   "head": {"sha": "a" * 40, "repo": {"full_name": c.REPO}}}
        self.control.secret_dir.mkdir(parents=True)
        (self.control.secret_dir / "pr-13.token").write_text("fixture")

    def artifact(self, index, sha="a" * 40, image=None):
        attempt = f"{index:032x}"
        env = self.control.secret_dir / f"pr-13-{sha}-{attempt}.env"
        image = image or "sha256:" + "a" * 64
        env.write_text(f"PREVIEW_IMAGE={image}\nPREVIEW_EXPIRES_AT=2000-01-01T00:00:00+00:00\n")
        return {"pr": 13, "sha": sha, "attempt": attempt, "envFile": str(env), "image": image,
                "tag": f"media-extractor:{sha}-{attempt}", "source": str(self.control.root / f"worktrees/pr-13-{sha}"),
                "host": "preview.example", "project": "extractor-pr-13", "status": "deployed",
                "expiry": "2000-01-01T00:00:00+00:00"}

    def test_renew_both_entries_restore_exact_active_with_renewed_access(self):
        for entry in ("controller", "enroll"):
            for older in (False, True):
                for interrupted in (False, True):
                    with self.subTest(entry=entry, older=older, interrupted=interrupted):
                        active = self.artifact(1)
                        record = {**active, "active": copy.deepcopy(active)}
                        if older:
                            record["rollback"] = self.artifact(2, "b" * 40, "sha256:" + "b" * 64)
                        self.control.state["previews"]["13"] = record
                        self.control.save()
                        config_path = self.base / "config.json"
                        config_path.write_text(json.dumps(self.control.config))
                        with contextlib.redirect_stdout(io.StringIO()):
                            if entry == "enroll":
                                with patch.object(enroll, "PLATFORM", self.base), patch.object(enroll, "api", return_value=self.pr), patch.object(enroll, "run"):
                                    enroll.enroll(config_path, 13, {}, renew=True)
                            else:
                                with patch("installation.load", return_value=self.control.config), patch.object(c, "configure", side_effect=lambda value: value), patch.object(sys, "argv", ["controller", "--config", str(config_path), "renew", "--pr", "13"]):
                                    c.main()
                        control = c.Controller(self.control.config)
                        renewed = control.state["previews"]["13"]
                        self.assertEqual(renewed["expiry"], active["expiry"])
                        calls = []
                        def compose(item, *args):
                            calls.append((copy.deepcopy(item), args))
                            if "up" in args and item["envFile"] != active["envFile"] and sum("up" in call[1] for call in calls) == 1:
                                if interrupted:
                                    raise KeyboardInterrupt()
                                raise RuntimeError("candidate fails")
                        with patch.object(control, "prepare_source", return_value=Path(active["source"])), patch.object(c, "run", return_value="sha256:" + "c" * 64), patch.object(c, "api", return_value=self.pr), patch.object(c, "probe") as probe, patch.object(control, "compose", side_effect=compose):
                            with self.assertRaises(KeyboardInterrupt if interrupted else RuntimeError):
                                control.deploy(self.pr, renewed)
                            if interrupted:
                                control = c.Controller(self.control.config)
                                with patch.object(control, "compose", side_effect=compose):
                                    control.recover()
                            restores = [item for item, args in calls if "up" in args and item["envFile"] == active["envFile"]]
                            self.assertEqual(len(restores), 1)
                            self.assertEqual(restores[0]["image"], active["image"])
                            self.assertGreater(dt.datetime.fromisoformat(restores[0]["expiry"]), dt.datetime.now(dt.timezone.utc))
                            self.assertIn("PREVIEW_EXPIRES_AT=" + renewed["requestedExpiry"], Path(active["envFile"]).read_text())
                            self.assertEqual(control.state["previews"]["13"]["expiry"], renewed["requestedExpiry"])
                            probe.assert_called_with("https://preview.example", "fixture", active["sha"])
                            self.assertFalse(any("down" in args for _, args in calls))

    def test_same_sha_attempt_retention_removes_tags_and_keeps_shared_image_source(self):
        artifacts = [self.artifact(i) for i in range(20)]
        # Failed before inspection still owns its generated tag and environment.
        artifacts[3].pop("image")
        self.control.state["artifacts"] = artifacts
        Path(artifacts[0]["source"]).mkdir(parents=True)
        self.control.state["previews"]["13"] = {**artifacts[0], "active": artifacts[0], "rollback": artifacts[1]}
        tags = {a["tag"] for a in artifacts}
        removed_sources = []
        def run(args, **kwargs):
            if "rev-parse" in args:
                return "a" * 40
            if args[1:3] == ["image", "rm"]:
                self.assertIn(args[-1], tags)  # Remove owned tags, never the shared image ID.
                tags.remove(args[-1])
            if "remove" in args:
                removed_sources.append(args[-1])
            return ""
        with patch.object(c, "run", side_effect=run):
            self.control.cleanup()
        self.assertEqual(len(self.control.state["artifacts"]), 4)
        self.assertEqual(len(tags), 4)
        self.assertEqual(len(list(self.control.secret_dir.glob("*.env"))), 4)
        self.assertEqual(removed_sources, [])
        self.assertEqual({a["envFile"] for a in self.control.state["artifacts"]}, {artifacts[i]["envFile"] for i in (0, 1, 18, 19)})

    def test_recovery_never_restarts_an_expired_renewed_window(self):
        active = self.artifact(1)
        self.control.state["previews"]["13"] = {"status": "deploying", "active": active, "expiry": active["expiry"]}
        with patch.object(self.control, "compose") as compose:
            self.control.recover()
        compose.assert_not_called()
        self.assertTrue(self.control.state["previews"]["13"]["rollbackFailed"])

    def test_retention_preserves_live_image_last_reference(self):
        artifact = self.artifact(1)
        self.control.config["history_limit"] = 0
        self.control.state["artifacts"] = [artifact]
        with patch.object(c, "run", return_value="live-container") as run:
            self.control.cleanup()
        self.assertEqual(self.control.state["artifacts"], [artifact])
        self.assertFalse(any(call.args[0][1:3] == ["image", "rm"] for call in run.call_args_list))
        self.assertTrue(Path(artifact["envFile"]).exists())

    def test_open_scheduler_writer_is_bounded_through_repeated_rotations(self):
        import install_schedule
        with tempfile.TemporaryDirectory() as temporary:
            log = Path(temporary) / "controller.log"
            with install_schedule.BoundedLog(log, limit=1024) as writer:
                for _ in range(40):
                    writer.write(b"x" * 700)
                    self.assertLessEqual(sum(p.stat().st_size for p in log.parent.glob("controller.log*")), 3072)
            self.assertEqual(len(list(log.parent.glob("controller.log*"))), 3)
            # An actual process keeps stdout open while the reader rotates.
            result = install_schedule.capture([sys.executable, "-c", "import os; [(os.write(1, b'x'*700), os.write(2, b'y'*700)) for _ in range(100)]"], log, limit=1024)
            self.assertEqual(result, 0)
            self.assertLessEqual(sum(p.stat().st_size for p in log.parent.glob("controller.log*")), 3072)

    def test_repeated_successful_and_preinspect_failed_builds_are_bounded(self):
        tags = set()
        source = self.control.root / ("worktrees/pr-13-" + self.pr["head"]["sha"])
        failed = False
        def compose(item, *args):
            if "build" in args:
                values = dict(line.split("=", 1) for line in Path(item["envFile"]).read_text().splitlines())
                tags.add(values["PREVIEW_IMAGE"])
        def run(args, **kwargs):
            if args[1:3] == ["image", "inspect"]:
                if failed:
                    raise RuntimeError("inspection failed after build")
                return "sha256:" + "c" * 64
            if args[1:3] == ["image", "rm"]:
                tags.remove(args[-1])
            return ""
        with patch.object(self.control, "prepare_source", return_value=source), patch.object(self.control, "compose", side_effect=compose), patch.object(c, "run", side_effect=run), patch.object(c, "api", return_value=self.pr), patch.object(c, "probe"):
            for index in range(18):
                failed = index % 3 == 2
                prior = self.control.state["previews"].get("13")
                if failed:
                    with self.assertRaises(RuntimeError):
                        self.control.deploy(self.pr, prior)
                else:
                    self.control.deploy(self.pr, prior)
                self.control.cleanup()
                self.assertLessEqual(len(tags), 5)
                self.assertLessEqual(len(list(self.control.secret_dir.glob("*.env"))), 5)
                self.assertLessEqual(len(self.control.state["artifacts"]), 5)


if __name__ == "__main__":
    unittest.main()
