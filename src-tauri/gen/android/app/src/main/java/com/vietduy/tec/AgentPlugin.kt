package com.vietduy.tec

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.speech.tts.TextToSpeech
import androidx.activity.result.ActivityResult
import androidx.appcompat.app.AppCompatActivity
import app.tauri.annotation.*
import app.tauri.plugin.*
import java.util.Locale

@TauriPlugin
class AgentPlugin(private val host: Activity) : Plugin(host) {
    private var tts: TextToSpeech? = null
    private var ready = false
    private var downloader:android.speech.SpeechRecognizer?=null

    private fun language(call: Invoke) =
        if (call.getArgs().optString("lang") == "vi") "vi-VN" else "en-US"

    @Command
    fun playback(call:Invoke){
        val audio=host.getSystemService(android.media.AudioManager::class.java)
        call.resolve(JSObject().apply{put("active",audio?.isMusicActive==true)})
    }
    @Command
    fun voice(call:Invoke){
        val op=call.getArgs().optString("op")
        host.runOnUiThread {
            try {
                if(op=="download"){
                    if(android.os.Build.VERSION.SDK_INT<33 || !android.speech.SpeechRecognizer.isOnDeviceRecognitionAvailable(host)){
                        call.reject("MIC_LOCAL")
                        return@runOnUiThread
                    }
                    downloader?.destroy()
                    val recognizer=android.speech.SpeechRecognizer.createOnDeviceSpeechRecognizer(host)
                    downloader=recognizer
                    recognizer.triggerModelDownload(Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                        .putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE,language(call))
                        .putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL,android.speech.RecognizerIntent.LANGUAGE_MODEL_FREE_FORM))
                    call.resolve(JSObject())
                    return@runOnUiThread
                }
                if(op=="start" || op=="wake"){
                    if(WakeListener.panel){call.reject("MIC_PAUSED");return@runOnUiThread}
                    tts?.stop();WakeListener.inApp=true;WakeListener.current?.pauseMic()}
                call.resolve((host as MainActivity).speech.command(op,language(call),call.getArgs().optBoolean("appHints")))
            } catch(e:Exception){ call.reject("MIC_SERVICE") }
        }
    }
    @Command
    fun permissions(call:Invoke){
        host.runOnUiThread {
            (host as MainActivity).appPermissions()
            call.resolve(JSObject())
        }
    }
    @Command
    fun assistant(call:Invoke){
        host.runOnUiThread {
            val main=host as MainActivity
            if(call.getArgs().optBoolean("ttsSettings")){
                try{
                    host.startActivity(Intent("com.android.settings.TTS_SETTINGS"))
                    tts?.shutdown();tts=null;ready=false
                    call.resolve(JSObject())
                }catch(_:Exception){call.reject("Open Android text-to-speech settings")}
                return@runOnUiThread
            }
            if(call.getArgs().has("backgroundWake")){
                if(!call.getArgs().optBoolean("backgroundWake")){
                    host.stopService(Intent(host,WakeListener::class.java))
                    call.resolve(JSObject());return@runOnUiThread
                }
                if(android.os.Build.VERSION.SDK_INT<31 || TecVoiceService.current==null ||
                    host.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)!=android.content.pm.PackageManager.PERMISSION_GRANTED){
                    call.reject("WAKE_REQUIREMENTS");return@runOnUiThread
                }
                try {
                    WakeListener.problem=""
                    host.startForegroundService(Intent(host,WakeListener::class.java).putExtra("lang",language(call)))
                    call.resolve(JSObject())
                } catch(_:Exception){call.reject("WAKE_REQUIREMENTS")}
                return@runOnUiThread
            }
            val selection=call.getArgs().optJSONObject("selection")
            if(selection!=null){
                val svc=TecVoiceService.current
                if(svc==null || SpotifyControls.connected==null || !selection.optBoolean("launch") ||
                    selection.optString("target") !in setOf("firstVideo","firstChat") || WakeListener.panel){
                    call.reject("WAKE_REQUIREMENTS");return@runOnUiThread
                }
                svc.resumeCommand(selection.toString())
                call.resolve(JSObject());return@runOnUiThread
            }
            if(call.getArgs().optBoolean("show")){
                val svc=TecVoiceService.current
                if(svc==null){call.reject("WAKE_REQUIREMENTS");return@runOnUiThread}
                try{svc.showSession(android.os.Bundle(),0)}
                catch(_:Exception){call.reject("WAKE_REQUIREMENTS");return@runOnUiThread}
            }
            if(call.getArgs().optBoolean("settings")){
                val role="android.app.role.ASSISTANT"
                // MANAGE_DEFAULT_APP requires a system-only permission.
                val options=mutableListOf(Intent("android.settings.VOICE_INPUT_SETTINGS"))
                if(android.os.Build.VERSION.SDK_INT>=29){
                    val roles=host.getSystemService(android.app.role.RoleManager::class.java)
                    if(roles!=null && roles.isRoleAvailable(role) && !roles.isRoleHeld(role))
                        options.add(roles.createRequestRoleIntent(role))
                }
                options.add(Intent(android.provider.Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS))
                if(options.none{runCatching{host.startActivity(it)}.isSuccess}){
                    call.reject("Open Android settings → Default apps");return@runOnUiThread
                }
            }
            if(call.getArgs().optBoolean("expand"))main.mode(false)
            if(call.getArgs().optBoolean("dismiss")){
                main.speech.background()
                main.moveTaskToBack(true)
            }
            if(call.getArgs().optBoolean("status")){
                val selected=android.provider.Settings.Secure.getString(host.contentResolver,"voice_interaction_service")
                call.resolve(JSObject().apply{put("wakeActive",WakeListener.current!=null);put("wakeState",WakeListener.current?.state()?:"");put("wakeError",WakeListener.problem);put("selected",selected?.substringBefore("/")==host.packageName);put("canDownload",android.os.Build.VERSION.SDK_INT>=33 && android.speech.SpeechRecognizer.isOnDeviceRecognitionAvailable(host))})
                return@runOnUiThread
            }
            val requested=main.assistRequested
            main.assistRequested=false
            call.resolve(JSObject().apply{put("requested",requested);put("compact",main.compact)})
        }
    }
    @Command
    fun spotify(call: Invoke) {
        val args = call.getArgs()
        host.runOnUiThread {
            try {
                if (args.optString("action") == "status") {
                    call.resolve(JSObject().apply { put("enabled",SpotifyControls.connected != null) })
                    return@runOnUiThread
                }
                if (args.optString("action") == "settings") {
                    host.startActivity(Intent(android.provider.Settings.ACTION_ACCESSIBILITY_SETTINGS))
                    call.resolve(JSObject())
                    return@runOnUiThread
                }
                val controls = SpotifyControls.connected
                    ?: return@runOnUiThread call.reject("SPOTIFY_ACCESS")
                val intent = host.packageManager.getLaunchIntentForPackage(SpotifyControls.APP)
                    ?: return@runOnUiThread call.reject("SPOTIFY_INSTALL")
                controls.request(args.optString("action"), args.optString("name"), call) {
                    host.startActivity(intent)
                }
            } catch (e: Exception) { call.reject("SPOTIFY_UNAVAILABLE") }
        }
    }

    @Command
    fun interact(call:Invoke){
        val args=call.getArgs()
        val request=args.getJSONObject("request")
        val site=request.getString("name").startsWith("https://")
        val item=launchers().singleOrNull{if(site)it.activityInfo.packageName=="com.android.chrome" else component(it).flattenToString()==args.optString("id")}
            ?:return call.reject("APP_MISSING")
        host.runOnUiThread{
            val service=SpotifyControls.connected ?: return@runOnUiThread call.reject("MEDIA_ACCESS")
            service.interact(call,item.activityInfo.packageName,request,{
                host.startActivity(Intent.makeMainActivity(component(item)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            },{
                host.startActivity(Intent(host,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT))
            })
        }
    }

    @Command
    fun media(call:Invoke){
        val args=call.getArgs()
        val item=launchers().singleOrNull{component(it).flattenToString()==args.optString("id")}
            ?:return call.reject("APP_MISSING")
        val pkg=item.activityInfo.packageName
        val video=args.optString("action")=="video"
        if(video && pkg!="com.google.android.youtube") return call.reject("APP_MISSING")
        val intent=if(video) Intent(Intent.ACTION_VIEW,Uri.parse("https://www.youtube.com/results?search_query="+Uri.encode(args.optString("query")))).setPackage(pkg)
                   else Intent.makeMainActivity(component(item))
        host.runOnUiThread{
            val service=SpotifyControls.connected ?: return@runOnUiThread call.reject("MEDIA_ACCESS")
            service.media(call,pkg){host.startActivity(intent)}
        }
    }

    private fun launchers()=launcherApps(host)
    private fun component(info:android.content.pm.ResolveInfo)=launcherComponent(info)
    @Command
    fun installed(call:Invoke){
        kotlin.concurrent.thread(name="TEC app index"){
            runCatching {
                val rows=org.json.JSONArray()
                for(entry in AppIndex.read(host)){
                    rows.put(org.json.JSONObject().put("name",entry.name)
                        .put("id",entry.component.flattenToString()))
                }
                JSObject().apply{put("apps",rows)}
            }.onSuccess{call.resolve(it)}.onFailure{call.reject("APP_CATALOG")}
        }
    }

    @Command
    fun appIcons(call: Invoke) {
        kotlin.concurrent.thread(name = "TEC launcher icons") {
            try {
                val icons = org.json.JSONObject()
                val pm = host.packageManager
                for (info in launchers().distinctBy { component(it) }) {
                    runCatching {
                        val icon = info.loadIcon(pm)
                        val bitmap = android.graphics.Bitmap.createBitmap(64, 64, android.graphics.Bitmap.Config.ARGB_8888)
                        try {
                            icon.setBounds(0, 0, 64, 64)
                            icon.draw(android.graphics.Canvas(bitmap))
                            val bytes = java.io.ByteArrayOutputStream()
                            if (bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, bytes)) {
                                icons.put(info.loadLabel(pm).toString(),
                                    android.util.Base64.encodeToString(bytes.toByteArray(), android.util.Base64.NO_WRAP))
                            }
                        } finally {
                            bitmap.recycle()
                        }
                    }
                }
                call.resolve(JSObject().apply { put("icons", icons) })
            } catch (e: Exception) {
                call.reject("Unable to load application icons.", e)
            }
        }
    }

    @Command
    fun launch(call: Invoke) {
        val args = call.getArgs()
        if(args.optString("target")=="transport"){
            if(sendMediaKey(host,args.optString("query"))) call.resolve(JSObject())
            else call.reject("MEDIA_MISSING")
            return
        }
        val intent = (if(args.optString("target")=="player")playbackIntent(args.optString("query"))
            else launchIntent(host,args.optString("target"),args.optString("query")))
            ?: return call.reject("APP_MISSING")
        host.runOnUiThread {
            try {
                val main=host as MainActivity
                if(main.compact) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                val before=main.pauseCount
                host.startActivity(intent)
                if(args.optString("target")!="app" || main.isInMultiWindowMode){
                    call.resolve(JSObject())
                } else {
                    main.window.decorView.postDelayed({
                        if(main.pauseCount==before && main.hasWindowFocus()) call.reject("APP_NOT_FOREGROUND")
                        else call.resolve(JSObject())
                    },1200)
                }
            } catch (e: Exception) {
                call.reject("No compatible app is installed for this action.", e)
            }
        }
    }

    @Command
    fun speak(call: Invoke) {
        host.runOnUiThread {
            if (tts == null) {
                tts = TextToSpeech(host.applicationContext) { status ->
                    ready = status == TextToSpeech.SUCCESS
                    read(call)
                }
            } else read(call)
        }
    }

    private fun read(call: Invoke) {
        val engine = tts
        if(ready && engine!=null && call.getArgs().optBoolean("listVoices")){
            val rows=org.json.JSONArray()
            engine.voices.orEmpty().filter{it.locale.language==language(call).take(2)}.sortedBy{it.name}.forEach {
                rows.put(org.json.JSONObject().put("id",it.name).put("local",!it.isNetworkConnectionRequired))
            }
            call.resolve(JSObject().apply{put("voices",rows)})
            return
        }
        val selected=call.getArgs().optString("voice")
        if (!ready || engine == null || engine.setLanguage(Locale.forLanguageTag(language(call))) < 0 ||
            (selected.isNotEmpty() && engine.voices.orEmpty().none{it.name==selected && it.locale.language==language(call).take(2) && engine.setVoice(it)==TextToSpeech.SUCCESS}) ||
            engine.setPitch(call.getArgs().optDouble("pitch",1.0).coerceIn(.7,1.3).toFloat()) == TextToSpeech.ERROR ||
            engine.setSpeechRate(call.getArgs().optDouble("rate",1.0).coerceIn(.7,1.3).toFloat()) == TextToSpeech.ERROR ||
            engine.speak(call.getArgs().optString("text"), TextToSpeech.QUEUE_FLUSH, null, "tec") == TextToSpeech.ERROR) {
            call.reject("Install a system voice for this language.")
        } else call.resolve(JSObject())
    }

    override fun onDestroy(activity: AppCompatActivity) {
        downloader?.destroy()
        downloader=null
        tts?.shutdown()
        tts = null
        ready = false
    }

    @Command
    fun identity(call: Invoke) {
        try {
            val alias = "tec.space"
            val store = java.security.KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
            val key = store.getKey(alias, null) ?: javax.crypto.KeyGenerator.getInstance("AES", "AndroidKeyStore").run {
                init(android.security.keystore.KeyGenParameterSpec.Builder(alias,
                    android.security.keystore.KeyProperties.PURPOSE_ENCRYPT or android.security.keystore.KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes("GCM").setEncryptionPaddings("NoPadding").build())
                generateKey()
            }
            val cipher = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding")
            val prefs = host.getSharedPreferences(alias, 0)
            val saved = prefs.getString("wrapped", null)
            val secret = if (saved == null) {
                val candidate = call.getArgs().getString("candidate")
                cipher.init(javax.crypto.Cipher.ENCRYPT_MODE, key)
                val bytes = cipher.iv + cipher.doFinal(candidate.toByteArray())
                check(prefs.edit().putString("wrapped", android.util.Base64.encodeToString(bytes, 2)).commit())
                candidate
            } else {
                val bytes = android.util.Base64.decode(saved, 2)
                cipher.init(javax.crypto.Cipher.DECRYPT_MODE, key, javax.crypto.spec.GCMParameterSpec(128, bytes, 0, 12))
                String(cipher.doFinal(bytes, 12, bytes.size - 12))
            }
            call.resolve(JSObject().apply { put("key", secret) })
        } catch (e: Exception) { call.reject("Cannot access Android Keystore.", e) }
    }

    private var multicast: android.net.wifi.WifiManager.MulticastLock? = null
    @Command
    fun localNetwork(call: Invoke) {
        val permission = "android.permission.ACCESS_LOCAL_NETWORK"
        if (android.os.Build.VERSION.SDK_INT >= 37 && host.checkSelfPermission(permission) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            host.runOnUiThread { host.requestPermissions(arrayOf(permission), 4819) }
            call.reject("Allow local network access, then retry.")
            return
        }
        if (call.getArgs().optBoolean("discover")) {
            val manager = host.applicationContext.getSystemService(android.content.Context.WIFI_SERVICE) as android.net.wifi.WifiManager
            val lock = multicast ?: manager.createMulticastLock("tec-discovery").also { multicast = it }
            lock.acquire()
            android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({ if (lock.isHeld) lock.release() }, 4500)
        }
        call.resolve(JSObject())
    }
    @Command
    fun scan(call: Invoke) {
        val intent = Intent(host, PairScanner::class.java)
            .putExtra("lang", language(call))
            .putExtra("cloud", call.getArgs().optBoolean("cloud"))
        host.runOnUiThread { startActivityForResult(call, intent, "scanned") }
    }

    @ActivityCallback
    fun scanned(call: Invoke, result: ActivityResult) {
        val raw = result.data?.getStringExtra("SCAN_RESULT")
        if (raw == null) call.reject("Scan cancelled.")
        else call.resolve(JSObject().apply { put("raw", raw) })
    }

    @Command
    fun pick(call: Invoke) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE)
        host.runOnUiThread { startActivityForResult(call, intent, "picked") }
    }

    @ActivityCallback
    fun picked(call: Invoke, result: ActivityResult) {
        val uri = result.data?.data ?: return call.reject("No file chosen.")
        Thread {
            try {
                val resolver = host.contentResolver
                val name = resolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                    if (it.moveToFirst()) it.getString(0) else null
                } ?: "file.bin"
                val bytes = java.io.ByteArrayOutputStream()
                resolver.openInputStream(uri)!!.use {
                    val buf = ByteArray(8192)
                    while (true) {
                        val n = it.read(buf)
                        if (n < 0) break
                        if (bytes.size() + n > 2097152) throw java.io.IOException()
                        bytes.write(buf, 0, n)
                    }
                }
                call.resolve(JSObject().apply {
                    put("name", name)
                    put("data", android.util.Base64.encodeToString(bytes.toByteArray(), 2))
                })
            } catch (e: Exception) { call.reject("Choose a readable file up to 2 MB.") }
        }.start()
    }

    @Command
    fun exportFile(call: Invoke) {
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/octet-stream")
            .addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE, call.getArgs().getString("name"))
        host.runOnUiThread { startActivityForResult(call, intent, "exported") }
    }

    @ActivityCallback
    fun exported(call: Invoke, result: ActivityResult) {
        val uri = result.data?.data ?: return call.reject("Save cancelled.")
        try {
            host.contentResolver.openOutputStream(uri)!!.use {
                it.write(android.util.Base64.decode(call.getArgs().getString("data"), 2))
            }
            call.resolve(JSObject())
        } catch (e: Exception) { call.reject("Cannot save this file.") }
    }

    @Command
    fun installUpdate(call: Invoke) {
        host.runOnUiThread {
            try {
                val file = java.io.File(host.cacheDir, "TEC-update.apk")
                val uri = androidx.core.content.FileProvider.getUriForFile(host, host.packageName + ".fileprovider", file)
                val intent = Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                host.startActivity(intent)
                call.resolve(JSObject())
            } catch (e: Exception) { call.reject("Could not open the Android installer.") }
        }
    }
}

