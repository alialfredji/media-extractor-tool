"""Install only this controller's LaunchAgent after a successful manual pass."""
import argparse
import json
import os
from pathlib import Path
import plistlib
import subprocess
import fcntl
from installation import load


class BoundedLog:
    """The only owner of its file descriptor; rotate before each bounded write."""
    def __init__(self, path, limit=5 * 1024 * 1024):
        self.path, self.limit = path, limit
        self.stream = None

    def __enter__(self):
        for path in (self.path, Path(str(self.path) + ".1"), Path(str(self.path) + ".2")):
            if path.is_symlink():
                raise ValueError("Refuse symlink log")
        self.stream = os.fdopen(os.open(self.path, os.O_WRONLY | os.O_CREAT | os.O_APPEND | os.O_NOFOLLOW, 0o600), "ab", buffering=0)
        if self.path.stat().st_size > self.limit:
            self.stream.truncate(self.limit)
        return self

    def write(self, data):
        while data:
            available = self.limit - os.fstat(self.stream.fileno()).st_size
            if available <= 0:
                self.stream.close()
                older, recent = Path(str(self.path) + ".2"), Path(str(self.path) + ".1")
                older.unlink(missing_ok=True)
                if recent.exists():
                    recent.replace(older)
                self.path.replace(recent)
                self.__enter__()
                available = self.limit
            self.stream.write(data[:available])
            data = data[available:]

    def __exit__(self, *args):
        if self.stream:
            self.stream.close()


def capture(command, log, limit=5 * 1024 * 1024):
    # The child inherits a pipe, never a rotated file inode. Merging stderr
    # avoids pipe deadlocks; read/write chunks also bound memory consumption.
    with BoundedLog(log, limit) as output:
        with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT) as child:
            try:
                while chunk := child.stdout.read(65536):
                    output.write(chunk)
            except BaseException:
                child.kill()
                raise
            finally:
                child.stdout.close()
            return child.wait()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", type=Path, required=True)
    parser.add_argument("--run", action="store_true")
    args = parser.parse_args()
    config = load(args.config)
    root = Path(config["root"])
    program = Path(__file__).resolve().with_name("controller.py")
    if program.parent != Path(config["trusted_dir"]):
        parser.error("Install scheduler only from the reviewed trusted directory")
    if args.run:
        with (root / "state/scheduler-output.lock").open("w") as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                return
            raise SystemExit(capture([config["tools"]["python"], str(program), "--config", str(args.config.resolve())], root / "state/controller.stdout.log"))
    state = json.loads((root / "state/controller.json").read_text())
    if not any(p["status"] == "deployed" for p in state["previews"].values()):
        parser.error("First verify one manual controller deployment")
    label = config.get("schedule_label", "com.alfredji.media-extractor-preview-review")
    path = Path.home() / "Library/LaunchAgents" / (label + ".plist")
    logs = [root / "state/controller.stdout.log", root / "state/controller.stderr.log"]
    for log in logs:
        log.touch(mode=0o600, exist_ok=True)
        log.chmod(0o600)
    value = {"Label": label, "ProgramArguments": [config["tools"]["python"], str(Path(__file__).resolve()), "--config", str(args.config.resolve()), "--run"],
             "StartInterval": 300, "RunAtLoad": True,
             "StandardOutPath": "/dev/null", "StandardErrorPath": "/dev/null",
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
