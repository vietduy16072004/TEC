"""Session-only experimental profile. No device authorization or command execution."""
import numpy as np
import sherpa_onnx as so
from models import LAB, SV


def suppress_echo(mic, playback):
    # Synchronized mono PCM, one dominant echo path up to 200 ms.
    if len(mic) != len(playback) or len(mic) < 3200:
        raise ValueError("Expected equal-length 16 kHz frames of at least 200 ms")
    n = 2 * len(mic)
    corr = np.fft.irfft(np.fft.rfft(mic, n) * np.fft.rfft(playback, n).conj(), n)
    lag = int(np.argmax(abs(corr[:3201])))
    ref = np.zeros_like(mic)
    ref[lag:] = playback[:len(mic) - lag]
    energy = np.dot(ref, ref)
    if energy < 1e-6 or abs(corr[lag]) < .25 * np.sqrt(energy * np.dot(mic, mic)):
        return mic.copy()
    return mic - ref * np.clip(corr[lag] / energy, -1, 1)


class Profile:
    def __init__(self):
        self.vector = None
        self.model = so.SpeakerEmbeddingExtractor(so.SpeakerEmbeddingExtractorConfig(
            model=str(LAB / SV), num_threads=2))

    def embed(self, pcm):
        if len(pcm) < 16000 or not np.isfinite(pcm).all() or np.mean(pcm**2) < 1e-6:
            raise ValueError("Insufficient speech")
        stream = self.model.create_stream()
        stream.accept_waveform(16000, pcm)
        stream.input_finished()
        if not self.model.is_ready(stream):
            raise ValueError("Insufficient speech")
        vector = np.asarray(self.model.compute(stream))
        norm = np.linalg.norm(vector)
        if not np.isfinite(norm) or norm < 1e-6:
            raise ValueError("Invalid embedding")
        return vector / norm

    def enroll(self, clips, *, consent=False):
        if consent is not True or len(clips) < 3:
            raise ValueError("Explicit consent and three samples required")
        mean = np.mean([self.embed(x) for x in clips], axis=0)
        length = np.linalg.norm(mean)
        if length < .7:
            raise ValueError("Inconsistent samples")
        self.delete()
        self.vector = mean / length

    def score(self, clip):
        if self.vector is None:
            return None
        return float(self.vector @ self.embed(clip))

    def delete(self):
        if self.vector is not None:
            self.vector.fill(0)
            self.vector = None
