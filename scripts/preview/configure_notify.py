"""Configure the existing Hermes send adapter; never install into Hermes."""
import argparse
import json
import os
from pathlib import Path
import shlex
import subprocess
import sys


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--hermes-root")
    parser.add_argument("--hermes", default="hermes")
    parser.add_argument("--output")
    parser.add_argument("--ssh")
    parser.add_argument("--remote-config")
    parser.add_argument("--send", action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    if args.send:
        try:
            root = Path(args.hermes_root).resolve(strict=True)
            runtime = json.loads(subprocess.check_output([args.hermes, "--print-runtime-command"], timeout=30, stderr=subprocess.DEVNULL))
            owner = runtime[0]
            if not Path(owner).is_absolute() or not os.access(owner, os.X_OK):
                raise ValueError("Runtime unavailable")
            bridge = ("import os,sys; from pathlib import Path; "
                      "root=Path(sys.argv.pop(1)); sys.path.insert(0,str(root)); "
                      "from hermes_cli._launchers import runtime_command; "
                      "cmd=runtime_command(root,args=sys.argv[1:],"
                      "code=\"script=sys.argv.pop(1); runpy.run_path(script, run_name='__main__')\"); "
                      "os.execvpe(cmd[0],cmd,os.environ)")
            # Operator-approved preview/review channel from the environment; notify.py checks it again.
            channel = os.environ.get("PREVIEW_SLACK_CHANNEL", "slack:C0123456789")
            os.execv(owner, [owner, "-I", "-B", "-c", bridge, str(root), str(Path(__file__).with_name("notify.py")), "--target", channel])
        except Exception:
            print(json.dumps({"success": False, "stage": "hermes_runtime"}))
            return 1
    if not args.output:
        parser.error("--output is required")
    if args.ssh:
        if not args.remote_config:
            parser.error("SSH requires --remote-config")
        # The remote configuration is an existing argv array; no private message in shell arguments.
        code = "import json,os,sys; a=json.load(open(sys.argv[1])); os.execvp(a[0],a)"
        command = shlex.join(["python3", "-c", code, args.remote_config])
        argv = ["ssh", "-T", "-o", "BatchMode=yes", args.ssh, command]
    else:
        if not args.hermes_root:
            parser.error("--hermes-root is required")
        argv = [sys.executable, str(Path(__file__).resolve()), "--send", "--hermes-root", str(Path(args.hermes_root).resolve()), "--hermes", args.hermes]
    output = Path(args.output).expanduser().resolve()
    output.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    output.write_text(json.dumps(argv) + "\n")
    output.chmod(0o600)
    print("Hermes delivery argv saved to " + str(output))
    return 0


if __name__ == "__main__":
    sys.exit(main())
