"""Speech upgrade boundaries; fixtures never install or reconfigure a runtime."""
import os
import re
from pathlib import Path
from unittest.mock import patch
import test_legacy_compose as legacy
import egress


class SpeechRuntimeTests(legacy.LegacyComposeTests):
    def test_preview_download_and_speech_headroom_stays_within_scratch_cap(self):
        root = Path(__file__).resolve().parent.parent
        compose = (root / "deploy/compose.yaml").read_text()
        total = int(re.search(r'EXTRACTOR_MAX_ARTIFACT_BYTES: "(\d+)"', compose)[1])
        download = int(re.search(r'EXTRACTOR_MAX_DOWNLOAD_BYTES: "(\d+)"', compose)[1])
        duration = int(re.search(r'SPEECH_MAX_DURATION_SECONDS: .*:-(\d+)', compose)[1])
        self.assertEqual((total, download, duration), (1024 ** 3, 128 * 1024 ** 2, 3600))
        self.assertIn("/data:size=1536m,", compose)
        self.assertLess(total, 1536 * 1024 ** 2)
        # Mirror the unchanged full source + PCM + overhead reservation.
        speech = 129 * 1024 ** 2 + duration * 32000
        self.assertLess(download + 2 * download + 2 * speech, total)
        self.assertIn("maxDownloadBytes: runtime.maxDownloadBytes", (root / "apps/server/src/index.ts").read_text())

    def test_current_installed_44ba799_environment_upgrade_is_process_only(self):
        # Shape inspected from installed tracked code, never live env/secret files.
        self.values["PREVIEW_PR_URL"] = "https://github.com/trusted-owner/portable-project/pull/13"
        self.write_env()
        self.control.config["schema_version"] = 1
        before = self.envfile.read_bytes()
        with patch.object(legacy.c, "run", return_value="") as run:
            self.control.compose(self.record, "config", "--quiet")
        env = run.call_args.kwargs["env"]
        self.assertEqual(len(legacy.c.preview_environment(self.envfile)), 13)
        self.assertEqual(env["PREVIEW_SPEECH_KEY_FILE"], os.devnull)
        self.assertEqual(env["PREVIEW_SPEECH_DAILY_BUDGET_USD"], "1")
        self.assertEqual(self.envfile.read_bytes(), before)

    def test_exact_groq_permission(self):
        self.assertTrue(egress.allowed("api.groq.com"))
        for host in ("groq.com", "x.api.groq.com", "api.groq.com.evil.test", "evilgroq.com"):
            self.assertFalse(egress.allowed(host))

    def test_baseline_gets_only_trusted_process_settings_and_keeps_env_immutable(self):
        before = self.envfile.read_bytes()
        self.control.env.update({"GROQ_API_KEY": "fixture-only", "PREVIEW_SPEECH_KEY_FILE": "/untrusted"})
        with patch.object(legacy.c, "run", return_value="") as run:
            self.control.compose(self.record, "config", "--quiet")
        env = run.call_args.kwargs["env"]
        self.assertEqual(env["PREVIEW_SPEECH_KEY_FILE"], os.devnull)
        self.assertNotIn("GROQ_API_KEY", env)
        self.assertEqual(env["PREVIEW_SPEECH_STATE_DIR"], str(self.control.root / "state/speech/pr-13"))
        self.assertEqual(self.envfile.read_bytes(), before)

    def test_legacy_cannot_enable_speech_settings_without_versioned_upgrade(self):
        self.control.config["speech"] = {"concurrency": 2}
        with patch.object(legacy.c, "run") as run:
            with self.assertRaises(ValueError):
                self.control.compose(self.record, "config", "--quiet")
        run.assert_not_called()

    def test_versioned_settings_are_bounded_and_key_file_is_never_read(self):
        self.control.config.update({"schema_version": 1, "speech": {"concurrency": 2, "daily_budget_usd": 0.1, "max_duration_seconds": 600}})
        key = self.control.secret_dir / "groq.key"
        key.write_text("fixture-only")
        key.chmod(0o600)
        with patch.object(legacy.c, "run", return_value="") as run:
            self.control.compose(self.record, "config", "--quiet")
        env = run.call_args.kwargs["env"]
        self.assertEqual(env["PREVIEW_SPEECH_KEY_FILE"], str(key))
        self.assertEqual(env["PREVIEW_SPEECH_CONCURRENCY"], "2")
        self.assertNotIn("fixture-only", str(env))
        self.control.config["speech"]["concurrency"] = 21
        with self.assertRaises(ValueError):
            self.control.compose(self.record, "config", "--quiet")

    def test_rejects_state_symlink_before_creating_anything_outside_runtime(self):
        outside = self.base / "outside"
        outside.mkdir()
        state = self.control.root / "state"
        state.mkdir(parents=True)
        (state / "speech").symlink_to(outside, target_is_directory=True)
        with patch.object(legacy.c, "run") as run, self.assertRaises(ValueError):
            self.control.compose(self.record, "config", "--quiet")
        run.assert_not_called()
        self.assertEqual(list(outside.iterdir()), [])
