"""Offline, synthetic voice benchmark. Never records audio or launches apps."""
import argparse
import subprocess
import tempfile
import time
import unicodedata
import wave
from pathlib import Path

import numpy as np
import psutil
import sherpa_onnx as so

from models import ASR, LAB, ROOT, SV, TTS
from speaker import Profile, suppress_echo

PHRASES = ["mở tin nhắn đầu tiên", "mở video đầu tiên", "tắt nhạc",
           "mở trình duyệt", "mở máy tính", "mở cài đặt", "mở ứng dụng",
           "mở máy ảnh", "mở tin nhắn thứ hai", "mở danh sách phát"]
VOICE = ROOT / "src-tauri/target/windows/voice"
results = {}


def timed(name, fn, *args):
    start = time.perf_counter()
    cpu = time.process_time()
    value = fn(*args)
    row = results.setdefault(name, [])
    row.append([(time.perf_counter()-start)*1000, (time.process_time()-cpu)*1000])
    return value


def engines():
    a, t = LAB / ASR, LAB / TTS
    config = so.OfflineTtsConfig(model=so.OfflineTtsModelConfig(
        vits=so.OfflineTtsVitsModelConfig(model=str(t / "vi_VN-vivos-x_low.onnx"),
            tokens=str(t / "tokens.txt"), data_dir=str(t / "espeak-ng-data")), num_threads=2))
    tts = timed("tts_load", so.OfflineTts, config)
    asr = timed("asr_load", lambda: so.OfflineRecognizer.from_transducer(
        *(str(a / f) for f in ["encoder.int8.onnx", "decoder.onnx", "joiner.int8.onnx", "tokens.txt"]),
        num_threads=2))
    cfg = so.VadModelConfig()
    cfg.silero_vad.model = str(LAB / "silero_vad.onnx")
    cfg.silero_vad.min_speech_duration = .14
    return tts, asr, so.VoiceActivityDetector(cfg, buffer_size_in_seconds=30)


def speech(vad, x):
    vad.reset()
    for i in range(0, len(x)-511, 512):
        vad.accept_waveform(x[i:i+512])
    vad.flush()
    return not vad.empty()


def decode(asr, x):
    stream = asr.create_stream()
    stream.accept_waveform(16000, x)
    asr.decode_stream(stream)
    return stream.result.text


def whisper(x):
    source = (ROOT / "src-tauri/src/lib.rs").read_text(encoding="utf8")
    prompt = "Tên ứng dụng:" + source.split("Tên ứng dụng:", 1)[1].split('"')[0]
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "sample.wav"
        with wave.open(str(path), "wb") as wav:
            wav.setparams((1, 2, 16000, 0, "NONE", ""))
            wav.writeframes((x.clip(-1,1)*32767).astype("<i2").tobytes())
        args = "-m small.bin -l vi -nt -np -sns -nf -nth 0.45 -bs 1 -bo 1 --vad -vm vad.bin -vt 0.38 -vspd 140 -vp 180".split()
        args += ["-ac", str(max(256, (len(x)+319)//320+80)), "--prompt", prompt, "-f", str(path)]
        return subprocess.check_output([str(VOICE / "whisper-cli.exe"), *args], cwd=VOICE,
            timeout=60, stderr=subprocess.DEVNULL).decode("utf8")


def normalize(text):
    return " ".join("".join(c if c.isalnum() else " " for c in
        unicodedata.normalize("NFC", text.lower())).split())


def run(compare):
    tts, asr, vad = engines()

    def synth(text, sid=0):
        audio = tts.generate(text, sid=sid)
        assert audio.sample_rate == 16000 and len(audio.samples) > 0
        return np.pad(np.asarray(audio.samples, dtype=np.float32), (3200, 8000))

    clips = [timed("tts", synth, text) for text in PHRASES]
    print("VAD speech", sum(timed("vad", speech, vad, x) for x in clips), "/", len(clips),
          "silence", speech(vad, np.zeros(32000, np.float32)))
    for name, fn in [("zipformer", lambda x: decode(asr, x)), ("whisper", whisper)]:
        if name == "whisper" and not compare:
            continue
        print(name, "exact", sum(normalize(timed(name, fn, x)) == text
                                 for text, x in zip(PHRASES, clips)), "/", len(clips), flush=True)

    profile = timed("speaker_load", Profile)
    try:
        timed("enroll", lambda: profile.enroll(clips[:3], consent=True))
        probes = clips[3:]
        others = [synth(PHRASES[3], sid) for sid in range(1, 9)]
        scores = [timed("speaker", profile.score, x) for x in probes + others]
        for threshold in (.4, .6, .8):
            print(threshold, "owner rejected", sum(s < threshold for s in scores[:len(probes)]),
                  "/", len(probes), "other accepted", sum(s >= threshold for s in scores[len(probes):]),
                  "/", len(others))
        reference = np.resize(others[0], len(probes[0]))
        echo = .55 * np.pad(reference, (1234, 0))[:len(reference)]
        clean = timed("echo", suppress_echo, echo, reference)
        mixed = suppress_echo(probes[0] + echo, reference)
        print("echo-only VAD before/after", speech(vad, echo), speech(vad, clean),
              "mixed owner retained", speech(vad, mixed), "replay score", round(profile.score(probes[0]), 3))
    finally:
        profile.delete()
    assert profile.score(clips[0]) is None
    print("RSS MiB", round(psutil.Process().memory_info().rss / 2**20))
    for path in [LAB / ASR, LAB / TTS, LAB / SV, LAB / "silero_vad.onnx"]:
        print(path.name, round(sum(f.stat().st_size for f in
            (path.rglob("*") if path.is_dir() else [path]) if f.is_file()) / 2**20, 2), "MiB")
    print("n, wall median/p95 ms, median process CPU ms (excludes children)")
    for label, rows in results.items():
        wall, cpu = np.array(rows).T
        print(label, len(rows), *np.round(np.percentile(wall, [50,95]), 2), round(np.median(cpu), 2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--whisper", action="store_true")
    run(parser.parse_args().whisper)
