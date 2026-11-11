"""Neutral prose and one short PR contract; identifiers in URLs/code are exempt."""
from pathlib import Path
import re
import subprocess
import unittest


class DocumentationTests(unittest.TestCase):
    def test_neutral_project_prose(self):
        root = Path(__file__).resolve().parent.parent
        files = subprocess.check_output(["git", "ls-files", "*.md"], cwd=root, text=True).splitlines()
        violations = []
        # Session decision records preserve historical user attribution.
        files = [name for name in files if not name.startswith(".grilling/")]
        for name in files + ["deploy/controller.py", "deploy/feedback.py", "deploy/enroll.py"]:
            text = (root / name).read_text()
            text = re.sub(r"```.*?```", "", text, flags=re.S)
            text = re.sub(r"`[^`\n]+`|https?://[^\s)]+", "", text)
            if re.search(r"\bAli(?:['’]s)?\b|\bI (?:want|use|approve)\b|\bmy (?:server|Obsidian|project)\b", text):
                violations.append(name)
        self.assertEqual(violations, [], "Use neutral roles in project prose")

    def test_short_pr_contract(self):
        text = Path(__file__).resolve().parent.parent.joinpath(".github/pull_request_template.md").read_text()
        self.assertEqual(re.findall(r"^## (.+)$", text, re.M), ["Change", "Risks and limits", "Review"])
