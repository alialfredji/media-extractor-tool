"""Exercise workspace lockfile installation with a real additional dependency."""
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


class WorkspaceBuildTests(unittest.TestCase):
    def test_complete_source_precedes_dependency_install(self):
        dockerfile = Path(__file__).with_name("Dockerfile").read_text()
        before_install = dockerfile.split("RUN npm ci", 1)[0]
        self.assertIn("COPY . .", before_install)
        self.assertNotIn("packages/youtube/package.json", before_install)
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "packages/new-provider").mkdir(parents=True)
            (root / "packages/helper").mkdir()
            (root / "package.json").write_text(json.dumps({"name": "fixture", "private": True, "workspaces": ["packages/*"]}))
            (root / "packages/new-provider/package.json").write_text(json.dumps({"name": "fixture-provider", "version": "1.0.0", "dependencies": {"fixture-helper": "1.0.0"}}))
            (root / "packages/helper/package.json").write_text(json.dumps({"name": "fixture-helper", "version": "1.0.0", "main": "index.js"}))
            (root / "packages/helper/index.js").write_text("module.exports = 42;")
            for args in (["npm", "install", "--package-lock-only", "--offline", "--ignore-scripts"], ["npm", "ci", "--offline", "--ignore-scripts"], ["node", "-e", "if(require('fixture-helper')!==42)process.exit(1)"]):
                result = subprocess.run(args, cwd=root, capture_output=True, timeout=60)
                self.assertEqual(result.returncode, 0, "Workspace dependency installation failed")
            self.assertTrue((root / "package-lock.json").is_file())
