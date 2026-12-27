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

class InlineSpeech(private val host:MainActivity) {
    private var engine:SpeechRecognizer?=null
    private var phase="idle"
    private var transcript=""
    private var lang="vi-VN"
    private var error=""
    private var volume=0.0
    private val handler=Handler(Looper.getMainLooper())
    private val deadline=Runnable { fail("MIC_TIMEOUT") }
    private fun release(){
        handler.removeCallbacks(deadline)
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
        if(engine!=null) fail("MIC_PAUSED")
    }
    fun command(op:String,locale:String):JSObject {
        when(op){
            "start" -> {
                release()
                transcript=""
                error=""
                lang=locale
                if(host.checkSelfPermission(RECORD_AUDIO)==PERMISSION_GRANTED) listen()
                else {
                    phase="permission"
                    host.microphonePermission.launch(RECORD_AUDIO)
                }
            }
            "stop" -> if(phase=="listening" || phase=="starting"){
                phase="processing"
                engine?.stopListening()
                handler.removeCallbacks(deadline)
                handler.postDelayed(deadline,8000)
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
            put("error",error)
        }
    }
    private fun listen(){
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
                    if(engine===recognizer && phase=="starting") phase="listening"
                }
                override fun onPartialResults(results:Bundle?) {
                    if(engine===recognizer) results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.takeIf{it.isNotBlank()}?.let{transcript=it}
                }
                override fun onResults(results:Bundle?) {
                    if(engine!==recognizer) return
                    val value=results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim()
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
                override fun onBeginningOfSpeech(){}
                override fun onRmsChanged(rmsdB:Float){if(engine===recognizer) volume=(rmsdB/10.0).coerceIn(0.0,1.0)}
                override fun onBufferReceived(buffer:ByteArray?){}
                override fun onEndOfSpeech(){if(engine===recognizer){phase="processing";handler.removeCallbacks(deadline);handler.postDelayed(deadline,8000)}}
                override fun onEvent(eventType:Int,params:Bundle?){}
            })
            recognizer.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE,lang)
                .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS,true))
            handler.postDelayed(deadline,60000)
        }catch(e:SecurityException){fail("MIC_DENIED")}catch(e:Exception){fail("MIC_SERVICE")}
    }
}
