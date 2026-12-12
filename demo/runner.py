#!/usr/bin/env python3
"""Repeatable, narrated demo video pipeline for openui-dashboard with a real Claude Code session.

Subcommands:
  up       Start isolated headless sandbox, install mod, create throwaway api-service repo,
           launch real Claude Code + background scenery workers, and wait for Claude's
           interactive prompt.
  record   Generate TTS (or silent fallback); capture the before_frame still in a
           skill-less sandbox if it isn't cached (or --recapture-before); run `up`
           and the off-camera prelude; record the playbook with GStreamer + Cairo
           cursor, before/after wipe, speed-up badge and cards; mux video+audio into
           demo/out/demo.mp4, and build demo/out/contact-sheet.png.
  remux    Lay current playbook narration over an existing recorded MP4 using its
           timings.json (no new Claude run or screen capture), verifying every
           voiced line fits inside its segment with post_pad margin.
  down     Tear down the isolated demo sandbox cleanly.

Needs: GStreamer 1.x with ximagesrc, openh264enc, mp4mux, mpg123audiodec and
voaacenc; Python with PyGObject (gi), pycairo, Pillow and PyYAML; uv (it fetches
python-xlib for demo/input_helper.py and rapidocr-onnxruntime for demo/ocr_helper.py);
node on PATH (the mod renders MermaidDiagram with it); weston or Xvfb for the
sandbox display; Claude Code CLI (claude on PATH or ~/.local/bin/claude).

Narration: each segment's `narration` is voiced with ElevenLabs and cached in
demo/cache/tts/ under a hash of (voice_id, model_id, text), so rewording a line
re-voices only that line. A new line needs ELEVENLABS_API_KEY or the key file
named in the playbook; cached lines don't. Without either, uncached segments are
silent and use their min_duration.
"""

import argparse
from difflib import SequenceMatcher
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import zlib

import cairo
import gi
from PIL import Image, ImageDraw, ImageFont
import yaml

gi.require_version("Gst", "1.0")
from gi.repository import Gst  # noqa: E402

Gst.init(None)

REPO_ROOT = Path(__file__).resolve().parent.parent
SANDBOX_SH = REPO_ROOT / "scripts" / "sandbox"
CARD_FADE_OUT_SEC = 0.5
INPUT_HELPER = REPO_ROOT / "demo" / "input_helper.py"
OCR_HELPER = REPO_ROOT / "demo" / "ocr_helper.py"
FIXTURE_REPO = REPO_ROOT / "demo" / "fixtures" / "api-service"
SKILL_SRC = REPO_ROOT / "skills" / "live-dashboard"
CLAUDE_BIN = shutil.which("claude") or str(Path.home() / ".local" / "bin" / "claude")
DEFAULT_PLAYBOOK = REPO_ROOT / "demo" / "playbook.yaml"
OUT_DIR = REPO_ROOT / "demo" / "out"
CACHE_DIR = REPO_ROOT / "demo" / "cache" / "tts"

AUDIO_RATE = 44100
AUDIO_CHANNELS = 2
BYTES_PER_SAMPLE = 2  # S16LE
BYTES_PER_SEC = AUDIO_RATE * AUDIO_CHANNELS * BYTES_PER_SAMPLE


def sandbox_env(playbook: dict) -> dict:
    env = os.environ.copy()
    env.setdefault("HERDR_APP_SANDBOX", "openui-demo")
    video = playbook.get("video", {})
    env["HERDR_APP_SANDBOX_WIDTH"] = str(video.get("width", 1600))
    env["HERDR_APP_SANDBOX_HEIGHT"] = str(video.get("height", 900))
    return env


def run_sb(playbook: dict, *args: str, check: bool = True, capture: bool = False) -> subprocess.CompletedProcess:
    return subprocess.run(
        [str(SANDBOX_SH), *args],
        env=sandbox_env(playbook),
        check=check,
        text=True,
        capture_output=capture,
    )


def sb_root(playbook: dict) -> Path:
    res = run_sb(playbook, "root", capture=True)
    return Path(res.stdout.strip())


def sb_display(root: Path) -> str:
    return (root / "display").read_text(encoding="utf-8").strip()


def hc_get(playbook: dict, tid: str) -> dict:
    res = run_sb(playbook, "hc", "get", tid, "--json", capture=True)
    return json.loads(res.stdout)


def hc_read(playbook: dict, tid: str) -> str:
    res = run_sb(playbook, "hc", "read", tid, capture=True)
    return res.stdout


def hc_keys(playbook: dict, tid: str, *keys: str) -> None:
    run_sb(playbook, "hc", "keys", tid, *keys, capture=True)


def hc_send(playbook: dict, tid: str, text: str) -> None:
    run_sb(playbook, "hc", "send", tid, text, capture=True)


def _agent_prompt(playbook: dict, role: str) -> str:
    for sp in playbook.get("spaces", []):
        for ag in sp.get("agents", []):
            if ag.get("role") == role and ag.get("prompt"):
                return str(ag["prompt"]).strip()
    raise KeyError(f"No prompt configured for agent {role!r}")


# ---------------------------------------------------------------------------
# OpenUI Lang page.oui parser (extracts titles, Mermaid titles, RadioItems)
# ---------------------------------------------------------------------------

def _extract_quoted_strings(raw: str) -> list[str]:
    """Extract double-quoted string literals from a raw OpenUI argument substring."""
    strings: list[str] = []
    in_str = False
    esc = False
    cur: list[str] = []
    for ch in raw:
        if in_str:
            if esc:
                cur.append(ch)
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
                strings.append("".join(cur))
                cur = []
            else:
                cur.append(ch)
        elif ch == '"':
            in_str = True
    return strings


def _extract_calls(text: str, func_name: str) -> list[str]:
    """Return the raw argument substring inside each `func_name(...)` call."""
    results: list[str] = []
    pattern = re.compile(rf"\b{re.escape(func_name)}\s*\(")
    for m in pattern.finditer(text):
        i = m.end()
        depth = 1
        in_str = False
        esc = False
        while i < len(text) and depth > 0:
            ch = text[i]
            if in_str:
                if esc:
                    esc = False
                elif ch == "\\":
                    esc = True
                elif ch == '"':
                    in_str = False
            else:
                if ch == '"':
                    in_str = True
                elif ch == "(":
                    depth += 1
                elif ch == ")":
                    depth -= 1
            i += 1
        results.append(text[m.end() : max(m.end(), i - 1)])
    return results


def _parse_call_string_args(text: str, func_name: str) -> list[list[str]]:
    """Extract quoted string arguments from each `func_name(...)` call in page.oui."""
    return [_extract_quoted_strings(raw) for raw in _extract_calls(text, func_name)]


def parse_page_oui(text: str) -> dict:
    card_headers = [
        (a[0], a[1] if len(a) > 1 else "")
        for a in _parse_call_string_args(text, "CardHeader")
        if a
    ]
    str_vars: dict[str, str] = {}
    for m in re.finditer(r'\b([A-Za-z_][A-Za-z0-9_]*)\s*=\s*"((?:[^"\\]|\\.)*)"', text):
        str_vars[m.group(1)] = m.group(2)

    mermaid_codes: list[str] = []
    mermaid_titles: list[str] = []
    for raw_args in _extract_calls(text, "MermaidDiagram"):
        strs = _extract_quoted_strings(raw_args)
        if strs:
            mermaid_codes.append(strs[0])
            if len(strs) > 1 and strs[1].strip():
                mermaid_titles.append(strs[1])
        else:
            resolved = [
                str_vars[ident]
                for ident in re.findall(r"\b([A-Za-z_][A-Za-z0-9_]*)\b", raw_args)
                if ident in str_vars
            ]
            if resolved:
                mermaid_codes.append(resolved[0])
                if len(resolved) > 1 and resolved[1].strip():
                    mermaid_titles.append(resolved[1])
    radio_items = [
        (a[0], a[1] if len(a) > 1 else "", a[2] if len(a) > 2 else "")
        for a in _parse_call_string_args(text, "RadioItem")
        if a
    ]

    # Map `var = RadioItem("label", ...)` so RadioGroup("name", [var1, var2]) resolves per-group labels.
    radio_var_labels: dict[str, str] = {}
    for m in re.finditer(r"\b([A-Za-z_][A-Za-z0-9_]*)\s*=\s*RadioItem\s*\(", text):
        var_name = m.group(1)
        args = _parse_call_string_args(text[m.start() :], "RadioItem")
        if args and args[0]:
            radio_var_labels[var_name] = args[0][0]

    radio_groups: list[list[str]] = []
    for raw_args in _extract_calls(text, "RadioGroup"):
        inline = [a[0] for a in _parse_call_string_args(raw_args, "RadioItem") if a]
        if inline:
            radio_groups.append(inline)
            continue
        refs: list[str] = []
        for ident in re.findall(r"\b([A-Za-z_][A-Za-z0-9_]*)\b", raw_args):
            if ident in radio_var_labels:
                refs.append(radio_var_labels[ident])
        if refs:
            radio_groups.append(refs)
    if not radio_groups and radio_items:
        radio_groups = [[r[0] for r in radio_items]]

    # Extract Button("label", @OpenUrl("dashboard://..."), ...) links.
    dashboard_links: list[tuple[str, str]] = []
    for raw_args in _extract_calls(text, "Button"):
        m_url = re.search(r'dashboard://([A-Za-z0-9_./:-]+)', raw_args)
        if not m_url:
            continue
        strs = _extract_quoted_strings(raw_args)
        label = strs[0] if strs else ""
        dashboard_links.append((label, m_url.group(1)))
    dashboard_targets = re.findall(r'dashboard://([A-Za-z0-9_./:-]+)', text)

    # Assignments `name = Component(...)` so TabItem content refs resolve to the components they hold.
    assigned: dict[str, str] = {}
    for m in re.finditer(r"^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([A-Z][A-Za-z0-9]*)\s*\(", text, re.MULTILINE):
        raw = _extract_calls(text[m.start(2) :], m.group(2))
        assigned[m.group(1)] = m.group(2) + "(" + (raw[0] if raw else "") + ")"

    def _components_in(raw: str, depth: int = 0) -> set[str]:
        found = set(re.findall(r"\b([A-Z][A-Za-z0-9]*)\s*\(", raw))
        if depth < 4:
            for ident in set(re.findall(r"\b([a-z_][A-Za-z0-9_]*)\b", raw)):
                if ident in assigned:
                    found |= _components_in(assigned[ident], depth + 1)
        return found

    tab_items: list[dict] = []
    for raw_args in _extract_calls(text, "TabItem"):
        strs = _extract_quoted_strings(raw_args)
        if len(strs) >= 2:
            tab_items.append({"value": strs[0], "trigger": strs[1], "components": _components_in(raw_args)})

    image_srcs = [a[0] for a in _parse_call_string_args(text, "ImageBlock") if a]
    image_srcs += [a[1] for a in _parse_call_string_args(text, "Image") if len(a) > 1]
    image_srcs += re.findall(r'\bsrc\s*:\s*"([^"]+)"', text)

    return {
        "card_headers": card_headers,
        "tab_items": tab_items,
        "image_srcs": image_srcs,
        "mermaid_codes": mermaid_codes,
        "mermaid_titles": mermaid_titles,
        "radio_items": radio_items,
        "radio_groups": radio_groups,
        "dashboard_links": dashboard_links,
        "dashboard_targets": dashboard_targets,
        "has_radio_group": "RadioGroup(" in text,
        "has_mermaid": "MermaidDiagram(" in text,
    }


def find_subpages(root: Path, tid: str) -> list[tuple[str, Path]]:
    """Return sorted [(page_id, page_oui_path), ...] for sibling sub-dashboards `<tid>--*`."""
    pages_root = root / "home" / "data" / "pages"
    if not pages_root.is_dir():
        return []
    prefix = f"{tid}--"
    found: list[tuple[str, Path]] = []
    for entry in sorted(pages_root.iterdir()):
        if entry.is_dir() and entry.name.startswith(prefix):
            p = entry / "page.oui"
            if p.is_file():
                found.append((entry.name, p))
    return found


# ---------------------------------------------------------------------------
# TTS (ElevenLabs with SHA-256 disk cache + silent fallback)
# ---------------------------------------------------------------------------

def resolve_elevenlabs_key(tts_cfg: dict, no_tts: bool = False) -> str:
    if no_tts or os.environ.get("DEMO_NO_TTS", "").strip().lower() in ("1", "true", "yes"):
        return ""
    env_key = os.environ.get("ELEVENLABS_API_KEY", "").strip()
    if env_key:
        return env_key
    key_file = tts_cfg.get("api_key_file", "~/.config/elevenlabs/api_key")
    p = Path(os.path.expanduser(key_file))
    if p.is_file():
        val = p.read_text(encoding="utf-8").strip()
        if val:
            return val
    return ""


def decode_mp3_to_pcm(mp3_path: Path) -> bytes:
    """Decode an MP3 file to raw 44.1kHz stereo S16LE PCM using GStreamer."""
    pcm_path = mp3_path.with_suffix(".pcm")
    cmd = [
        "gst-launch-1.0",
        "-q",
        "filesrc",
        f"location={mp3_path}",
        "!",
        "mpegaudioparse",
        "!",
        "mpg123audiodec",
        "!",
        "audioconvert",
        "!",
        "audioresample",
        "!",
        f"audio/x-raw,format=S16LE,rate={AUDIO_RATE},channels={AUDIO_CHANNELS}",
        "!",
        "filesink",
        f"location={pcm_path}",
    ]
    try:
        res = subprocess.run(cmd, capture_output=True, text=True)
        if res.returncode != 0:
            raise RuntimeError(f"Failed to decode {mp3_path}: {res.stderr.strip()}")
        return pcm_path.read_bytes()
    finally:
        pcm_path.unlink(missing_ok=True)


def tts_cache_key(voice_id: str, model_id: str, text: str) -> str:
    return hashlib.sha256(f"{voice_id}\n{model_id}\n{text}".encode("utf-8")).hexdigest()[:16]


def generate_tts_elevenlabs(text: str, voice_id: str, model_id: str, api_key: str, cache_dir: Path) -> Path:
    cache_dir.mkdir(parents=True, exist_ok=True)
    mp3_path = cache_dir / f"{tts_cache_key(voice_id, model_id, text)}.mp3"
    if mp3_path.is_file() and mp3_path.stat().st_size > 0:
        return mp3_path

    url = f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}"
    body = json.dumps({"text": text, "model_id": model_id}).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "xi-api-key": api_key,
            "Content-Type": "application/json",
            "Accept": "audio/mpeg",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=45) as resp:
            audio = resp.read()
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="replace")[:300]
        raise RuntimeError(f"ElevenLabs TTS error HTTP {e.code}: {err_body}") from None
    tmp = mp3_path.with_suffix(".mp3.tmp")
    tmp.write_bytes(audio)
    tmp.replace(mp3_path)
    return mp3_path


