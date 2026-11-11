"""Agent-operated enrollment; use the installed trusted copy on mac13."""
import argparse
import fcntl
import json
from pathlib import Path
import datetime as dt
import controller as c
from controller import PLATFORM, REPO, OWNER, LABEL, GH, api, atomic, preview_settings, run


def enroll(config_path, number, settings, renew=False):
    if number < 1:
        raise ValueError("PR number must be positive")
    config = json.loads(config_path.read_text())
    if config.get("schema_version"):
        from installation import load
        config = c.configure(load(config_path))
    root = Path(config["root"]).resolve()
    if not config.get("schema_version") and root != PLATFORM / "apps/media-extractor":
        raise ValueError("Unexpected application root")
    (root / "state").mkdir(parents=True, exist_ok=True, mode=0o700)
    with (root / "state/controller.lock").open("w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        config = json.loads(config_path.read_text())
        pr = api(f"pulls/{number}")
        if (pr["state"] != "open" or pr["user"]["login"] not in c.ACTORS
                or pr["head"]["repo"]["full_name"] != c.REPO
                or config.get("schema_version") and pr["head"]["ref"] != config["branches"].get(str(number))):
            raise ValueError("Enroll only the maintainer's open same-repository PRs")
        allowed = sorted(set(config["allowed_prs"]) | {number})
        if len(allowed) > 2:
            raise ValueError("At most two previews; retire/remove a completed enrollment first")
        previews = config.setdefault("previews", {})
        previews[str(number)] = {**previews.get(str(number), {}), **settings}
        normalized = preview_settings(config, number)
        state_path = root / "state/controller.json"
        state = json.loads(state_path.read_text()) if state_path.exists() else {"previews": {}, "processed": []}
        record = state["previews"].get(str(number))
        expired = record and dt.datetime.fromisoformat(record.get("requestedExpiry", record["expiry"])) <= dt.datetime.now(dt.timezone.utc)
        if record and (expired or record["status"] == "retired") and not renew:
            raise ValueError("Preview expired/retired; pass --renew for another 72-hour review window")
        run([c.GH, "pr", "edit", str(number), "--repo", c.REPO, "--add-label", LABEL])
        config["allowed_prs"] = allowed
        atomic(config_path, config)
        if record and renew:
            # Preserve hostname, token and rollback; start one new notification window.
            c.renew_record(record)
            atomic(state_path, state)
        host = record["host"] if record else f"extractor-{normalized['platform']}-pr-{number}.{config.get('hostname_suffix', 'alfredji.com')}"
        print(f"Enrolled PR #{number}: https://{host}/ (not ready until controller verification)")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, required=True)
    parser.add_argument("--pr", type=int, required=True)
    parser.add_argument("--platform")
    parser.add_argument("--verification", choices=["general", "media"])
    parser.add_argument("--provider", choices=["youtube"])
    parser.add_argument("--label")
    parser.add_argument("--smoke-url")
    parser.add_argument("--image-kind", choices=["thumbnail", "image"])
    parser.add_argument("--renew", action="store_true")
    args = parser.parse_args()
    settings = {}
    for key, value in [("platform", args.platform), ("verification", args.verification), ("provider", args.provider), ("label", args.label), ("smoke_url", args.smoke_url), ("image_kind", args.image_kind)]:
        if value is not None:
            settings[key] = value
    enroll(args.config, args.pr, settings, args.renew)


if __name__ == "__main__":
    main()
