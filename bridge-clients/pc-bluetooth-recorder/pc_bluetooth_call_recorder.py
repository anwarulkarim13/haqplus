"""
Bridge Server v2.5 - PC Bluetooth Call Recorder

Records both sides of a SIM call that the Android Bridge app routes to this PC over
Bluetooth Hands-Free, then uploads the recording to the website.

  Left channel  = agent voice (default microphone / voice changer output)
  Right channel = customer voice (Bluetooth Hands-Free speaker loopback)

Changes from v2.4:
  * Sends an Origin header, which SvelteKit requires for multipart POSTs (fixes HTTP 403 on upload).
  * Saves 16 kHz OGG Vorbis (about 1 MB per 4 minutes) instead of 44.1 kHz WAV, so long calls
    stay well under Cloudflare's upload limit. Falls back to 16 kHz / 8 kHz WAV without soundfile.
  * A failed poll (network blip) no longer stops a recording in the middle of a call.
  * Failed uploads are retried in the background instead of being forgotten.
"""
import hashlib
import hmac
import os
import sys
import threading
import time
import wave
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import requests
import soundcard as sc

try:
    import soundfile as sf  # optional: enables compressed OGG output
except Exception:  # pragma: no cover - depends on the PC
    sf = None

# ==============================================================================
# CONFIGURATION (copy these from Admin > Settings > Call & SMS Bridge)
# ==============================================================================
WEBSITE_URL = os.getenv("BRIDGE_WEBSITE_URL", "https://yourwebsite.com").rstrip("/")
API_KEY = os.getenv("BRIDGE_API_KEY", "brg_live_your_generated_key_here")
API_SECRET = os.getenv("BRIDGE_API_SECRET", "sec_your_generated_secret_here")

RECORDINGS_DIR = Path("./call_recordings")
CAPTURE_RATE = 44100          # WASAPI capture rate
OUTPUT_RATE = 16000           # Phone audio is narrowband anyway; 16 kHz keeps files small
BLOCK_SIZE = 2048
POLL_INTERVAL_SEC = 1.5
MAX_CALL_SECONDS = 3600
IDLE_POLLS_BEFORE_STOP = 2    # consecutive "no active call" answers needed to stop
MAX_UPLOAD_BYTES = 60 * 1024 * 1024
USER_AGENT = "BridgeRecorder/2.5 (Windows)"


def validate_config() -> None:
    if not WEBSITE_URL.startswith(("http://", "https://")):
        raise ValueError("Invalid BRIDGE_WEBSITE_URL. Must start with http:// or https://")
    if not API_KEY or "your_generated_key" in API_KEY:
        raise ValueError("Please set BRIDGE_API_KEY (Admin > Settings > Call & SMS Bridge).")
    if not API_SECRET or "your_generated_secret" in API_SECRET:
        raise ValueError("Please set BRIDGE_API_SECRET (Admin > Settings > Call & SMS Bridge).")
    RECORDINGS_DIR.mkdir(parents=True, exist_ok=True)


def signed_headers(method: str, path: str, sign_body: str = "") -> Dict[str, str]:
    """X-API-KEY / X-TIMESTAMP / X-SIGNATURE plus the Origin header SvelteKit's CSRF check needs."""
    timestamp = str(int(time.time() * 1000))
    payload = f"{timestamp}:{method.upper()}:{path}:{sign_body}"
    signature = hmac.new(API_SECRET.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256).hexdigest()
    return {
        "Accept": "application/json",
        "User-Agent": USER_AGENT,
        "Origin": WEBSITE_URL,
        "X-API-KEY": API_KEY,
        "X-TIMESTAMP": timestamp,
        "X-SIGNATURE": signature,
    }


def find_bluetooth_loopback_mic():
    """Loopback of the Bluetooth Hands-Free output (customer voice); falls back to the default speaker."""
    bt_keywords = ("hands-free", "headset", "bluetooth", "hfp", "ag audio")
    for device in sc.all_microphones(include_loopback=True):
        if any(keyword in device.name.lower() for keyword in bt_keywords):
            return device
    default_speaker = sc.default_speaker()
    return sc.get_microphone(id=str(default_speaker.id), include_loopback=True)


def resample(audio: np.ndarray, src_rate: int, dst_rate: int) -> np.ndarray:
    if src_rate == dst_rate or audio.size == 0:
        return audio
    duration = audio.shape[0] / src_rate
    dst_len = max(1, int(round(duration * dst_rate)))
    src_x = np.linspace(0.0, duration, num=audio.shape[0], endpoint=False)
    dst_x = np.linspace(0.0, duration, num=dst_len, endpoint=False)
    if audio.ndim == 1:
        return np.interp(dst_x, src_x, audio).astype(np.float32)
    return np.column_stack([np.interp(dst_x, src_x, audio[:, c]) for c in range(audio.shape[1])]).astype(np.float32)


