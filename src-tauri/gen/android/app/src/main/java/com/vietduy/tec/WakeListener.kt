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
    private var token:Any?=null
    private var locale="vi-VN"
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
        token?.let{HiTet.stop(it)}
        token=null
    }
    private fun paused()=panel || inApp || getSystemService(KeyguardManager::class.java).isKeyguardLocked ||
        !getSystemService(PowerManager::class.java).isInteractive
    private fun tick(){
        val assistant=TecVoiceService.current ?: return stopSelf()
        if(paused())pauseMic()
        else if(token==null){
            val key=Any()
            token=key
            HiTet.start(key,applicationContext){matched->
                if(token===key && !paused()){
                    if(!matched){problem="MIC_SERVICE";stopSelf()}
                    else try{assistant.showSession(Bundle(),0)}
                    catch(_:Exception){problem="SESSION";stopSelf()}
                    main.postDelayed({if(token===key)pauseMic()},2000)
                }
            }
        }
        main.postDelayed({tick()},400)
    }
    override fun onDestroy(){
        main.removeCallbacksAndMessages(null)
        pauseMic()
        current=null
        super.onDestroy()
    }
}
