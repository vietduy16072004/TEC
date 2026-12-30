package com.vietduy.tec

import android.Manifest.permission.RECORD_AUDIO
import android.content.Intent
import android.content.pm.PackageManager.PERMISSION_GRANTED
import app.tauri.plugin.JSObject
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.*
import android.provider.Settings
import android.speech.*
import android.view.*
import android.widget.*
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.*

internal fun View.safeArea() {
    ViewCompat.setOnApplyWindowInsetsListener(this) { view, insets ->
        val safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() or
            WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
        view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
        insets
    }
}
internal fun ComponentActivity.appPermissions() {
    startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
}

class InlineSpeech(private val host:android.content.Context) {
    companion object { var foreground:InlineSpeech?=null;private set }
    private var engine:SpeechRecognizer?=null
    private var phase="idle"
    private var transcript=""
    private var alternatives=org.json.JSONArray()
    private var lang="vi-VN"
    private var error=""
    private var volume=0.0
    private val handler=Handler(Looper.getMainLooper())
    private val deadline=Runnable { fail("MIC_TIMEOUT") }
    private val startupTimeout=Runnable { if(phase=="starting") fail("MIC_SERVICE") }
    private val noSpeechTimeout=Runnable { if(phase=="listening" && transcript.isBlank()) command("stop",lang,false) }
    private fun processing(){
        phase="processing"
        handler.removeCallbacks(deadline)
        handler.postDelayed(deadline,if(transcript.isNotBlank()) 1300L else if(host is MainActivity) 8000L else 3000L)
    }
    private var test:Any?=null
    private fun release(){
        test?.let{HiTet.stop(it)}
        test=null
        if(foreground===this){foreground=null;WakeListener.inApp=false}
        handler.removeCallbacks(noSpeechTimeout)
        handler.removeCallbacks(deadline)
        handler.removeCallbacks(startupTimeout)
        val old=engine
        engine=null
        old?.destroy()
        volume=0.0
    }
    private fun fail(reason:String){
        release()
        error=reason
        phase="error"
    }
    fun permission(granted:Boolean){
        if(phase=="permission"){
            if(granted) listen() else fail("MIC_DENIED")
        }
    }
    fun background(){
        if(test!=null || engine!=null || phase=="permission") fail("MIC_PAUSED")
    }
    private var localOnly=false
    private var appHints=false
    private var knownApps:Collection<String>?=null
    fun command(op:String,locale:String,hints:Boolean,available:Collection<String>?=null):JSObject {
        when(op){
            "start","wake" -> {
                localOnly=op=="wake"
                release()
                if(host is MainActivity){foreground=this;WakeListener.inApp=true}
                transcript=""
                error=""
                alternatives=org.json.JSONArray()
                val system=java.util.Locale.getDefault()
                lang=if(locale=="en-US" && system.language=="en" && system.country.isNotBlank()) system.toLanguageTag() else locale
                appHints=hints
                knownApps=available
                if(host.checkSelfPermission(RECORD_AUDIO)==PERMISSION_GRANTED) listen()
                else if(host is MainActivity) {
                    phase="permission"
                    host.microphonePermission.launch(RECORD_AUDIO)
                } else fail("MIC_DENIED")
            }
            "stop" -> if(test!=null)fail("MIC_TIMEOUT") else if(phase=="listening" || phase=="starting"){
                processing()
                try { engine?.stopListening() } catch (_:RuntimeException) { fail("MIC_SERVICE") }
            }
            "cancel" -> {
                release()
                phase="idle"
                transcript=""
                error=""
            }
        }
        return JSObject().apply{
            put("phase",phase)
            put("level",volume)
            put("text",transcript)
            if(phase=="done") put("alternatives",alternatives)
            put("error",error)
        }
    }
    private fun listen(){
        if(localOnly){
            val key=Any()
            test=key
            phase="listening"
            HiTet.start(key,host.applicationContext){ok->
                if(test===key){
                    if(!ok.isNullOrBlank()){release();transcript=ok;phase="done"}
                    else fail("MIC_SERVICE")
                }
            }
            return
        }
        phase="starting"
        try {
            val recognizer=when{
                SpeechRecognizer.isRecognitionAvailable(host) -> SpeechRecognizer.createSpeechRecognizer(host)
                Build.VERSION.SDK_INT>=31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(host) -> SpeechRecognizer.createOnDeviceSpeechRecognizer(host)
                else -> return fail("MIC_SERVICE")
            }
            engine=recognizer
            recognizer.setRecognitionListener(object:RecognitionListener{
                override fun onReadyForSpeech(params:Bundle?) {
                    if(engine===recognizer && phase=="starting"){
                        phase="listening"
                    }
                }
                override fun onPartialResults(results:Bundle?) {
                    if(engine===recognizer) results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.takeIf{it.isNotBlank()}?.let{onBeginningOfSpeech();transcript=it}
                }
                override fun onResults(results:Bundle?) {
                    if(engine!==recognizer) return
                    val matches=results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    val value=matches?.firstOrNull()?.trim()
                    if(lang.startsWith("en")) alternatives=org.json.JSONArray(matches.orEmpty().drop(1).take(4))
                    if(value.isNullOrEmpty()) return fail("MIC_TIMEOUT")
                    transcript=value
                    release()
                    phase="done"
                }
                override fun onError(code:Int){
                    if(engine!==recognizer)return
                    fail(when(code){
                        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "MIC_DENIED"
                        SpeechRecognizer.ERROR_NETWORK,SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "MIC_NETWORK"
                        SpeechRecognizer.ERROR_NO_MATCH,SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "MIC_TIMEOUT"
                        SpeechRecognizer.ERROR_AUDIO,SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "MIC_ACCESS"
                        SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED,SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE -> "MIC_LANGUAGE"
                        else -> "MIC_SERVICE"
                    })
                }
                override fun onBeginningOfSpeech(){
                    if(engine!==recognizer)return
                    if(phase=="starting") phase="listening"
                }
                override fun onRmsChanged(rmsdB:Float){if(engine===recognizer) volume=(rmsdB/10.0).coerceIn(0.0,1.0)}
                override fun onBufferReceived(buffer:ByteArray?){}
                override fun onEndOfSpeech(){
                    if(engine===recognizer && phase!="processing") processing()
                }
                override fun onEvent(eventType:Int,params:Bundle?){}
            })
            val speechIntent=Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE,lang)
                .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS,true)
                .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS,420L)
            if(lang.startsWith("en")) speechIntent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS,5)
            if(Build.VERSION.SDK_INT>=33) {
                val common=listOf("Spotify","YouTube","Chrome","Zalo","Facebook","Messenger","TEC","LinkedIn","TikTok","File Explorer","Excel","Word","Apexbolt")
                val hints=if(lang.startsWith("en")) common + listOf("Open","Launch","Close","Search") else common + listOf("mở phiên chat đầu tiên","dừng nhạc","tắt nhạc","mở video đầu tiên")
                val apps=if(!appHints) hints else hints + (knownApps?.take(150)?.map { it.take(50) } ?: host.packageManager.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER),0)
                    .map { it.loadLabel(host.packageManager).toString().take(50) }.distinct().take(150))
                speechIntent.putStringArrayListExtra(RecognizerIntent.EXTRA_BIASING_STRINGS,ArrayList(apps))
            }
            recognizer.startListening(speechIntent)
            if(host !is MainActivity){
                handler.postDelayed(startupTimeout,5000)
                handler.postDelayed(noSpeechTimeout,10000)
            }
            handler.postDelayed(deadline,if(host is MainActivity) 60000L else 20000L)
        }catch(e:SecurityException){fail("MIC_DENIED")}catch(e:Exception){fail("MIC_SERVICE")}
    }
}
