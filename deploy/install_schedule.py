"""Install only this controller's LaunchAgent after a successful manual pass."""
import argparse
import json
import os
from pathlib import Path
import plistlib
import subprocess


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", type=Path, required=True)
    args = parser.parse_args()
    config = json.loads(args.config.read_text())
    root = Path(config["root"])
    state = json.loads((root / "state/controller.json").read_text())
    if not any(p["status"] == "deployed" for p in state["previews"].values()):
        parser.error("First verify one manual controller deployment")
    label = "com.alfredji.media-extractor-preview-review"
    path = Path.home() / "Library/LaunchAgents" / (label + ".plist")
    logs = [root / "state/controller.stdout.log", root / "state/controller.stderr.log"]
    for log in logs:
        log.touch(mode=0o600, exist_ok=True)
        log.chmod(0o600)
    program = Path(__file__).resolve().with_name("controller.py")
    value = {"Label": label, "ProgramArguments": ["/usr/bin/python3", str(program), "--config", str(args.config.resolve())],
             "StartInterval": 300, "RunAtLoad": True,
             "StandardOutPath": str(logs[0]), "StandardErrorPath": str(logs[1]),
             "EnvironmentVariables": {"PYTHONUNBUFFERED": "1"}}
    if path.exists() and plistlib.loads(path.read_bytes()) != value:
        parser.error("Existing scheduler differs; inspect and retain its rollback before replacement")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(plistlib.dumps(value))
    path.chmod(0o600)
    target = f"gui/{os.getuid()}/{label}"
    if subprocess.run(["launchctl", "print", target], capture_output=True).returncode:
        subprocess.run(["launchctl", "bootstrap", f"gui/{os.getuid()}", str(path)], check=True)
    subprocess.run(["launchctl", "print", target], check=True, stdout=subprocess.DEVNULL)
    print("Loaded dedicated 300-second preview controller schedule:", label)


if __name__ == "__main__":
    main()
