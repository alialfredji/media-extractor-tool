"""Trusted single-process private delivery adapter; never install into Hermes.

Launch via configure_notify.py: dynamically resolve the Hermes
runtime owner and use hermes_cli._launchers.runtime_command for this exact helper.
The bridge uses isolated Python and the fixed existing Hermes installation.
The full message arrives on stdin, never argv or a persistent message file.
"""
import argparse
import contextlib
import io
import json
import logging
import os
import re
import sys

# The operator sets the real Slack targets on the server. The defaults are placeholders.
APPROVED_PRIVATE_DM = os.environ.get("PREVIEW_SLACK_DM", "slack:D0123456789")
APPROVED_PREVIEW_CHANNEL = os.environ.get("PREVIEW_SLACK_CHANNEL", "slack:C0123456789")
APPROVED_TARGETS = (APPROVED_PREVIEW_CHANNEL, APPROVED_PRIVATE_DM)


def private_target(target, approved=None):
    # An argv override may narrow the policy, never authorize another target.
    # Keep the previously approved DM for installed helper invocations.
    return isinstance(target, str) and target in APPROVED_TARGETS and (approved is None or target == approved)


def send_private(target, message, tool=None, approved=None):
    failure = {"success": False, "stage": "private_delivery"}
    if not private_target(target, approved) or not isinstance(message, str) or not message or len(message.encode("utf-8")) > 16384:
        return failure
    # Some platform failures echo the outbound body. Suppress logging/stdout in
    # this dedicated process, including imports; never serialize raw results/errors.
    previous = logging.root.manager.disable
    logging.disable(sys.maxsize)
    try:
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            if tool is None:
                # Same preparation used by native `hermes send`; reuse its
                # credential/environment handling instead of implementing one.
                from hermes_cli.send_cmd import _load_hermes_env
                _load_hermes_env()
                from tools import send_message_tool as tool
            original = tool._mirror_sent_message
            def redacted_mirror(platform, chat, text, thread):
                safe = re.sub(r"#access=[^\s<>\"']*", "#access=[redacted]", text)
                return original(platform, chat, safe, thread)
            tool._mirror_sent_message = redacted_mirror
            try:
                # Keep Hermes's normal resolution, routing, authentication and
                # relay egress/security checks. No direct platform API calls.
                result = tool.send_message_tool({"action": "send", "target": target, "message": message})
            finally:
                tool._mirror_sent_message = original
            if isinstance(result, str):
                result = json.loads(result)
            if not isinstance(result, dict) or result.get("success") is not True or result.get("skipped") or result.get("partial_success"):
                return failure
            receipt = {"success": True, "target": target}
            identifier = result.get("message_id")
            # Slack timestamps only, not arbitrary adapter-provided text.
            if isinstance(identifier, str) and re.fullmatch(r"\d{10,16}\.\d{1,10}", identifier) and identifier not in message:
                receipt["message_id"] = identifier
            return receipt
    except BaseException:
        return failure
    finally:
        logging.disable(previous)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target", required=True)
    parser.add_argument("--approved-target")
    args = parser.parse_args()
    if not private_target(args.target, args.approved_target):
        print(json.dumps({"success": False, "stage": "private_delivery"}))
        return 1
    try:
        message = sys.stdin.read(16385)
        receipt = send_private(args.target, message, approved=args.approved_target)
    except BaseException:
        receipt = {"success": False, "stage": "private_delivery"}
    print(json.dumps(receipt))
    return 0 if receipt["success"] else 1


if __name__ == "__main__":
    sys.exit(main())
