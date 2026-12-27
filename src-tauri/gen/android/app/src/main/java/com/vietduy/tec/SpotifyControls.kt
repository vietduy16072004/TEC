package com.vietduy.tec

import android.accessibilityservice.AccessibilityService
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import java.util.Locale

/** A single, short user-requested operation. No general click or screen export API. */
class SpotifyControls : AccessibilityService() {
    companion object {
        const val APP = "com.spotify.music"
        var connected: SpotifyControls? = null
            private set
    }
    private val handler = Handler(Looper.getMainLooper())
    private var active: Invoke? = null
    override fun onServiceConnected() { connected = this }
    override fun onAccessibilityEvent(event: AccessibilityEvent?) {}
    override fun onInterrupt() { finish("SPOTIFY_UNAVAILABLE") }
    override fun onDestroy() {
        if (connected === this) connected = null
        onInterrupt()
        super.onDestroy()
    }

    private fun finish(error: String? = null, already: Boolean = false) {
        val call = active ?: return
        active = null
        handler.removeCallbacksAndMessages(null)
        if (error != null) call.reject(error)
        else call.resolve(JSObject().apply { put("already", already) })
    }

    private fun nodes(root: AccessibilityNodeInfo): List<AccessibilityNodeInfo> {
        val queue = java.util.ArrayDeque<AccessibilityNodeInfo>()
        val result = mutableListOf<AccessibilityNodeInfo>()
        queue.add(root)
        while (queue.isNotEmpty() && result.size < 500) {
            val node = queue.removeFirst()
            if (node.packageName?.toString() != APP) continue
            result.add(node)
            for (i in 0 until node.childCount.coerceAtMost(128)) node.getChild(i)?.let { queue.add(it) }
        }
        return result.filter { it.isVisibleToUser }
    }

    private fun AccessibilityNodeInfo.id() = viewIdResourceName?.substringAfterLast('/') ?: ""
    private fun AccessibilityNodeInfo.labels() = listOfNotNull(contentDescription, text)
        .map { it.toString().lowercase(Locale.ROOT).trim() }.filter { it.isNotBlank() }
    private fun AccessibilityNodeInfo.clickable(): AccessibilityNodeInfo? {
        var node: AccessibilityNodeInfo? = this
        repeat(4) {
            val n = node ?: return null
            if (!n.isVisibleToUser || !n.isEnabled || n.packageName?.toString() != APP) return null
            if (n.isClickable) return n
            node = n.parent
        }
        return null
    }

    fun request(action: String, title: String, call: Invoke, launch: () -> Unit) {
        if (active != null) return call.reject("SPOTIFY_BUSY")
        if (action !in setOf("playlist","playList","resume","next","previous") ||
            title.length > 200 || (action == "playlist" && title.isBlank())) return call.reject("SPOTIFY_UNAVAILABLE")
        active = call
        val name = title.trim().lowercase(Locale.ROOT)
        val deadline = SystemClock.elapsedRealtime() + 9000
        var entered = false
        var library = false
        var selected = false
        var expanded = false
        var prior: Pair<String,Int>? = null
        fun tick() {
            if (active !== call) return
            fun later(delay: Long = 300) { handler.postDelayed({ tick() }, delay) }
            if (SystemClock.elapsedRealtime() >= deadline) return finish(if(name.isNotEmpty() && !selected) "PLAYLIST_MISSING" else "SPOTIFY_UNAVAILABLE")
            try {
                val root = rootInActiveWindow
                if (root?.packageName?.toString() != APP) {
                    if (entered) return finish("SPOTIFY_UNAVAILABLE")
                    return later()
                }
                entered = true
                val all = nodes(root)
                fun click(n: AccessibilityNodeInfo) = n.packageName?.toString() == APP &&
                    n.refresh() && n.isVisibleToUser && n.isEnabled && n.performAction(AccessibilityNodeInfo.ACTION_CLICK)
                fun hits(test:(AccessibilityNodeInfo)->Boolean) =
                    all.filter(test).mapNotNull { it.clickable() }.distinct()
                val isList = action=="playlist" || action=="playList"
                val header = all.any { it.labels().any { s -> s==name } &&
                    (it.id().contains("header") || it.id().contains("toolbar") ||
                     (android.os.Build.VERSION.SDK_INT>=28 && it.isHeading)) }
                if (isList && name.isNotEmpty() && !header && !selected) {
                    val rows = hits { n -> n.labels().any { SpotifyMatch.row(it,name) } ||
                        (name in n.labels() && n.parent?.let { p ->
                            p.childCount <= 8 && (0 until p.childCount).any { i ->
                                p.getChild(i)?.labels()?.any { it.startsWith("playlist •") || it.startsWith("danh sách phát •") } == true
                            }
                        } == true) }
                    if (rows.size>1) return finish("PLAYLIST_DUPLICATE")
                    if (rows.size==1 && click(rows.single())) {
                        selected = true
                        if (action=="playlist") return finish()
                        return later(650)
                    }
                    if (!library) {
                        val tab=hits { n -> n.labels().any { it in setOf("your library","thư viện","thư viện của bạn") } }.singleOrNull()
                        if (tab!=null && click(tab)) { library=true; return later(600) }
                    }
                    return later()
                }
                if (action=="playlist") return finish()
                if (isList && name.isNotEmpty() && !header && all.none { name in it.labels() }) return later()
                val controls = all.mapNotNull { n ->
                    val id = n.id()
                    val labels = n.labels()
                    val player = id.contains("now_playing") || id.contains("play_pause") ||
                        id.contains("playpause") || id.contains("mini_player") || id.contains("player_controls")
                    val playlist = !player && (id.contains("play_button") || id.contains("playbutton") ||
                        id.contains("header_play") || id.contains("play_fab") ||
                        (name.isNotEmpty() && labels.any { it=="play $name" || it=="phát $name" }))
                    val op = SpotifyMatch.control(action,labels,player,playlist,name) ?: return@mapNotNull null
                    n.clickable()?.let { it to op }
                }.distinct()
                if (controls.size>1) return finish("PLAYER_AMBIGUOUS")
                if (controls.isEmpty()) {
                    if (!isList && !expanded) {
                        val mini=hits { it.id() in setOf("now_playing_bar","now_playing_bar_layout","mini_player","now_playing_bar_container") }.singleOrNull()
                        if (mini!=null && click(mini)) {expanded=true;return later(600)}
                    }
                    return later()
                }
                val (button, play) = controls.single()
                if (!play) return finish(already=true)
                if (action=="previous") {
                    val track=all.firstOrNull { it.id() in setOf("track_title","now_playing_track_title","now_playing_title","track_name") }?.text?.toString()
                    val seconds=all.filter { it.id().contains("elapsed") || it.id().contains("position") }
                        .firstNotNullOfOrNull { SpotifyMatch.seconds(it.text?.toString()) }
                    val old=prior
                    if (old!=null) {
                        if (track==old.first && seconds!=null && seconds<=1 && old.second>3 && !click(button)) return finish("PLAYER_DISABLED")
                        return finish()
                    }
                    if (!track.isNullOrBlank() && seconds!=null && seconds>3) prior=track to seconds
                }
                if (!click(button)) return finish("PLAYER_DISABLED")
                if (prior!=null) return later(750)
                finish()
            } catch (_:Exception) {finish("SPOTIFY_UNAVAILABLE")}
        }
        try { launch(); handler.postDelayed({ tick() },450) }
        catch (_:Exception) {finish("SPOTIFY_UNAVAILABLE")}
    }
}
