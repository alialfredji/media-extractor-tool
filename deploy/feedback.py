"""Small explicit handoff queue for the owning worker; no unattended merge.

The controller queues only Ali's revision commands / changes-requested reviews.
The owning agent claims a task, revises the same PR branch, then acknowledges
the checked replacement SHA. This interface is deliberately separate from poll.
"""
import argparse
import datetime as dt
import fcntl
import json
from pathlib import Path
import re
from controller import atomic, api, checked, feedback_lock, OWNER, REPO


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["list", "claim", "complete"])
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--id")
    parser.add_argument("--owner")
    parser.add_argument("--sha")
    args = parser.parse_args()
    directory = args.root / "state/feedback"
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    if args.action == "list":
        for path in sorted(directory.glob("*.json")):
            print(path.read_text())
        return
    if not args.id or not re.fullmatch(r"(?:comment|review)-\d+", args.id):
        parser.error("Use an exact queued feedback ID")
    path = directory / f"{args.id}.json"
    with feedback_lock(directory):
        event = json.loads(path.read_text())
        if not args.owner or len(args.owner) > 120:
            parser.error("Name the owning worker")
        if args.action == "claim":
            if event["status"] == "claimed" and event.get("owner") == args.owner:
                print(f"{args.id}: claimed")
                return
            if event["status"] != "queued":
                parser.error("Task already claimed or completed")
            event.update(status="claimed", owner=args.owner)
        else:
            if event.get("owner") != args.owner or event["status"] != "claimed":
                parser.error("Only the claiming worker can complete this task")
            if not args.sha or not re.fullmatch(r"[a-f0-9]{40}", args.sha) or args.sha == event["observedHead"]:
                parser.error("Supply the new checked revision SHA")
            pr = api(f"pulls/{event['pr']}")
            if (pr.get("state") != "open" or pr.get("user", {}).get("login") != OWNER
                    or pr["head"].get("repo", {}).get("full_name") != REPO
                    or pr["head"]["sha"] != args.sha or pr["head"]["ref"] != event["branch"] or not checked(args.sha)):
                parser.error("The same PR branch must have successful checks at the supplied current SHA")
            event.update(status="completed", revisedSha=args.sha)
        event["updatedAt"] = dt.datetime.now(dt.timezone.utc).isoformat()
        atomic(path, event)
        print(f"{args.id}: {event['status']}")


if __name__ == "__main__":
    main()
