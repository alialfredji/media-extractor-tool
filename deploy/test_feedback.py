import contextlib
import importlib.util
import io
from pathlib import Path
import sys
import json
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parent))
import feedback as f
import controller as c


class FeedbackTests(unittest.TestCase):
    def invoke(self, event, action, *options, pr=None, checked=True):
        output = io.StringIO()
        arguments = ["feedback.py", action, "--root", "/unused", "--id", "comment-123", "--owner", "worker", *options]
        with patch.object(sys, "argv", arguments), patch.object(Path, "mkdir"), patch.object(Path, "open", return_value=io.StringIO()), patch.object(Path, "read_text", return_value=json.dumps(event)), patch.object(f.fcntl, "flock"), patch.object(f, "atomic") as atomic, patch.object(f, "api", return_value=pr), patch.object(f, "checked", return_value=checked), contextlib.redirect_stdout(output):
            f.main()
        return atomic

    def event(self):
        return {"status": "claimed", "owner": "worker", "pr": 13, "branch": "shared/preview-review-loop", "observedHead": "a" * 40}

    def test_same_owner_claim_retry_is_idempotent_and_never_resets_completed(self):
        self.invoke(self.event(), "claim").assert_not_called()
        with self.assertRaises(SystemExit):
            self.invoke({**self.event(), "status": "completed", "revisedSha": "b" * 40}, "claim")

    def test_durable_completion_remains_authoritative_for_exact_current_checked_branch(self):
        sha = "b" * 40
        pr = {"state": "open", "user": {"login": c.OWNER}, "head": {"sha": sha, "ref": "shared/preview-review-loop", "repo": {"full_name": c.REPO}}}
        self.assertEqual(self.invoke(self.event(), "complete", "--sha", sha, pr=pr).call_args.args[1]["status"], "completed")
        for bad in [{**pr, "head": {**pr["head"], "ref": "another-branch"}}, {**pr, "head": {**pr["head"], "sha": "c" * 40}}, {**pr, "state": "closed"}]:
            with self.assertRaises(SystemExit):
                self.invoke(self.event(), "complete", "--sha", sha, pr=bad)
        with self.assertRaises(SystemExit):
            self.invoke(self.event(), "complete", "--sha", sha, pr=pr, checked=False)


if __name__ == "__main__":
    unittest.main()
