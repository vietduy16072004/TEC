package com.vietduy.tec

import android.app.*
import android.content.Intent
import android.os.*

/** User-started, local-only wake sessions. No recordings or transcripts are retained. */
class WakeListener:Service(){
    companion object {
        var current:WakeListener?=null
        var panel=false
        var inApp=false
        var problem=""
    }
    private val main=Handler(Looper.getMainLooper())
    private val recognizer by lazy { InlineSpeech(this) }
    private var locale="vi-VN"
    private var listening=false
    private var failures=0
    private val hotword=Regex("""^(?:(?:hi|hai|hey|này) (?:tét|tết|tet|tec)|(?:tét|tết|tet|tec) ơi)(?:[,.!?\s]|$)""",RegexOption.IGNORE_CASE)
    override fun onBind(intent:Intent?)=null
    override fun onStartCommand(intent:Intent?, flags:Int, id:Int):Int{
        if(intent?.action=="stop" || Build.VERSION.SDK_INT<31){stopSelf();return START_NOT_STICKY}
        locale=intent?.getStringExtra("lang")?:"vi-VN"
        val vi=locale.startsWith("vi")
        val channel="tec_wake"
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(channel,"TEC • Microphone",NotificationManager.IMPORTANCE_LOW))
        val stop=PendingIntent.getService(this,0,Intent(this,WakeListener::class.java).setAction("stop"),PendingIntent.FLAG_IMMUTABLE)
        val note=Notification.Builder(this,channel).setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle(if(vi)"TEC đang chờ câu gọi" else "TEC is listening for a wake phrase")
            .setContentText(if(vi)"Nhận dạng trên thiết bị" else "On-device recognition")
            .setOngoing(true).addAction(Notification.Action.Builder(null,if(vi)"Dừng nghe" else "Stop listening",stop).build()).build()
        try{startForeground(4819,note,android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)}
        catch(_:Exception){problem="MIC_ACCESS";stopSelf();return START_NOT_STICKY}
        current=this
        main.removeCallbacksAndMessages(null)
        tick()
        return START_NOT_STICKY
    }
    fun pauseMic(){
        if(listening) recognizer.command("cancel",locale,false)
        listening=false
    }
    private fun tick(){
        val assistant=TecVoiceService.current ?: return stopSelf()
        var delay=200L
        if(panel || inApp || getSystemService(KeyguardManager::class.java).isDeviceLocked ||
            !getSystemService(PowerManager::class.java).isInteractive){
            pauseMic();delay=700
        } else {
            val frame=recognizer.command(if(listening)"poll" else "wake",locale,false)
            listening=true
            val error=frame.optString("error")
            when {
                error.isNotBlank()->{
                    pauseMic()
                    if(error=="MIC_TIMEOUT") failures=0
                    else if(++failures>=3 || error=="MIC_LANGUAGE"){problem=error;stopSelf();return}
                    delay=if(error=="MIC_TIMEOUT")450 else 2000
                }
                hotword.containsMatchIn(frame.optString("text").trim())->{
                    pauseMic()
                    try{assistant.showSession(Bundle(),0)}catch(_:Exception){problem="SESSION";stopSelf();return}
                    failures=0;delay=1800
                }
                frame.optString("phase")=="done"->{pauseMic();failures=0;delay=400}
            }
        }
        main.postDelayed({tick()},delay)
    }
    override fun onDestroy(){
        main.removeCallbacksAndMessages(null)
        pauseMic()
        current=null
        super.onDestroy()
    }
}
