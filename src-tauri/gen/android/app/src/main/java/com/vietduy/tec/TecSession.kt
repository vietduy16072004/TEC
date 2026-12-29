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
    override fun onReady() {
        super.onReady()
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
        visible = true
        if (loaded) begin()
    }

    private fun begin() {
        generation++
        val rows = launcherApps(host).distinctBy { launcherComponent(it) }
        apps = rows.groupBy { it.loadLabel(host.packageManager).toString().trim() }
            .mapNotNull { (name, matches) ->
                val app = matches.singleOrNull() ?: matches.singleOrNull {
                    name.equals("Messenger", true) && it.activityInfo.packageName == "com.facebook.orca"
                } ?: return@mapNotNull null
                name to launcherComponent(app).flattenToString()
            }.toMap()
        panel.evaluateJavascript("beginPanel($generation,${JSONArray(apps.keys)})", null)
    }

    private fun handle(op: String, arg: String) {
        when (op) {
            "dismiss" -> hide()
            "start", "poll", "stop", "cancel" -> {
                val prefs = JSONObject(arg)
                val frame = speech.command(op, if (prefs.optBoolean("vi")) "vi-VN" else "en-US", prefs.optBoolean("hints"))
                panel.evaluateJavascript("voiceFrame($generation,$frame)", null)
            }
            "run" -> {
                val cmd = JSONObject(arg)
                val target = cmd.optString("target")
                val query = cmd.optString("query")
                val intent = when (target) {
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
        visible = false
        generation++
        speech.background()
        if (loaded) panel.evaluateJavascript("endPanel()", null)
        super.onHide()
    }

    override fun onDestroy() {
        visible = false
        speech.background()
        if (::panel.isInitialized) {
            (panel.parent as? android.view.ViewGroup)?.removeView(panel)
            panel.destroy()
        }
        super.onDestroy()
    }
}
