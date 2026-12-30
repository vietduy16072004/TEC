package com.vietduy.tec

import android.content.*
import android.os.SystemClock
import android.util.Log
import androidx.core.content.ContextCompat

// No audio, app names or command text in diagnostics. Enable with log.tag.TecTiming.
internal fun timing(stage:String) {
    if(BuildConfig.DEBUG && Log.isLoggable("TecTiming", Log.DEBUG))
        Log.i("TecTiming", "$stage t=${SystemClock.elapsedRealtime()}")
}

internal object AppIndex {
    data class Entry(val name:String, val component:ComponentName)
    private data class Snapshot(val at:Long, val entries:List<Entry>)
    @Volatile private var snapshot:Snapshot?=null
    private var watching=false
    private val receiver=object:BroadcastReceiver(){
        override fun onReceive(context:Context, intent:Intent) { invalidate() }
    }
    @Synchronized private fun invalidate(){snapshot=null}
    fun hints():List<String> = snapshot?.entries?.map{it.name}.orEmpty()

    // Called only from background workers. Resolve the component again at launch.
    @Synchronized fun read(context:Context):List<Entry>{
        val app=context.applicationContext
        if(!watching){
            val packages=IntentFilter().apply {
                addAction(Intent.ACTION_PACKAGE_ADDED)
                addAction(Intent.ACTION_PACKAGE_REMOVED)
                addAction(Intent.ACTION_PACKAGE_CHANGED)
                addAction(Intent.ACTION_PACKAGE_REPLACED)
                addDataScheme("package")
            }
            val environment=IntentFilter().apply {
                addAction(Intent.ACTION_LOCALE_CHANGED)
                addAction(Intent.ACTION_MANAGED_PROFILE_AVAILABLE)
                addAction(Intent.ACTION_MANAGED_PROFILE_UNAVAILABLE)
                addAction(Intent.ACTION_MANAGED_PROFILE_ADDED)
                addAction(Intent.ACTION_MANAGED_PROFILE_REMOVED)
                addAction(Intent.ACTION_EXTERNAL_APPLICATIONS_AVAILABLE)
                addAction(Intent.ACTION_EXTERNAL_APPLICATIONS_UNAVAILABLE)
            }
            for(filter in listOf(packages,environment))
                ContextCompat.registerReceiver(app,receiver,filter,ContextCompat.RECEIVER_NOT_EXPORTED)
            watching=true
        }
        snapshot?.takeIf{SystemClock.elapsedRealtime()-it.at<300000}?.let{
            timing("index-hit")
            return it.entries
        }
        timing("index-start")
        val entries=launcherApps(app).distinctBy{launcherComponent(it)}.map{
            Entry(it.loadLabel(app.packageManager).toString().trim(),launcherComponent(it))
        }.filter{it.name.isNotEmpty()}
        snapshot=Snapshot(SystemClock.elapsedRealtime(),entries)
        timing("index-ready")
        return entries
    }
}
