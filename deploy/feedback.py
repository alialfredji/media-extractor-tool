"""Small explicit handoff queue for the owning worker; no unattended merge.

The controller queues only the maintainer's revision commands / changes-requested reviews.
The owning agent claims a task, revises the same PR branch, then acknowledges
the checked replacement SHA. This interface is deliberately separate from poll.
"""
import argparse
import datetime as dt
import fcntl
import json
from pathlib import Path
import re
import controller as c
from controller import atomic, api, checked, feedback_lock, OWNER, REPO


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["list", "claim", "complete"])
    parser.add_argument("--root", type=Path)
    parser.add_argument("--config", type=Path)
    parser.add_argument("--id")
    parser.add_argument("--owner")
    parser.add_argument("--sha")
    args = parser.parse_args()
    config = None
    if args.config:
        from installation import load
        config = c.configure(load(args.config))
        if args.root and args.root.resolve() != Path(config["root"]):
            parser.error("Root differs from trusted installation")
        args.root = Path(config["root"])
    if not args.root:
        parser.error("Supply the trusted installation config")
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
            event.update(status="claimed", stage="worker_active", owner=args.owner)
        else:
            if event.get("owner") != args.owner or event["status"] != "claimed":
                parser.error("Only the claiming worker can complete this task")
            if not args.sha or not re.fullmatch(r"[a-f0-9]{40}", args.sha) or args.sha == event["observedHead"]:
                parser.error("Supply the new checked revision SHA")
            pr = api(f"pulls/{event['pr']}")
            if (pr.get("state") != "open" or pr.get("user", {}).get("login") not in c.ACTORS
                    or pr["head"].get("repo", {}).get("full_name") != c.REPO
                    or config and config["branches"].get(str(event["pr"])) != event["branch"]
                    or pr["head"]["sha"] != args.sha or pr["head"]["ref"] != event["branch"] or not checked(args.sha)):
                parser.error("The same PR branch must have successful checks at the supplied current SHA")
            event.update(status="completed", stage="checks_pending", revisedSha=args.sha, targetHead=args.sha)
        event["updatedAt"] = dt.datetime.now(dt.timezone.utc).isoformat()
        atomic(path, event)
        print(f"{args.id}: {event['status']}")


if __name__ == "__main__":
    main()
