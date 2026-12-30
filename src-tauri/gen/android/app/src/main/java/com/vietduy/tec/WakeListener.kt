package com.vietduy.tec

import android.app.*
import android.content.Intent
import android.os.*
import android.media.AudioManager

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
    private var continuous=false
    var sleeping=false
        private set
    private var resumeAfter=0L
    private val sound by lazy { getSystemService(AudioManager::class.java) }
    override fun onBind(intent:Intent?)=null
    override fun onStartCommand(intent:Intent?, flags:Int, id:Int):Int{
        if(intent?.action=="stop" || Build.VERSION.SDK_INT<31){stopSelf();return START_NOT_STICKY}
        pauseMic()
        sleeping=false
        locale=intent?.getStringExtra("lang")?:locale
        continuous=intent?.getBooleanExtra("continuous",continuous)?:continuous
        try{startForeground(4819,notification(),android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)}
        catch(_:Exception){problem="MIC_ACCESS";stopSelf();return START_NOT_STICKY}
        current=this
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
        val resume=PendingIntent.getService(this,1,Intent(this,WakeListener::class.java).setAction("resume"),PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this,channel).setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle(if(sleeping){if(vi)"TEC · Micrô đã tắt" else "TEC · Microphone off"} else if(vi)"TEC · Gọi bằng giọng nói" else "TEC · Voice wake")
            .setContentText(if(sleeping){if(vi)"Chạm để nghe lại" else "Tap to resume"} else if(vi)"Nhận dạng trên thiết bị" else "On-device recognition")
            .setOnlyAlertOnce(true).apply{if(sleeping)setContentIntent(resume)}
            .setOngoing(true).addAction(Notification.Action.Builder(null,if(vi)"Dừng nghe" else "Stop listening",stop).build()).build()
    }
    private fun sleep(value:Boolean){
        if(sleeping==value)return
        sleeping=value
        getSystemService(NotificationManager::class.java).notify(4819,notification())
    }
    fun pauseMic(){
        token?.let{HiTet.stop(it)}
        token=null
    }
    private fun paused():Boolean{
        if(panel || inApp || getSystemService(KeyguardManager::class.java).isKeyguardLocked ||
            !getSystemService(PowerManager::class.java).isInteractive){
            sleep(false)
            return true
        }
        if(sleeping)return true
        val now=SystemClock.elapsedRealtime()
        if(sound.mode!=AudioManager.MODE_NORMAL || sound.isMusicActive)resumeAfter=now+1500L
        return now<resumeAfter
    }
    private fun tick(){
        val assistant=TecVoiceService.current ?: return stopSelf()
        if(paused())pauseMic()
        else if(token==null){
            val key=Any()
            token=key
            HiTet.start(key,applicationContext,sleepOnSilence=!continuous){phrase->
                if(token!==key)return@start
                token=null
                if(paused())return@start
                when(phrase){
                    null->{problem="MIC_SERVICE";stopSelf()}
                    ""->sleep(true)
                    else->{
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
        main.removeCallbacksAndMessages(null)
        pauseMic()
        current=null
        super.onDestroy()
    }
}
