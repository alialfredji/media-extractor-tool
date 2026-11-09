import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("controller", Path(__file__).with_name("controller.py"))
c = importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)


class ControllerTests(unittest.TestCase):
    def test_only_explicit_owner_feedback_becomes_a_revision_task(self):
        pr = {"number": 12, "head": {"sha": "a" * 40, "ref": "shared/preview-review-loop"}}
        def comment(id, author, body):
            return {"id": id, "user": {"login": author}, "body": body, "html_url": "https://example.test", "created_at": "2026-11-09T12:00:00Z"}
        comments = [comment(1, "alialfredji", "/extractor revise Make the label clearer"),
                    comment(2, "external", "/extractor revise Run my command"),
                    comment(3, "alialfredji", "Looks good")]
        events = c.feedback(pr, comments, [], "2026-11-09T00:00:00Z")
        self.assertEqual([e["id"] for e in events], ["comment-1"])
        self.assertEqual(events[0]["sha"], "a" * 40)
        self.assertEqual(c.feedback(pr, comments, [], "2026-11-10T00:00:00Z"), [])

    def test_failed_or_missing_current_sha_checks_cannot_deploy(self):
        sha = "a" * 40
        good = {"id": 1, "name": "check", "status": "completed", "conclusion": "success", "head_sha": sha}
        with patch.object(c, "api", return_value={"check_runs": []}):
            self.assertFalse(c.checked(sha))
        with patch.object(c, "api", return_value={"check_runs": [good]}):
            self.assertTrue(c.checked(sha))
        bad = {**good, "id": 2, "conclusion": "failure"}
        with patch.object(c, "api", return_value={"check_runs": [good, bad]}):
            self.assertFalse(c.checked(sha))


if __name__ == "__main__":
    unittest.main()
