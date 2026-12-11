#!/usr/bin/env python3
"""Repeatable, scripted, narrated demo video pipeline for openui-dashboard.

Subcommands:
  up       Start isolated headless sandbox, install mod, launch scripted agents,
           apply initial patches, and pre-warm Mermaid.
  record   Generate TTS (or silent fallback), run `up`, record the playbook with
           GStreamer + Cairo cursor and title/end card overlay, mux video+audio into
           demo/out/demo.mp4, and build demo/out/contact-sheet.png.
  down     Tear down the isolated demo sandbox cleanly.

Needs: GStreamer 1.x with ximagesrc, openh264enc, mp4mux, mpg123audiodec and
voaacenc; Python with PyGObject (gi), pycairo, Pillow and PyYAML; uv (it fetches
python-xlib for demo/input_helper.py); node on PATH (the mod renders MermaidDiagram with it); weston or Xvfb for the
sandbox display.

Narration: each segment's `narration` is voiced with ElevenLabs and cached in
demo/cache/tts/ under a hash of (voice_id, model_id, text), so rewording a line
re-voices only that line. A new line needs ELEVENLABS_API_KEY or the key file
named in the playbook; cached lines don't. Without either, the take is silent
and segments use their min_duration.
"""

import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request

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
AGENT_PY = REPO_ROOT / "demo" / "agent.py"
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


# ---------------------------------------------------------------------------
# TTS (ElevenLabs with SHA-256 disk cache + silent fallback)
# ---------------------------------------------------------------------------

def resolve_elevenlabs_key(tts_cfg: dict) -> str:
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


def prepare_audio(playbook: dict) -> tuple[bool, dict[str, dict]]:
    """Return (has_narration, {segment_id: {pcm: bytes, audio_sec: float, target_sec: float}})."""
    tts_cfg = playbook.get("tts", {})
    voice_id = tts_cfg.get("voice_id", "JBFqnCBsd6RMkjVDRZzb")
    model_id = tts_cfg.get("model_id", "eleven_multilingual_v2")
    fallback_sec = float(tts_cfg.get("fallback_segment_sec", 5.5))
    post_pad = float(tts_cfg.get("post_pad_sec", 0.6))
    key_file = tts_cfg.get("api_key_file", "~/.config/elevenlabs/api_key")

    api_key = resolve_elevenlabs_key(tts_cfg)
    has_key = bool(api_key)
    if not has_key:
        print(
            f"[tts] No ElevenLabs API key found (set ELEVENLABS_API_KEY or write {key_file}). "
            "Using cached takes where present; other segments are silent with fallback timings."
        )
    else:
        print(f"[tts] Using ElevenLabs (voice={voice_id}, model={model_id}, cache={CACHE_DIR})")

    plan: dict[str, dict] = {}
    for seg in playbook["segments"]:
        sid = seg["id"]
        narration = (seg.get("narration") or "").strip()
        min_dur = float(seg.get("min_duration", fallback_sec))
        cached = CACHE_DIR / f"{tts_cache_key(voice_id, model_id, narration)}.mp3"
        if narration and (has_key or (cached.is_file() and cached.stat().st_size > 0)):
            # A cached take needs no key. To voice a line some other way, save the mp3 as
            # demo/cache/tts/<tts_cache_key(voice_id, model_id, narration)>.mp3.
            mp3_path = generate_tts_elevenlabs(narration, voice_id, model_id, api_key, CACHE_DIR)
            pcm = decode_mp3_to_pcm(mp3_path)
            audio_sec = len(pcm) / BYTES_PER_SEC
            target_sec = max(audio_sec + post_pad, min_dur)
            print(f"[tts]   {sid}: {audio_sec:.2f}s audio -> target {target_sec:.2f}s")
        else:
            pcm = b""
            audio_sec = 0.0
            target_sec = min_dur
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
            # Patch was consumed (either merged or moved to rejected/)
            break
        time.sleep(0.1)

    if dst.exists():
        raise RuntimeError(
            f"Patch {patch_file} for terminal {tid} was not processed within {timeout}s"
        )

    # Give coordinator a brief moment to write error.txt if rejected
    time.sleep(0.2)
    rejected_dir = page_dir / "rejected"
    if err_file.exists():
        err_text = err_file.read_text(encoding="utf-8", errors="replace").strip()
        raise RuntimeError(f"Patch {patch_file} REJECTED for {tid}:\n{err_text}")
    if rejected_dir.is_dir() and any(rejected_dir.glob(f"*{tag}.oui")):
        raise RuntimeError(f"Patch {patch_file} moved to {rejected_dir} for {tid}")