internal fun launcherApps(host:android.content.Context)=host.packageManager.queryIntentActivities(
        Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER),0
    ).filter{it.activityInfo.exported && it.activityInfo.enabled && it.activityInfo.packageName!=host.packageName}
internal fun launcherComponent(info:android.content.pm.ResolveInfo)=android.content.ComponentName(info.activityInfo.packageName,info.activityInfo.name)

internal fun launchIntent(host:android.content.Context,target:String,raw:String):Intent? {
    val query = Uri.encode(raw)
    return when (target) {
        "app" -> {
            val component=android.content.ComponentName.unflattenFromString(raw) ?: return null
            if(component.packageName==host.packageName)return null
            val match=host.packageManager.queryIntentActivities(
                Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setPackage(component.packageName),0
            ).singleOrNull{it.activityInfo.exported && it.activityInfo.enabled && launcherComponent(it)==component}
                ?: return null
            // Use launcher task semantics and refresh Messenger's launcher alias.
            val pkg=match.activityInfo.packageName
            val launcher=if(pkg=="com.facebook.orca") host.packageManager.getLaunchIntentForPackage(pkg) else null
            (launcher ?: Intent.makeMainActivity(launcherComponent(match)))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
        }
        "site" -> {
            val site=Uri.parse(raw)
            if(site.host==null||site.toString()!="https://"+site.host)return null
            Intent(Intent.ACTION_VIEW,site)
        }
        "chrome" -> Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com/")).setPackage("com.android.chrome")
        "web" -> Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com/search?q=" + query))
        "youtube" -> Intent(Intent.ACTION_VIEW, Uri.parse("https://www.youtube.com/results?search_query=" + query))
        "calculator" -> Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_CALCULATOR)
        "settings" -> Intent(android.provider.Settings.ACTION_SETTINGS)
        else -> return null
    }
}

internal fun sendMediaKey(context: android.content.Context, action:String):Boolean {
    val key = when(action) {
        "resume" -> android.view.KeyEvent.KEYCODE_MEDIA_PLAY
        "pause" -> android.view.KeyEvent.KEYCODE_MEDIA_PAUSE
        "next" -> android.view.KeyEvent.KEYCODE_MEDIA_NEXT
        "previous" -> android.view.KeyEvent.KEYCODE_MEDIA_PREVIOUS
        else -> return false
    }
    return runCatching {
        val audio = context.getSystemService(android.media.AudioManager::class.java) ?: return false
        for (event in listOf(android.view.KeyEvent.ACTION_DOWN,android.view.KeyEvent.ACTION_UP))
            audio.dispatchMediaKeyEvent(android.view.KeyEvent(event,key))
    }.isSuccess
}

internal fun playbackIntent(name:String):Intent? {
    val pkg=when(name){
        "Spotify" -> "com.spotify.music"
        "YouTube Music" -> "com.google.android.apps.youtube.music"
        "Zing MP3" -> "com.zing.mp3"
        else -> return null
    }
    return Intent(android.provider.MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH)
        .setPackage(pkg).putExtra(android.app.SearchManager.QUERY,"")
}