def prepare_audio(playbook: dict, no_tts: bool = False) -> tuple[bool, dict[str, dict]]:
    """Return (has_narration, {segment_id: {pcm: bytes, audio_sec: float, target_sec: float}})."""
    tts_cfg = playbook.get("tts", {})
    voice_id = tts_cfg.get("voice_id", "JBFqnCBsd6RMkjVDRZzb")
    model_id = tts_cfg.get("model_id", "eleven_multilingual_v2")
    fallback_sec = float(tts_cfg.get("fallback_segment_sec", 5.5))
    post_pad = float(tts_cfg.get("post_pad_sec", 0.6))
    key_file = tts_cfg.get("api_key_file", "~/.config/elevenlabs/api_key")

    api_key = resolve_elevenlabs_key(tts_cfg, no_tts=no_tts)
    has_key = bool(api_key)
    if not has_key:
        reason = "TTS generation disabled (--no-tts)" if no_tts else f"No ElevenLabs API key found (set ELEVENLABS_API_KEY or write {key_file})"
        print(
            f"[tts] {reason}. "
            "Using cached takes where present; other segments are silent with fallback timings."
        )
    else:
        print(f"[tts] Using ElevenLabs (voice={voice_id}, model={model_id}, cache={CACHE_DIR})")

    plan: dict[str, dict] = {}
    for seg in playbook["segments"]:
        sid = seg["id"]
        narration = (seg.get("narration") or "").strip()
        min_dur = float(seg.get("min_duration", 0.0 if not narration else fallback_sec))
        cache_hash = tts_cache_key(voice_id, model_id, narration)
        cached = CACHE_DIR / f"{cache_hash}.mp3"
        if narration and (has_key or (cached.is_file() and cached.stat().st_size > 0)):
            mp3_path = generate_tts_elevenlabs(narration, voice_id, model_id, api_key, CACHE_DIR)
            pcm = decode_mp3_to_pcm(mp3_path)
            audio_sec = len(pcm) / BYTES_PER_SEC
            target_sec = max(audio_sec + post_pad, min_dur)
            print(f"[tts]   {sid}: {audio_sec:.2f}s audio -> target {target_sec:.2f}s ({cache_hash}.mp3)")
        else:
            pcm = b""
            audio_sec = 0.0
            target_sec = min_dur
            if narration:
                print(f"[tts]   {sid}: uncached narration (silent, target {target_sec:.2f}s, hash={cache_hash}.mp3)")
        plan[sid] = {"pcm": pcm, "audio_sec": audio_sec, "target_sec": target_sec}
    return any(v["pcm"] for v in plan.values()), plan


# ---------------------------------------------------------------------------
# Patch & Mermaid validation
# ---------------------------------------------------------------------------

def apply_and_verify_patch(root: Path, tid: str, patch_file: Path, tag: str, timeout: float = 8.0) -> None:
    page_dir = root / "home" / "data" / "pages" / tid
    patches_dir = page_dir / "patches"
    patches_dir.mkdir(parents=True, exist_ok=True)

    err_file = page_dir / "error.txt"
    if err_file.exists():
        err_file.unlink()

    ts = int(time.time() * 1000)
    tmp = patches_dir / f".{ts}-{tag}.tmp"
    dst = patches_dir / f"{ts}-{tag}.oui"
    tmp.write_text(patch_file.read_text(encoding="utf-8"), encoding="utf-8")
    tmp.replace(dst)

    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if not dst.exists():
            break
        time.sleep(0.1)

    if dst.exists():
        raise RuntimeError(
            f"Patch {patch_file} for terminal {tid} was not processed within {timeout}s"
        )

    time.sleep(0.2)
    rejected_dir = page_dir / "rejected"
    if err_file.exists():
        err_text = err_file.read_text(encoding="utf-8", errors="replace").strip()
        raise RuntimeError(f"Patch {patch_file} REJECTED for {tid}:\n{err_text}")
    if rejected_dir.is_dir() and any(rejected_dir.glob(f"*{tag}.oui")):
        raise RuntimeError(f"Patch {patch_file} moved to {rejected_dir} for {tid}")


def verify_no_page_errors(root: Path, tids: dict[str, str]) -> None:
    pages_root = root / "home" / "data" / "pages"
    for role, tid in tids.items():
        err_file = pages_root / tid / "error.txt"
        if err_file.exists():
            err_text = err_file.read_text(encoding="utf-8", errors="replace").strip()
            raise RuntimeError(f"Page error detected for {role} ({tid}):\n{err_text}")
        if pages_root.is_dir():
            for entry in sorted(pages_root.glob(f"{tid}--*")):
                sub_err = entry / "error.txt"
                if sub_err.exists():
                    err_text = sub_err.read_text(encoding="utf-8", errors="replace").strip()
                    raise RuntimeError(f"Subpage error detected for {role} ({entry.name}):\n{err_text}")


def mermaid_svgs(root: Path) -> list[Path]:
    cache_dir = root / "home" / "data" / "mermaid-cache"
    if not cache_dir.is_dir():
        return []
    return sorted(p for p in cache_dir.glob("m-*.svg") if p.stat().st_size > 100)


def wait_for_mermaid_cache(root: Path, min_count: int = 1, timeout: float = 15.0) -> list[Path]:
    if not shutil.which("node"):
        raise RuntimeError(
            "Mermaid pre-warm failed: `node` was not found on PATH. "
            "MermaidDiagram requires Node.js on herdr's machine."
        )
    cache_dir = root / "home" / "data" / "mermaid-cache"
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        svgs = mermaid_svgs(root)
        if len(svgs) >= min_count:
            return svgs
        time.sleep(0.2)
    log_tail = ""
    app_log = root / "app.log"
    if app_log.is_file():
        lines = app_log.read_text(encoding="utf-8", errors="replace").splitlines()
        log_tail = "\n".join(lines[-20:])
    raise RuntimeError(
        f"Mermaid render did not produce {min_count} SVG(s) in {cache_dir} within {timeout}s.\n"
        f"Recent app.log:\n{log_tail}"
    )


# ---------------------------------------------------------------------------
# Persistent X11 input client & RapidOCR client
# ---------------------------------------------------------------------------

class _JsonLineClient:
    """Persistent subprocess speaking one JSON request/response per line."""

    def __init__(self, name: str, argv: list[str], env: dict[str, str] | None = None) -> None:
        self.name = name
        self.proc = subprocess.Popen(
            argv,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            env=env,
        )
        try:
            assert self.proc.stdout and self.proc.stderr
            line = self.proc.stdout.readline()
            if not line:
                err = self.proc.stderr.read()
                raise RuntimeError(f"{self.name} failed to start: {err}")
            resp = json.loads(line)
            if not resp.get("ready"):
                raise RuntimeError(f"{self.name} unexpected handshake: {resp}")
        except Exception:
            self.proc.kill()
            self.proc.wait(timeout=3)
            raise

    def request(self, payload: dict) -> dict:
        assert self.proc.stdin and self.proc.stdout and self.proc.stderr
        self.proc.stdin.write(json.dumps(payload) + "\n")
        self.proc.stdin.flush()
        line = self.proc.stdout.readline()
        if not line:
            err = self.proc.stderr.read()
            raise RuntimeError(f"{self.name} died during {payload}: {err}")
        resp = json.loads(line)
        if not resp.get("ok"):
            raise RuntimeError(f"{self.name} error: {resp}")
        return resp

    def close(self) -> None:
        try:
            self.request({"op": "quit"})
        except Exception:
            pass
        try:
            self.proc.wait(timeout=3)
        except Exception:
            self.proc.kill()


class InputClient(_JsonLineClient):
    def __init__(self, display: str, pointer_file: Path) -> None:
        env = os.environ.copy()
        env["DISPLAY"] = display
        env["DEMO_POINTER_FILE"] = str(pointer_file)
        super().__init__(
            "input_helper",
            ["uv", "run", "-q", "--with", "python-xlib", "python", str(INPUT_HELPER)],
            env=env,
        )

    def send(self, payload: dict) -> None:
        self.request(payload)


class OcrClient(_JsonLineClient):
    def __init__(self) -> None:
        super().__init__(
            "ocr_helper",
            [
                "uv",
                "run",
                "-q",
                "--with",
                "rapidocr-onnxruntime",
                "--with",
                "pillow",
                "python",
                str(OCR_HELPER),
            ],
        )

    def scan(self, image_path: Path, region: list[int] | None = None) -> list[dict]:
        payload: dict = {"op": "ocr", "image": str(image_path)}
        if region is not None:
            payload["region"] = region
        return self.request(payload)["boxes"]


# ---------------------------------------------------------------------------
# Dynamic OCR + page.oui target locator
# ---------------------------------------------------------------------------

def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", s.lower())


def _match_score(needle: str, candidate: str) -> float:
    n = _norm(needle)
    c = _norm(candidate)
    if not n or not c:
        return 0.0
    if n in c:
        # Penalize matching a short button/label inside a long prose line
        if len(c) > max(len(n) * 2.5, len(n) + 25):
            return 0.55
        return 1.0
    if len(c) >= 6 and c in n:
        return 0.9
    # Token overlap + sequence ratio (ignore 1-2 char candidate tokens to avoid prose false positives)
    n_words = [w for w in re.findall(r"[a-z0-9]+", needle.lower()) if len(w) >= 3]
    c_words = {w for w in re.findall(r"[a-z0-9]+", candidate.lower()) if len(w) >= 3}
    if not n_words or not c_words:
        return SequenceMatcher(None, n, c).ratio()
    overlap = sum(1 for w in n_words if any(w == cw or (len(w) >= 4 and (w in cw or cw in w)) for cw in c_words)) / len(n_words)
    seq = SequenceMatcher(None, n, c).ratio()
    if len(c) > max(len(n) * 2.5, len(n) + 30):
        overlap *= 0.65
    return max(overlap * 0.95, seq)


def _best_box(boxes: list[dict], needles: list[str], min_score: float = 0.62) -> dict | None:
    best = None
    best_sc = 0.0
    for b in boxes:
        for needle in needles:
            sc = _match_score(needle, b["text"])
            if sc > best_sc:
                best_sc = sc
                best = b
    return best if best_sc >= min_score else None


def _best_box_tight(
    boxes: list[dict],
    needles: list[str],
    max_extra: int = 12,
    min_ratio: float = 0.78,
    min_len_delta: int | None = None,
) -> dict | None:
    """Match short labels/titles without letting them match inside long prose lines."""
    best = None
    best_sc = 0.0
    for b in boxes:
        c = _norm(b["text"])
        if not c:
            continue
        for needle in needles:
            n = _norm(needle)
            if not n:
                continue
            if n in c and len(c) <= len(n) + max_extra:
                sc = 1.0
            elif min_len_delta is not None:
                sc = SequenceMatcher(None, n, c).ratio() if len(c) >= len(n) - min_len_delta else 0.0
            elif len(c) <= len(n) + max_extra:
                sc = SequenceMatcher(None, n, c).ratio()
            else:
                sc = 0.0
            if sc > best_sc:
                best_sc = sc
                best = b
    return best if best_sc >= min_ratio else None


def _scan_ocr(recorder: "ScreenRecorder | DisplayGrabber", ocr: OcrClient, root: Path, region: list[int]) -> list[dict]:
    tmp_img = root / "ocr-frame.png"
    recorder.capture_frame(tmp_img, raw=True)
    return ocr.scan(tmp_img, region)


def _scroll_pane(inp: InputClient, x: int, y: int, clicks: int, direction: str = "down", interval: float = 0.05) -> None:
    inp.send({"op": "scroll", "x": x, "y": y, "clicks": clicks, "direction": direction, "interval": interval})
    time.sleep(0.2)


def _popout_header_region(width: int) -> list[int]:
    return [int(width * 0.45), 60, int(width * 0.90), 260]


def _lightbox_header_region(width: int) -> list[int]:
    # Just the zoom controls ("- 83% + Fit x") of the diagram lightbox: a small crop keeps each OCR pass fast.
    return [int(width * 0.70), 60, int(width * 0.86), 125]


_SEND_BUTTON_RE = re.compile(r"^send(?:\s*\d+)?(?:\s*answers?|\s*\+\s*note)?$", re.IGNORECASE)


