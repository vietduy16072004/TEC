package com.vietduy.tec

import android.app.*
import android.content.Intent
import android.os.*
import android.media.AudioManager
import android.media.AudioPlaybackConfiguration
import android.media.AudioAttributes

/** User-started, local-only wake sessions. No recordings or transcripts are retained. */
class WakeListener:Service(){
    companion object {
        var current:WakeListener?=null
        var panel=false
        var inApp=false
        var problem=""
    }
    private val main=Handler(Looper.getMainLooper())
    private var token:Any?=null
    private var locale="vi-VN"
    private var resumeAfter=0L
    private val sound by lazy { getSystemService(AudioManager::class.java) }
    private val mediaUsages=setOf(AudioAttributes.USAGE_MEDIA,AudioAttributes.USAGE_GAME,
        AudioAttributes.USAGE_VOICE_COMMUNICATION,AudioAttributes.USAGE_VOICE_COMMUNICATION_SIGNALLING)
    private var watching=false
    private var failures=0
    private val playback=object:AudioManager.AudioPlaybackCallback(){
        override fun onPlaybackConfigChanged(configs:List<AudioPlaybackConfiguration>){
            // A click or notification must not cancel a wake phrase mid-word.
            if(watching && configs.any { it.audioAttributes.usage in mediaUsages })interruptWake()
        }
    }
    private fun interruptWake(){
        // Discard the entire utterance, including the buffered audio before detection.
        resumeAfter=maxOf(resumeAfter,SystemClock.elapsedRealtime()+650L)
        pauseMic()
    }
    override fun onBind(intent:Intent?)=null
    override fun onStartCommand(intent:Intent?, flags:Int, id:Int):Int{
        if(intent?.action=="stop" || Build.VERSION.SDK_INT<31){stopSelf();return START_NOT_STICKY}
        pauseMic()
        failures=0
        locale=intent?.getStringExtra("lang")?:locale
        try{startForeground(4819,notification(),android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)}
        catch(_:Exception){problem="MIC_ACCESS";stopSelf();return START_NOT_STICKY}
        current=this
        if(!watching)watching=runCatching{
            sound.registerAudioPlaybackCallback(playback,main)
        }.isSuccess
        main.removeCallbacksAndMessages(null)
        tick()
        return START_NOT_STICKY
    }
    private fun notification():Notification{
        val vi=locale.startsWith("vi")
        val channel="tec_wake"
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(channel,"TEC • Microphone",NotificationManager.IMPORTANCE_LOW))
        val stop=PendingIntent.getService(this,0,Intent(this,WakeListener::class.java).setAction("stop"),PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this,channel).setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle(if(vi)"TEC · Gọi bằng giọng nói" else "TEC · Voice wake")
            .setContentText(if(vi)"Nhận dạng trên thiết bị" else "On-device recognition")
            .setOnlyAlertOnce(true)
            .setOngoing(true).addAction(Notification.Action.Builder(null,if(vi)"Dừng nghe" else "Stop listening",stop).build()).build()
    }
    fun pauseMic(){
        token?.let{HiTet.stop(it)}
        token=null
    }
    private fun paused():Boolean{
        // Check on start and again before opening the panel, even if a callback is late.
        if(sound.mode!=AudioManager.MODE_NORMAL || sound.isMusicActive){
            interruptWake()
            return true
        }
        return panel || inApp || SystemClock.elapsedRealtime()<resumeAfter ||
            getSystemService(KeyguardManager::class.java).isKeyguardLocked ||
            !getSystemService(PowerManager::class.java).isInteractive
    }
    private fun tick(){
        val assistant=TecVoiceService.current ?: return stopSelf()
        if(paused())pauseMic()
        else if(token==null){
            val key=Any()
            token=key
            HiTet.start(key,applicationContext){phrase->
                if(token!==key)return@start
                token=null
                if(paused())return@start
                when(phrase){
                    null->{
                        // Some audio drivers release the input asynchronously after a call.
                        if(++failures>3){problem="MIC_SERVICE";stopSelf()}
                        else resumeAfter=SystemClock.elapsedRealtime()+failures*500L
                    }
                    else->{
                        failures=0
                        resumeAfter=SystemClock.elapsedRealtime()+2000L
                        try{assistant.showSession(Bundle(),0)}
                        catch(_:Exception){problem="SESSION";stopSelf()}
                    }
                }
            }
        }
        main.postDelayed({tick()},250)
    }
    override fun onDestroy(){
        if(watching){
            watching=false
            runCatching{sound.unregisterAudioPlaybackCallback(playback)}
        }
        main.removeCallbacksAndMessages(null)
        pauseMic()
        current=null
        super.onDestroy()
    }
}
