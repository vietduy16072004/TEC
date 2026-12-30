# TEC offline voice evaluation

The shipped Android and Windows clients include **Test command recognition** in wake settings. This uses the selected platform recognizer without dispatching the command. It clears the result on leaving the page. The separate experiments here use synthetic Vietnamese speech only. No background enrollment, real user recordings or authentication.

## Reproduce on Windows

Use a fresh Python 3.12 virtual environment. Install `sherpa-onnx==1.12.39 numpy==2.6.0 psutil`. Review the terms below before fetching models. From the repository root run

```powershell
python scripts/voice-lab/models.py --android
python scripts/voice-lab/test_lab.py
python scripts/voice-lab/run.py --whisper
```

The first command downloads and checks pinned archives under the ignored Cargo target directory. Omit --android to skip the Android library. The other commands work with local data. Omit --whisper if the Windows voice pack is missing. The comparator uses the same short-command prompt and decoding options as TEC. Temporary WAV files contain generated fixtures only.

For Android, build the debug APK normally first. From src-tauri/gen/android run `./gradlew.bat :app:assembleUniversalDebugAndroidTest -PvoiceLab=true -x rustBuildUniversalDebug`. Install the app and test APK on a disposable emulator and run `adb shell am instrument -w com.vietduy.tec.sandbox.test/androidx.test.runner.AndroidJUnitRunner`. Only the test APK contains the research assets. This exercises native synthesis, VAD, decoding and speaker embedding extraction.

## One Windows run

| Operation | Samples | Median / p95 wall time (ms) | Median process CPU (ms) |
| --- | ---: | ---: | ---: |
| Piper synthesis | 10 | 214 / 333 | 422 |
| Silero VAD | 10 | 10 / 14 | 16 |
| Zipformer | 10 | 38 / 51 | 125 |
| Whisper small CLI with VAD | 10 | 1,504 / 5,103 | child process excluded |
| Speaker embedding and score | 15 | 23 / 28 | 63 |

Zipformer stayed loaded after a 1,069 ms startup. Whisper started a process per clip as in the desktop app. This measures two execution paths, not a like-for-like model speedup. Both transcribers matched just 1/10 synthetic commands exactly after case and punctuation normalization. Piper reported missing Vietnamese phonemes. Silero detected 10/10 generated utterances and rejected a silent buffer. The combined Python process sampled 270 MiB RSS. Extracted ASR, voice, speaker and VAD assets occupied about 32.84, 26.38, 26.97 and 0.61 MiB respectively.

The session profile requires explicit consent and three samples. Deletion clears the stored vector. Seven held-out clips from the enrollment voice and eight other synthetic voices gave 0 false rejections and 3 false accepts at 0.6. At 0.8 there were 4 false rejections and 0 false accepts. Replaying an owner clip scored 0.824. These small synthetic trials cannot validate identity. The delayed-reference filter removed a simulated single echo while retaining speech in a mixture. It requires a synchronized playback reference and does not establish real-world suppression for other apps.

## Decision

Keep native recognizers, local wake detection, manual input and system echo cancellation. Do not ship model weights or use speaker scores to gate access. Phone battery, real speaker rejection, media playback, live Android recognizer accuracy and subjective listening quality remain unmeasured. Repeat with consenting speakers on target devices before reconsidering.

- [Zipformer source](https://huggingface.co/hynt/Zipformer-30M-RNNT-6000h) lists CC BY-NC-ND 4.0. Do not assume redistribution rights for a quantized derivative.
- The bundled VIVOS model card lists CC BY-NC-SA 4.0 for the dataset. Voice redistribution needs separate review.
- [Silero VAD](https://github.com/snakers4/silero-vad), [3D-Speaker](https://github.com/modelscope/3D-Speaker) and [Sherpa-ONNX](https://github.com/k2-fsa/sherpa-onnx) have separate code and model provenance. Confirm terms for the exact weights before distribution.