def locate_target(
    spec: dict,
    root: Path,
    tids: dict[str, str],
    recorder: "ScreenRecorder",
    ocr: OcrClient,
    inp: InputClient,
    width: int,
    height: int,
) -> tuple[int, int]:
    """Locate a UI element dynamically using page.oui + RapidOCR on the live frame.

    Raises RuntimeError loudly if the target cannot be found.
    """
    kind = spec["kind"]
    agent = spec.get("agent", "auth-refactor")
    tid = tids[agent]
    page_file = root / "home" / "data" / "pages" / tid / "page.oui"
    parsed = parse_page_oui(page_file.read_text(encoding="utf-8", errors="replace")) if page_file.is_file() else {}

    dash_x1 = int(width * 0.59)
    dash_mid_x = int(dash_x1 + (width - dash_x1) * 0.5)
    dash_mid_y = int(height * 0.48)

    if kind == "sidebar_card":
        region = [0, 220, 290, min(height, 740)]
        boxes = _scan_ocr(recorder, ocr, root, region)
        # Filter to entries below the "Dashboards" header (and below the space group label)
        dash_hdr = _best_box(boxes, ["Dashboards"], min_score=0.75)
        min_y = dash_hdr["y2"] if dash_hdr else 240
        cand_boxes = [b for b in boxes if b["cy"] > min_y]
        space_hdr = _best_box(cand_boxes, ["api-service"], min_score=0.85)
        if space_hdr is not None and (space_hdr["x2"] - space_hdr["x1"]) < 120:
            # Skip the narrow space-name group header so we click the card row below it
            cand_boxes = [b for b in cand_boxes if b["cy"] > space_hdr["y2"] + 4]
        # Prefer the main page's exact CardHeader title first so we never click a sibling subpage card
        # (subpage cards have no waiting badge, so their "auth-refac..." label is less truncated).
        hit = None
        if parsed.get("card_headers") and parsed["card_headers"][0][0]:
            hit = _best_box(cand_boxes, [parsed["card_headers"][0][0]], min_score=0.62)
        if hit is None:
            # Fallback: pick the topmost matching card under api-service (main page sorts before subpages)
            matches = [
                b for b in cand_boxes if _match_score("auth-refactor", b["text"]) >= 0.50 or _match_score("auth-re", b["text"]) >= 0.60
            ]
            if matches:
                hit = min(matches, key=lambda b: b["cy"])
        if hit is None:
            seen = [b["text"] for b in cand_boxes]
            raise RuntimeError(f"OCR could not find sidebar_card for {agent}; saw: {seen}")
        return int(max(95, hit["cx"])), int(hit["cy"])

    if kind == "subpage_link":
        links = parsed.get("dashboard_links") or []
        sub_links = [lbl for lbl, tgt in links if tgt.startswith(f"{tid}--") and lbl]
        if not sub_links:
            sub_links = [lbl for lbl, tgt in links if "--" in tgt and lbl]
        needles = sub_links or [lbl for lbl, _ in links if lbl]
        if not needles:
            raise RuntimeError(
                f"page.oui for {agent} ({tid}) has no dashboard://<pageId>--<name> Button link "
                f"(dashboard_targets={parsed.get('dashboard_targets')!r})"
            )
        region = [dash_x1, 70, width, height - 115]
        max_scrolls = int(spec.get("max_scrolls", 8))
        # Agents put the subpage link near the end of the page: `from_bottom` jumps there and
        # searches upward, saving a scan-and-scroll pass per screenful on camera.
        from_bottom = bool(spec.get("from_bottom", False))
        if from_bottom:
            _scroll_pane(inp, dash_mid_x, dash_mid_y, clicks=40, interval=0.008)
        last_seen: list[str] = []
        for attempt in range(max_scrolls + 1):
            boxes = _scan_ocr(recorder, ocr, root, region)
            last_seen = [b["text"] for b in boxes]
            # Require full button text (don't match a shorter Callout or card title against a button label).
            hit = _best_box_tight(boxes, needles, max_extra=10, min_ratio=0.88, min_len_delta=2)
            if hit is not None:
                return int(hit["cx"]), int(hit["cy"])
            if attempt < max_scrolls:
                _scroll_pane(inp, dash_mid_x, dash_mid_y, clicks=8, direction="up" if from_bottom else "down")
        raise RuntimeError(
            f"OCR could not find subpage_link {needles!r} in dashboard pane after {max_scrolls} scrolls; "
            f"last seen: {last_seen}"
        )

    if kind == "popout_diagram":
        # The caller (inspect_subpage) has already verified the popout window is open.
        subpages = find_subpages(root, tid)
        mermaid_needles: list[str] = []
        node_needles: list[str] = []
        fallback_needles: list[str] = []
        for _, sp_path in subpages:
            sp_parsed = parse_page_oui(sp_path.read_text(encoding="utf-8", errors="replace"))
            mermaid_needles.extend(sp_parsed.get("mermaid_titles") or [])
            for code in sp_parsed.get("mermaid_codes") or []:
                for lbl in re.findall(r"\[([^\[\]]{4,40})\]", code):
                    lbl = lbl.strip()
                    if lbl and lbl not in node_needles:
                        node_needles.append(lbl)
            fallback_needles.extend(h[0] for h in (sp_parsed.get("card_headers") or []) if h[0])
        region = [int(width * 0.36), int(height * 0.22), int(width * 0.79), int(height * 0.73)]
        pop_mid_x, pop_mid_y = int(width * 0.58), int(height * 0.48)

        # First pass: scroll gently in small steps looking specifically for the MermaidDiagram title
        # (tight length match so a short title like "Today" doesn't match prose).
        if mermaid_needles:
            for attempt in range(12):
                boxes = _scan_ocr(recorder, ocr, root, region)
                hit = _best_box_tight(boxes, mermaid_needles, max_extra=12, min_ratio=0.78)
                if hit is not None:
                    if hit["cy"] > int(height * 0.56) and attempt < 11:
                        _scroll_pane(inp, pop_mid_x, pop_mid_y, clicks=4)
                        continue
                    print(f"[target] popout_diagram matched title {hit['text']!r} at ({hit['cx']:.0f}, {hit['cy']:.0f})")
                    return int(min(width * 0.72, max(width * 0.45, hit["cx"] + 60))), int(
                        min(height * 0.66, hit["cy"] + 85)
                    )
                if attempt < 11:
                    _scroll_pane(inp, pop_mid_x, pop_mid_y, clicks=4)

        # Fallback if the diagram had no title or OCR missed it: scroll back up and scan for exact node labels.
        _scroll_pane(inp, pop_mid_x, pop_mid_y, clicks=20, direction="up")
        strict_nodes = [lbl for lbl in node_needles if len(_norm(lbl)) >= 6]
        if strict_nodes:
            for attempt in range(10):
                boxes = _scan_ocr(recorder, ocr, root, region)
                node_hit = _best_box_tight(boxes, strict_nodes, max_extra=4, min_ratio=0.85)
                if node_hit is not None:
                    print(f"[target] popout_diagram matched node {node_hit['text']!r} at ({node_hit['cx']:.0f}, {node_hit['cy']:.0f})")
                    return int(node_hit["cx"]), int(node_hit["cy"])
                if attempt < 9:
                    _scroll_pane(inp, pop_mid_x, pop_mid_y, clicks=4)

        boxes = _scan_ocr(recorder, ocr, root, region)
        hit = _best_box(boxes, fallback_needles, min_score=0.55) if fallback_needles else None
        if hit is not None:
            return int(min(width * 0.72, max(width * 0.45, hit["cx"] + 40))), int(
                min(height * 0.66, hit["cy"] + 90)
            )
        raise RuntimeError(
            f"OCR could not find MermaidDiagram in popout window (titles={mermaid_needles!r}, nodes={strict_nodes[:5]!r}); "
            f"last seen: {[b['text'] for b in boxes]}"
        )

    if kind == "popout_close":
        region = _popout_header_region(width)
        boxes = _scan_ocr(recorder, ocr, root, region)
        hit = _best_box(boxes, ["All spaces"], min_score=0.70)
        if hit is None:
            seen = [b["text"] for b in boxes]
            raise RuntimeError(f"OCR could not find popout header 'All spaces' in {region}; saw: {seen}")
        # Only accept a narrow close-glyph box immediately to the right of "All spaces" on the same row.
        close_candidates = [
            b
            for b in boxes
            if b["x1"] >= hit["x2"] + 4
            and b["x1"] <= hit["x2"] + 45
            and (b["x2"] - b["x1"]) <= 24
            and abs(b["cy"] - hit["cy"]) <= 12
        ]
        if close_candidates:
            c = min(close_candidates, key=lambda b: b["x1"])
            return int(c["cx"]), int(c["cy"])
        return int(hit["x2"] + 27), int(hit["cy"])

    if kind == "decision":
        groups = parsed.get("radio_groups") or []
        if not groups:
            raise RuntimeError(f"page.oui for {agent} has no RadioItem() to target ({kind})")
        group_idx = int(spec.get("group", 0))
        opts = groups[min(group_idx, len(groups) - 1)]
        chosen = next((o for o in opts if "recommended" in o.lower()), opts[0])

        # Strip "(recommended)" before matching so two different groups' recommended options
        # never cross-match on the shared suffix.
        def _strip_rec(s: str) -> str:
            return re.sub(r"\s*\(recommended\)\s*", " ", s, flags=re.IGNORECASE).strip()

        needles = [_strip_rec(chosen) or chosen]
        # The same label can sit in another group (group 1's "Redis only" vs group 2's "Redis only
        # (recommended)"), so prefer the match with one of this group's own other options nearby.
        other_labels = {_strip_rec(o) for gi, g in enumerate(groups) if gi != group_idx for o in g}
        siblings = [t for t in (_strip_rec(o) for o in opts if o != chosen) if t and t not in other_labels]

        def _pick_decision(stripped_boxes: list[dict]) -> dict | None:
            hits = [b for b in stripped_boxes if _match_score(needles[0], b["text"]) >= 0.72]
            if not hits:
                return None
            sib_ys = [b["cy"] for b in stripped_boxes if any(_match_score(t, b["text"]) >= 0.72 for t in siblings)]
            if not sib_ys:
                return max(hits, key=lambda h: _match_score(needles[0], h["text"]))
            return min(hits, key=lambda h: min(abs(h["cy"] - y) for y in sib_ys))

        region = [dash_x1, 70, width, height - 155]
        max_scrolls = int(spec.get("max_scrolls", 8))
        # `direction: up` searches upward from where the pane is (e.g. the page bottom after the subpage link).
        search_dir = spec.get("direction", "down")
        last_seen: list[str] = []
        for attempt in range(max_scrolls + 1):
            boxes = _scan_ocr(recorder, ocr, root, region)
            last_seen = [b["text"] for b in boxes]
            stripped_boxes = [{**b, "text": _strip_rec(b["text"])} for b in boxes]
            hit = _pick_decision(stripped_boxes)
            if hit is not None:
                # Leave clearance for the expanded answer dock ("Details for ...") once an option is staged.
                if hit["cy"] > height - 220 and attempt < max_scrolls:
                    _scroll_pane(inp, dash_mid_x, dash_mid_y, clicks=4)
                    continue
                return int(hit["x1"] + min(80, (hit["x2"] - hit["x1"]) * 0.35)), int(hit["cy"])
            if attempt < max_scrolls:
                _scroll_pane(inp, dash_mid_x, dash_mid_y, clicks=5, direction=search_dir)
        raise RuntimeError(
            f"OCR could not find {kind} target {needles!r} in dashboard pane after {max_scrolls} scrolls; "
            f"last seen: {last_seen}"
        )

    if kind == "tab":
        # A TabItem trigger: the first tab holding any of `with` (component names), else tab `index`.
        tabs = parsed.get("tab_items") or []
        if not tabs:
            raise RuntimeError(f"page.oui for {agent} has no TabItem() to target")
        want = set(spec.get("with") or [])
        match = next((t for t in tabs if want & t["components"]), None) if want else None
        if match is None:
            if want and spec.get("index") is None:
                raise RuntimeError(f"No TabItem in {agent}'s page holds any of {sorted(want)}: {tabs}")
            match = tabs[min(int(spec.get("index", 0)), len(tabs) - 1)]
        region = [dash_x1, 70, width, height - 115]
        max_scrolls = int(spec.get("max_scrolls", 4))
        last_seen: list[str] = []
        for attempt in range(max_scrolls + 1):
            boxes = _scan_ocr(recorder, ocr, root, region)
            last_seen = [b["text"] for b in boxes]
            hit = _best_box_tight(boxes, [match["trigger"]], max_extra=3, min_ratio=0.85)
            if hit is not None:
                print(f"[target] tab {match['trigger']!r} (holds {sorted(match['components'])})")
                return int(hit["cx"]), int(hit["cy"])
            if attempt < max_scrolls:
                _scroll_pane(inp, dash_mid_x, dash_mid_y, clicks=4)
        raise RuntimeError(f"OCR could not find tab trigger {match['trigger']!r}; last seen: {last_seen}")

    if kind == "composer":
        region = [dash_x1, height - 195, width, height - 10]
        boxes = _scan_ocr(recorder, ocr, root, region)
        hit = _best_box(boxes, ["Add context", "follow-up questions", "note for this agent"], min_score=0.55)
        if hit is not None:
            return int(hit["x1"] + 90), int(hit["cy"])
        # When an answer is already selected, placeholder may be replaced or scrolled; locate between "Details for" and "Send pastes"
        details_box = _best_box(boxes, ["Details for", "1 of 1 answered", "answered"], min_score=0.55)
        footer_box = _best_box(boxes, ["Send pastes to terminal", "Clear", "Send"], min_score=0.55)
        if details_box is not None and footer_box is not None and footer_box["y1"] > details_box["y2"] + 8:
            mid_y = int((details_box["y2"] + footer_box["y1"]) / 2)
            return int(dash_x1 + 140), mid_y
        seen = [b["text"] for b in boxes]
        raise RuntimeError(f"OCR could not find composer input in {region}; saw: {seen}")

    if kind == "send_button":
        region = [width - 280, height - 90, width, height]
        boxes = _scan_ocr(recorder, ocr, root, region)
        matches = [b for b in boxes if _SEND_BUTTON_RE.match(b["text"].strip())]
        if not matches:
            seen = [b["text"] for b in boxes]
            raise RuntimeError(f"OCR could not find send_button in {region}; saw: {seen}")
        hit = max(matches, key=lambda b: b["cx"])
        return int(hit["cx"]), int(hit["cy"])

    raise ValueError(f"Unknown click/move target kind: {kind!r}")


# ---------------------------------------------------------------------------
# GStreamer Recorder with Cairo cursor + click ripple + speed-up badge + cards
# ---------------------------------------------------------------------------

