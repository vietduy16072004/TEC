import java.net.URI
import java.security.MessageDigest
import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("rust")
}

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

// The system can create a voice session without starting Tauri or an Activity.
val panelAssets = layout.buildDirectory.dir("generated/voicePanel")
val bundlePanel = tasks.register<Exec>("bundleVoicePanel") {
    workingDir = file("../../../..")
    inputs.files("../../../../src/wave.ts", "../../../../src/assistantPanel.ts", "../../../../src/SendIcon.tsx", "../../../../src/commands.ts", "../../../../src/transcript.ts")
    outputs.dir(panelAssets)
    commandLine("node", "-e", "require('esbuild').buildSync({entryPoints:['src/assistantPanel.ts'],bundle:true,minify:true,outfile:process.argv[1]})",
        panelAssets.get().file("assistant.js").asFile.absolutePath)
}
tasks.named("preBuild").configure { dependsOn(bundlePanel) }

android {
    sourceSets.getByName("main").assets.srcDir(panelAssets.get().asFile)
    compileSdk = 37
    namespace = "com.vietduy.tec"
    defaultConfig {
        manifestPlaceholders["usesCleartextTraffic"] = "false"
        applicationId = "com.vietduy.tec"
        minSdk = 24
        targetSdk = 37
        versionCode = tauriProperties.getProperty("tauri.android.versionCode", "1").toInt()
        versionName = tauriProperties.getProperty("tauri.android.versionName", "1.0")
    }
    buildTypes {
        getByName("debug") {
            applicationIdSuffix = ".sandbox"
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
            packaging {
                jniLibs.keepDebugSymbols.add("*/arm64-v8a/*.so")
                jniLibs.keepDebugSymbols.add("*/armeabi-v7a/*.so")
                jniLibs.keepDebugSymbols.add("*/x86/*.so")
                jniLibs.keepDebugSymbols.add("*/x86_64/*.so")
            }
        }
        getByName("release") {
            optimization {
               enable = true
            }
            proguardFiles(
                *fileTree(".") {
                  include("**/*.pro")
                  exclude("build/**")
                }.files.toTypedArray()
            )
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
    buildFeatures {
        buildConfig = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_1_8
    }
}

rust {
    rootDirRel = "../../../"
}

// Pin the offline Vietnamese detector and package its license alongside the model.
val wakeAssets = layout.buildDirectory.dir("generated/wake")
val archive = layout.buildDirectory.file("vn-0.4.zip")
val downloadWake by tasks.registering {
    val checksum = "efe5c8494212110471a79befc48c79da679e5b1fc52a4ffb500222ff86d622e5"
    inputs.property("sha256", checksum)
    val outputFile=archive.get().asFile
    outputs.file(outputFile)
    outputs.upToDateWhen { false }
    doLast {
        val file = outputFile
        fun verified() = file.isFile && MessageDigest.getInstance("SHA-256").digest(file.readBytes())
            .joinToString("") { "%02x".format(it) } == checksum
        if (!verified()) {
            URI("https://alphacephei.com/vosk/models/vosk-model-small-vn-0.4.zip").toURL().openStream().use { input ->
                file.outputStream().use { input.copyTo(it) }
            }
        }
        check(verified())

    }
}
val prepareWake by tasks.registering(Sync::class) {
    dependsOn(downloadWake)
    from(zipTree(archive))
    into(wakeAssets)
}
android.sourceSets.getByName("main").assets.srcDir(wakeAssets.get().asFile)
tasks.named("preBuild").configure { dependsOn(prepareWake) }

dependencies {
    implementation("com.alphacephei:vosk-android:0.3.47@aar")
    implementation("net.java.dev.jna:jna:5.13.0@aar")
    implementation("com.google.mlkit:text-recognition:16.0.1")
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.lifecycle:lifecycle-process:2.10.0")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.1.4")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.0")
}

// Only instrumented tests opt in. Never package research models in TEC.
if (providers.gradleProperty("voiceLab").orNull == "true") {
    val lab = file("../../../target/qa/lab")
    val fixtures = tasks.register<Sync>("voiceLabFixtures") {
        from(lab) {
            include("silero_vad.onnx", "3dspeaker*.onnx",
                "sherpa-onnx-zipformer-vi-30M-int8-2026-02-09/**", "vits-piper-vi_VN-vivos-x_low-int8/**")
            exclude("**/test_wavs/**")
        }
        into(layout.buildDirectory.dir("voiceLabFixtures"))
    }
    android.defaultConfig.testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    android.sourceSets.getByName("androidTest").apply {
        java.srcDir("../../../../scripts/voice-lab/android")
        assets.srcDir(layout.buildDirectory.dir("voiceLabFixtures").get().asFile)
    }
    tasks.named("preBuild").configure { dependsOn(fixtures) }
    dependencies.add("androidTestImplementation", files(lab.resolve("sherpa112.aar")))
}

apply(from = file("tauri.build.gradle.kts"))
