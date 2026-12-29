package com.vietduy.tec

import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.service.voice.VoiceInteractionService
import android.service.voice.VoiceInteractionSession
import android.service.voice.VoiceInteractionSessionService
import android.view.View
import android.webkit.*
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONArray
import org.json.JSONObject

class TecVoiceService : VoiceInteractionService() {
    companion object { var current:TecVoiceService?=null }
    override fun onShutdown(){
        if(current===this){current=null;WakeListener.current?.stopSelf()}
        super.onShutdown()
    }
    override fun onReady() {
        super.onReady()
        current=this
        setDisabledShowContext(VoiceInteractionSession.SHOW_WITH_ASSIST or VoiceInteractionSession.SHOW_WITH_SCREENSHOT)
    }
}

class TecSessionService : VoiceInteractionSessionService() {
    override fun onNewSession(args: Bundle?) = TecSession(this)
}

// Android owns this window. No activity, overlay permission or screen capture is needed.
class TecSession(private val host: Context) : VoiceInteractionSession(host) {
    private val speech = InlineSpeech(host)
    private lateinit var panel: WebView
    private var loaded = false
    private var visible = false
    private var generation = 0
    private val loader = java.util.concurrent.Executors.newSingleThreadExecutor()
    private var scan: java.util.concurrent.Future<*>? = null
    private var apps = emptyMap<String, String>()

    @android.annotation.SuppressLint("SetJavaScriptEnabled")
    override fun onCreateContentView(): View {
        panel = WebView(host)
        panel.setBackgroundColor(Color.TRANSPARENT)
        panel.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            blockNetworkLoads = true
        }
        panel.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
            override fun onPageFinished(view: WebView, url: String) {
                if (!loaded) {
                    loaded = true
                    if (visible) begin()
                }
            }
        }
        // WebView ignores padding for its HTML viewport. Resize its parent
        // so the keyboard cannot cover the input or send button.
        val container = android.widget.FrameLayout(host).apply { addView(panel) }
        ViewCompat.setOnApplyWindowInsetsListener(container) { view, insets ->
            val edges = insets.getInsets(WindowInsetsCompat.Type.systemBars() or
                WindowInsetsCompat.Type.ime() or WindowInsetsCompat.Type.displayCutout())
            view.setPadding(edges.left, edges.top, edges.right, edges.bottom)
            insets
        }
        panel.addJavascriptInterface(object {
            @JavascriptInterface fun request(id: Int, op: String, arg: String) {
                panel.post {
                    if (visible && generation == id) handle(op, arg)
                }
            }
        }, "TecSession")
        val js = host.assets.open("assistant.js").bufferedReader().use { it.readText() }
        // Same local origin as the installed app for aliases, language and preferences.
        panel.loadDataWithBaseURL("http://tauri.localhost/",
            """<meta name="viewport" content="width=device-width,initial-scale=1">
            <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
            <body><script>$js</script></body>""","text/html","utf-8",null)
        return container
    }

    override fun onShow(args: Bundle?, flags: Int) {
        super.onShow(args, flags)
        if (host.getSystemService(KeyguardManager::class.java).isDeviceLocked) {
            hide()
            return
        }
        WakeListener.panel=true
        WakeListener.current?.pauseMic()
        visible = true
        if (loaded) begin()
    }

    private fun begin() {
        val key = ++generation
        panel.evaluateJavascript("beginPanel($key)", null)
        scan?.cancel(true)
        scan = loader.submit {
            val fresh = runCatching { readApps() }.getOrDefault(emptyMap())
            if (!Thread.currentThread().isInterrupted) panel.post {
                if (visible && key == generation) {
                    apps = fresh
                    panel.evaluateJavascript("appsReady($key,${JSONArray(apps.keys)})", null)
                }
            }
        }
    }

    private fun readApps(): Map<String, String> {
        val rows = launcherApps(host).distinctBy { launcherComponent(it) }
        return rows.groupBy { it.loadLabel(host.packageManager).toString().trim() }
            .mapNotNull { (name, matches) ->
                val app = matches.singleOrNull() ?: matches.singleOrNull {
                    name.equals("Messenger", true) && it.activityInfo.packageName == "com.facebook.orca"
                } ?: return@mapNotNull null
                name to launcherComponent(app).flattenToString()
            }.toMap()
    }

    private fun handle(op: String, arg: String) {
        when (op) {
            "dismiss" -> hide()
            "start", "poll", "stop", "cancel" -> {
                val prefs = JSONObject(arg)
                val frame = speech.command(op, if (prefs.optBoolean("vi")) "vi-VN" else "en-US", prefs.optBoolean("hints"), apps.keys)
                panel.evaluateJavascript("voiceFrame($generation,$frame)", null)
            }
            "run" -> {
                val cmd = JSONObject(arg)
                val target = cmd.optString("target")
                val query = cmd.optString("query")
                if(target=="firstVideo" || target=="firstChat"){
                    val service=SpotifyControls.connected
                    val sent=runCatching{service?.firstVideo(target=="firstChat")==true}.getOrDefault(false)
                    val reason=if(sent) "" else if(service==null) "access" else "missing"
                    panel.evaluateJavascript("completed($generation,$sent,'$reason')",null)
                    if(sent)hide()
                    return
                }
                if(target=="transport"){
                    val audio=host.getSystemService(android.media.AudioManager::class.java)
                    val before=audio?.isMusicActive
                    val sent=sendMediaKey(host,query)
                    val key=generation
                    panel.evaluateJavascript("completed($key,$sent)",null)
                    if(sent && query in listOf("resume","pause")){
                        panel.postDelayed({
                            if(visible && key==generation){
                                val state=audio?.isMusicActive
                                val result=when{
                                    query=="resume" && state==true -> "playing"
                                    query=="pause" && before==true && state==false -> "paused"
                                    else -> "unknown"
                                }
                                panel.evaluateJavascript("mediaState($key,'$result',"+cmd.optInt("sequence")+")",null)
                            }
                        },900)
                    }
                    return
                }
                val intent = when (target) {
                    "player" -> playbackIntent(query)
                    "expand" -> host.packageManager.getLaunchIntentForPackage(host.packageName)
                    "permissions" -> Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:"+host.packageName))
                    "app" -> apps[query]?.let { launchIntent(host, target, it) }
                    else -> launchIntent(host, target, query)
                }
                try {
                    if (intent == null) throw android.content.ActivityNotFoundException()
                    host.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    panel.evaluateJavascript("completed($generation,true)", null)
                    hide()
                } catch (_: RuntimeException) {
                    panel.evaluateJavascript("completed($generation,false)", null)
                }
            }
        }
    }

    override fun onHide() {
        WakeListener.panel=false
        visible = false
        scan?.cancel(true)
        generation++
        speech.background()
        if (loaded) panel.evaluateJavascript("endPanel()", null)
        super.onHide()
    }

    override fun onDestroy() {
        WakeListener.panel=false
        visible = false
        speech.background()
        if (::panel.isInitialized) {
            (panel.parent as? android.view.ViewGroup)?.removeView(panel)
            panel.destroy()
        }
        loader.shutdownNow()
        super.onDestroy()
    }
}
