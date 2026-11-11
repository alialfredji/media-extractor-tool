"""Validated operator-owned installation contract. No discovery from PR source."""
import argparse
import copy
import datetime as dt
import json
import os
from pathlib import Path
import re
import stat
import subprocess


def load(path):
    path = Path(path)
    if path.is_symlink() or not stat.S_ISREG(path.stat().st_mode) or path.stat().st_mode & 0o077:
        raise ValueError("Operator configuration must be a private regular file (0600)")
    config = validate(json.loads(path.read_text()))
    resolved = path.resolve()
    for source in (Path(config["root"]) / name for name in ("repo", "worktrees", "workers")):
        if resolved == source.resolve() or source.resolve() in resolved.parents:
            raise ValueError("Operator configuration must be outside changing source/worktrees")
    # The platform itself may be versioned while its restricted secrets are
    # ignored. This exception never admits app source or unrelated checkouts.
    repositories = [parent for parent in resolved.parents if (parent / ".git").exists()]
    if repositories:
        platform = Path(config["platform_root"])
        secret_dir = Path(config["secret_dir"])
        if repositories != [platform] or secret_dir not in resolved.parents:
            raise ValueError("Operator configuration must be outside changing source/worktrees")
        private_paths = [resolved, *list(resolved.parents)[:list(resolved.parents).index(platform)]]
        if any(item.stat().st_uid != os.getuid() or item.stat().st_mode & 0o077 for item in private_paths):
            raise ValueError("Versioned platform configuration requires operator-owned private secrets")
        # Do not let inherited Git overrides redirect the index/worktree checks.
        env = {key: value for key, value in os.environ.items() if not key.startswith("GIT_")}
        relative = str(resolved.relative_to(platform))
        def git(*args, input_text=None):
            return subprocess.run([config["tools"]["git"], "-C", str(platform), *args],
                                  env=env, input=input_text, capture_output=True, text=True, timeout=30)
        try:
            top = git("rev-parse", "--show-toplevel")
            tracked = git("ls-files", "--error-unmatch", "--", relative)
            ignored = git("check-ignore", "--no-index", "-z", "--stdin", input_text=relative + "\0")
            if (top.returncode != 0 or top.stdout.strip() != str(platform)
                    or tracked.returncode != 1 or ignored.returncode != 0
                    or ignored.stdout != relative + "\0"):
                raise ValueError("Operator configuration must be untracked and ignored by the platform repository")
        except (OSError, subprocess.TimeoutExpired):
            raise ValueError("Cannot verify operator configuration Git boundary") from None
    return config


def speech_settings(config):
    """Server-only limits; legacy adoption cannot implicitly enable new policy."""
    speech = config.get("speech", {})
    if "speech" in config and config.get("schema_version") != 1:
        raise ValueError("Speech settings require a versioned installation upgrade")
    if not isinstance(speech, dict) or speech.keys() - {"concurrency", "daily_budget_usd", "max_duration_seconds"}:
        raise ValueError("Invalid speech settings")
    result = {}
    for key, default, maximum, minimum in (("concurrency", 5, 20, 1), ("daily_budget_usd", 1, 100, 0), ("max_duration_seconds", 3600, 14400, 1)):
        value = speech.get(key, default)
        if (type(value) not in (int, float) or not minimum <= value <= maximum
                or key != "daily_budget_usd" and type(value) is not int):
            raise ValueError("Invalid speech limit")
        result[key] = value
    return result