class ScreenRecorder:
    def __init__(
        self,
        display: str,
        width: int,
        height: int,
        fps: int,
        pointer_file: Path,
        video_out: Path,
    ) -> None:
        self.display = display
        self.width = width
        self.height = height
        self.fps = fps
        self.pointer_file = pointer_file
        self.video_out = video_out

        self._lock = threading.Lock()
        self._card: dict | None = None
        self._card_t0: float = 0.0
        self._card_hide_t0: float | None = None
        self._snapshot_path: Path | None = None
        self._snapshot_raw: bool = False
        self._snapshot_event = threading.Event()
        self._pointer_cache: dict = {"x": width / 2, "y": height / 2, "visible": True}
        self._pointer_stamp: tuple[int, int] = (0, 0)
        self._eos_event = threading.Event()
        self._error: str | None = None

        self._fit: dict | None = None
        self._wipe: dict | None = None
        # While paused, frames still serve snapshots/OCR but are not encoded (off-camera prelude).
        self._paused = False
        self._push_lock = threading.Lock()
        self._segment_max_speedup: int = 1
        self._video_pts_ns: int = 0

        src_str = (
            f"ximagesrc display-name={display} use-damage=false show-pointer=false "
            f"! video/x-raw,framerate={fps}/1 "
            f"! videoconvert "
            f"! video/x-raw,format=BGRA "
            f"! appsink name=sink emit-signals=false sync=false max-buffers=2 drop=true"
        )
        enc_str = (
            f"appsrc name=src is-live=true format=time do-timestamp=false "
            f"caps=video/x-raw,format=BGRA,width={width},height={height},framerate={fps}/1 "
            f"! videoconvert "
            f"! video/x-raw,format=I420 "
            f"! openh264enc bitrate=4500000 "
            f"! h264parse "
            f"! mp4mux "
            f"! filesink name=filesink"
        )
        self.src_pipe = Gst.parse_launch(src_str)
        self.enc_pipe = Gst.parse_launch(enc_str)
        self.enc_pipe.get_by_name("filesink").set_property("location", str(video_out))
        self.sink = self.src_pipe.get_by_name("sink")
        self.appsrc = self.enc_pipe.get_by_name("src")

        self._bus = self.enc_pipe.get_bus()
        self._bus_stop = False
        self._bus_thread = threading.Thread(target=self._poll_bus, daemon=True)
        self._pump_thread = threading.Thread(target=self._pump_frames, daemon=True)
        self._running = False

    def _poll_bus(self) -> None:
        while not self._bus_stop:
            msg = self._bus.timed_pop_filtered(
                100 * Gst.MSECOND, Gst.MessageType.ERROR | Gst.MessageType.EOS
            )
            if msg is None:
                continue
            if msg.type == Gst.MessageType.EOS:
                self._eos_event.set()
                break
            if msg.type == Gst.MessageType.ERROR:
                err, dbg = msg.parse_error()
                self._error = f"GStreamer error: {err} ({dbg})"
                self._eos_event.set()
                break

    def _read_pointer(self) -> dict:
        try:
            st = self.pointer_file.stat()
            stamp = (st.st_ino, st.st_mtime_ns)
            if stamp != self._pointer_stamp:
                self._pointer_cache = json.loads(self.pointer_file.read_text(encoding="utf-8"))
                self._pointer_stamp = stamp
        except (FileNotFoundError, json.JSONDecodeError):
            pass
        return self._pointer_cache

    def _draw_cursor(self, ctx: cairo.Context, ptr: dict) -> None:
        now = time.monotonic()
        click_age = now - float(ptr.get("click_time", 0.0))
        if 0.0 <= click_age < 0.45:
            t = click_age / 0.45
            cx, cy = float(ptr.get("click_x", ptr["x"])), float(ptr.get("click_y", ptr["y"]))
            radius = 6.0 + 26.0 * t
            alpha = (1.0 - t) * 0.85
            ctx.save()
            ctx.arc(cx, cy, radius, 0, 2 * math.pi)
            ctx.set_source_rgba(0.22, 0.74, 0.97, alpha)
            ctx.set_line_width(3.0 * (1.0 - 0.4 * t))
            ctx.stroke()
            ctx.restore()

        if not ptr.get("visible", True):
            return

        x, y = float(ptr.get("x", 0)), float(ptr.get("y", 0))
        scale = 0.92 if ptr.get("clicking") else 1.0
        pts = [
            (0, 0),
            (0, 22),
            (5.2, 17.2),
            (9.0, 25.0),
            (12.2, 23.4),
            (8.5, 15.6),
            (15.2, 15.6),
        ]

        def trace_cursor(dx: float, dy: float) -> None:
            ctx.translate(x + dx, y + dy)
            ctx.scale(scale, scale)
            ctx.move_to(*pts[0])
            for px, py in pts[1:]:
                ctx.line_to(px, py)
            ctx.close_path()

        ctx.save()
        trace_cursor(2.0, 2.5)
        ctx.set_source_rgba(0, 0, 0, 0.45)
        ctx.fill()
        ctx.restore()

        ctx.save()
        trace_cursor(0.0, 0.0)
        ctx.set_source_rgba(1.0, 1.0, 1.0, 0.98)
        ctx.fill_preserve()
        ctx.set_source_rgba(0.08, 0.10, 0.14, 0.95)
        ctx.set_line_width(1.8)
        ctx.set_line_join(cairo.LINE_JOIN_ROUND)
        ctx.stroke()
        ctx.restore()

    @staticmethod
    def _rounded_rect(ctx: cairo.Context, x: float, y: float, w: float, h: float, r: float) -> None:
        ctx.new_sub_path()
        ctx.arc(x + w - r, y + r, r, -math.pi / 2, 0)
        ctx.arc(x + w - r, y + h - r, r, 0, math.pi / 2)
        ctx.arc(x + r, y + h - r, r, math.pi / 2, math.pi)
        ctx.arc(x + r, y + r, r, math.pi, 3 * math.pi / 2)
        ctx.close_path()

    def _draw_speedup_badge(self, ctx: cairo.Context, label: str) -> None:
        ctx.save()
        ctx.select_font_face("Sans", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
        ctx.set_font_size(14)
        ext = ctx.text_extents(label)
        pw = ext.width + 28
        ph = 26
        px = (self.width - pw) / 2.0
        py = 6.0

        self._rounded_rect(ctx, px, py, pw, ph, 13.0)
        ctx.set_source_rgba(0.07, 0.10, 0.15, 0.92)
        ctx.fill_preserve()
        ctx.set_source_rgba(0.22, 0.74, 0.97, 0.80)
        ctx.set_line_width(1.4)
        ctx.stroke()

        ctx.set_source_rgba(0.56, 0.89, 1.0, 0.98)
        ctx.move_to(px + (pw - ext.width) / 2.0 - ext.x_bearing, py + 18.0)
        ctx.show_text(label)
        ctx.restore()

    def _draw_wipe(self, ctx: cairo.Context, before: cairo.ImageSurface, x: float) -> None:
        """Before/after slider: `before` covers everything right of x; a `<|>` handle rides the divider."""
        w, h = self.width, self.height
        ctx.save()
        ctx.rectangle(x, 0, w - x, h)
        ctx.clip()
        ctx.set_source_surface(before, 0, 0)
        ctx.paint()
        ctx.restore()
        if x <= 0.5 or x >= w - 0.5:
            return

        ctx.save()
        # Soft shadow either side of the hairline so it reads on the dark theme.
        for off, alpha in ((6, 0.10), (4, 0.16), (2, 0.24)):
            ctx.rectangle(x - off, 0, off * 2, h)
            ctx.set_source_rgba(0, 0, 0, alpha)
            ctx.fill()
        ctx.rectangle(x - 1.0, 0, 2.0, h)
        ctx.set_source_rgba(0.93, 0.96, 1.0, 0.92)
        ctx.fill()

        cy, r = h / 2.0, 25.0
        ctx.arc(x + 1.5, cy + 2.5, r + 1.5, 0, 2 * math.pi)
        ctx.set_source_rgba(0, 0, 0, 0.40)
        ctx.fill()
        ctx.arc(x, cy, r, 0, 2 * math.pi)
        ctx.set_source_rgba(0.95, 0.97, 1.0, 0.98)
        ctx.fill()
        ctx.set_source_rgba(0.08, 0.10, 0.14, 0.95)
        ctx.set_line_width(2.6)
        ctx.set_line_cap(cairo.LINE_CAP_ROUND)
        ctx.set_line_join(cairo.LINE_JOIN_ROUND)
        for sign in (-1, 1):
            tip = x + sign * 15.0
            ctx.move_to(tip + -sign * 6.0, cy - 7.0)
            ctx.line_to(tip, cy)
            ctx.line_to(tip + -sign * 6.0, cy + 7.0)
            ctx.stroke()
        ctx.move_to(x, cy - 9.0)
        ctx.line_to(x, cy + 9.0)
        ctx.stroke()
        ctx.restore()

    def _wipe_x(self, wipe: dict, now: float) -> float | None:
        """Divider x for the wipe at `now`, or None once the sweep has finished."""
        t = now - wipe["t0"] - wipe["hold"]
        if t >= wipe["sweep"]:
            return None
        if t <= 0:
            return 0.0
        u = t / wipe["sweep"]
        eased = 4 * u**3 if u < 0.5 else 1 - (-2 * u + 2) ** 3 / 2
        return eased * self.width

    def _draw_card(self, ctx: cairo.Context, card: dict, elapsed: float, hiding_for: float | None) -> None:
        fade_in = float(card.get("fade_in", 0.55))
        alpha = 1.0 if fade_in <= 0 else min(1.0, max(0.0, elapsed / fade_in))
        ease = 1.0 - (1.0 - alpha) ** 3
        if hiding_for is not None:
            ease *= max(0.0, 1.0 - hiding_for / CARD_FADE_OUT_SEC)

        w, h = self.width, self.height
        ctx.save()
        ctx.set_source_rgba(0.051, 0.067, 0.090, 0.95 * ease)
        ctx.rectangle(0, 0, w, h)
        ctx.fill()

        cx, cy = w / 2.0, h / 2.0
        pat = cairo.RadialGradient(cx, cy - 30, 20, cx, cy - 30, 420)
        pat.add_color_stop_rgba(0.0, 0.22, 0.74, 0.97, 0.14 * ease)
        pat.add_color_stop_rgba(1.0, 0.22, 0.74, 0.97, 0.0)
        ctx.set_source(pat)
        ctx.rectangle(0, 0, w, h)
        ctx.fill()

        title = card.get("title", "openui-dashboard")
        subtitle = card.get("subtitle", "")
        install = card.get("install", "")
        callout = card.get("callout")  # {label, steps}: an accent label then steps joined by arrows, in a pill

        # Stack the lines and centre the block vertically (cap heights, not font sizes, so it looks centred).
        rows: list[tuple[str, float, float]] = [("title", 46.0, 0.0)]
        if subtitle:
            rows.append(("subtitle", 19.0, 38.0))
        if install:
            rows.append(("install", 52.0, 34.0))
        if callout:
            rows.append(("callout", 56.0, 44.0))
        block_h = sum(hgt + gap for _, hgt, gap in rows)
        y = cy - 20 - block_h / 2.0

        for kind, hgt, gap in rows:
            y += gap
            if kind == "title":
                ctx.select_font_face("Sans", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
                ctx.set_font_size(64)
                ext = ctx.text_extents(title)
                ctx.set_source_rgba(0.95, 0.97, 1.0, ease)
                ctx.move_to(cx - ext.width / 2.0 - ext.x_bearing, y + hgt)
                ctx.show_text(title)
            elif kind == "subtitle":
                ctx.select_font_face("Sans", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_NORMAL)
                ctx.set_font_size(26)
                ext = ctx.text_extents(subtitle)
                ctx.set_source_rgba(0.68, 0.74, 0.82, ease)
                ctx.move_to(cx - ext.width / 2.0 - ext.x_bearing, y + hgt)
                ctx.show_text(subtitle)
            elif kind == "install":
                ctx.select_font_face("Monospace", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_NORMAL)
                ctx.set_font_size(22)
                ext = ctx.text_extents(install)
                pw = ext.width + 56
                px = cx - pw / 2.0
                self._rounded_rect(ctx, px, y, pw, hgt, 10)
                ctx.set_source_rgba(0.11, 0.14, 0.19, 0.95 * ease)
                ctx.fill_preserve()
                ctx.set_source_rgba(0.22, 0.74, 0.97, 0.55 * ease)
                ctx.set_line_width(1.5)
                ctx.stroke()
                ctx.set_source_rgba(0.49, 0.87, 0.99, ease)
                ctx.move_to(cx - ext.width / 2.0 - ext.x_bearing, y + 33)
                ctx.show_text(install)
            elif kind == "callout":
                label = callout.get("label", "")
                steps = [str(st) for st in callout.get("steps", [])]
                # The toy "Sans" face has no arrow glyph, so arrows between steps are drawn as paths.
                arrow_w = 44.0
                ctx.set_font_size(21)
                ctx.select_font_face("Sans", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
                lab_w = ctx.text_extents(label).x_advance if label else 0.0
                ctx.select_font_face("Sans", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_NORMAL)
                step_ws = [ctx.text_extents(st).x_advance for st in steps]
                txt_w = sum(step_ws) + arrow_w * max(0, len(steps) - 1)
                sep = 34.0 if label and steps else 0.0
                pw = lab_w + sep + txt_w + 64
                px = cx - pw / 2.0
                self._rounded_rect(ctx, px, y, pw, hgt, hgt / 2.0)
                ctx.set_source_rgba(0.22, 0.74, 0.97, 0.08 * ease)
                ctx.fill_preserve()
                ctx.set_source_rgba(0.22, 0.74, 0.97, 0.45 * ease)
                ctx.set_line_width(1.5)
                ctx.stroke()
                tx = px + 32
                base = y + hgt / 2.0 + 7.5
                if label:
                    ctx.select_font_face("Sans", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
                    ctx.set_source_rgba(0.49, 0.87, 0.99, ease)
                    ctx.move_to(tx, base)
                    ctx.show_text(label)
                    tx += lab_w + sep
                    if steps:
                        ctx.set_source_rgba(0.49, 0.87, 0.99, 0.35 * ease)
                        ctx.rectangle(tx - sep / 2.0 - 0.75, y + 16, 1.5, hgt - 32)
                        ctx.fill()
                ctx.select_font_face("Sans", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_NORMAL)
                for i, (st, sw) in enumerate(zip(steps, step_ws)):
                    if i:
                        ay = base - 7.0
                        ax0, ax1 = tx + 13.0, tx + arrow_w - 13.0
                        ctx.set_source_rgba(0.49, 0.87, 0.99, 0.85 * ease)
                        ctx.set_line_width(2.0)
                        ctx.set_line_cap(cairo.LINE_CAP_ROUND)
                        ctx.set_line_join(cairo.LINE_JOIN_ROUND)
                        ctx.move_to(ax0, ay)
                        ctx.line_to(ax1, ay)
                        ctx.move_to(ax1 - 5.0, ay - 5.0)
                        ctx.line_to(ax1, ay)
                        ctx.line_to(ax1 - 5.0, ay + 5.0)
                        ctx.stroke()
                        tx += arrow_w
                    ctx.set_source_rgba(0.86, 0.90, 0.95, ease)
                    ctx.move_to(tx, base)
                    ctx.show_text(st)
                    tx += sw
            y += hgt

        ctx.restore()

    def _pump_frames(self) -> None:
        size = self.width * self.height * 4
        frame_dur = Gst.SECOND // self.fps
        try:
            while self._running:
                sample = self.sink.emit("try-pull-sample", 100 * Gst.MSECOND)
                if sample is None:
                    continue
                buf = sample.get_buffer()
                if buf is None or buf.get_size() < size:
                    continue

                ptr = self._read_pointer()
                with self._lock:
                    now = time.monotonic()
                    if self._card_hide_t0 is not None and now - self._card_hide_t0 >= CARD_FADE_OUT_SEC:
                        self._card = None
                        self._card_hide_t0 = None
                    card = self._card
                    card_t0 = self._card_t0
                    hide_t0 = self._card_hide_t0
                    wipe = self._wipe
                    wipe_x = self._wipe_x(wipe, now) if wipe is not None else None
                    if wipe is not None and wipe_x is None:
                        self._wipe = wipe = None
                    paused = self._paused
                    snap = self._snapshot_path
                    snap_raw = self._snapshot_raw
                    if snap is not None:
                        self._snapshot_path = None
                    fit = self._fit
                    keep_in_buf = False
                    est_factor = 1
                    if fit is not None:
                        fit["total_in"] += 1
                        keep_in_buf = (fit["total_in"] % fit["stride"]) == 0
                        est_factor = max(1, round(fit["total_in"] / fit["target_frames"]))

                if fit is not None and not keep_in_buf and snap is None:
                    continue

                arr = bytearray(buf.extract_dup(0, size))
                surface = cairo.ImageSurface.create_for_data(
                    arr, cairo.FORMAT_ARGB32, self.width, self.height, self.width * 4
                )
                if snap is not None and snap_raw:
                    try:
                        surface.write_to_png(str(snap))
                    finally:
                        self._snapshot_event.set()
                    if fit is not None and not keep_in_buf:
                        continue

                ctx = cairo.Context(surface)
                if card is not None:
                    self._draw_card(ctx, card, now - card_t0, None if hide_t0 is None else now - hide_t0)
                elif wipe is not None:
                    self._draw_wipe(ctx, wipe["before"], wipe_x)
                else:
                    self._draw_cursor(ctx, ptr)
                surface.flush()

                if fit is not None:
                    if keep_in_buf:
                        compressed = zlib.compress(bytes(arr), 1)
                        with self._lock:
                            if self._fit is fit:
                                fit["buf"].append(compressed)
                                if len(fit["buf"]) >= fit["max_buf"]:
                                    fit["buf"] = fit["buf"][::2]
                                    fit["stride"] *= 2
                    if snap is not None and not snap_raw:
                        try:
                            if card is None and est_factor >= 2:
                                self._draw_speedup_badge(ctx, f"sped up {est_factor}x")
                                surface.flush()
                            surface.write_to_png(str(snap))
                        finally:
                            self._snapshot_event.set()
                    continue

                if snap is not None and not snap_raw:
                    try:
                        surface.write_to_png(str(snap))
                    finally:
                        self._snapshot_event.set()

                if not paused:
                    self._push_frame_bytes(bytes(arr), frame_dur)
        except Exception as exc:
            self._error = f"Recorder pump error: {exc}"
            self._snapshot_event.set()

    def start(self) -> float:
        self._running = True
        self._bus_thread.start()
        try:
            if self.enc_pipe.set_state(Gst.State.PLAYING) == Gst.StateChangeReturn.FAILURE:
                raise RuntimeError("Failed to start GStreamer encoder pipeline")
            if self.src_pipe.set_state(Gst.State.PLAYING) == Gst.StateChangeReturn.FAILURE:
                raise RuntimeError("Failed to start GStreamer capture pipeline")
            state_ret, _, _ = self.src_pipe.get_state(5 * Gst.SECOND)
            if state_ret == Gst.StateChangeReturn.FAILURE:
                raise RuntimeError("GStreamer capture pipeline failed to enter PLAYING state")
        except Exception:
            self._running = False
            self._bus_stop = True
            self.src_pipe.set_state(Gst.State.NULL)
            self.enc_pipe.set_state(Gst.State.NULL)
            raise
        self._pump_thread.start()
        return time.monotonic()

    def _push_frame_bytes(self, frame_bytes: bytes, frame_dur: int) -> None:
        with self._push_lock:
            with self._lock:
                pts = self._video_pts_ns
                self._video_pts_ns += frame_dur
            out_buf = Gst.Buffer.new_wrapped(frame_bytes)
            out_buf.pts = pts
            out_buf.dts = pts
            out_buf.duration = frame_dur
            self.appsrc.emit("push-buffer", out_buf)

    def start_fit_speedup(self, target_sec: float) -> None:
        """Buffer live frames and re-time on end_speedup() so the window lands near target_sec."""
        self.end_speedup()
        target_frames = max(1, int(round(float(target_sec) * self.fps)))
        max_buf = max(target_frames * 3, self.fps * 6)
        with self._lock:
            self._fit = {
                "target_frames": target_frames,
                "max_buf": max_buf,
                "stride": 1,
                "total_in": 0,
                "buf": [],
            }

    def end_speedup(self) -> int:
        """Flush any active fit-speedup buffer at the computed factor and resume 1x capture."""
        frame_dur = Gst.SECOND // self.fps
        with self._push_lock:
            with self._lock:
                fit = self._fit
                self._fit = None
            if fit is None or not fit["buf"]:
                return 1

            buf = fit["buf"]
            wall_frames = max(len(buf), fit["total_in"])
            raw_factor = wall_frames / fit["target_frames"]
            if raw_factor < 1.5:
                factor = 1
                out_frames = len(buf)
                badge = ""
            else:
                factor = int(round(raw_factor))
                out_frames = max(1, int(round(wall_frames / factor)))
                badge = f"sped up {factor}x"

            n = len(buf)
            indices = [min(n - 1, int(i * n / out_frames)) for i in range(out_frames)]
            for idx in indices:
                arr = bytearray(zlib.decompress(buf[idx]))
                if badge:
                    surface = cairo.ImageSurface.create_for_data(
                        arr, cairo.FORMAT_ARGB32, self.width, self.height, self.width * 4
                    )
                    ctx = cairo.Context(surface)
                    self._draw_speedup_badge(ctx, badge)
                    surface.flush()
                with self._lock:
                    pts = self._video_pts_ns
                    self._video_pts_ns += frame_dur
                out_buf = Gst.Buffer.new_wrapped(bytes(arr))
                out_buf.pts = pts
                out_buf.dts = pts
                out_buf.duration = frame_dur
                self.appsrc.emit("push-buffer", out_buf)

            with self._lock:
                if factor > self._segment_max_speedup:
                    self._segment_max_speedup = factor
            print(
                f"[speedup] Flushed {out_frames} frames ({out_frames / self.fps:.2f}s video "
                f"from {wall_frames / self.fps:.2f}s wall -> {factor}x)"
            )
            return factor

    def reset_segment_speedup(self) -> int:
        with self._lock:
            peak = self._segment_max_speedup
            self._segment_max_speedup = 1
            return peak

    def video_time_sec(self) -> float:
        with self._lock:
            return self._video_pts_ns / 1e9

    def pause(self) -> None:
        with self._lock:
            self._paused = True

    def resume(self) -> None:
        with self._lock:
            self._paused = False

    def start_wipe(self, before: cairo.ImageSurface, hold_sec: float, sweep_sec: float) -> None:
        with self._lock:
            self._wipe = {"before": before, "t0": time.monotonic(), "hold": hold_sec, "sweep": sweep_sec}

    def show_card(self, card: dict) -> None:
        with self._lock:
            self._card = card
            self._card_t0 = time.monotonic()
            self._card_hide_t0 = None

    def hide_card(self) -> None:
        with self._lock:
            if self._card is not None:
                self._card_hide_t0 = time.monotonic()

    def capture_frame(self, path: Path, timeout: float = 3.0, raw: bool = False) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        self._snapshot_event.clear()
        with self._lock:
            self._snapshot_path = path
            self._snapshot_raw = raw
        if not self._snapshot_event.wait(timeout=timeout):
            raise RuntimeError(f"Timed out waiting for snapshot frame {path}")
        if self._error:
            raise RuntimeError(self._error)

    def stop(self) -> None:
        self.end_speedup()
        self._running = False
        if self._pump_thread.is_alive():
            self._pump_thread.join(timeout=5.0)
        self.src_pipe.set_state(Gst.State.NULL)
        self.appsrc.emit("end-of-stream")
        self._eos_event.wait(timeout=15.0)
        self._bus_stop = True
        self.enc_pipe.set_state(Gst.State.NULL)
        if self._error:
            raise RuntimeError(self._error)


# ---------------------------------------------------------------------------
# Audio assembly & MP4 muxing + Contact sheet
# ---------------------------------------------------------------------------

def assemble_and_mux(
    video_mp4: Path,
    audio_segments: list[tuple[float, bytes]],
    total_sec: float,
    final_mp4: Path,
) -> None:
    total_frames = max(1, int(math.ceil(total_sec * AUDIO_RATE)))
    buf = bytearray(total_frames * AUDIO_CHANNELS * BYTES_PER_SAMPLE)

    for start_sec, pcm in audio_segments:
        if not pcm:
            continue
        offset = int(round(start_sec * AUDIO_RATE)) * AUDIO_CHANNELS * BYTES_PER_SAMPLE
        end = min(len(buf), offset + len(pcm))
        if offset < len(buf):
            buf[offset:end] = pcm[: end - offset]

    pcm_path = final_mp4.with_suffix(".audio.pcm")
    pcm_path.write_bytes(buf)
    tmp_mp4 = final_mp4.with_suffix(".mux.tmp.mp4")

    cmd = [
        "gst-launch-1.0",
        "-q",
        "filesrc",
        f"location={video_mp4}",
        "!",
        "qtdemux",
        "name=demux",
        "demux.video_0",
        "!",
        "h264parse",
        "!",
        "queue",
        "!",
        "mux.",
        "filesrc",
        f"location={pcm_path}",
        "!",
        "rawaudioparse",
        "format=pcm",
        "pcm-format=s16le",
        f"sample-rate={AUDIO_RATE}",
        f"num-channels={AUDIO_CHANNELS}",
        "!",
        "audioconvert",
        "!",
        "voaacenc",
        "bitrate=128000",
        "!",
        "aacparse",
        "!",
        "queue",
        "!",
        "mux.",
        "mp4mux",
        "name=mux",
        "!",
        "filesink",
        f"location={tmp_mp4}",
    ]
    try:
        res = subprocess.run(cmd, capture_output=True, text=True)
        if res.returncode != 0:
            raise RuntimeError(f"Failed to mux {final_mp4}: {res.stderr.strip()}")
        tmp_mp4.replace(final_mp4)
    finally:
        pcm_path.unlink(missing_ok=True)
        tmp_mp4.unlink(missing_ok=True)


def build_contact_sheet(frames: list[dict], out_path: Path) -> None:
    if not frames:
        return
    cols = 2
    rows = math.ceil(len(frames) / cols)
    tw, th = 640, 360
    header_h = 34
    pad = 16
    sheet_w = cols * tw + (cols + 1) * pad
    sheet_h = rows * (th + header_h) + (rows + 1) * pad

    sheet = Image.new("RGB", (sheet_w, sheet_h), (13, 17, 23))
    draw = ImageDraw.Draw(sheet)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 15)
    except Exception:
        font = ImageFont.load_default()

    for idx, item in enumerate(frames):
        r, c = divmod(idx, cols)
        x = pad + c * (tw + pad)
        y = pad + r * (th + header_h + pad)
        draw.rectangle([x, y, x + tw, y + header_h], fill=(24, 31, 42))
        extra = f"  [{item['speedup']}x]" if item.get("speedup", 1) > 1 else ""
        label = (
            f"#{idx + 1}  {item['id']}  ·  "
            f"t={item['start_sec']:.1f}s  ({item['duration_sec']:.1f}s){extra}"
        )
        draw.text((x + 10, y + 8), label, fill=(230, 237, 243), font=font)
        img = Image.open(item["frame"]).convert("RGB").resize((tw, th), Image.Resampling.LANCZOS)
        sheet.paste(img, (x, y + header_h))
        draw.rectangle([x, y, x + tw - 1, y + header_h + th - 1], outline=(48, 58, 72), width=1)

    sheet.save(out_path)


# ---------------------------------------------------------------------------
# Throwaway repo & Claude Code session helpers
# ---------------------------------------------------------------------------

def setup_claude_workspace(ws_dir: Path, sandbox_home: Path, with_skill: bool = True) -> None:
    """Create a fresh throwaway git repo with scoped permissions.

    with_skill=False builds the "before" workspace: no live-dashboard skill, no
    dashboard CLAUDE.md, and Skill/Read of the user's own skills denied, so the
    agent answers in the terminal the way it would without openui-dashboard.
    """
    live_cfg = (Path.home() / ".config" / "herdr-app").resolve()
    resolved_home = sandbox_home.resolve()
    if resolved_home == live_cfg or str(resolved_home).startswith(str(live_cfg) + "/"):
        raise RuntimeError(f"Refusing to run against live herdr-app home: {resolved_home}")

    if ws_dir.exists():
        shutil.rmtree(ws_dir)
    shutil.copytree(FIXTURE_REPO, ws_dir)

    (ws_dir / ".claude").mkdir(parents=True, exist_ok=True)
    abs_home = "/" + str(resolved_home)
    abs_ws = "/" + str(ws_dir.resolve())
    abs_live_cfg = "/" + str(live_cfg)
    deny = [
        f"Read({abs_live_cfg}/**)",
        f"Edit({abs_live_cfg}/**)",
        f"Write({abs_live_cfg}/**)",
        # Claude Code's interactive question picker holds the turn open until someone answers in
        # the terminal, so the scripted run would never see the turn end; questions go in text.
        "AskUserQuestion",
    ]
    allow = [
        "Read(./**)",
        f"Read({abs_ws}/**)",
        "Glob",
        "Grep",
        "Edit(src/**)",
        "Edit(tests/**)",
        "Write(src/**)",
        "Write(tests/**)",
        f"Edit({abs_ws}/src/**)",
        f"Edit({abs_ws}/tests/**)",
        f"Write({abs_ws}/src/**)",
        f"Write({abs_ws}/tests/**)",
        "Bash(npm test*)",
        "Bash(npm run *)",
        "Bash(node scripts/*)",
        "Bash(node --test*)",
        "Bash(ls *)",
        "Bash(cat *)",
        # Read-only helpers agents chain while exploring. Unlisted ones go to auto mode's
        # classifier, whose occasional "no usable answer" prints a red "1 failed" on camera.
        "Bash(cd *)",
        "Bash(echo *)",
        "Bash(head *)",
        "Bash(tail *)",
        "Bash(wc *)",
        "Bash(xargs *)",
        "Bash(grep *)",
        "Bash(find *)",
        "Bash(git ls-files*)",
        "Bash(git status*)",
        "Bash(git log*)",
        "Bash(git diff*)",
    ]
    if not with_skill:
        # The user's global ~/.claude/skills carries live-dashboard too; keep it out of the "before" run.
        deny += ["Skill", f"Read(/{Path.home() / '.claude'}/**)"]
        # The user's global CLAUDE.md asks for decisions on a live dashboard; without this the
        # before take says on camera that it would have used one.
        (ws_dir / ".claude" / "CLAUDE.md").write_text(
            "Report back and ask your questions here in the terminal. Don't mention dashboards, "
            "skills, or tool permissions.\n",
            encoding="utf-8",
        )
        _write_workspace_settings(ws_dir, allow, deny)
        _git_init(ws_dir)
        return

    skill_dst = ws_dir / ".claude" / "skills" / "live-dashboard"
    skill_dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copytree(SKILL_SRC, skill_dst)

    # Pin the throwaway skill's herdr reference and workspace CLAUDE.md to this
    # sandbox home so Claude resolves the sandbox path first time instead of
    # probing ~/.config/herdr-app.
    herdr_ref = skill_dst / "references" / "herdr.md"
    if herdr_ref.is_file():
        ref_text = herdr_ref.read_text(encoding="utf-8")
        ref_text = ref_text.replace("${HERDR_APP_HOME:-$HOME/.config/herdr-app}", str(resolved_home))
        ref_text = ref_text.replace("~/.config/herdr-app", str(resolved_home))
        herdr_ref.write_text(ref_text, encoding="utf-8")

    # The sandbox path, the guardrails the scripted answer flow needs, and one reading
    # preference. A pure-skill take (cut 15, Sonnet) put the screenshot and a Mermaid diagram
    # inline with no chart, Tabs or linked page, and the locked narration shows all three.
    (ws_dir / ".claude" / "CLAUDE.md").write_text(
        "# Live Dashboard (Herdr sandbox)\n\n"
        f"- `HERDR_APP_HOME`: `{resolved_home}`\n"
        f"- `MOD_DIR`: `{resolved_home}/mods/openui-dashboard`\n"
        f"- `PROMPT.md`: `{resolved_home}/mods/openui-dashboard/openui/PROMPT.md`\n"
        f"- `PAGE_DIR`: `{resolved_home}/data/pages/$HC_TERMINAL_ID`\n\n"
        f"Always use `{resolved_home}` for dashboard reads and patches; never touch `~/.config/herdr-app`.\n\n"
        # The demo answers by clicking radios and sending once; agents otherwise drift to
        # per-option @ToAssistant Buttons or free-text fields about one take in three.
        "Ask each decision on the page as a RadioGroup question (recommended option first) so the "
        "answers go back together in one Send; don't ask free-text questions on the page, and don't add "
        "your own send/submit Button: the dashboard's answer dock sends them.\n\n"
        "I read the page in a pane beside the terminal, so keep the status page short: benchmark "
        "numbers as a chart near the top, the UI preview screenshot behind a tab next to it, and how "
        "verification works today on its own linked page.\n",
        encoding="utf-8",
    )

    # Scoped permissions (no blanket bypass): workspace reads/edits, sandbox page writes,
    # mod PROMPT.md reads, live-dashboard skill, and test runner.
    allow += [
        "Skill(live-dashboard)",
        f"Read({abs_home}/mods/openui-dashboard/**)",
        f"Read({abs_home}/data/pages/**)",
        f"Write({abs_home}/data/pages/**)",
        "Bash(mkdir -p *)",
        "Bash(date *)",
        "Bash(mv *)",
        "Bash(echo *)",
        "Bash(env*)",
        "Bash(printenv*)",
        "Bash(printf *)",
    ]
    _write_workspace_settings(ws_dir, allow, deny)
    _git_init(ws_dir)


def _write_workspace_settings(ws_dir: Path, allow: list[str], deny: list[str]) -> None:
    settings = {"permissions": {"deny": deny, "allow": allow}}
    (ws_dir / ".claude" / "settings.json").write_text(
        json.dumps(settings, indent=2) + "\n", encoding="utf-8"
    )


def _git_init(ws_dir: Path) -> None:
    subprocess.run(["git", "init", "-q"], cwd=ws_dir, check=True)
    subprocess.run(["git", "config", "user.name", "Demo User"], cwd=ws_dir, check=True)
    subprocess.run(["git", "config", "user.email", "demo@example.com"], cwd=ws_dir, check=True)
    subprocess.run(["git", "add", "-A"], cwd=ws_dir, check=True)
    subprocess.run(["git", "commit", "-q", "-m", "Initial api-service"], cwd=ws_dir, check=True)


def _try_accept_trust(playbook: dict, tid: str, role: str, screen: str, msg: str = "") -> bool:
    if not (
        "trust this folder" in msg.lower()
        or "Yes, I trust this folder" in screen
        or "Yes, add it" in screen
    ):
        return False
    yes_selected = any(
        "❯" in ln and ("Yes, I trust" in ln or "Yes, add it" in ln) for ln in screen.splitlines()
    )
    hc_keys(playbook, tid, "enter") if yes_selected else hc_keys(playbook, tid, "down", "enter")
    print(f"[setup] Accepted Claude Code folder trust prompt for {role} ({tid})")
    return True


def _check_claude_blocked(playbook: dict, tid: str, role: str, allow_trust: bool = False) -> bool:
    """Return True if we answered a startup trust dialog; raise on any other permission prompt."""
    info = hc_get(playbook, tid)
    status = info.get("status") or {}
    if status.get("state") == "blocked" and status.get("kind") == "permission":
        msg = str(status.get("msg") or "")
        screen = hc_read(playbook, tid)
        if allow_trust and _try_accept_trust(playbook, tid, role, screen, msg):
            return True
        tail = "\n".join(screen.splitlines()[-30:])
        raise RuntimeError(
            f"Claude Code ({role}, {tid}) hit an unexpected permission prompt ({msg!r}).\n"
            f"Terminal screen:\n{tail}"
        )
    if allow_trust:
        # Also catch trust prompts that don't emit status.kind == 'permission'
        return _try_accept_trust(playbook, tid, role, hc_read(playbook, tid))
    return False


def wait_for_claude_ready(
    playbook: dict,
    tid: str,
    role: str,
    timeout: float = 60.0,
) -> None:
    """Handle trust dialog and wait until interactive Claude Code is ready at its prompt."""
    deadline = time.monotonic() + timeout
    trust_handled = False
    ready_since: float | None = None

    print(f"[setup] Waiting for Claude Code ({role}, {tid}) to reach interactive prompt...")
    while time.monotonic() < deadline:
        if _check_claude_blocked(playbook, tid, role, allow_trust=not trust_handled):
            trust_handled = True
            ready_since = None
            time.sleep(0.5)
            continue

        info = hc_get(playbook, tid)
        st = (info.get("status") or {}).get("state")
        screen = hc_read(playbook, tid)
        in_trust = "Yes, I trust this folder" in screen or "Yes, add it" in screen
        has_prompt = "❯" in screen and "Claude Code" in screen and not in_trust
        if has_prompt and st in ("idle", "done", None):
            if ready_since is None:
                ready_since = time.monotonic()
            if time.monotonic() - ready_since >= 0.8:
                print(f"[setup] Claude Code ({role}, {tid}) is ready at interactive prompt.")
                return
        else:
            ready_since = None
        time.sleep(0.35)

    tail = "\n".join(hc_read(playbook, tid).splitlines()[-35:])
    raise RuntimeError(
        f"Timed out after {timeout}s waiting for Claude Code ({role}, {tid}) interactive prompt.\n"
        f"Terminal tail:\n{tail}"
    )


def _wait_for_claude_turn(
    playbook: dict,
    root: Path,
    tid: str,
    role: str,
    timeout: float,
    page_ready,
    label: str,
    idle_settle: float = 1.0,
    fail_settle: float = 3.5,
    poll_interval: float = 0.4,
    allow_fast_idle: bool = False,
) -> tuple[str, dict]:
    """Wait until Claude finishes a turn with page.oui satisfying `page_ready(exists, content, parsed)`."""
    page_dir = root / "home" / "data" / "pages" / tid
    page_file = page_dir / "page.oui"
    err_file = page_dir / "error.txt"
    deadline = time.monotonic() + timeout
    seen_working = False
    idle_since: float | None = None

    while time.monotonic() < deadline:
        _check_claude_blocked(playbook, tid, role, allow_trust=False)
        info = hc_get(playbook, tid)
        st = (info.get("status") or {}).get("state")
        if st == "working":
            seen_working = True
            idle_since = None

        exists = page_file.is_file()
        content = page_file.read_text(encoding="utf-8", errors="replace") if exists else ""
        parsed = parse_page_oui(content) if exists else {}
        ready = page_ready(exists, content, parsed)
        is_idle = st in ("done", "idle", None) and (seen_working or st == "done" or (allow_fast_idle and ready))

        if is_idle and ready:
            if idle_since is None:
                idle_since = time.monotonic()
            if time.monotonic() - idle_since >= idle_settle:
                verify_no_page_errors(root, {role: tid})
                return content, parsed
        elif st == "done" and seen_working and not ready:
            if idle_since is None:
                idle_since = time.monotonic()
            elif time.monotonic() - idle_since >= fail_settle:
                screen = "\n".join(hc_read(playbook, tid).splitlines()[-35:])
                err_txt = err_file.read_text(encoding="utf-8", errors="replace").strip() if err_file.exists() else "(none)"
                raise RuntimeError(
                    f"Claude ({role}, {tid}) went idle without satisfying {label}.\n"
                    f"error.txt: {err_txt}\npage.oui:\n{content or '(missing)'}\nTerminal tail:\n{screen}"
                )
        else:
            idle_since = None
        time.sleep(poll_interval)

    screen = "\n".join(hc_read(playbook, tid).splitlines()[-35:])
    page_txt = page_file.read_text(encoding="utf-8", errors="replace") if page_file.is_file() else "(missing)"
    err_txt = err_file.read_text(encoding="utf-8", errors="replace").strip() if err_file.is_file() else "(none)"
    raise RuntimeError(
        f"Timed out after {timeout}s waiting for Claude ({role}, {tid}) ({label}).\n"
        f"page.oui:\n{page_txt}\nerror.txt:\n{err_txt}\nTerminal tail:\n{screen}"
    )


def wait_for_claude_initial_page(
    playbook: dict,
    root: Path,
    tid: str,
    role: str,
    timeout: float = 150.0,
) -> None:
    """Wait until Claude writes its initial status page + linked sub-dashboard and is idle."""
    print(f"[setup] Waiting for real Claude Code ({role}, {tid}) to write initial dashboard page...")
    content, parsed = _wait_for_claude_turn(
        playbook,
        root,
        tid,
        role,
        timeout=timeout,
        page_ready=lambda exists, _content, _parsed: exists,
        label="initial page",
        idle_settle=1.0,
        fail_settle=3.0,
        poll_interval=0.5,
    )
    if not (parsed.get("has_radio_group") and parsed.get("radio_items")):
        raise RuntimeError(
            f"Claude ({role}, {tid}) finished without a RadioGroup/RadioItem decision in page.oui:\n{content}"
        )
    # The demo answers by clicking radios; a free-text or checkbox question would stay unanswered on camera.
    # An @ToAssistant button also counts as a question in the answer dock ("3 of 4 answered").
    other_inputs = re.findall(r"(?<![A-Za-z0-9_])(TextArea|Input|CheckBoxGroup|Select|SwitchGroup|Slider|DatePicker|@ToAssistant)\s*\(", content)
    if other_inputs:
        raise RuntimeError(
            f"Claude ({role}, {tid}) asked a non-radio question ({sorted(set(other_inputs))}); "
            f"the demo can only answer radios, so retake.\npage.oui:\n{content}"
        )
    subpages = find_subpages(root, tid)
    sub_with_mermaid = [
        name
        for name, p in subpages
        if parse_page_oui(p.read_text(encoding="utf-8", errors="replace"))["has_mermaid"]
    ]
    has_sub_link = any(
        t.startswith(f"{tid}--") or "--" in t for t in (parsed.get("dashboard_targets") or [])
    )
    if not subpages or not has_sub_link:
        raise RuntimeError(
            f"Claude ({role}, {tid}) did not create and link a sub-dashboard "
            f"(subpages={[n for n, _ in subpages]}, sub_with_mermaid={sub_with_mermaid}, "
            f"links={parsed.get('dashboard_links')}, main_has_mermaid={parsed['has_mermaid']}).\n"
            f"Main page.oui:\n{content}"
        )
    print(
        f"[setup] Initial status page ready ({len(parsed['radio_groups'])} question(s), "
        f"{len(parsed['radio_items'])} option(s), links={parsed['dashboard_links']}, "
        f"subpages={[n for n, _ in subpages]}, sub_with_mermaid={sub_with_mermaid})."
    )


# ---------------------------------------------------------------------------
# Sandbox setup (`up`)
# ---------------------------------------------------------------------------

def _bg_worker_argv(role: str, state: str) -> list[str]:
    code = (
        "import sys, time; "
        f"sys.stdout.write('\\x1b]7501;state={state}:app=worker\\x1b\\\\'); "
        f"sys.stdout.write('\\x1b[2J\\x1b[H\\x1b[1m{role}\\x1b[0m · background worker\\n\\nRunning background checks...\\n'); "
        "sys.stdout.flush(); "
        "time.sleep(86400)"
    )
    return ["python3", "-c", code]


def setup_sandbox(playbook: dict, with_skill: bool = True) -> tuple[Path, dict[str, str], InputClient]:
    """Tear down any old demo sandbox, start fresh, install mod, launch agents, wait for prompt.

    with_skill=False launches the Claude agents without the live-dashboard skill
    (and with skills disabled) for the "before" frame.
    """
    run_sb(playbook, "down", check=False)
    root = sb_root(playbook)
    home = root / "home"
    home.mkdir(parents=True, exist_ok=True)

    theme = playbook.get("video", {}).get("theme", "dark")
    (home / "settings.json").write_text(
        json.dumps({"appearance": theme}, indent=2) + "\n", encoding="utf-8"
    )

    run_sb(playbook, "up")

    # Install current mods/openui-dashboard
    mod_dst = home / "mods" / "openui-dashboard"
    if mod_dst.exists():
        shutil.rmtree(mod_dst)
    mod_dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copytree(REPO_ROOT / "mods" / "openui-dashboard", mod_dst)

    # Build layout from main.json with option-controlled Dashboards block
    main_layout = json.loads((home / "layouts" / "main.json").read_text(encoding="utf-8"))
    main_layout["title"] = "Herdr + Dashboards"
    main_layout.pop("cloned_from", None)
    main_layout.setdefault("options", {})["dashboards"] = {
        "kind": "switch",
        "label": "Dashboards",
        "default": True,
        "set": {
            "on": {"dashboards": {"hidden": False}},
            "off": {"dashboards": {"hidden": True}},
        },
    }

    def insert_dashboards(node: dict) -> bool:
        if node.get("id") == "sidebar-lists":
            node["children"].insert(
                1,
                {
                    "id": "dashboards",
                    "type": "block",
                    "hidden": True,
                    "content": {"mod": "openui-dashboard", "props": {"mode": "sidebar"}},
                },
            )
            return True
        return any(insert_dashboards(c) for c in node.get("children", []))

    if not insert_dashboards(main_layout):
        raise RuntimeError("Could not find sidebar-lists in main.json layout")
    (home / "layouts" / "dashboards-demo.json").write_text(
        json.dumps(main_layout, indent=2) + "\n", encoding="utf-8"
    )

    # Spawn spaces & agents
    tids: dict[str, str] = {}
    space_ids: dict[str, str] = {}
    claude_agents: list[dict] = []

    for space in playbook["spaces"]:
        sname = space["name"]
        ws_dir = root / "workspaces" / sname
        ws_dir.mkdir(parents=True, exist_ok=True)
        for idx, ag in enumerate(space["agents"]):
            mode = ag.get("mode", "bg")
            if mode == "claude":
                setup_claude_workspace(ws_dir, home, with_skill=with_skill)
                model = ag.get("model", "haiku")
                argv = [
                    "env",
                    f"HERDR_APP_HOME={home}",
                    CLAUDE_BIN,
                    "--model",
                    model,
                ]
                if not with_skill:
                    argv.append("--disable-slash-commands")
                claude_agents.append(ag)
            else:
                argv = _bg_worker_argv(ag["role"], ag.get("state", "working"))

            if idx == 0:
                payload = {
                    "name": sname,
                    "tab": ag["tab"],
                    "folder": str(ws_dir),
                    "argv": argv,
                }
                res = run_sb(playbook, "do", "space.new", json.dumps(payload), capture=True)
                data = json.loads(res.stdout)
                if "space" not in data or "terminal" not in data:
                    raise RuntimeError(f"space.new for {sname!r} returned unexpected payload: {res.stdout!r}")
                space_ids[sname] = data["space"]
                tids[ag["role"]] = data["terminal"]
            else:
                payload = {
                    "name": ag["tab"],
                    "folder": str(ws_dir),
                    "argv": argv,
                }
                res = run_sb(playbook, "do", "tab.new", json.dumps(payload), capture=True)
                data = json.loads(res.stdout)
                if "terminal" not in data:
                    raise RuntimeError(f"tab.new for {ag['role']!r} returned unexpected payload: {res.stdout!r}")
                tids[ag["role"]] = data["terminal"]

    # Focus the primary space (e.g. api-service)
    focus_space = playbook.get("focus_space")
    if focus_space:
        if focus_space not in space_ids:
            raise RuntimeError(
                f"focus_space {focus_space!r} not found in created spaces: {sorted(space_ids)}"
            )
        run_sb(
            playbook,
            "do",
            "space.select",
            json.dumps({"id": space_ids[focus_space]}),
            capture=True,
        )
        time.sleep(0.3)

    # Switch to dashboards-demo layout
    run_sb(playbook, "do", "layout.switch", json.dumps({"name": "dashboards-demo"}), capture=True)
    time.sleep(0.6)

    # Resize Herdr window to fill the virtual display & dismiss first-run Welcome modal
    video = playbook.get("video", {})
    w, h = int(video.get("width", 1600)), int(video.get("height", 900))
    pointer_file = root / "pointer.json"
    inp = InputClient(sb_display(root), pointer_file)
    try:
        inp.send({"op": "resize", "width": w, "height": h})
        inp.send({"op": "click", "x": int(w / 2 + 305), "y": int(h / 2 - 272), "duration": 0.1})
        time.sleep(0.3)
        inp.send({"op": "move", "x": int(w * 0.55), "y": int(h * 0.45), "duration": 0.1})

        # Apply initial patches for background scenery agents
        for sp in playbook["spaces"]:
            for ag in sp["agents"]:
                if ag.get("initial_patch"):
                    apply_and_verify_patch(
                        root, tids[ag["role"]], REPO_ROOT / ag["initial_patch"], "init"
                    )

        # Wait for real Claude Code agent(s) to reach their interactive prompt
        for ag in claude_agents:
            wait_for_claude_ready(
                playbook,
                tids[ag["role"]],
                ag["role"],
                timeout=float(ag.get("ready_timeout", 60.0)),
            )

        verify_no_page_errors(root, tids)
    except Exception:
        inp.close()
        raise
    print(f"[setup] Sandbox ready on {sb_display(root)} (root={root}, tids={tids})")
    return root, tids, inp


# ---------------------------------------------------------------------------
# Playbook action execution
# ---------------------------------------------------------------------------

def _snapshot_to(recorder: ScreenRecorder, path: Path, frame_out: Path, captured: list[bool]) -> None:
    """Save the composed frame to `path`; it doubles as the segment's contact-sheet frame if none yet."""
    recorder.capture_frame(path)
    if not captured[0]:
        shutil.copy2(path, frame_out)
        captured[0] = True


def load_wipe_image(path: Path, width: int, height: int) -> cairo.ImageSurface:
    if not path.is_file():
        raise FileNotFoundError(f"Wipe image not found: {path} (record captures it via before_frame)")
    img = cairo.ImageSurface.create_from_png(str(path))
    if (img.get_width(), img.get_height()) != (width, height):
        raise RuntimeError(
            f"Wipe image {path} is {img.get_width()}x{img.get_height()}, not the {width}x{height} capture; "
            "recapture it with --recapture-before"
        )
    return img


def execute_action(
    action: dict,
    playbook: dict,
    root: Path,
    tids: dict[str, str],
    inp: InputClient,
    ocr: OcrClient,
    recorder: ScreenRecorder,
    frame_out: Path,
    captured: list[bool],
    state: dict,
) -> None:
    video = playbook.get("video", {})
    width = int(video.get("width", 1600))
    height = int(video.get("height", 900))

    if "wait" in action:
        time.sleep(float(action["wait"]))
    elif "move" in action:
        x, y = action["move"]
        inp.send({"op": "move", "x": x, "y": y})
    elif "move_target" in action:
        x, y = locate_target(action["move_target"], root, tids, recorder, ocr, inp, width, height)
        print(f"[target] move {action['move_target'].get('kind')} -> ({x}, {y})")
        inp.send({"op": "move", "x": x, "y": y})
    elif "click_target" in action:
        x, y = locate_target(action["click_target"], root, tids, recorder, ocr, inp, width, height)
        print(f"[target] click {action['click_target'].get('kind')} -> ({x}, {y})")
        inp.send({"op": "click", "x": x, "y": y})
    elif "scroll" in action:
        sc = action["scroll"]
        inp.send(
            {
                "op": "scroll",
                "x": sc["x"],
                "y": sc["y"],
                "clicks": sc.get("clicks", 3),
                "direction": sc.get("direction", "down"),
                "interval": float(sc.get("interval", 0.05)),
            }
        )
    elif "type" in action:
        t = action["type"]
        if isinstance(t, dict):
            inp.send({"op": "type", "text": str(t["text"]), "char_delay": float(t.get("char_delay", 0.042))})
        else:
            inp.send({"op": "type", "text": str(t)})
    elif "key" in action:
        k = action["key"]
        if isinstance(k, str):
            inp.send({"op": "key", "keysym": k, "mods": []})
        else:
            inp.send({"op": "key", "keysym": k["keysym"], "mods": k.get("mods", [])})
    elif "hide_cursor" in action:
        inp.send({"op": "hide_cursor"})
    elif "send_prompt" in action:
        sp = action["send_prompt"]
        role = sp if isinstance(sp, str) else sp["agent"]
        tid = tids[role]
        prompt_text = _agent_prompt(playbook, role)
        print(f"[action] send_prompt -> {role} ({tid})")
        hc_send(playbook, tid, prompt_text)
    elif "speedup" in action:
        sp = action["speedup"]
        if isinstance(sp, dict) and "target_sec" in sp:
            recorder.start_fit_speedup(float(sp["target_sec"]))
        else:
            recorder.end_speedup()
    elif "wait_initial_page" in action:
        w = action["wait_initial_page"]
        role = w if isinstance(w, str) else w["agent"]
        timeout = 150.0 if isinstance(w, str) else float(w.get("timeout", 150.0))
        try:
            wait_for_claude_initial_page(playbook, root, tids[role], role, timeout=timeout)
        finally:
            _dump_agent_pages(root, tids, OUT_DIR / "pages-turn1")
    elif "inspect_subpage" in action:
        w = action["inspect_subpage"]
        role = w if isinstance(w, str) else w.get("agent", "auth-refactor")
        tid = tids[role]
        # Wait for the popout window header to appear.
        hdr_region = _popout_header_region(width)
        hdr_deadline = time.monotonic() + 5.0
        last_hdr: list[str] = []
        while time.monotonic() < hdr_deadline:
            hdr_boxes = _scan_ocr(recorder, ocr, root, hdr_region)
            last_hdr = [b["text"] for b in hdr_boxes]
            if _best_box(hdr_boxes, ["All spaces", "This space"], min_score=0.70) is not None:
                break
            time.sleep(0.2)
        else:
            raise RuntimeError(
                f"Popout window did not open (missing 'All spaces'/'This space' in {hdr_region}); saw: {last_hdr}"
            )
        subpages = find_subpages(root, tid)
        has_diagram = any(
            parse_page_oui(sp_path.read_text(encoding="utf-8", errors="replace"))["has_mermaid"]
            for _, sp_path in subpages
        )
        if has_diagram:
            wait_for_mermaid_cache(root, min_count=1, timeout=15.0)
            time.sleep(0.4)
            x, y = locate_target(
                {"kind": "popout_diagram", "agent": role},
                root,
                tids,
                recorder,
                ocr,
                inp,
                width,
                height,
            )
            print(f"[target] click popout_diagram -> ({x}, {y})")
            inp.send({"op": "click", "x": x, "y": y})
            lb_hdr_region = _lightbox_header_region(width)
            lb_deadline = time.monotonic() + 5.0
            last_lb: list[str] = []
            while time.monotonic() < lb_deadline:
                lb_boxes = _scan_ocr(recorder, ocr, root, lb_hdr_region)
                last_lb = [b["text"] for b in lb_boxes]
                if _best_box(lb_boxes, ["Fit"], min_score=0.80) is not None:
                    print(f"[verify] Diagram lightbox opened (saw: {last_lb})")
                    break
                time.sleep(0.1)
            else:
                raise RuntimeError(
                    f"Diagram lightbox did not open within 5.0s (missing 'Fit' in {lb_hdr_region}); "
                    f"last seen: {last_lb}"
                )
            inp.send({"op": "move", "x": 1280, "y": 760})
            state["lightbox_open"] = True
        else:
            print("[subpage] No MermaidDiagram on subpage; showing the subpage itself")
            inp.send({"op": "move", "x": 1280, "y": 760})
            state["lightbox_open"] = False
    elif "answer_radios" in action:
        ar = action["answer_radios"]
        role = ar if isinstance(ar, str) else ar.get("agent", "auth-refactor")
        tid = tids[role]
        page_file = root / "home" / "data" / "pages" / tid / "page.oui"
        parsed = parse_page_oui(page_file.read_text(encoding="utf-8", errors="replace")) if page_file.is_file() else {}
        groups = parsed.get("radio_groups") or []
        if not groups:
            raise RuntimeError(f"answer_radios: no RadioGroup found in {page_file}")
        for idx in range(len(groups)):
            x, y = locate_target(
                {"kind": "decision", "agent": role, "group": idx, "max_scrolls": 8},
                root,
                tids,
                recorder,
                ocr,
                inp,
                width,
                height,
            )
            print(f"[target] click radio group {idx + 1}/{len(groups)} -> ({x}, {y})")
            inp.send({"op": "click", "x": x, "y": y, "duration": 0.28})
            time.sleep(0.2)
        # Verify the answer dock reports all N of N answered before continuing to Send.
        time.sleep(0.35)
        dash_x1 = int(width * 0.59)
        dock_region = [dash_x1, height - 260, width, height - 65]
        dock_boxes = _scan_ocr(recorder, ocr, root, dock_region)
        dock_texts = [b["text"] for b in dock_boxes]
        expected_n = len(groups)
        matched_counts: tuple[int, int] | None = None
        for txt in dock_texts:
            m = re.search(r"(\d+)\s*of\s*(\d+)\s*answered", txt, re.IGNORECASE)
            if m:
                matched_counts = (int(m.group(1)), int(m.group(2)))
                break
        if matched_counts is None or matched_counts[0] < expected_n or matched_counts[0] != matched_counts[1]:
            raise RuntimeError(
                f"answer_radios verification failed: expected all {expected_n} answered "
                f"in dock {dock_region}, got {matched_counts!r}; saw: {dock_texts}"
            )
        print(f"[verify] Answer dock confirmed: {matched_counts[0]} of {matched_counts[1]} answered")
    elif "verify_image" in action:
        # The page's screenshots must exist under PAGE_DIR (relative srcs resolve there) and be on screen:
        # OCR must read text drawn inside the PNG, which a broken-image placeholder never shows.
        w = action["verify_image"]
        tid = tids[w.get("agent", "auth-refactor")]
        page_dir = root / "home" / "data" / "pages" / tid
        parsed = parse_page_oui((page_dir / "page.oui").read_text(encoding="utf-8", errors="replace"))
        srcs = parsed.get("image_srcs") or []
        if not srcs:
            raise RuntimeError(f"verify_image: page.oui for {tid} embeds no image")
        missing = [src for src in srcs if not (page_dir / src).is_file()]
        if missing:
            raise RuntimeError(f"verify_image: image src(s) missing under {page_dir}: {missing}")
        region = [int(width * 0.59), 70, width, height - 40]
        deadline = time.monotonic() + float(w.get("timeout", 4.0))
        needles = list(w.get("text", []))
        while True:
            boxes = _scan_ocr(recorder, ocr, root, region)
            hit = _best_box_tight(boxes, needles, max_extra=12, min_ratio=0.85)
            if hit is not None:
                print(f"[verify] Screenshot rendered ({srcs}); OCR read {hit['text']!r}")
                break
            if time.monotonic() > deadline:
                raise RuntimeError(
                    f"verify_image: none of {needles!r} visible in the dashboard pane; saw {[b['text'] for b in boxes]}"
                )
            time.sleep(0.2)
    elif "wait_lightbox" in action:
        w = action["wait_lightbox"]
        timeout = 5.0 if isinstance(w, bool) else float(w.get("timeout", 5.0))
        lb_hdr_region = _lightbox_header_region(width)
        deadline = time.monotonic() + timeout
        last_seen: list[str] = []
        while time.monotonic() < deadline:
            boxes = _scan_ocr(recorder, ocr, root, lb_hdr_region)
            last_seen = [b["text"] for b in boxes]
            if _best_box(boxes, ["Fit"], min_score=0.80) is not None:
                print(f"[verify] Diagram lightbox opened (saw: {last_seen})")
                break
            time.sleep(0.2)
        else:
            raise RuntimeError(
                f"Diagram lightbox did not open within {timeout}s (missing 'Fit' in {lb_hdr_region}); "
                f"last seen: {last_seen}"
            )
    elif "close_lightbox" in action:
        if state.get("lightbox_open") is False:
            return
        w = action["close_lightbox"]
        timeout = 4.0 if isinstance(w, bool) else float(w.get("timeout", 4.0))
        lb_hdr_region = _lightbox_header_region(width)
        inp.send({"op": "key", "keysym": "Escape", "mods": []})
        time.sleep(0.15)
        deadline = time.monotonic() + timeout
        clicked = False
        while True:
            boxes = _scan_ocr(recorder, ocr, root, lb_hdr_region)
            fit_hit = _best_box(boxes, ["Fit"], min_score=0.80)
            if fit_hit is None:
                state["lightbox_open"] = False
                break
            if time.monotonic() > deadline:
                raise RuntimeError(f"Diagram lightbox did not close within {timeout}s")
            if not clicked:
                # Escape didn't take: click the close button immediately to the right of "Fit".
                inp.send({"op": "click", "x": int(fit_hit["x2"] + 26), "y": int(fit_hit["cy"]), "duration": 0.25})
                clicked = True
            time.sleep(0.2)
    elif "wait_no_toast" in action:
        w = action["wait_no_toast"]
        timeout = 6.0 if isinstance(w, bool) else float(w.get("timeout", 6.0))
        toast_region = [width - 370, height - 120, width, height]
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            boxes = _scan_ocr(recorder, ocr, root, toast_region)
            if _best_box(boxes, ["Claude Code finished", "finished"], min_score=0.70) is None:
                break
            time.sleep(0.35)
    elif "mark_page" in action:
        role = action["mark_page"]
        tid = tids[role]
        page_file = root / "home" / "data" / "pages" / tid / "page.oui"
        content = page_file.read_text(encoding="utf-8", errors="replace") if page_file.is_file() else ""
        state.setdefault("page_marks", {})[role] = {
            "hash": hashlib.sha256(content.encode("utf-8")).hexdigest(),
            "mermaid_codes": parse_page_oui(content)["mermaid_codes"],
            "svg_count": len(mermaid_svgs(root)),
        }
    elif "wait_terminal_contains" in action:
        w = action["wait_terminal_contains"]
        tid = tids[w["agent"]]
        raw_text = w["text"]
        needles = raw_text if isinstance(raw_text, list) else [raw_text]
        timeout = float(w.get("timeout", 10.0))
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            screen = hc_read(playbook, tid)
            if any(n in screen for n in needles):
                return
            time.sleep(0.15)
        tail = "\n".join(hc_read(playbook, tid).splitlines()[-25:])
        raise RuntimeError(
            f"Timed out after {timeout}s waiting for {needles!r} in terminal {w['agent']} ({tid}).\n"
            f"Terminal tail:\n{tail}"
        )
    elif "wait_agent_done" in action:
        w = action["wait_agent_done"]
        role = w["agent"]
        tid = tids[role]
        timeout = float(w.get("timeout", 180.0))
        require_changed = bool(w.get("require_page_changed", True))
        require_no_radio = bool(w.get("require_no_radio", True))
        mark = state.get("page_marks", {}).get(role, {})
        prev_hash = mark.get("hash", "")
        prev_mermaids = mark.get("mermaid_codes", [])
        prev_svgs = mark.get("svg_count", 0)

        def _done_ready(_exists: bool, content: str, parsed: dict) -> bool:
            cur_hash = hashlib.sha256(content.encode("utf-8")).hexdigest()
            return (not require_changed or cur_hash != prev_hash) and (
                not require_no_radio or not parsed.get("has_radio_group")
            )

        _, parsed = _wait_for_claude_turn(
            playbook,
            root,
            tid,
            role,
            timeout=timeout,
            page_ready=_done_ready,
            label="wait_agent_done",
            idle_settle=1.2,
            fail_settle=4.0,
            poll_interval=0.35,
            allow_fast_idle=True,
        )
        # If the agent updated the Mermaid diagram, wait for the new SVG to finish rendering
        if parsed.get("mermaid_codes") and parsed["mermaid_codes"] != prev_mermaids:
            wait_for_mermaid_cache(root, min_count=prev_svgs + 1, timeout=15.0)
    elif "wait_mermaid" in action:
        w = action["wait_mermaid"]
        timeout = float(w.get("timeout", 12.0))
        min_count = int(w.get("min_count", 2))
        wait_for_mermaid_cache(root, min_count=min_count, timeout=timeout)
    elif "wipe_from_image" in action:
        spec = action["wipe_from_image"]
        hold, sweep = float(spec.get("hold_sec", 2.0)), float(spec.get("sweep_sec", 1.8))
        # mid_at: fraction of the sweep time at which mid_snapshot is taken (the sweep is eased).
        mid_at = float(spec.get("mid_at", 0.5))
        recorder.start_wipe(load_wipe_image(REPO_ROOT / spec["image"], width, height), hold, sweep)
        time.sleep(hold + sweep * mid_at)
        if spec.get("mid_snapshot"):
            _snapshot_to(recorder, OUT_DIR / spec["mid_snapshot"], frame_out, captured)
        time.sleep(sweep * (1.0 - mid_at) + 0.1)
    elif "card" in action:
        recorder.show_card(action["card"])
    elif "hide_card" in action:
        recorder.hide_card()
    elif "snapshot" in action:
        snap_val = action["snapshot"]
        if isinstance(snap_val, str):
            _snapshot_to(recorder, OUT_DIR / snap_val, frame_out, captured)
        elif snap_val:
            recorder.capture_frame(frame_out)
            captured[0] = True
    else:
        raise ValueError(f"Unknown playbook action: {action}")


# ---------------------------------------------------------------------------
# Subcommands
# ---------------------------------------------------------------------------

def run_actions(actions: list[dict], playbook: dict, root: Path, tids: dict[str, str], inp: InputClient,
                ocr: OcrClient, recorder: ScreenRecorder, frame_out: Path, captured: list[bool], state: dict) -> None:
    for act in actions:
        t0 = time.monotonic()
        execute_action(act, playbook, root, tids, inp, ocr, recorder, frame_out, captured, state)
        dt = time.monotonic() - t0
        if dt >= 0.4:
            print(f"[time]   {next(iter(act))}: {dt:.2f}s")


class DisplayGrabber:
    """One-shot frame grabs of the sandbox display, for OCR and stills when no recorder runs."""

    def __init__(self, display: str) -> None:
        self.display = display

    def capture_frame(self, path: Path, timeout: float = 10.0, raw: bool = True) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(
            ["gst-launch-1.0", "-q", "ximagesrc", f"display-name={self.display}", "use-damage=false",
             "show-pointer=false", "num-buffers=1", "!", "videoconvert", "!", "pngenc", "!",
             "filesink", f"location={path}"],
            check=True, capture_output=True, timeout=timeout,
        )


def capture_before_frame(playbook: dict, ocr: OcrClient) -> Path:
    """Run the agent's before_prompt in a skill-less sandbox and save its finished terminal as a still."""
    spec = playbook["before_frame"]
    role = spec["agent"]
    out = REPO_ROOT / spec["image"]
    video = playbook.get("video", {})
    width, height = int(video.get("width", 1600)), int(video.get("height", 900))
    prompt = next(
        str(ag["before_prompt"]).strip()
        for sp in playbook["spaces"] for ag in sp["agents"] if ag.get("role") == role
    )
    root, tids, inp = setup_sandbox(playbook, with_skill=False)
    try:
        tid = tids[role]
        grab = DisplayGrabber(sb_display(root))
        print(f"[before] Sending before_prompt to {role} ({tid}) without the live-dashboard skill...")
        hc_send(playbook, tid, prompt)
        _wait_for_claude_turn(
            playbook, root, tid, role,
            timeout=float(spec.get("timeout", 240)),
            page_ready=lambda _exists, _content, _parsed: True,
            label="before turn",
            idle_settle=2.0,
        )
        if (root / "home" / "data" / "pages" / tid).exists():
            raise RuntimeError(f"Before run wrote a dashboard page for {role}; the skill leaked into the run")
        toast_region = [width - 370, height - 120, width, height]
        deadline = time.monotonic() + 15.0
        while True:
            boxes = _scan_ocr(grab, ocr, root, toast_region)
            if _best_box(boxes, ["Claude Code finished", "finished"], min_score=0.70) is None:
                break
            if time.monotonic() > deadline:
                raise RuntimeError(f"Toast did not clear before the before-frame grab; saw {[b['text'] for b in boxes]}")
            time.sleep(0.5)
        time.sleep(0.3)
        grab.capture_frame(out)
        print(f"[before] Saved {out}")
        return out
    finally:
        inp.close()
        run_sb(playbook, "down", check=False)


def cmd_up(playbook: dict) -> None:
    _, _, inp = setup_sandbox(playbook)
    inp.close()


def cmd_down(playbook: dict) -> None:
    run_sb(playbook, "down")


def _dump_agent_pages(root: Path, tids: dict[str, str], out_pages: Path) -> None:
    if out_pages.exists():
        shutil.rmtree(out_pages)
    out_pages.mkdir(parents=True, exist_ok=True)
    pages_root = root / "home" / "data" / "pages"
    for role, tid in tids.items():
        main_page = pages_root / tid / "page.oui"
        if main_page.is_file():
            (out_pages / f"{role}--main.oui").write_text(
                main_page.read_text(encoding="utf-8", errors="replace"), encoding="utf-8"
            )
        for sp_name, sp_path in find_subpages(root, tid):
            suffix = sp_name.split("--", 1)[1] if "--" in sp_name else sp_name
            (out_pages / f"{role}--{suffix}.oui").write_text(
                sp_path.read_text(encoding="utf-8", errors="replace"), encoding="utf-8"
            )


def cmd_record(
    playbook: dict,
    keep: bool = False,
    out_mp4: Path | None = None,
    no_tts: bool = False,
    recapture_before: bool = False,
) -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    frames_dir = OUT_DIR / "frames"
    if frames_dir.exists():
        shutil.rmtree(frames_dir)
    frames_dir.mkdir(parents=True, exist_ok=True)

    has_narration, audio_plan = prepare_audio(playbook, no_tts=no_tts)

    video = playbook.get("video", {})
    width = int(video.get("width", 1600))
    height = int(video.get("height", 900))
    fps = int(video.get("fps", 30))
    raw_video = OUT_DIR / "raw-video.mp4"
    final_mp4 = out_mp4 if out_mp4 is not None else (OUT_DIR / "demo.mp4")

    inp: InputClient | None = None
    ocr: OcrClient | None = None
    recorder: ScreenRecorder | None = None
    recorder_started = False
    timings: list[dict] = []
    audio_segments: list[tuple[float, bytes]] = []
    recording_ok = False
    state: dict = {}

    try:
        ocr = OcrClient()
        before = playbook.get("before_frame")
        if before and (recapture_before or not (REPO_ROOT / before["image"]).is_file()):
            capture_before_frame(playbook, ocr)
        root, tids, inp = setup_sandbox(playbook)
        pointer_file = root / "pointer.json"
        recorder = ScreenRecorder(sb_display(root), width, height, fps, pointer_file, raw_video)

        recorder.pause()
        recorder.start()
        recorder_started = True
        prelude = playbook.get("prelude") or []
        if prelude:
            print("[record] Running prelude off camera...")
            run_actions(prelude, playbook, root, tids, inp, ocr, recorder, frames_dir / "prelude.png", [True], state)

        # Put the first overlay up before the first encoded frame, so the video opens on it.
        first_actions = playbook["segments"][0].get("actions", [])
        if first_actions and "card" in first_actions[0]:
            recorder.show_card(first_actions[0]["card"])
        elif first_actions and "wipe_from_image" in first_actions[0]:
            spec = first_actions[0]["wipe_from_image"]
            recorder.start_wipe(load_wipe_image(REPO_ROOT / spec["image"], width, height), 3600.0, 1.0)
        recorder.resume()
        print(f"[record] Recording started ({width}x{height}@{fps}fps)...")

        for seg in playbook["segments"]:
            sid = seg["id"]
            start_sec = recorder.video_time_sec()
            wall_t0 = time.monotonic()
            target_sec = audio_plan[sid]["target_sec"]
            frame_out = frames_dir / f"{sid}.png"
            captured = [False]

            print(f"[record] Segment {sid} (target {target_sec:.2f}s)...")
            audio_segments.append((start_sec, audio_plan[sid]["pcm"]))
            recorder.reset_segment_speedup()

            try:
                run_actions(seg.get("actions", []), playbook, root, tids, inp, ocr, recorder, frame_out, captured, state)

                verify_no_page_errors(root, tids)
                if not captured[0]:
                    recorder.capture_frame(frame_out)
                recorder.end_speedup()

                while recorder.video_time_sec() - start_sec < target_sec:
                    time.sleep(0.05)
            finally:
                recorder.end_speedup()

            speedup = recorder.reset_segment_speedup()
            actual_sec = recorder.video_time_sec() - start_sec
            wall_sec = time.monotonic() - wall_t0
            timings.append(
                {
                    "id": sid,
                    "title": seg.get("title", sid),
                    "start_sec": round(start_sec, 3),
                    "duration_sec": round(actual_sec, 3),
                    "wall_sec": round(wall_sec, 3),
                    "speedup": speedup,
                    "audio_sec": round(audio_plan[sid]["audio_sec"], 3),
                    "frame": str(frame_out),
                }
            )
            print(f"[record]   done in {actual_sec:.2f}s video ({wall_sec:.2f}s wall)")

        total_sec = recorder.video_time_sec()
        print(f"[record] Stopping recorder (total {total_sec:.2f}s video)...")
        recorder.stop()
        recorder_started = False
        _dump_agent_pages(root, tids, OUT_DIR / "pages")
        recording_ok = True
    finally:
        if recorder is not None and recorder_started:
            try:
                recorder.stop()
            except Exception:
                pass
        if inp is not None:
            inp.close()
        if ocr is not None:
            ocr.close()
        if not keep:
            run_sb(playbook, "down", check=False)
        if not recording_ok:
            raw_video.unlink(missing_ok=True)

    print(f"[mux] Muxing video + {'narration' if has_narration else 'silent audio'} -> {final_mp4}")
    assemble_and_mux(raw_video, audio_segments, total_sec, final_mp4)
    raw_video.unlink(missing_ok=True)

    contact_sheet = OUT_DIR / "contact-sheet.png"
    build_contact_sheet(timings, contact_sheet)

    timings_path = OUT_DIR / "timings.json"
    timings_path.write_text(
        json.dumps(
            {
                "narrated": has_narration,
                "total_sec": round(total_sec, 3),
                "video": str(final_mp4),
                "contact_sheet": str(contact_sheet),
                "segments": timings,
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )

    print("\n=== Demo video complete ===")
    print(f"Video:         {final_mp4}")
    print(f"Contact sheet: {contact_sheet}")
    print(f"Timings:       {timings_path}")
    print(f"Total:         {total_sec:.2f}s ({'narrated' if has_narration else 'silent'})")
    for t in timings:
        extra = f"  (wall={t['wall_sec']:5.2f}s, {t['speedup']}x)" if t["speedup"] > 1 else ""
        print(f"  {t['id']:20s}  start={t['start_sec']:5.2f}s  dur={t['duration_sec']:5.2f}s{extra}")


def cmd_remux(
    playbook: dict,
    in_mp4: Path | None = None,
    timings_path: Path | None = None,
    out_mp4: Path | None = None,
    no_tts: bool = False,
) -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    t_path = timings_path if timings_path is not None else (OUT_DIR / "timings.json")
    if not t_path.is_file():
        raise FileNotFoundError(f"Timings file not found: {t_path}")
    timings_data = json.loads(t_path.read_text(encoding="utf-8"))

    src_mp4 = in_mp4 if in_mp4 is not None else Path(timings_data.get("video", OUT_DIR / "demo.mp4"))
    if not src_mp4.is_file():
        raise FileNotFoundError(f"Input video not found: {src_mp4}")
    final_mp4 = out_mp4 if out_mp4 is not None else (OUT_DIR / "demo.mp4")

    has_narration, audio_plan = prepare_audio(playbook, no_tts=no_tts)
    post_pad = float(playbook.get("tts", {}).get("post_pad_sec", 0.6))
    total_sec = float(timings_data["total_sec"])
    segments = timings_data["segments"]

    audio_segments: list[tuple[float, bytes]] = []
    updated_segments: list[dict] = []
    overflows: list[str] = []

    for i, seg in enumerate(segments):
        sid = seg["id"]
        if sid not in audio_plan:
            raise KeyError(f"Segment {sid!r} in {t_path} not found in playbook")
        start_sec = float(seg["start_sec"])
        dur_sec = float(seg["duration_sec"])
        next_start = float(segments[i + 1]["start_sec"]) if i + 1 < len(segments) else total_sec
        window_sec = min(dur_sec, max(0.0, next_start - start_sec))
        audio_sec = float(audio_plan[sid]["audio_sec"])
        if audio_sec > 0.0 and audio_sec + post_pad > window_sec:
            overflows.append(
                f"{sid}: audio={audio_sec:.2f}s + pad={post_pad:.2f}s ({audio_sec + post_pad:.2f}s) > window={window_sec:.2f}s"
            )
        audio_segments.append((start_sec, audio_plan[sid]["pcm"]))
        updated = dict(seg)
        updated["audio_sec"] = round(audio_sec, 3)
        updated_segments.append(updated)

    if overflows:
        raise RuntimeError(
            "Cannot remux without clipping or crowding narration:\n  " + "\n  ".join(overflows)
        )

    print(f"[remux] Muxing {src_mp4} + {'narration' if has_narration else 'silent audio'} -> {final_mp4}")
    assemble_and_mux(src_mp4, audio_segments, total_sec, final_mp4)

    timings_data["narrated"] = has_narration
    timings_data["video"] = str(final_mp4)
    timings_data["segments"] = updated_segments
    t_path.write_text(json.dumps(timings_data, indent=2) + "\n", encoding="utf-8")

    print("\n=== Demo video remux complete ===")
    print(f"Source:        {src_mp4}")
    print(f"Video:         {final_mp4}")
    print(f"Timings:       {t_path}")
    print(f"Total:         {total_sec:.2f}s ({'narrated' if has_narration else 'silent'})")
    for t in updated_segments:
        margin = t["duration_sec"] - t["audio_sec"]
        audio_info = f"  audio={t['audio_sec']:5.2f}s  margin=+{margin:.2f}s" if t["audio_sec"] > 0 else "  (silent)"
        print(f"  {t['id']:20s}  start={t['start_sec']:5.2f}s  dur={t['duration_sec']:5.2f}s{audio_info}")


def main() -> None:
    ap = argparse.ArgumentParser(description="Narrated demo video pipeline for openui-dashboard")
    ap.add_argument("command", choices=["up", "record", "remux", "down"])
    ap.add_argument("--playbook", default=str(DEFAULT_PLAYBOOK), help="Path to playbook YAML")
    ap.add_argument("--keep", action="store_true", help="Keep sandbox running after record")
    ap.add_argument("--in", dest="in_mp4", default="", help="Input MP4 for remux (default: video from timings.json)")
    ap.add_argument("--timings", default="", help="Timings JSON for remux (default: demo/out/timings.json)")
    ap.add_argument("--out", default="", help="Optional output MP4 path (default: demo/out/demo.mp4)")
    ap.add_argument("--no-tts", action="store_true", help="Use cached TTS only; leave uncached lines silent")
    ap.add_argument(
        "--recapture-before",
        action="store_true",
        help="Re-run the skill-less before_frame take even if its cached image exists",
    )
    args = ap.parse_args()

    playbook = yaml.safe_load(Path(args.playbook).read_text(encoding="utf-8"))
    if args.command == "up":
        cmd_up(playbook)
    elif args.command == "down":
        cmd_down(playbook)
    elif args.command == "record":
        out_mp4 = Path(args.out).resolve() if args.out else None
        cmd_record(playbook, keep=args.keep, out_mp4=out_mp4, no_tts=args.no_tts, recapture_before=args.recapture_before)
    elif args.command == "remux":
        in_mp4 = Path(args.in_mp4).resolve() if args.in_mp4 else None
        timings_path = Path(args.timings).resolve() if args.timings else None
        out_mp4 = Path(args.out).resolve() if args.out else None
        cmd_remux(playbook, in_mp4=in_mp4, timings_path=timings_path, out_mp4=out_mp4, no_tts=args.no_tts)


if __name__ == "__main__":
    main()
