package com.vietduy.tec

import androidx.test.platform.app.InstrumentationRegistry
import com.k2fsa.sherpa.onnx.*
import org.junit.Test
import java.io.File

/** No microphone, user data, network or dispatch. Tests the actual Android bindings. */
class VoiceLabTest {
    @Test fun syntheticSpeech() {
        val context = InstrumentationRegistry.getInstrumentation().context
        val root = File.createTempFile("voiceLab", ".tmp", InstrumentationRegistry.getInstrumentation().targetContext.cacheDir)
        check(root.delete() && root.mkdir())
        fun copy(name: String) {
            val file = root.resolve(name)
            val children = context.assets.list(name).orEmpty()
            if (children.isEmpty()) {
                context.assets.open(name).use { src -> file.outputStream().use { src.copyTo(it) } }
            } else {
                file.mkdirs()
                children.forEach { copy("$name/$it") }
            }
        }
        val a = "sherpa-onnx-zipformer-vi-30M-int8-2026-02-09"
        val t = "vits-piper-vi_VN-vivos-x_low-int8"
        val sv = "3dspeaker_speech_campplus_sv_zh-cn_16k-common.onnx"
        try {
            listOf(a, t, sv, "silero_vad.onnx").forEach { copy(it) }
            val tts = OfflineTts(null, OfflineTtsConfig(model = OfflineTtsModelConfig(
                vits = OfflineTtsVitsModelConfig(model = "$root/$t/vi_VN-vivos-x_low.onnx",
                    tokens = "$root/$t/tokens.txt", dataDir = "$root/$t/espeak-ng-data"))))
            val samples = try {
                tts.generate("mở tin nhắn đầu tiên", 0, 1f).samples
            } finally { tts.release() }
            check(samples.isNotEmpty())
            val vad = Vad(null, VadModelConfig(sileroVadModelConfig =
                SileroVadModelConfig(model = "$root/silero_vad.onnx")))
            try {
                for (i in 0..samples.size - 512 step 512)
                    vad.acceptWaveform(samples.copyOfRange(i, i + 512))
                vad.flush()
                check(!vad.empty())
            } finally { vad.release() }
            val recognizer = OfflineRecognizer(null, OfflineRecognizerConfig(
                modelConfig = OfflineModelConfig(tokens = "$root/$a/tokens.txt",
                    transducer = OfflineTransducerModelConfig(encoder = "$root/$a/encoder.int8.onnx",
                        decoder = "$root/$a/decoder.onnx", joiner = "$root/$a/joiner.int8.onnx"))))
            try {
                recognizer.createStream().use {
                    it.acceptWaveform(samples, 16000)
                    recognizer.decode(it)
                    check(recognizer.getResult(it).text.isNotBlank())
                }
            } finally { recognizer.release() }
            val extractor = SpeakerEmbeddingExtractor(null, SpeakerEmbeddingExtractorConfig(model = "$root/$sv"))
            try {
                extractor.createStream().use {
                    it.acceptWaveform(samples, 16000)
                    it.inputFinished()
                    check(extractor.isReady(it))
                    val vector = extractor.compute(it)
                    check(vector.isNotEmpty() && vector.all { n -> n.isFinite() })
                    vector.fill(0f)
                }
            } finally { extractor.release() }
        } finally { root.deleteRecursively() }
    }
}
