"""Trusted Bake boundary; daemon-free regression checks."""
import json
import shutil
import subprocess
import unittest
from unittest.mock import patch

import controller as c
import test_legacy_compose


class BuildEntitlementTests(unittest.TestCase):
    setUp = test_legacy_compose.LegacyComposeTests.setUp
    write_env = test_legacy_compose.LegacyComposeTests.write_env

    def test_other_build_targets_and_options_are_rejected(self):
        for args in (("build",), ("build", "egress"), ("build", "app", "gateway"),
                     ("build", "--build-arg", "REVISION=other", "app")):
            with self.subTest(args=args), patch.object(c, "run") as run, self.assertRaises(ValueError):
                self.control.compose(self.record, *args)
            run.assert_not_called()

    def test_build_grants_only_exact_trusted_dockerfile_and_candidate(self):
        self.values["PREVIEW_IMAGE"] = "media-extractor:" + "a" * 40 + "-" + "b" * 32
        self.values["PREVIEW_DOCKERFILE"] = "/old-controller/Dockerfile"
        self.write_env()
        self.control.env.update({"BUILDX_BAKE_FILE": "/untrusted/bake.hcl",
                                 "BUILDX_BAKE_ENTITLEMENTS_FS": "0",
                                 "COMPOSE_FILE": "/untrusted/compose.yaml",
                                 "PREVIEW_IMAGE": "untrusted:latest"})
        before = self.envfile.read_bytes()
        with patch.object(c, "run", return_value="") as run:
            self.control.compose(self.record, "build", "app")
        self.assertEqual(run.call_args.args[0], [
            c.DOCKER, "buildx", "bake", "-f", c.TRUSTED / "compose.yaml",
            "--allow=fs.read=" + str(c.TRUSTED / "Dockerfile"),
            "--allow=fs.read=" + self.values["PREVIEW_SOURCE"], "--load", "app"])
        self.assertEqual(run.call_args.kwargs["cwd"], c.TRUSTED)
        env = run.call_args.kwargs["env"]
        self.assertFalse(any(k.startswith(("BUILDX_", "COMPOSE_", "DOCKER_")) for k in env))
        self.assertEqual(env["PREVIEW_IMAGE"], self.values["PREVIEW_IMAGE"])
        self.assertEqual(env["PREVIEW_SHA"], self.record["sha"])
        self.assertEqual(env["PREVIEW_DOCKERFILE"], str(c.TRUSTED / "Dockerfile"))
        self.assertEqual(self.envfile.read_bytes(), before)

    def test_real_bake_definition_keeps_exact_candidate_tag_and_revision(self):
        docker = shutil.which("docker")
        if not docker:
            self.skipTest("Docker CLI unavailable; real Bake config required for release")
        subprocess.run([docker, "buildx", "version"], check=True, capture_output=True)
        self.values["PREVIEW_IMAGE"] = "media-extractor:" + "a" * 40 + "-" + "b" * 32
        self.write_env()
        def print_only(args, **kwargs):
            self.assertEqual(args[1:3], ["buildx", "bake"])
            result = subprocess.run([*map(str, args), "--print"], **kwargs,
                                    capture_output=True, text=True, timeout=30)
            self.assertEqual(result.returncode, 0, result.stderr)
            definition = json.loads(result.stdout)
            self.assertEqual(set(definition["target"]), {"app"})
            app = definition["target"]["app"]
            self.assertEqual(app["context"], self.values["PREVIEW_SOURCE"])
            self.assertEqual(app["dockerfile"], str(c.TRUSTED / "Dockerfile"))
            self.assertEqual(app["tags"], [self.values["PREVIEW_IMAGE"]])
            self.assertEqual(app["args"]["REVISION"], self.record["sha"])
            return result.stdout
        with patch.object(c, "DOCKER", docker), patch.object(c, "run", side_effect=print_only):
            self.control.compose(self.record, "build", "app")
