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

    private fun language(call: Invoke) =
        if (call.getArgs().optString("lang") == "vi") "vi-VN" else "en-US"

    @Command
    fun voice(call:Invoke){
        val op=call.getArgs().optString("op")
        host.runOnUiThread {
            try {
                if(op=="start")tts?.stop()
                call.resolve((host as MainActivity).speech.command(op,language(call)))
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
            if(call.getArgs().optBoolean("settings")){
                val roles=if(android.os.Build.VERSION.SDK_INT>=29)host.getSystemService(android.app.role.RoleManager::class.java) else null
                val intent=if(android.os.Build.VERSION.SDK_INT>=29 && roles!=null && roles.isRoleAvailable(android.app.role.RoleManager.ROLE_ASSISTANT) && !roles.isRoleHeld(android.app.role.RoleManager.ROLE_ASSISTANT))
                    roles.createRequestRoleIntent(android.app.role.RoleManager.ROLE_ASSISTANT)
                else Intent(android.provider.Settings.ACTION_VOICE_INPUT_SETTINGS)
                try{host.startActivity(intent)}
                catch(e:Exception){
                    try{host.startActivity(Intent(android.provider.Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS))}
                    catch(e:Exception){call.reject("Open Android settings → Default apps");return@runOnUiThread}
                }
            }
            val requested=main.assistRequested
            main.assistRequested=false
            call.resolve(JSObject().apply{put("requested",requested)})
        }
    }
    @Command
    fun spotify(call: Invoke) {
        val args = call.getArgs()
        host.runOnUiThread {
            try {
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

    private fun launchers()=host.packageManager.queryIntentActivities(
        Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER),0
    ).filter{it.activityInfo.exported && it.activityInfo.enabled && it.activityInfo.packageName!=host.packageName}
    private fun component(info:android.content.pm.ResolveInfo)=android.content.ComponentName(info.activityInfo.packageName,info.activityInfo.name)
    @Command
    fun installed(call:Invoke){
        val rows=org.json.JSONArray()
        for(info in launchers().distinctBy{component(it)}){
            rows.put(org.json.JSONObject().apply{
                put("name",info.loadLabel(host.packageManager).toString())
                put("id",component(info).flattenToString())
            })
        }
        call.resolve(JSObject().apply{put("apps",rows)})
    }

    @Command
    fun launch(call: Invoke) {
        val args = call.getArgs()
        val query = Uri.encode(args.optString("query"))
        val intent = when (args.optString("target")) {
            "app" -> {
                val match=launchers().find{component(it).flattenToString()==args.optString("query")}
                    ?: return call.reject("APP_MISSING")
                Intent.makeMainActivity(component(match))
            }
            "chrome" -> Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com/")).setPackage("com.android.chrome")
            "web" -> Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com/search?q=" + query))
            "youtube" -> Intent(Intent.ACTION_VIEW, Uri.parse("https://www.youtube.com/results?search_query=" + query))
            "calculator" -> Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_CALCULATOR)
            "settings" -> Intent(android.provider.Settings.ACTION_SETTINGS)
            else -> return call.reject("Unsupported Android action.")
        }
        host.runOnUiThread {
            try {
                host.startActivity(intent)
                call.resolve(JSObject())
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
        if (!ready || engine == null || engine.setLanguage(Locale.forLanguageTag(language(call))) < 0 ||
            engine.speak(call.getArgs().optString("text"), TextToSpeech.QUEUE_FLUSH, null, "tec") == TextToSpeech.ERROR) {
            call.reject("Install a system voice for this language.")
        } else call.resolve(JSObject())
    }

    override fun onDestroy(activity: AppCompatActivity) {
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
