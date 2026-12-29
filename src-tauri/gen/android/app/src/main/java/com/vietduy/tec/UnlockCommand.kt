package com.vietduy.tec

import android.app.*
import android.content.*
import android.os.*

// No command data in intents. Only the current request can resume, once, within 30 seconds.
class UnlockCommand:Activity(){
    companion object {
        private var pending:Pair<String,()->Unit>?=null
        fun ask(context:Context,action:()->Unit){
            val id=java.util.UUID.randomUUID().toString()
            pending=id to action
            Handler(Looper.getMainLooper()).postDelayed({if(pending?.first==id)pending=null},30000)
            context.startActivity(Intent(context,UnlockCommand::class.java).putExtra("id",id)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }
    private val guard by lazy{getSystemService(KeyguardManager::class.java)}
    private var requested=false
    override fun onCreate(state:Bundle?){
        super.onCreate(state)
        window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)
        if(Build.VERSION.SDK_INT<26 || state!=null || pending?.first!=intent.getStringExtra("id") ||
            !guard.isDeviceSecure || !guard.isDeviceLocked){finish();return}
        if(Build.VERSION.SDK_INT>=27)setShowWhenLocked(true)
        else window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED)
        setContentView(android.widget.TextView(this).apply{
            gravity=android.view.Gravity.CENTER
            text=if(java.util.Locale.getDefault().language=="vi")"Mở khóa để thực hiện lệnh" else "Unlock to run the command"
        })
    }
    override fun onResume(){
        super.onResume()
        if(isFinishing || requested || Build.VERSION.SDK_INT<26)return
        requested=true
        guard.requestDismissKeyguard(this,object:KeyguardManager.KeyguardDismissCallback(){
            override fun onDismissCancelled()=finish()
            override fun onDismissError()=finish()
            override fun onDismissSucceeded(){
                val action=pending?.takeIf{it.first==intent.getStringExtra("id")}?.second
                if(!isFinishing && !isDestroyed && action!=null && !guard.isKeyguardLocked && !guard.isDeviceLocked){
                    pending=null
                    action()
                }
                finish()
            }
        })
    }
    override fun onDestroy(){
        if(pending?.first==intent.getStringExtra("id"))pending=null
        super.onDestroy()
    }
}
