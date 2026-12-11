#!/usr/bin/env python3
"""Scripted fake coding agent for the openui-dashboard demo video.

Runs inside a Herdr sandbox terminal, emits OSC 7501 status sequences, and
handles bracketed paste so `Send` pastes the dashboard answer into the prompt
without submitting until Enter is pressed.
"""

import argparse
import os
from pathlib import Path
import select
import sys
import termios
import time
import tty

RESET = "\x1b[0m"
BOLD = "\x1b[1m"
DIM = "\x1b[2m"
CYAN = "\x1b[36m"
GREEN = "\x1b[32m"
YELLOW = "\x1b[33m"
MAGENTA = "\x1b[35m"

BP_START = b"\x1b[200~"
BP_END = b"\x1b[201~"


def set_state(app: str, state: str) -> None:
    sys.stdout.write(f"\x1b]7501;state={state}:app={app}\x1b\\")
    sys.stdout.flush()


def write_out(text: str) -> None:
    sys.stdout.write(text)
    sys.stdout.flush()


def write_patch(app_home: str, tid: str, src_path: str, tag: str) -> None:
    patches_dir = Path(app_home) / "data" / "pages" / tid / "patches"
    patches_dir.mkdir(parents=True, exist_ok=True)
    ts = int(time.time() * 1000)
    tmp = patches_dir / f".{ts}-{tag}.tmp"
    dst = patches_dir / f"{ts}-{tag}.oui"
    tmp.write_text(Path(src_path).read_text(encoding="utf-8"), encoding="utf-8")
    tmp.replace(dst)


def print_auth_intro() -> None:
    write_out("\x1b[2J\x1b[H")
    write_out(f"{BOLD}{CYAN}Claude Code{RESET} {DIM}· api-service (auth-refactor){RESET}\n\n")
    write_out(f"{DIM}❯ Refactor session verification from legacy Postgres to Redis{RESET}\n\n")
    write_out(f"{GREEN}●{RESET} Read {BOLD}src/auth/verify.ts{RESET}, {BOLD}src/session/store.ts{RESET}\n")
    write_out(f"{GREEN}●{RESET} Mapped 14,200 active legacy sessions across 3 API nodes.\n")
    write_out(
        f"{GREEN}●{RESET} Posted the cutover diagram and migration question to your live dashboard.\n\n"
    )
    write_out(f"{BOLD}{CYAN}❯{RESET} ")


def print_bg_intro(role: str, app: str) -> None:
    write_out("\x1b[2J\x1b[H")
    write_out(f"{BOLD}{MAGENTA}{app}{RESET} {DIM}· {role}{RESET}\n\n")
    write_out(f"{YELLOW}●{RESET} Running background tasks...\n")


def read_submission_tty() -> str:
    """Read input with bracketed paste enabled until Enter outside paste."""
    fd = sys.stdin.fileno()
    old = termios.tcgetattr(fd)
    buf = bytearray()
    in_paste = False
    submitted = bytearray()
    try:
        tty.setraw(fd)
        # Enable bracketed paste mode so terminal.paste wraps content
        write_out("\x1b[?2004h")
        while True:
            r, _, _ = select.select([fd], [], [], 0.2)
            if not r:
                continue
            chunk = os.read(fd, 4096)
            if not chunk:
                break
            buf.extend(chunk)
            while buf:
                if not in_paste and buf.startswith(BP_START):
                    del buf[: len(BP_START)]
                    in_paste = True
                    continue
                if in_paste and buf.startswith(BP_END):
                    del buf[: len(BP_END)]
                    in_paste = False
                    continue
                # Wait if buffer holds a partial bracketed-paste escape prefix
                if buf.startswith(b"\x1b") and len(buf) < len(BP_START):
                    if BP_START.startswith(buf) or BP_END.startswith(buf):
                        break
                b = buf.pop(0)
                if b == 3:  # Ctrl-C
                    return ""
                if not in_paste and b in (13, 10):  # Enter submits
                    write_out("\r\n")
                    return submitted.decode("utf-8", errors="replace")
                submitted.append(b)
                if b == 10:
                    write_out("\r\n  ")
                elif b == 13:
                    write_out("\r\n  ")
                elif 32 <= b < 127 or b >= 128:
                    os.write(sys.stdout.fileno(), bytes([b]))
    finally:
        write_out("\x1b[?2004l")
        termios.tcsetattr(fd, termios.TCSADRAIN, old)
    return submitted.decode("utf-8", errors="replace")


def run_star_reply(app: str, app_home: str, tid: str, followup_patch: str) -> None:
    set_state(app, "working")
    time.sleep(0.35)
    write_out(f"\n{GREEN}●{RESET} Got it — implementing {BOLD}dual-read{RESET} with legacy Postgres locked {BOLD}read-only{RESET}.\n")
    time.sleep(0.55)
    write_out(f"{YELLOW}●{RESET} Edit {BOLD}src/session/dual-read.ts{RESET} (+48 -6)\n")
    time.sleep(0.45)
    write_out(f"{YELLOW}●{RESET} Edit {BOLD}src/session/legacy-pg.ts{RESET} (enforce readOnly guard)\n")
    time.sleep(0.45)
    write_out(f"{CYAN}●{RESET} Run {DIM}npm test -- auth/session.test.ts{RESET}\n")
    time.sleep(0.55)
    write_out(f"  {GREEN}✓{RESET} 42 passed, 0 failed (1.84s)\n")
    if followup_patch:
        write_patch(app_home, tid, followup_patch, "done")
    set_state(app, "done")
    write_out(f"{GREEN}●{RESET} Dashboard updated with rollout progress and test evidence.\n\n")
    write_out(f"{BOLD}{CYAN}❯{RESET} ")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--role", required=True)
    ap.add_argument("--app", default="claude-code")
    ap.add_argument("--state", default="done")
    ap.add_argument("--root", required=True)
    ap.add_argument("--mode", choices=["star", "bg"], default="bg")
    ap.add_argument("--followup-patch", default="")
    args = ap.parse_args()

    tid = os.environ.get("HC_TERMINAL_ID", "unknown")
    Path(args.root, f"{args.role}.tid").write_text(tid, encoding="utf-8")
    app_home = os.environ.get("HERDR_APP_HOME", str(Path(args.root) / "home"))

    set_state(args.app, args.state)

    if args.mode == "bg":
        print_bg_intro(args.role, args.app)
        while True:
            time.sleep(5)

    print_auth_intro()
    if sys.stdin.isatty():
        while True:
            msg = read_submission_tty()
            if not msg.strip():
                continue
            run_star_reply(args.app, app_home, tid, args.followup_patch)
            # Stay alive cleanly after reply
            while True:
                time.sleep(5)
    else:
        for line in sys.stdin:
            if line.strip():
                run_star_reply(args.app, app_home, tid, args.followup_patch)
                break
        while True:
            time.sleep(5)


if __name__ == "__main__":
    main()