def write_wav(path: Path, stereo: np.ndarray, rate: int) -> None:
    pcm = np.clip(stereo * 32767.0, -32768, 32767).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(rate)
        wf.writeframes(pcm.tobytes())


class DualStreamCallRecorder:
    def __init__(self) -> None:
        self._stop_event = threading.Event()
        self._threads: List[threading.Thread] = []
        self._mic_chunks: List[np.ndarray] = []
        self._spk_chunks: List[np.ndarray] = []
        self._lock = threading.Lock()
        self.is_recording = False
        self.current_call: Optional[Dict[str, Any]] = None
        self.started_at = 0.0

    def start(self, call_meta: Dict[str, Any]) -> None:
        if self.is_recording:
            return
        self._stop_event.clear()
        self._mic_chunks, self._spk_chunks = [], []
        self.current_call = call_meta
        self.started_at = time.time()
        self.is_recording = True
        self._threads = [
            threading.Thread(target=self._capture, args=(sc.default_microphone, self._mic_chunks, "Agent mic"), daemon=True),
            threading.Thread(target=self._capture, args=(find_bluetooth_loopback_mic, self._spk_chunks, "Bluetooth loopback"), daemon=True),
        ]
        for t in self._threads:
            t.start()
        print(f"[REC START] {call_meta.get('commandId')} | {call_meta.get('phone')}")

    def _capture(self, device_factory, sink: List[np.ndarray], label: str) -> None:
        try:
            device = device_factory()
            with device.recorder(samplerate=CAPTURE_RATE, channels=1, blocksize=BLOCK_SIZE) as rec:
                while not self._stop_event.is_set():
                    if time.time() - self.started_at > MAX_CALL_SECONDS:
                        break
                    data = rec.record(numframes=BLOCK_SIZE)
                    with self._lock:
                        sink.append(data[:, 0].copy())
        except Exception as exc:
            print(f"[WARN] {label} capture interrupted: {exc}")

    def stop_and_save(self) -> Optional[Tuple[Path, float]]:
        if not self.is_recording or not self.current_call:
            return None
        self._stop_event.set()
        for t in self._threads:
            t.join(timeout=2.0)
        self.is_recording = False

        with self._lock:
            mic = np.concatenate(self._mic_chunks) if self._mic_chunks else np.array([], dtype=np.float32)
            spk = np.concatenate(self._spk_chunks) if self._spk_chunks else np.array([], dtype=np.float32)

        length = max(len(mic), len(spk))
        if length == 0:
            print("[WARN] Empty audio buffer; nothing saved.")
            return None
        mic = np.pad(mic, (0, length - len(mic)))
        spk = np.pad(spk, (0, length - len(spk)))
        stereo = resample(np.column_stack((mic, spk)), CAPTURE_RATE, OUTPUT_RATE)
        duration = round(stereo.shape[0] / OUTPUT_RATE, 2)

        cmd_id = "".join(c for c in str(self.current_call.get("commandId", "unknown")) if c.isalnum() or c in "_-")
        phone = "".join(c for c in str(self.current_call.get("phone", "call")) if c.isalnum())
        base = RECORDINGS_DIR / f"{datetime.now().strftime('%Y%m%d_%H%M%S')}_{phone}_{cmd_id}"

        path = self._encode(base, stereo)
        print(f"[REC SAVED] {path.name} ({duration}s, {path.stat().st_size // 1024} KB)")
        return path, duration

    @staticmethod
    def _encode(base: Path, stereo: np.ndarray) -> Path:
        if sf is not None:
            try:
                path = base.with_suffix(".ogg")
                sf.write(str(path), stereo, OUTPUT_RATE, format="OGG", subtype="VORBIS")
                return path
            except Exception as exc:
                print(f"[WARN] OGG encode failed ({exc}); saving WAV instead.")
        path = base.with_suffix(".wav")
        write_wav(path, stereo, OUTPUT_RATE)
        if path.stat().st_size > MAX_UPLOAD_BYTES:
            # 8 kHz is still telephone quality and halves the size.
            write_wav(path, resample(stereo, OUTPUT_RATE, 8000), 8000)
        return path