def validate(value, tools=True):
    config = copy.deepcopy(value)
    def require(ok, category):
        if not ok:
            raise ValueError("Invalid installation " + category)
    require(type(config.get("schema_version")) is int and config["schema_version"] == 1, "schema version")
    speech_settings(config)
    require(bool(re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", config.get("repository", ""))), "repository")
    actors = config.get("feedback_actors", [])
    require(isinstance(actors, list) and bool(actors) and all(isinstance(a, str) and re.fullmatch(r"[A-Za-z0-9-]+", a) for a in actors), "actors")
    require(bool(re.fullmatch(r"(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}", config.get("hostname_suffix", ""))), "hostname suffix")
    paths = {}
    for key in ("platform_root", "root", "secret_dir", "trusted_dir", "hermes_root"):
        raw = config.get(key, "")
        require(isinstance(raw, str) and Path(raw).is_absolute() and not any(c in raw for c in "\n\r\x00"), key)
        paths[key] = Path(raw).resolve()
        require(paths[key] != Path("/"), key)
        config[key] = str(paths[key])
    def overlaps(a, b):
        return a == b or a in b.parents or b in a.parents
    for a, b in (("root", "secret_dir"), ("root", "hermes_root"), ("secret_dir", "trusted_dir")):
        require(not overlaps(paths[a], paths[b]), "path overlap")
    for child in ("repo", "worktrees", "workers", "state"):
        require(not overlaps(paths["root"] / child, paths["trusted_dir"]), "trusted/source overlap")
    require(paths["platform_root"] in paths["root"].parents and paths["platform_root"] in paths["secret_dir"].parents, "host containment")
    executables = config.get("tools", {})
    for name in ("git", "gh", "docker", "hermes", "python", "node", "npm"):
        executable = executables.get(name, "")
        require(isinstance(executable, str) and Path(executable).is_absolute(), "executable " + name)
        if tools:
            require(Path(executable).is_file() and os.access(executable, os.X_OK), "executable " + name)
    worker = config.get("feedback_worker", {})
    require(isinstance(worker, dict) and all(re.fullmatch(r"[a-zA-Z0-9_-]{1,60}", worker.get(k, "")) for k in ("board", "assignee")), "worker")
    recipient = config.get("approved_private_target", "")
    require(bool(re.fullmatch(r"slack:D[A-Z0-9]{8,}", recipient)) and config.get("hermes_target") == recipient, "private destination")
    allowed = config.get("allowed_prs", [])
    require(isinstance(allowed, list) and len(allowed) <= 2 and all(type(n) is int and n > 0 for n in allowed), "selected PRs")
    branches = config.get("branches", {})
    for number in allowed:
        branch = branches.get(str(number), "")
        require(bool(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._/-]{0,180}", branch)) and ".." not in branch and not branch.endswith(("/", ".", ".lock")) and "//" not in branch, "branch")
    ci = config.get("ci", {})
    require(ci.get("name") == "check" and type(ci.get("app_id")) is int and ci["app_id"] > 0 and bool(re.fullmatch(r"\.github/workflows/[A-Za-z0-9_-]+\.ya?ml", ci.get("workflow", ""))), "CI identity")
    try:
        require(dt.datetime.fromisoformat(config["feedback_since"].replace("Z", "+00:00")).tzinfo is not None, "feedback timestamp")
    except (KeyError, TypeError, ValueError):
        raise ValueError("Invalid installation feedback timestamp") from None
    for key, default, maximum in (("history_limit", 2, 5), ("retry_limit", 3, 5)):
        config.setdefault(key, default)
        require(type(config[key]) is int and 1 <= config[key] <= maximum, key)
    for key in ("publish_enabled", "notifications_enabled"):
        require(type(config.get(key, False)) is bool, key)
    require(bool(re.fullmatch(r"[A-Za-z0-9.-]{1,120}", config.get("schedule_label", "com.alfredji.media-extractor-preview-review"))), "schedule label")
    return config


def migrate(legacy, installation, state):
    """Pure dry-run mapping; caller must explicitly install reviewed output."""
    result = validate(installation)
    for key in ("root", "secret_dir", "repository", "feedback_actors", "hostname_suffix", "branches", "hermes_target", "allowed_prs", "feedback_since", "feedback_worker"):
        old = str(Path(legacy[key]).resolve()) if key in {"root", "secret_dir"} and key in legacy else legacy.get(key)
        if key in legacy and old != result.get(key):
            raise ValueError("Migration changes existing " + key)
    result["previews"] = copy.deepcopy(legacy.get("previews", {}))
    for key in ("publish_enabled", "notifications_enabled"):
        result[key] = legacy.get(key, False)
    for number, record in state.get("previews", {}).items():
        if record.get("status") != "retired" and int(number) not in result["allowed_prs"]:
            raise ValueError("Migration would remove an active enrollment")
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, required=True)
    parser.add_argument("--legacy", type=Path)
    parser.add_argument("--state", type=Path)
    args = parser.parse_args()
    config = load(args.config)
    if args.legacy:
        if not args.state:
            parser.error("Migration check requires an explicit state file")
        migrated = migrate(json.loads(args.legacy.read_text()), config, json.loads(args.state.read_text()))
        for key, default in (("previews", {}), ("publish_enabled", False), ("notifications_enabled", False)):
            if config.get(key, default) != migrated.get(key, default):
                raise ValueError("Migration candidate changes existing " + key)
    print("Installation valid; dry-run only, no live resources changed")


if __name__ == "__main__":
    main()
