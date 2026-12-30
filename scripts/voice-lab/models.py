"""Explicitly fetch pinned lab assets. Never used during an app build."""
import argparse
import hashlib
from pathlib import Path
import subprocess
import tarfile

ROOT = Path(__file__).resolve().parents[2]
LAB = ROOT / "src-tauri/target/qa/lab"
ASR = "sherpa-onnx-zipformer-vi-30M-int8-2026-02-09"
TTS = "vits-piper-vi_VN-vivos-x_low-int8"
SV = "3dspeaker_speech_campplus_sv_zh-cn_16k-common.onnx"
FILES = {
    "asr-models/silero_vad.onnx": "9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6",
    f"asr-models/{ASR}.tar.bz2": "da8b637947091829d7ee9eda23da2a4ec7caa399233a3f4e34eb719fb2ea6b9b",
    f"tts-models/{TTS}.tar.bz2": "dcbae732d8f8b574f66e3fb147d9210cf4bbeadaec498308dcddb85e5bf0122f",
    f"speaker-recongition-models/{SV}": "e6af4d4c444f3dab01d991bb9b7d5af98eb979e329f6c8880a19d5553561ed25",
    "v1.12.39/sherpa-onnx-static-link-onnxruntime-1.12.39.aar": "fc2264f9c1bd287ab3a645a8f4941581ba55b110db082f65ba1fe0b6028dc471",
}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--android", action="store_true")
    args = parser.parse_args()
    LAB.mkdir(exist_ok=True, parents=True)
    for asset, digest in FILES.items():
        android = asset.endswith(".aar")
        if android and not args.android:
            continue
        path = LAB / ("sherpa112.aar" if android else Path(asset).name)
        if not path.exists():
            url = "https://github.com/k2-fsa/sherpa-onnx/releases/download/" + asset
            subprocess.run(["curl", "-fsSL", url, "-o", str(path)], check=True)
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError(f"Invalid checksum for {path.name}")
        if asset.endswith(".bz2"):
            with tarfile.open(path) as archive:
                archive.extractall(LAB, filter="data")
