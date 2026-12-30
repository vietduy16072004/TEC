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
    private var resumeAfter=0L
    private val sound by lazy { getSystemService(AudioManager::class.java) }
    private var failures=0
    private var pending=0L
    private var requestedAt=0L
    private var nextId=0L
    private var lastResult=""
    fun state():String{
        if(pending!=0L)return "opening"
        if(lastResult=="failed")return lastResult
        if(panel)return "panel"
        if(inApp)return "inApp"
        if(sound.mode!=AudioManager.MODE_NORMAL)return "call"
        if(locked())return "locked"
        val capture=token?.let{HiTet.state(it)}?:return if(failures>0)"retry" else "loading"
        return if(capture=="listening" && sound.isMusicActive)"media" else capture
    }
    fun panelShown(id:Long){
        if(id!=0L && pending==id){
            if(BuildConfig.DEBUG)android.util.Log.d("TecWake","Panel ready in ${SystemClock.elapsedRealtime()-requestedAt} ms after request")
            pending=0L
            lastResult=""
        }
    }
    private fun locked()=getSystemService(KeyguardManager::class.java).isKeyguardLocked ||
        !getSystemService(PowerManager::class.java).isInteractive

    override fun onBind(intent:Intent?)=null
    override fun onStartCommand(intent:Intent?, flags:Int, id:Int):Int{
        if(intent?.action=="stop" || Build.VERSION.SDK_INT<31){stopSelf();return START_NOT_STICKY}
        pauseMic()
        failures=0
        locale=intent?.getStringExtra("lang")?:locale
        try{startForeground(4819,notification(),android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)}
        catch(_:Exception){problem="MIC_ACCESS";stopSelf();return START_NOT_STICKY}
        current=this
        pending=0L
        lastResult=""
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
    private fun paused()=panel || inApp || pending!=0L || locked() ||
        sound.mode!=AudioManager.MODE_NORMAL || SystemClock.elapsedRealtime()<resumeAfter

    private fun openPanel(assistant:TecVoiceService){
        val id=++nextId
        timing("panel-request")
        requestedAt=SystemClock.elapsedRealtime()
        pending=id
        lastResult=""
        try{
            assistant.showSession(Bundle().apply{putLong("wakeId",id)},0)
        }catch(_:Exception){
            pending=0L
            lastResult="failed"
            return
        }
        // showSession only requests a session. Wait for the WebView to actually draw.
        main.postDelayed({
            if(pending==id){pending=0L;lastResult="failed"}
        },4000)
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
                        if(phrase.startsWith("Hi ") || !sound.isMusicActive)openPanel(assistant)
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
