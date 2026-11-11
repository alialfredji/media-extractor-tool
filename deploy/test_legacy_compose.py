"""Legacy environment compatibility against the current, real Compose parser."""
import copy
import datetime as dt
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch
import controller as c


class LegacyComposeTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.base = Path(self.tmp.name).resolve()
        self.platform = patch.object(c, "PLATFORM", self.base)
        self.platform.start()
        self.addCleanup(self.platform.stop)
        self.repo = patch.object(c, "REPO", "trusted-owner/portable-project")
        self.repo.start()
        self.addCleanup(self.repo.stop)
        self.control = c.Controller({"root": str(self.base / "apps/media-extractor"), "allowed_prs": [13]})
        self.control.secret_dir.mkdir(parents=True)
        self.token = self.control.secret_dir / "pr-13.token"
        self.token.write_text("fixture")
        self.expiry = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=2)).isoformat()
        self.envfile = self.control.secret_dir / "pr-13.env"
        # Exact keys emitted by baseline f3852b3; immutable image after inspection.
        self.values = {"PREVIEW_PROJECT": "extractor-pr-13", "PREVIEW_IMAGE": "sha256:" + "a" * 64,
                       "PREVIEW_DOCKERFILE": str(c.TRUSTED / "Dockerfile"),
                       "PREVIEW_SOURCE": str(self.control.source_path(13, "a" * 40)), "PREVIEW_TOKEN_FILE": str(self.token),
                       "PREVIEW_HOST": "preview.example", "PREVIEW_SHA": "a" * 40, "PREVIEW_PR": "13",
                       "PREVIEW_PLATFORM": "YouTube", "PREVIEW_EXPIRES_AT": self.expiry,
                       "PREVIEW_UID": str(os.getuid()), "PREVIEW_GID": str(os.getgid())}
        self.write_env()
        self.record = {"sha": "a" * 40, "envFile": str(self.envfile), "expiry": self.expiry,
                       "project": "extractor-pr-13", "host": "preview.example", "status": "deployed",
                       "image": self.values["PREVIEW_IMAGE"]}
        self.control.env = {k: v for k, v in self.control.env.items() if not k.startswith("PREVIEW_")}

    def write_env(self):
        self.envfile.write_text("".join(f"{k}={v}\n" for k, v in self.values.items()))

    def test_legacy_lifecycle_uses_real_current_compose_config(self):
        docker = shutil.which("docker")
        if not docker:
            self.skipTest("Docker CLI unavailable; real Compose config required for release")
        subprocess.run([docker, "compose", "version"], check=True, capture_output=True)
        before = self.envfile.read_bytes()
        for action in ("rollback", "recover", "retire"):
            with self.subTest(action=action):
                self.token.write_text("fixture")
                record = copy.deepcopy(self.record)
                self.control.state["previews"]["13"] = {**record, "rollback": copy.deepcopy(record)}
                parsed = []
                def config_only(args, **kwargs):
                    # Substitute only the runtime verb: use the real controller env,
                    # current Compose file and parser, without touching a daemon.
                    verb = next(i for i, arg in enumerate(args) if arg in {"up", "down"})
                    result = subprocess.run([docker, *map(str, args[1:verb]), "config", "--format", "json"],
                                            env=kwargs["env"], capture_output=True, text=True)
                    self.assertEqual(result.returncode, 0, result.stderr)
                    parsed.append(json.loads(result.stdout))
                    return result.stdout
                with patch.object(c, "run", side_effect=config_only), patch.object(c, "probe"):
                    if action == "recover":
                        self.control.state["previews"]["13"]["status"] = "deploying"
                        self.control.save()
                        self.control = c.Controller(self.control.config)
                        self.control.recover()
                        self.assertFalse(self.control.state["previews"]["13"].get("rollbackFailed"))
                    elif action == "rollback":
                        self.control.rollback(13)
                    else:
                        self.control.retire(13, self.control.state["previews"]["13"])
                        self.assertFalse(self.token.exists())
                self.assertEqual(len(parsed), 1)
                self.assertEqual(parsed[0]["name"], self.record["project"])
                app = parsed[0]["services"]["app"]
                self.assertEqual(app["image"], self.values["PREVIEW_IMAGE"])
                self.assertEqual(app["environment"]["EXTRACTOR_PR_URL"], "https://github.com/trusted-owner/portable-project/pull/13")
                self.assertEqual(app["environment"]["EXTRACTOR_EXPIRES_AT"], self.expiry)
                self.assertEqual(app["environment"]["EXTRACTOR_PUBLIC_ORIGIN"], "https://preview.example")
                self.assertEqual(app["volumes"][0]["source"], str(self.token))
                self.assertEqual(self.envfile.read_bytes(), before)

    def test_polluted_caller_uses_correct_project_with_real_parser(self):
        docker = shutil.which("docker")
        if not docker:
            self.skipTest("Docker CLI unavailable; real Compose config required for release")
        self.control.env.update({"COMPOSE_PROJECT_NAME": "unrelated-app",
                                 "COMPOSE_FILE": "/missing/unrelated.yaml",
                                 "COMPOSE_ENV_FILES": "/missing/unrelated.env",
                                 "DOCKER_HOST": "tcp://unrelated:2375",
                                 "DOCKER_CONTEXT": "unrelated",
                                 "PREVIEW_DOCKERFILE": "/untrusted/Dockerfile"})
        def config_only(args, **kwargs):
            self.assertEqual(args[-1], "config")
            result = subprocess.run([docker, *map(str, args[1:]), "--format", "json"],
                                    env=kwargs["env"], capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            parsed = json.loads(result.stdout)
            self.assertEqual(parsed["name"], "extractor-pr-13")
            self.assertFalse(any(k.startswith(("COMPOSE_", "DOCKER_")) for k in kwargs["env"]))
            self.assertIn("--project-name", args)
            self.assertEqual(parsed["services"]["app"]["build"]["dockerfile"], str(c.TRUSTED / "Dockerfile"))
            return result.stdout
        with patch.object(c, "run", side_effect=config_only):
            self.control.compose(self.record, "config")

    def test_file_controls_and_unknown_keys_rejected_before_execution(self):
        for key in ("COMPOSE_PROJECT_NAME", "COMPOSE_FILE", "COMPOSE_ENV_FILES", "COMPOSE_PROFILES",
                    "DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_CONFIG", "GIT_DIR", "UNKNOWN", "PREVIEW_UNKNOWN"):
            with self.subTest(key=key):
                self.write_env()
                with self.envfile.open("a") as stream:
                    stream.write(f"{key}=unrelated-app\n")
                with patch.object(c, "run") as run, self.assertRaises(ValueError):
                    self.control.compose(self.record, "config")
                run.assert_not_called()

    def test_real_parser_demonstrates_file_project_override_and_controller_rejects_it(self):
        docker = shutil.which("docker")
        if not docker:
            self.skipTest("Docker CLI unavailable; real Compose config required for release")
        self.values["COMPOSE_PROJECT_NAME"] = "unrelated-app"
        self.write_env()
        # Reproduce the old forwarding boundary using config only, never a daemon.
        env = {k: v for k, v in os.environ.items() if k in c.COMPOSE_RUNTIME_KEYS}
        env.update(self.values)
        env["PREVIEW_PR_URL"] = "https://github.com/trusted-owner/portable-project/pull/13"
        # New trusted runtime metadata is process-only; this reproduction tests
        # the historical project override independently of that upgrade.
        env["PREVIEW_SPEECH_STATE_DIR"] = str(self.control.root / "state/speech/pr-13")
        result = subprocess.run([docker, "compose", "-f", str(c.TRUSTED / "compose.yaml"),
                                 "--env-file", os.devnull, "config", "--format", "json"],
                                env=env, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout)["name"], "unrelated-app")
        with patch.object(c, "run") as run, self.assertRaises(ValueError):
            self.control.compose(self.record, "config")
        run.assert_not_called()

    def test_trusted_code_and_runtime_configuration_are_preserved(self):
        self.values["PREVIEW_DOCKERFILE"] = "/previous-trusted-checkout/Dockerfile"
        self.write_env()
        before = self.envfile.read_bytes()
        self.control.env.update({"HOME": str(self.base), "SSH_AUTH_SOCK": "/operator/agent.sock",
                                 "UNRELATED_SETTING": "drop", "PYTHONPATH": "/untrusted"})
        with patch.object(c, "run", return_value="") as run:
            self.control.compose(self.record, "config")
        env = run.call_args.kwargs["env"]
        self.assertEqual(env["HOME"], str(self.base))  # ~/.docker config, context and credentials
        self.assertEqual(env["SSH_AUTH_SOCK"], "/operator/agent.sock")
        self.assertEqual(env["PREVIEW_DOCKERFILE"], str(c.TRUSTED / "Dockerfile"))
        self.assertNotIn("UNRELATED_SETTING", env)
        self.assertNotIn("PYTHONPATH", env)
        self.assertIn("--env-file", run.call_args.args[0])
        self.assertEqual(self.envfile.read_bytes(), before)

    def test_duplicate_and_missing_settings_rejected(self):
        for contents in (self.envfile.read_text() + "PREVIEW_PROJECT=unrelated-app\n",
                         self.envfile.read_text().replace("PREVIEW_SOURCE=" + self.values["PREVIEW_SOURCE"] + "\n", "")):
            self.envfile.write_text(contents)
            with patch.object(c, "run") as run, self.assertRaises(ValueError):
                self.control.compose(self.record, "config")
            run.assert_not_called()

    def test_source_and_token_cannot_redirect_compose(self):
        for key in ("PREVIEW_SOURCE", "PREVIEW_TOKEN_FILE"):
            with self.subTest(key=key):
                original = self.values[key]
                self.values[key] = "/unrelated/path"
                self.write_env()
                with patch.object(c, "run") as run, self.assertRaises(ValueError):
                    self.control.compose(self.record, "config")
                run.assert_not_called()
                self.values[key] = original

    def test_inherited_url_cannot_redirect_legacy_fallback(self):
        self.control.env["PREVIEW_PR_URL"] = "https://github.com/attacker/repo/pull/99"
        with patch.object(c, "run", return_value="") as run:
            self.control.compose(self.record, "config")
        self.assertEqual(run.call_args.kwargs["env"]["PREVIEW_PR_URL"], "https://github.com/trusted-owner/portable-project/pull/13")

    def test_wrong_repository_or_pr_metadata_rejected_before_compose(self):
        for key, value in (("PREVIEW_PR", "99"), ("PREVIEW_PR", "13/../../99"),
                           ("PREVIEW_PROJECT", "extractor-pr-99"),
                           ("PREVIEW_PR_URL", "https://github.com/attacker/repo/pull/13"),
                           ("PREVIEW_PR_URL", "https://github.com/trusted-owner/portable-project/pull/99"),
                           ("PREVIEW_PR_URL", "")):
            with self.subTest(key=key, value=value):
                original = dict(self.values)
                self.values[key] = value
                self.write_env()
                with patch.object(c, "run") as run, self.assertRaises(ValueError):
                    self.control.compose(self.record, "config")
                run.assert_not_called()
                self.values = original
        self.write_env()
        with patch.object(c, "REPO", "owner/repo/../../attacker"), patch.object(c, "run") as run, self.assertRaises(ValueError):
            self.control.compose(self.record, "config")
        run.assert_not_called()

    def test_new_candidate_url_is_preserved(self):
        self.values["PREVIEW_PR_URL"] = "https://github.com/trusted-owner/portable-project/pull/13"
        self.write_env()
        before = self.envfile.read_bytes()
        with patch.object(c, "run", return_value="") as run:
            self.control.compose(self.record, "config")
        self.assertEqual(run.call_args.kwargs["env"]["PREVIEW_PR_URL"], self.values["PREVIEW_PR_URL"])
        self.assertEqual(self.envfile.read_bytes(), before)
