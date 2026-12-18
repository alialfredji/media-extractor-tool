import importlib.util
import json
import logging
import sqlite3
import contextlib
import io
import sys
from unittest.mock import patch
from pathlib import Path
from types import SimpleNamespace
import unittest


class PrivateNotifyTests(unittest.TestCase):
    def adapter(self):
        spec = importlib.util.spec_from_file_location("private_notify", Path(__file__).with_name("notify.py"))
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module

    def test_exact_approved_channel_uses_native_loader_and_redacted_mirror(self):
        adapter = self.adapter()
        calls, mirrors = [], []
        body = "Open preview: https://preview.example/#access=synthetic_channel_marker"
        def mirror(platform, chat, text, thread):
            mirrors.append(text)
        tool = SimpleNamespace(_mirror_sent_message=mirror)
        def send(args):
            calls.append(args)
            tool._mirror_sent_message("slack", "C0123456789", args["message"], None)
            print(body)
            logging.error(body)
            return {"success": True, "message_id": "1730000000.123456"}
        tool.send_message_tool = send
        output = io.StringIO()
        with patch.dict(sys.modules, {"tools": SimpleNamespace(send_message_tool=tool),
                                      "hermes_cli": SimpleNamespace(),
                                      "hermes_cli.send_cmd": SimpleNamespace(_load_hermes_env=lambda: calls.append("load"))}), contextlib.redirect_stdout(output), contextlib.redirect_stderr(output):
            receipt = adapter.send_private("slack:C0123456789", body)
        self.assertEqual(calls, ["load", {"action": "send", "target": "slack:C0123456789", "message": body}])
        self.assertEqual(mirrors, ["Open preview: https://preview.example/#access=[redacted]"])
        self.assertEqual(output.getvalue(), "")
        self.assertEqual(receipt, {"success": True, "target": "slack:C0123456789", "message_id": "1730000000.123456"})
        self.assertIs(tool._mirror_sent_message, mirror)

    def test_approved_override_cannot_authorize_other_targets_before_runtime_or_stdin(self):
        adapter = self.adapter()
        targets = ["slack:C0123456780", "slack:C0123456789:thread", "slack:C0123456789\n", "slack:D0123456780"]
        for target in targets:
            with self.subTest(target=target), patch.object(sys, "argv", ["notify.py", "--target", target, "--approved-target", target]), patch.object(sys, "stdin") as stdin, patch.dict(sys.modules, {"hermes_cli.send_cmd": SimpleNamespace(_load_hermes_env=lambda: self.fail("runtime loaded"))}), contextlib.redirect_stdout(io.StringIO()):
                self.assertFalse(adapter.private_target(target, target))
                self.assertFalse(adapter.send_private(target, "synthetic", approved=target)["success"])
                self.assertEqual(adapter.main(), 1)
                stdin.read.assert_not_called()

    def test_channel_main_reads_message_only_from_stdin(self):
        adapter = self.adapter()
        body = "https://preview.example/#access=synthetic_stdin_marker"
        output = io.StringIO()
        with patch.object(sys, "argv", ["notify.py", "--target", "slack:C0123456789"]), patch.object(sys, "stdin", io.StringIO(body)), patch.object(adapter, "send_private", return_value={"success": True}) as send, contextlib.redirect_stdout(output):
            self.assertEqual(adapter.main(), 0)
        self.assertEqual(send.call_args.args, ("slack:C0123456789", body))
        self.assertNotIn(body, output.getvalue())

    def test_configure_send_preserves_runtime_bridge_and_pins_channel(self):
        spec = importlib.util.spec_from_file_location("configure_notify", Path(__file__).with_name("configure_notify.py"))
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        with patch.object(sys, "argv", ["configure_notify.py", "--send", "--hermes-root", str(Path(__file__).parent)]), patch.object(module.subprocess, "check_output", return_value=b'["/synthetic/python"]') as resolve, patch.object(module.os, "access", return_value=True), patch.object(module.os, "execv", side_effect=SystemExit) as execute:
            with self.assertRaises(SystemExit):
                module.main()
        resolve.assert_called_once()
        owner, argv = execute.call_args.args
        self.assertEqual(owner, "/synthetic/python")
        self.assertEqual(argv[:4], [owner, "-I", "-B", "-c"])
        self.assertIn("runtime_command", argv[4])
        self.assertEqual(argv[-3:], [str(Path(module.__file__).with_name("notify.py")), "--target", "slack:C0123456789"])
        self.assertFalse(any("#access=" in arg for arg in argv))

    def test_production_path_uses_native_hermes_environment_loader_before_send(self):
        adapter = self.adapter()
        calls = []
        def send(args):
            calls.append("send")
            return json.dumps({"success": True})
        tool = SimpleNamespace(_mirror_sent_message=lambda *args: True, send_message_tool=send)
        with patch.dict(sys.modules, {"tools": SimpleNamespace(send_message_tool=tool), "hermes_cli": SimpleNamespace(), "hermes_cli.send_cmd": SimpleNamespace(_load_hermes_env=lambda: calls.append("native_environment"))}):
            receipt = adapter.send_private("slack:D0123456789", "synthetic")
        self.assertTrue(receipt["success"])
        self.assertEqual(calls, ["native_environment", "send"])

    def test_other_valid_dm_refused_before_runtime_resolution_or_send(self):
        adapter = self.adapter()
        calls = []
        tool = SimpleNamespace(_mirror_sent_message=lambda *args: True,
                               send_message_tool=lambda args: calls.append("send") or json.dumps({"success": True}))
        loader = SimpleNamespace(_load_hermes_env=lambda: calls.append("native_environment"))
        with patch.dict(sys.modules, {"tools": SimpleNamespace(send_message_tool=tool),
                                      "hermes_cli": SimpleNamespace(), "hermes_cli.send_cmd": loader}):
            receipt = adapter.send_private("slack:D0123456780", "synthetic")
        self.assertFalse(receipt["success"])
        self.assertEqual(calls, [])

    def test_outbound_link_complete_but_original_mirror_only_receives_redacted_text(self):
        adapter = self.adapter()
        token = "synthetic_private_marker"
        body = "Preview: https://preview.example/#access=" + token
        outbound = []
        database = sqlite3.connect(":memory:")
        self.addCleanup(database.close)
        database.execute("create table transcript (body text)")
        tool = SimpleNamespace()
        def mirror(platform, chat, text, thread):
            database.execute("insert into transcript values (?)", (text,))
            return True
        tool._mirror_sent_message = mirror
        def send(args):
            outbound.append(args["message"])
            tool._mirror_sent_message("slack", "D0123456789", args["message"], None)
            logging.error(args["message"])
            print(args["message"])
            return json.dumps({"success": True, "message_id": "1730000000.123456", "body": body})
        tool.send_message_tool = send
        output = io.StringIO()
        with contextlib.redirect_stdout(output), contextlib.redirect_stderr(output):
            receipt = adapter.send_private("slack:D0123456789", body, tool=tool)
        persisted = [row[0] for row in database.execute("select body from transcript")]
        self.assertTrue(outbound == [body])
        self.assertTrue(len(persisted) == 1 and token not in persisted[0])
        self.assertTrue(token not in json.dumps(receipt) + output.getvalue())
        self.assertEqual(receipt, {"success": True, "target": "slack:D0123456789", "message_id": "1730000000.123456"})
        self.assertIs(tool._mirror_sent_message, mirror)

    def test_invalid_target_and_send_failure_never_expose_untrusted_result(self):
        adapter = self.adapter()
        calls = []
        tool = SimpleNamespace(_mirror_sent_message=lambda *args: None,
                               send_message_tool=lambda args: calls.append(args) or json.dumps({"success": False, "error": args["message"]}))
        for target in ["slack:C0ANKRRUZ2S", "slack:D123:thread", "slack:D123\n", "slack:U123"]:
            receipt = adapter.send_private(target, "confidential", tool=tool)
            self.assertFalse(receipt["success"])
        self.assertEqual(calls, [])
        receipt = adapter.send_private("slack:D0123456789", "confidential", tool=tool)
        self.assertFalse(receipt["success"])
        self.assertFalse("confidential" in json.dumps(receipt))
        def fail(args):
            raise RuntimeError(args["message"])
        tool.send_message_tool = fail
        self.assertFalse(adapter.send_private("slack:D0123456789", "confidential", tool=tool)["success"])


if __name__ == "__main__":
    unittest.main()