def fetch_active_call() -> Tuple[bool, Optional[Dict[str, Any]]]:
    """Returns (reachable, activeCall). reachable=False means "don't know", not "call ended"."""
    path = "/api/bridge/active-call"
    try:
        resp = requests.get(f"{WEBSITE_URL}{path}", headers=signed_headers("GET", path), timeout=8)
        if resp.status_code == 200:
            return True, resp.json().get("activeCall")
        if resp.status_code in (401, 403):
            print(f"[AUTH ERROR] Website rejected the request: {resp.text[:160]}")
        else:
            print(f"[NET WARN] active-call returned HTTP {resp.status_code}")
    except (requests.RequestException, ValueError) as exc:
        print(f"[NET WARN] Poll failed: {exc}")
    return False, None


def upload_recording(file_path: Path, call_meta: Dict[str, Any], duration_sec: float) -> bool:
    path = "/api/bridge/recording"
    command_id = str(call_meta.get("commandId", ""))
    mime = "audio/ogg" if file_path.suffix == ".ogg" else "audio/wav"
    try:
        with open(file_path, "rb") as audio_file:
            resp = requests.post(
                f"{WEBSITE_URL}{path}",
                headers=signed_headers("POST", path, command_id),
                files={"audio": (file_path.name, audio_file, mime)},
                data={
                    "commandId": command_id,
                    "phone": str(call_meta.get("phone", "")),
                    "voicePreset": str(call_meta.get("voicePreset") or ""),
                    "durationSec": str(duration_sec),
                },
                timeout=120,
            )
        if resp.status_code in (200, 201):
            print(f"[UPLOAD OK] {file_path.name}")
            return True
        if resp.status_code in (404, 413, 415):
            print(f"[UPLOAD REJECTED] HTTP {resp.status_code}: {resp.text[:160]} (kept {file_path})")
            return True  # retrying will not help
        print(f"[UPLOAD WARN] HTTP {resp.status_code}: {resp.text[:160]}")
    except requests.RequestException as exc:
        print(f"[UPLOAD WARN] Network error: {exc}")
    return False


class UploadQueue:
    """Uploads in a background thread and retries failures (up to ~1 hour) so polling never blocks."""

    def __init__(self) -> None:
        self._items: List[Dict[str, Any]] = []
        self._lock = threading.Lock()
        threading.Thread(target=self._worker, daemon=True).start()

    def add(self, path: Path, meta: Dict[str, Any], duration: float) -> None:
        with self._lock:
            self._items.append({"path": path, "meta": meta, "duration": duration, "attempts": 0, "next": 0.0})

    def _worker(self) -> None:
        while True:
            now = time.time()
            with self._lock:
                due = [i for i in self._items if i["next"] <= now]
            for item in due:
                ok = upload_recording(item["path"], item["meta"], item["duration"])
                item["attempts"] += 1
                with self._lock:
                    if ok or item["attempts"] >= 12:
                        if not ok:
                            print(f"[UPLOAD FAILED] Giving up; local copy kept at {item['path']}")
                        self._items.remove(item)
                    else:
                        item["next"] = time.time() + min(300, 5 * 2 ** item["attempts"])
            time.sleep(2)


def run_bridge_recorder_loop() -> None:
    validate_config()
    recorder = DualStreamCallRecorder()
    uploads = UploadQueue()
    idle_polls = 0

    print("==========================================================")
    print(" PC Bluetooth Call Recorder v2.5 & Website Sync Active")
    print(f" Target Website : {WEBSITE_URL}")
    print(f" Local Backup   : {RECORDINGS_DIR.resolve()}")
    print(f" Output format  : {'OGG Vorbis' if sf is not None else 'WAV (pip install soundfile for OGG)'}")
    print("==========================================================")

    def finish() -> None:
        meta = recorder.current_call
        saved = recorder.stop_and_save()
        if saved and meta:
            uploads.add(saved[0], meta, saved[1])

    try:
        while True:
            reachable, remote_call = fetch_active_call()
            if reachable:
                active = remote_call if remote_call and remote_call.get("status") == "IN_CALL" else None
                if active:
                    idle_polls = 0
                    current_id = (recorder.current_call or {}).get("commandId")
                    if recorder.is_recording and current_id != active.get("commandId"):
                        finish()  # a new call replaced the old one
                    if not recorder.is_recording:
                        recorder.start(active)
                elif recorder.is_recording:
                    idle_polls += 1
                    if idle_polls >= IDLE_POLLS_BEFORE_STOP:
                        finish()
                        idle_polls = 0
            time.sleep(POLL_INTERVAL_SEC)
    except KeyboardInterrupt:
        print("\n[SHUTDOWN] Stopping recorder...")
        if recorder.is_recording:
            finish()
            time.sleep(5)  # give the upload thread a moment
        sys.exit(0)


if __name__ == "__main__":
    run_bridge_recorder_loop()