def verify_no_page_errors(root: Path, tids: dict[str, str]) -> None:
    for role, tid in tids.items():
        err_file = root / "home" / "data" / "pages" / tid / "error.txt"
        if err_file.exists():
            err_text = err_file.read_text(encoding="utf-8", errors="replace").strip()
            raise RuntimeError(f"Page error detected for {role} ({tid}):\n{err_text}")


def wait_for_mermaid_cache(root: Path, min_count: int = 1, timeout: float = 15.0) -> list[Path]:
    if not shutil.which("node"):
        raise RuntimeError(
            "Mermaid pre-warm failed: `node` was not found on PATH. "
            "MermaidDiagram requires Node.js on herdr's machine."
        )
    cache_dir = root / "home" / "data" / "mermaid-cache"
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        svgs = sorted(cache_dir.glob("m-*.svg")) if cache_dir.is_dir() else []
        if len(svgs) >= min_count and all(p.stat().st_size > 100 for p in svgs):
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
# Persistent X11 input client
# ---------------------------------------------------------------------------

class InputClient:
    def __init__(self, display: str, pointer_file: Path) -> None:
        env = os.environ.copy()
        env["DISPLAY"] = display
        env["DEMO_POINTER_FILE"] = str(pointer_file)
        self.proc = subprocess.Popen(
            ["uv", "run", "-q", "--with", "python-xlib", "python", str(INPUT_HELPER)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            env=env,
        )
        try:
            line = self.proc.stdout.readline()
            if not line:
                err = self.proc.stderr.read()
                raise RuntimeError(f"input_helper failed to start: {err}")
            resp = json.loads(line)
            if not resp.get("ready"):
                raise RuntimeError(f"input_helper unexpected handshake: {resp}")
        except Exception:
            self.proc.kill()
            self.proc.wait(timeout=3)
            raise

    def send(self, payload: dict) -> None:
        assert self.proc.stdin and self.proc.stdout
        self.proc.stdin.write(json.dumps(payload) + "\n")
        self.proc.stdin.flush()
        line = self.proc.stdout.readline()
        if not line:
            err = self.proc.stderr.read()
            raise RuntimeError(f"input_helper died during {payload}: {err}")
        resp = json.loads(line)
        if not resp.get("ok"):
            raise RuntimeError(f"input_helper error: {resp}")

    def close(self) -> None:
        try:
            self.send({"op": "quit"})
        except Exception:
            pass
        try:
            self.proc.wait(timeout=3)
        except Exception:
            self.proc.kill()


# ---------------------------------------------------------------------------
# GStreamer Recorder with Cairo cursor + click ripple + end card + snapshots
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
        self._snapshot_event = threading.Event()
        self._pointer_cache: dict = {"x": width / 2, "y": height / 2, "visible": True}
        self._pointer_stamp: tuple[int, int] = (0, 0)
        self._eos_event = threading.Event()
        self._error: str | None = None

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

        # Soft shadow
        ctx.save()
        trace_cursor(2.0, 2.5)
        ctx.set_source_rgba(0, 0, 0, 0.45)
        ctx.fill()
        ctx.restore()

        # Pointer body
        ctx.save()
        trace_cursor(0.0, 0.0)
        ctx.set_source_rgba(1.0, 1.0, 1.0, 0.98)
        ctx.fill_preserve()
        ctx.set_source_rgba(0.08, 0.10, 0.14, 0.95)
        ctx.set_line_width(1.8)
        ctx.set_line_join(cairo.LINE_JOIN_ROUND)
        ctx.stroke()
        ctx.restore()

    def _draw_card(self, ctx: cairo.Context, card: dict, elapsed: float, hiding_for: float | None) -> None:
        fade_in = float(card.get("fade_in", 0.55))
        alpha = 1.0 if fade_in <= 0 else min(1.0, max(0.0, elapsed / fade_in))
        # Ease-out cubic
        ease = 1.0 - (1.0 - alpha) ** 3
        if hiding_for is not None:
            ease *= max(0.0, 1.0 - hiding_for / CARD_FADE_OUT_SEC)

        w, h = self.width, self.height
        ctx.save()
        ctx.set_source_rgba(0.051, 0.067, 0.090, 0.95 * ease)
        ctx.rectangle(0, 0, w, h)
        ctx.fill()

        # Subtle accent glow behind card
        cx, cy = w / 2.0, h / 2.0
        pat = cairo.RadialGradient(cx, cy - 30, 20, cx, cy - 30, 420)
        pat.add_color_stop_rgba(0.0, 0.22, 0.74, 0.97, 0.14 * ease)
        pat.add_color_stop_rgba(1.0, 0.22, 0.74, 0.97, 0.0)
        ctx.set_source(pat)
        ctx.rectangle(0, 0, w, h)
        ctx.fill()

        # Title
        title = card.get("title", "openui-dashboard")
        subtitle = card.get("subtitle", "")
        install = card.get("install", "")

        ctx.select_font_face("Sans", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
        ctx.set_font_size(64)
        ext = ctx.text_extents(title)
        ctx.set_source_rgba(0.95, 0.97, 1.0, ease)
        ctx.move_to(cx - ext.width / 2.0 - ext.x_bearing, cy - 48)
        ctx.show_text(title)

        # Subtitle
        if subtitle:
            ctx.select_font_face("Sans", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_NORMAL)
            ctx.set_font_size(26)
            ext = ctx.text_extents(subtitle)
            ctx.set_source_rgba(0.68, 0.74, 0.82, ease)
            ctx.move_to(cx - ext.width / 2.0 - ext.x_bearing, cy + 8)
            ctx.show_text(subtitle)

        # Install pill
        if install:
            ctx.select_font_face("Monospace", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_NORMAL)
            ctx.set_font_size(22)
            ext = ctx.text_extents(install)
            pw = ext.width + 56
            ph = 52
            px = cx - pw / 2.0
            py = cy + 48
            r = 10
            ctx.new_sub_path()
            ctx.arc(px + pw - r, py + r, r, -math.pi / 2, 0)
            ctx.arc(px + pw - r, py + ph - r, r, 0, math.pi / 2)
            ctx.arc(px + r, py + ph - r, r, math.pi / 2, math.pi)
            ctx.arc(px + r, py + r, r, math.pi, 3 * math.pi / 2)
            ctx.close_path()
            ctx.set_source_rgba(0.11, 0.14, 0.19, 0.95 * ease)
            ctx.fill_preserve()
            ctx.set_source_rgba(0.22, 0.74, 0.97, 0.55 * ease)
            ctx.set_line_width(1.5)
            ctx.stroke()

            ctx.set_source_rgba(0.49, 0.87, 0.99, ease)
            ctx.move_to(cx - ext.width / 2.0 - ext.x_bearing, py + 33)
            ctx.show_text(install)

        ctx.restore()

    def _pump_frames(self) -> None:
        size = self.width * self.height * 4
        frame_dur = Gst.SECOND // self.fps
        t0_ns = time.monotonic_ns()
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
                snap = self._snapshot_path
                if snap is not None:
                    self._snapshot_path = None

            arr = bytearray(buf.extract_dup(0, size))
            surface = cairo.ImageSurface.create_for_data(
                arr, cairo.FORMAT_ARGB32, self.width, self.height, self.width * 4
            )
            ctx = cairo.Context(surface)
            if card is not None:
                self._draw_card(ctx, card, now - card_t0, None if hide_t0 is None else now - hide_t0)
            else:
                self._draw_cursor(ctx, ptr)
            surface.flush()

            if snap is not None:
                try:
                    surface.write_to_png(str(snap))
                finally:
                    self._snapshot_event.set()

            out_buf = Gst.Buffer.new_wrapped(bytes(arr))
            out_buf.pts = time.monotonic_ns() - t0_ns
            out_buf.dts = out_buf.pts
            out_buf.duration = frame_dur
            self.appsrc.emit("push-buffer", out_buf)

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

    def show_card(self, card: dict) -> None:
        with self._lock:
            self._card = card
            self._card_t0 = time.monotonic()
            self._card_hide_t0 = None

    def hide_card(self) -> None:
        with self._lock:
            if self._card is not None:
                self._card_hide_t0 = time.monotonic()

    def capture_frame(self, path: Path, timeout: float = 3.0) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        self._snapshot_event.clear()
        with self._lock:
            self._snapshot_path = path
        if not self._snapshot_event.wait(timeout=timeout):
            raise RuntimeError(f"Timed out waiting for snapshot frame {path}")

    def stop(self) -> None:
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
    total_frames = int(math.ceil(total_sec * AUDIO_RATE))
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

    cmd = [
        "gst-launch-1.0",
        "-q",
        "filesrc",
        f"location={video_mp4}",
        "!",
        "qtdemux",
        "!",
        "h264parse",
        "!",
        "queue",
        "!",
        "mux.",
        "filesrc",
        f"location={pcm_path}",
        "!",
        f"rawaudioparse",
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
        f"location={final_mp4}",
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    pcm_path.unlink(missing_ok=True)
    if res.returncode != 0:
        raise RuntimeError(f"Failed to mux {final_mp4}: {res.stderr.strip()}")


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
        label = (
            f"#{idx + 1}  {item['id']}  ·  "
            f"t={item['start_sec']:.1f}s  ({item['duration_sec']:.1f}s)"
        )
        draw.text((x + 10, y + 8), label, fill=(230, 237, 243), font=font)
        img = Image.open(item["frame"]).convert("RGB").resize((tw, th), Image.Resampling.LANCZOS)
        sheet.paste(img, (x, y + header_h))
        draw.rectangle([x, y, x + tw - 1, y + header_h + th - 1], outline=(48, 58, 72), width=1)

    sheet.save(out_path)


# ---------------------------------------------------------------------------
# Sandbox setup (`up`)
# ---------------------------------------------------------------------------

def setup_sandbox(playbook: dict) -> tuple[Path, dict[str, str], InputClient]:
    """Tear down any old demo sandbox, start fresh, install mod, agents, patches, pre-warm."""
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

    # Spawn spaces & scripted agents
    tids: dict[str, str] = {}
    space_ids: dict[str, str] = {}
    for space in playbook["spaces"]:
        sname = space["name"]
        ws_dir = root / "workspaces" / sname
        ws_dir.mkdir(parents=True, exist_ok=True)
        for idx, ag in enumerate(space["agents"]):
            argv = [
                "python3",
                str(AGENT_PY),
                "--role",
                ag["role"],
                "--app",
                ag.get("app", "claude-code"),
                "--state",
                ag.get("state", "done"),
                "--root",
                str(root),
                "--mode",
                ag.get("mode", "bg"),
            ]
            if ag.get("followup_patch"):
                argv.extend(["--followup-patch", str(REPO_ROOT / ag["followup_patch"])])
            if idx == 0:
                payload = {
                    "name": sname,
                    "tab": ag["tab"],
                    "folder": str(ws_dir),
                    "argv": argv,
                }
                res = run_sb(playbook, "do", "space.new", json.dumps(payload), capture=True)
                data = json.loads(res.stdout)
                if "space" not in data:
                    raise RuntimeError(f"space.new for {sname!r} did not return a space id: {res.stdout!r}")
                space_ids[sname] = data["space"]
            else:
                payload = {
                    "name": ag["tab"],
                    "folder": str(ws_dir),
                    "argv": argv,
                }
                run_sb(playbook, "do", "tab.new", json.dumps(payload), capture=True)

    # Wait for all .tid files
    deadline = time.monotonic() + 10.0
    roles = [ag["role"] for sp in playbook["spaces"] for ag in sp["agents"]]
    while time.monotonic() < deadline:
        if all((root / f"{r}.tid").is_file() for r in roles):
            break
        time.sleep(0.15)
    for r in roles:
        p = root / f"{r}.tid"
        if not p.is_file():
            raise RuntimeError(f"Agent {r} did not write its terminal ID file {p}")
        tids[r] = p.read_text(encoding="utf-8").strip()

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
        # Welcome modal is centered (660x600); its close (×) button sits at (w/2 + 305, h/2 - 272)
        inp.send({"op": "click", "x": int(w / 2 + 305), "y": int(h / 2 - 272), "duration": 0.1})
        time.sleep(0.3)
        # Park cursor near center-right before recording starts
        inp.send({"op": "move", "x": int(w * 0.55), "y": int(h * 0.45), "duration": 0.1})

        # Apply initial patches and verify none are rejected
        for sp in playbook["spaces"]:
            for ag in sp["agents"]:
                if ag.get("initial_patch"):
                    apply_and_verify_patch(
                        root, tids[ag["role"]], REPO_ROOT / ag["initial_patch"], "init"
                    )

        # Pre-warm Mermaid render so the spinner is never in the take
        prewarm_role = playbook.get("prewarm_agent")
        if prewarm_role and prewarm_role in tids:
            tid = tids[prewarm_role]
            print(f"[setup] Pre-warming Mermaid diagram for {prewarm_role} ({tid})...")
            run_sb(
                playbook,
                "do",
                "tab.new",
                json.dumps(
                    {
                        "name": "prewarm",
                        "mod": "openui-dashboard",
                        "props": {"mode": "page", "page": tid},
                    }
                ),
                capture=True,
            )
            svgs = wait_for_mermaid_cache(root, min_count=1, timeout=15.0)
            print(f"[setup] Mermaid cache warmed ({len(svgs)} SVG ready).")
            run_sb(playbook, "do", "tab.close", "{}", capture=True)
            time.sleep(0.5)

        # Closing the prewarm tab returns focus to the selected space's agent tab.
        verify_no_page_errors(root, tids)
    except Exception:
        inp.close()
        raise
    print(f"[setup] Sandbox ready on {sb_display(root)} (root={root}, tids={tids})")
    return root, tids, inp


# ---------------------------------------------------------------------------
# Playbook action execution
# ---------------------------------------------------------------------------

def execute_action(
    action: dict,
    playbook: dict,
    root: Path,
    tids: dict[str, str],
    inp: InputClient,
    recorder: ScreenRecorder,
    frame_out: Path,
    captured: list[bool],
) -> None:
    if "wait" in action:
        time.sleep(float(action["wait"]))
    elif "move" in action:
        x, y = action["move"]
        inp.send({"op": "move", "x": x, "y": y})
    elif "click" in action:
        x, y = action["click"]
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
            }
        )
    elif "type" in action:
        inp.send({"op": "type", "text": str(action["type"])})
    elif "key" in action:
        k = action["key"]
        if isinstance(k, str):
            inp.send({"op": "key", "keysym": k, "mods": []})
        else:
            inp.send({"op": "key", "keysym": k["keysym"], "mods": k.get("mods", [])})
    elif "hide_cursor" in action:
        inp.send({"op": "hide_cursor"})
    elif "do" in action:
        d = action["do"]
        run_sb(playbook, "do", d["cmd"], json.dumps(d.get("args", {})))
    elif "patch" in action:
        p = action["patch"]
        tid = tids[p["agent"]]
        apply_and_verify_patch(root, tid, REPO_ROOT / p["file"], p.get("tag", "patch"))
    elif "wait_page_contains" in action:
        w = action["wait_page_contains"]
        tid = tids[w["agent"]]
        needle = w["text"]
        timeout = float(w.get("timeout", 12.0))
        page_file = root / "home" / "data" / "pages" / tid / "page.oui"
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            verify_no_page_errors(root, tids)
            if page_file.is_file() and needle in page_file.read_text(encoding="utf-8", errors="replace"):
                return
            time.sleep(0.15)
        raise RuntimeError(f"Timed out waiting for {needle!r} in {page_file}")
    elif "wait_mermaid" in action:
        w = action["wait_mermaid"]
        timeout = float(w.get("timeout", 12.0))
        min_count = int(w.get("min_count", 2))
        wait_for_mermaid_cache(root, min_count=min_count, timeout=timeout)
    elif "card" in action:
        recorder.show_card(action["card"])
    elif "hide_card" in action:
        recorder.hide_card()
    elif "snapshot" in action:
        if action["snapshot"]:
            recorder.capture_frame(frame_out)
            captured[0] = True
    else:
        raise ValueError(f"Unknown playbook action: {action}")


# ---------------------------------------------------------------------------
# Subcommands
# ---------------------------------------------------------------------------

def cmd_up(playbook: dict) -> None:
    _, _, inp = setup_sandbox(playbook)
    inp.close()


def cmd_down(playbook: dict) -> None:
    run_sb(playbook, "down")


def cmd_record(playbook: dict, keep: bool = False) -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    frames_dir = OUT_DIR / "frames"
    if frames_dir.exists():
        shutil.rmtree(frames_dir)
    frames_dir.mkdir(parents=True, exist_ok=True)

    has_narration, audio_plan = prepare_audio(playbook)

    video = playbook.get("video", {})
    width = int(video.get("width", 1600))
    height = int(video.get("height", 900))
    fps = int(video.get("fps", 30))
    raw_video = OUT_DIR / "raw-video.mp4"
    final_mp4 = OUT_DIR / "demo.mp4"

    inp: InputClient | None = None
    recorder: ScreenRecorder | None = None
    recorder_started = False
    timings: list[dict] = []
    audio_segments: list[tuple[float, bytes]] = []
    recording_ok = False

    try:
        root, tids, inp = setup_sandbox(playbook)
        pointer_file = root / "pointer.json"
        recorder = ScreenRecorder(sb_display(root), width, height, fps, pointer_file, raw_video)

        # A segment list that opens with a card shows it from the first frame,
        # so the take never flashes the app before the title.
        first_actions = playbook["segments"][0].get("actions", [])
        if first_actions and "card" in first_actions[0]:
            recorder.show_card(first_actions[0]["card"])

        rec_t0 = recorder.start()
        recorder_started = True
        print(f"[record] Recording started ({width}x{height}@{fps}fps)...")

        for seg in playbook["segments"]:
            sid = seg["id"]
            seg_t0 = time.monotonic()
            start_sec = seg_t0 - rec_t0
            target_sec = audio_plan[sid]["target_sec"]
            frame_out = frames_dir / f"{sid}.png"
            captured = [False]

            print(f"[record] Segment {sid} (target {target_sec:.2f}s)...")
            audio_segments.append((start_sec, audio_plan[sid]["pcm"]))

            for act in seg.get("actions", []):
                execute_action(act, playbook, root, tids, inp, recorder, frame_out, captured)

            verify_no_page_errors(root, tids)
            if not captured[0]:
                recorder.capture_frame(frame_out)

            elapsed = time.monotonic() - seg_t0
            if elapsed < target_sec:
                time.sleep(target_sec - elapsed)
            actual_sec = time.monotonic() - seg_t0
            timings.append(
                {
                    "id": sid,
                    "title": seg.get("title", sid),
                    "start_sec": round(start_sec, 3),
                    "duration_sec": round(actual_sec, 3),
                    "audio_sec": round(audio_plan[sid]["audio_sec"], 3),
                    "frame": str(frame_out),
                }
            )
            print(f"[record]   done in {actual_sec:.2f}s")

        total_sec = time.monotonic() - rec_t0
        print(f"[record] Stopping recorder (total {total_sec:.2f}s)...")
        recorder.stop()
        recorder_started = False
        recording_ok = True
    finally:
        if recorder is not None and recorder_started:
            try:
                recorder.stop()
            except Exception:
                pass
        if inp is not None:
            inp.close()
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
        print(f"  {t['id']:20s}  start={t['start_sec']:5.2f}s  dur={t['duration_sec']:5.2f}s")


def main() -> None:
    ap = argparse.ArgumentParser(description="Narrated demo video pipeline for openui-dashboard")
    ap.add_argument("command", choices=["up", "record", "down"])
    ap.add_argument("--playbook", default=str(DEFAULT_PLAYBOOK), help="Path to playbook YAML")
    ap.add_argument("--keep", action="store_true", help="Keep sandbox running after record")
    args = ap.parse_args()

    playbook = yaml.safe_load(Path(args.playbook).read_text(encoding="utf-8"))
    if args.command == "up":
        cmd_up(playbook)
    elif args.command == "down":
        cmd_down(playbook)
    elif args.command == "record":
        cmd_record(playbook, keep=args.keep)


if __name__ == "__main__":
    main()
