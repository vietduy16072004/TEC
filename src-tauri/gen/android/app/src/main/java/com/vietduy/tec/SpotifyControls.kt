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
    private fun apexPackages()=launcherApps(this).filter {
        it.loadLabel(packageManager).toString().trim().equals("Apexbolt",true) ||
            packageManager.getApplicationLabel(it.activityInfo.applicationInfo).toString().trim().equals("Apexbolt",true)
    }.map{it.activityInfo.packageName}.distinct()
    override fun onServiceConnected() {
        connected = this
        apexPackages().takeIf{it.isNotEmpty()}?.let{pkg->
            serviceInfo=serviceInfo.apply{packageNames=(packageNames.orEmpty().toList()+pkg).distinct().toTypedArray()}
        }
    }
    override fun onAccessibilityEvent(event: AccessibilityEvent?) {}
    override fun onInterrupt() { finish("SPOTIFY_UNAVAILABLE") }
    override fun onDestroy() {
        if (connected === this) connected = null
        onInterrupt()
        super.onDestroy()
    }

    private fun finish(error: String? = null, already: Boolean = false, selector:String="") {
        val call = active ?: return
        active = null
        handler.removeCallbacksAndMessages(null)
        if (error != null) call.reject(error)
        else call.resolve(JSObject().apply { put("already", already);put("selector",selector) })
    }

    private fun nodes(root: AccessibilityNodeInfo, pkg:String=APP): List<AccessibilityNodeInfo> {
        val queue = java.util.ArrayDeque<AccessibilityNodeInfo>()
        val result = mutableListOf<AccessibilityNodeInfo>()
        queue.add(root)
        while (queue.isNotEmpty() && result.size < 900) {
            val node = queue.removeFirst()
            if (node.packageName?.toString() != pkg) continue
            result.add(node)
            for (i in 0 until node.childCount.coerceAtMost(128)) node.getChild(i)?.let { queue.add(it) }
        }
        return result.filter { it.isVisibleToUser }
    }

    private fun AccessibilityNodeInfo.id() = viewIdResourceName?.substringAfterLast('/') ?: ""
    private fun AccessibilityNodeInfo.labels() = listOfNotNull(contentDescription, text)
        .map { it.toString().lowercase(Locale.ROOT).trim() }.filter { it.isNotBlank() }
    private fun AccessibilityNodeInfo.clickable(pkg:String=APP): AccessibilityNodeInfo? {
        var node: AccessibilityNodeInfo? = this
        repeat(4) {
            val n = node ?: return null
            if (!n.isVisibleToUser || !n.isEnabled || n.packageName?.toString() != pkg) return null
            if (n.isClickable) return n
            node = n.parent
        }
        return null
    }

    // Read the foreground app after the assistant window yields focus.
    private fun selectionPackage(chat:Boolean, app:String):String? = when {
        !chat && app=="youtube" -> "com.google.android.youtube"
        chat && app=="messenger" -> "com.facebook.orca"
        chat && app=="zalo" -> "com.zing.zalo"
        chat && app=="ab" -> apexPackages().singleOrNull()
        else -> null
    }
    fun selectionIntent(chat:Boolean, app:String)=selectionPackage(chat,app)?.let {
        pkg ->
        val launcher=launcherApps(this).firstOrNull{it.activityInfo.packageName==pkg}
        launcher?.let{android.content.Intent.makeMainActivity(launcherComponent(it))}
            ?: packageManager.getLaunchIntentForPackage(pkg)
    }

    fun selectVisible(chat:Boolean,requested:String,position:Int,contact:String,launch:Boolean,
                      valid:()->Boolean,done:(Boolean)->Unit){
        val guard=getSystemService(android.app.KeyguardManager::class.java)
        val expected=selectionPackage(chat,requested)
        if((launch || requested.isNotEmpty()) && expected==null)return done(false)
        val wanted=VisibleContent.key(contact)
        if(contact.isNotBlank() && wanted.isBlank())return done(false)
        val seen=mutableSetOf<String>()
        val candidates=mutableMapOf<String,Int>()
        var returning:String?=null
        var rewind=chat
        var previous:List<String>?=null
        var steps=0
        val expires=SystemClock.elapsedRealtime()+18000
        val backward=AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
        val forward=AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
        var originalWindow:Int?=null
        var pages=0
        var retries=0
        fun allowed()=valid() && connected===this && active==null && !guard.isDeviceLocked && !guard.isKeyguardLocked
        fun foreground():AccessibilityNodeInfo? {
            val current=rootInActiveWindow
            if(current!=null && current.packageName?.toString()!=packageName)return current
            return windows.sortedByDescending{it.layer}.firstNotNullOfOrNull{window->
                if(window.type!=android.view.accessibility.AccessibilityWindowInfo.TYPE_APPLICATION)null
                else window.root?.takeUnless{it.packageName?.toString()==packageName}
            }
        }
        fun attempt(){
            if(!allowed())return
            val result=runCatching{
                val root=foreground() ?: return@runCatching "retry"
                val pkg=root.packageName?.toString()?:return@runCatching "retry"
                if(originalWindow!=null && originalWindow!=root.windowId)return@runCatching "missing"
                if(expected!=null && expected!=pkg)
                    return@runCatching if(launch && originalWindow==null)"retry" else "missing"
                if(chat){
                    if(pkg!="com.facebook.orca" && pkg!="com.zing.zalo" && pkg !in apexPackages())return@runCatching "missing"
                }else if(pkg!="com.android.chrome" && pkg!="com.google.android.youtube")return@runCatching "missing"
                val visible=nodes(root,pkg).filter{!it.isPassword && it.isEnabled}
                if(chat && visible.any{it.isVisibleToUser && it.isEditable && it.box().top>resources.displayMetrics.heightPixels*.55})
                    return@runCatching "missing"
                val rows=selectionRows(visible.filter{it.isVisibleToUser},chat,pkg)
                if(rows.isEmpty() && retries< (if(launch && originalWindow==null) 12 else 2))return@runCatching "retry"
                if(originalWindow==null){timing("target-observed");originalWindow=root.windowId}
                val list=rows.firstOrNull()?.let{row->
                    generateSequence(row.node.parent){it.parent}.take(12).firstOrNull{
                        it.isScrollable && it.packageName?.toString()==pkg && it.box().height()>it.box().width()/2
                    }
                } ?: visible.filter{it.isScrollable && it.box().height()>resources.displayMetrics.heightPixels*.42}
                    .maxByOrNull{it.box().height()}
                val snapshot=rows.map{it.identity+it.bounds.toShortString()}
                fun scroll(action:Int):Boolean{
                    if(list==null || !allowed() || foreground()?.windowId!=root.windowId ||
                        list.actionList.none{it.id==action})return false
                    previous=snapshot
                    return list.performAction(action)
                }
                if(previous==snapshot && snapshot.isNotEmpty() && retries<1)return@runCatching "retry"
                if(rewind){
                    if(previous!=snapshot && scroll(backward))return@runCatching "scroll"
                    rewind=false
                    previous=null
                }
                if(rows.isEmpty()){
                    if(pkg=="com.google.android.youtube" && pages<3 && scroll(forward))return@runCatching "scroll"
                    return@runCatching "missing"
                }
                val named=wanted.isNotEmpty()
                val matches=if(named)rows.filter{VisibleContent.key(it.title)==wanted} else emptyList()
                if(matches.size>1)return@runCatching "missing"
                val index=when{
                    !named && (!chat || pages==0 && position<=rows.size)->rows.getOrNull(position-1)
                    !named -> rows.firstOrNull{seen.add(it.identity) && seen.size==position}
                    matches.isNotEmpty()->matches.single()
                    returning!=null->rows.singleOrNull{it.identity==returning}
                    else->null
                }
                if(!allowed() || foreground()?.windowId!=root.windowId)return@runCatching "missing"
                if(index!=null){
                    val n=index.node
                    if(!n.refresh() || n.box()!=index.bounds || !n.isVisibleToUser || !n.isEnabled ||
                        n.packageName?.toString()!=pkg || n.labels()!=index.labels)return@runCatching "missing"
                    if(contact.isNotBlank()){
                        val fresh=selectionRows(nodes(root,pkg).filter{it.isVisibleToUser && !it.isPassword && it.isEnabled},true,pkg)
                            .singleOrNull{it.identity==index.identity && VisibleContent.score(it.title,wanted)>0}
                        if(fresh==null || fresh.node!=n || fresh.bounds!=index.bounds)return@runCatching "missing"
                    }
                    return@runCatching if(n.performAction(AccessibilityNodeInfo.ACTION_CLICK))"clicked" else "missing"
                }
                if(!chat)return@runCatching "missing"
                if(returning!=null){
                    return@runCatching if(previous!=snapshot && scroll(backward))"scroll" else "missing"
                }
                if(named){
                    val weak=rows.filter{VisibleContent.score(it.title,wanted)>0}
                    if(weak.distinctBy{it.identity}.size!=weak.size)return@runCatching "missing"
                    for(row in weak)candidates[row.identity]=VisibleContent.score(row.title,wanted)
                }
                if(previous!=snapshot && scroll(forward))return@runCatching "scroll"
                val best=candidates.values.maxOrNull()?:return@runCatching "missing"
                returning=candidates.filterValues{it==best}.keys.singleOrNull()?:return@runCatching "missing"
                previous=null
                "resolve"
            }.getOrDefault("missing")
            when {
                ++steps>72 || SystemClock.elapsedRealtime()>expires->done(result=="clicked")
                result=="resolve"->handler.post{attempt()}
                result=="scroll"->{if(!rewind)pages++;retries=0;handler.postDelayed({attempt()},285)}
                result=="retry" && retries++<24->handler.postDelayed({attempt()},165)
                else->done(result=="clicked")
            }
        }
        if(position in 1..99 && contact.length<=128)attempt() else done(false)
    }

    private fun AccessibilityNodeInfo.box()=android.graphics.Rect().also{getBoundsInScreen(it)}
    private data class Row(val node:AccessibilityNodeInfo,val bounds:android.graphics.Rect,
        val labels:List<String>,val title:String,val identity:String)
    private fun selectionRows(visible:List<AccessibilityNodeInfo>,chat:Boolean,pkg:String):List<Row>{
        val screen=resources.displayMetrics
        val filters=Regex("""^(tất cả|chưa đọc|nhóm|all|unread|groups)(?:,|$)""")
        val below=if(chat)visible.filter{it.labels().any(filters::containsMatchIn) && it.box().bottom<screen.heightPixels*.65}
            .maxOfOrNull{it.box().bottom}?:0 else 0
        val video=Regex("""lượt xem|views?\b|\b\d+(?:[.,]\d+)?\s*(?:tr|n|nghìn|triệu|tỷ)\b.*\b(?:năm|tháng|tuần|ngày|giờ) trước|phút.*giây|video renderer|video_title|video_thumbnail""")
        val duration=Regex("""\b\d{1,2}:\d{2}\b|\b\d+ (?:minutes?|seconds?|phút|giây)\b""")
        val stamp=Regex("""\b\d{1,2}:\d{2}\b|\b(?:th ?[2-7]|cn|mon|tue|wed|thu|fri|sat|sun|yesterday|hôm qua|\d+ ?(?:phút|giờ|min|hours?|m|h|d))\b|(?:bạn|you):|thread_item|conversation_item|chat_row|conversation_name|chat_time|\b(?:vừa xong|hôm nay|thứ [2-7]|chủ nhật|\d+/\d+)\b""")
        val blocked=if(chat)Regex("""^(?:thêm tin|meta ai|new message|tin nhắn mới)$""")
            else Regex("""sponsored|được tài trợ|quảng cáo|advertisement|\bad\b|^shorts\b|^install\b|^cài đặt\b|ad_slot|promoted_video|ad_badge""")
        // Compose and Flutter may expose a single combined description or separate siblings.
        val labels=visible.mapNotNull{n->
            val label=n.labels().joinToString(" ")
            if(label.isBlank() && n.id().isBlank())null else n.box() to ("$label "+n.id())
        }
        val metadata=Regex("""(?:\d+\s*(?:năm|tháng|tuần|ngày|giờ) trước|\d+\s*(?:years?|months?|weeks?|days?|hours?) ago)""")
        val candidates=visible.mapNotNull { button ->
            if((!button.isClickable && button.actionList.none{it.id==AccessibilityNodeInfo.ACTION_CLICK}) || button.id() in setOf("player_overlays","menu","overflow_button"))return@mapNotNull null
            val bounds=button.box()
            if(bounds.isEmpty || bounds.top<below || bounds.height()>screen.heightPixels*.78)return@mapNotNull null
            if(chat && (bounds.width()<screen.widthPixels*.5 || bounds.height()>screen.heightPixels*.2))return@mapNotNull null
            val parts=labels.filter{!it.first.isEmpty && (bounds.contains(it.first) || (it.first.width()<=bounds.width() && bounds.contains(it.first.centerX(),it.first.centerY())))}.map{it.second.trim()}
            if(parts.any(blocked::containsMatchIn))return@mapNotNull null
            if(!chat && generateSequence(button.parent){it.parent}.take(3).takeWhile{
                it.box().height()<=screen.heightPixels*.78 && !it.isScrollable
            }.any{parent->blocked.containsMatchIn(parent.id()) || parent.labels().any(blocked::containsMatchIn)})
                return@mapNotNull null
            val text=parts.joinToString(" ")
            if(chat){
                if(!stamp.containsMatchIn(text) || text.none(Char::isLetter) ||
                    bounds.height()<screen.density*34 || parts.any{it.contains("message_bubble")})return@mapNotNull null
            }else if(pkg=="com.android.chrome"){
                if(!duration.containsMatchIn(text) || !Regex("youtube|video").containsMatchIn(text))return@mapNotNull null
            }else{
                if(bounds.width()<screen.widthPixels*.30)return@mapNotNull null
                // Some localized YouTube cards expose the title and age, but no duration.
                val card=bounds.width()>=screen.widthPixels*.72 && bounds.height()>=bounds.width()*.45 &&
                    bounds.height()<=bounds.width()*1.3 && metadata.containsMatchIn(text) && text.length>=24
                // Home often separates the thumbnail, badge and clickable title.
                val adjacent=labels.filter{(box,_)->box.centerX() in bounds.left..bounds.right &&
                    box.top in bounds.bottom..(bounds.bottom+bounds.width()/9)}
                if(bounds.height()>=bounds.width()*.4 && adjacent.any{blocked.containsMatchIn(it.second)})return@mapNotNull null
                val mix=parts.any(VisibleContent::isPlaylist) ||
                    (bounds.width()>=screen.widthPixels*.5 && button.id() in setOf("playlist_title","playlist_thumbnail","mix_title")) ||
                    (bounds.width()>=screen.widthPixels*.72 && bounds.height()>=bounds.width()*.4 && bounds.height()<=bounds.width()*.7 &&
                        adjacent.any{(_,label)->VisibleContent.isPlaylist(label)})
                if(!mix && !card && !duration.containsMatchIn(text) && !video.containsMatchIn(text))return@mapNotNull null
            }
            // Prefer the inbox title line over avatar descriptions, timestamps and previews.
            val heading=if(chat) visible.asSequence().filter{child->
                val box=child.box()
                child!=button && bounds.contains(box) && box.centerY()<=bounds.centerY() &&
                    box.left>=bounds.left+bounds.width()/9 && box.left<bounds.left+bounds.width()*2/3
            }.sortedBy{it.box().top}.mapNotNull{child->
                child.labels().firstOrNull{it.any(Char::isLetter) && !stamp.containsMatchIn(it)}
            }.firstOrNull() else null
            val title=VisibleContent.title(heading ?: button.labels().firstOrNull().orEmpty())
            Row(button,bounds,button.labels(),title,text)
        }.sortedWith(compareBy({it.bounds.top},{it.bounds.left},{it.bounds.height()}))
        return candidates.distinctBy{it.bounds}
    }

    fun interact(call:Invoke,pkg:String,request:org.json.JSONObject,launch:()->Unit,back:()->Unit){
        if(active!=null)return call.reject("SPOTIFY_BUSY")
        active=call
        val task=UiTask(pkg,request)
        val deadline=SystemClock.elapsedRealtime()+5500
        var dispatched=false
        val vision=request.optBoolean("vision")
        var pendingWords:Frame?=null
        var window=-1
        fun abort(){
            if(active!==call)return
            finish(if(dispatched)"LEFT_UI" else "OCR_UNAVAILABLE")
            runCatching{back()}
        }
        if(vision)handler.postDelayed({abort()},18000)
        fun tick(){
            if(active!==call)return
            try{
                val root=rootInActiveWindow
                if(root?.packageName?.toString()!=pkg){
                    if(!dispatched && SystemClock.elapsedRealtime()<deadline){
                        handler.postDelayed({tick()},250)
                        return
                    }
                    finish(if(dispatched)"LEFT_UI" else "NO_UI")
                }else{
                    val perform=!dispatched && !request.isNull("pick")
                    if(vision && pendingWords==null){
                        if(android.os.Build.VERSION.SDK_INT<34)return abort()
                        window=root.windowId
                        val bounds=android.graphics.Rect()
                        root.window?.getBoundsInScreen(bounds)
                        task.inspect(root,false)
                        readWindow(window,bounds){words->
                            if(active===call){
                                if(words==null)abort()
                                else {pendingWords=words;tick()}
                            }
                        }
                        return
                    }
                    if(vision && window!=root.windowId)return abort()
                    val result=task.inspect(root,perform,pendingWords)
                    pendingWords=null
                    if(perform){
                        dispatched=true
                        handler.postDelayed({tick()},700)
                        return
                    }
                    active=null
                    handler.removeCallbacksAndMessages(null)
                    call.resolve(result)
                }
            }catch(_:StaleControls){finish("BEFORE_STALE")}catch(_:Exception){finish(if(dispatched)"LEFT_UI" else "STALE_UI")}
            runCatching{back()}
        }
        try{launch();handler.postDelayed({tick()},750)}catch(_:Exception){finish("NO_UI")}
    }

    fun media(call:Invoke,pkg:String,launch:()->Unit){
        if(active!=null) return call.reject("SPOTIFY_BUSY")
        val args=call.getArgs()
        val op=args.optString("action")
        val hint=args.optString("hint")
        val query=args.optString("query").lowercase(Locale.ROOT).trim()
        val choices=when(op){
            "play" -> listOf("play","phát","resume","tiếp tục")
            "pause" -> listOf("pause","tạm dừng")
            "next" -> listOf("next video","next track","video tiếp theo","bài tiếp theo","tiếp theo","next")
            "previous" -> listOf("previous video","previous track","video trước","bài trước","trước","previous")
            "forward" -> listOf("skip forward 5 seconds","forward 5 seconds","tua tới 5 giây")
            "back" -> listOf("rewind 5 seconds","skip back 5 seconds","tua lùi 5 giây")
            "video" -> listOf("video:title")
            else -> return call.reject("MEDIA_MISSING")
        }
        active=call
        val deadline=SystemClock.elapsedRealtime()+8500
        var entered=false
        var revealed=false
        fun tick(){
            if(active!==call)return
            if(SystemClock.elapsedRealtime()>deadline)return finish("MEDIA_MISSING")
            fun later(){handler.postDelayed({tick()},400)}
            try{
                val root=rootInActiveWindow
                if(root?.packageName?.toString()!=pkg){
                    if(entered)return finish("MEDIA_MISSING")
                    return later()
                }
                entered=true
                val visible by lazy { nodes(root,pkg).filter{!it.isPassword && it.isEnabled} }
                fun click(n:AccessibilityNodeInfo)=n.refresh() && n.packageName?.toString()==pkg &&
                    n.isEnabled && n.isVisibleToUser && n.performAction(AccessibilityNodeInfo.ACTION_CLICK)
                val yt=pkg=="com.google.android.youtube"
                fun match(keys:List<String>, candidates:List<AccessibilityNodeInfo>)=candidates.mapNotNull{n->
                    if (!n.isVisibleToUser || !n.isEnabled || n.isPassword || n.packageName?.toString()!=pkg) return@mapNotNull null
                    val label=if(op=="video"){
                        if(!yt || n.className?.toString()?.contains("EditText")==true ||
                            n.labels().none{it.contains(query) && (it.contains("views")||it.contains("lượt xem")||n.id()=="title")})return@mapNotNull null
                        "video:title"
                    }else n.labels().firstOrNull{it in keys}?:return@mapNotNull null
                    if(!yt && label in listOf("next","previous","tiếp theo","trước") &&
                        !n.id().contains(Regex("player|media|track|exo_")))return@mapNotNull null
                    n.clickable(pkg)?.let{it to label}
                }.distinctBy{it.first}
                val cached=if(hint in choices){
                    val targets=if(op=="video") root.findAccessibilityNodeInfosByText(query) else root.findAccessibilityNodeInfosByText(hint)
                    match(listOf(hint),targets)
                }else emptyList()
                val hits=cached.ifEmpty{match(choices,visible)}
                if(hits.size>1)return finish("MEDIA_AMBIGUOUS")
                hits.singleOrNull()?.let{(node,label)->
                    if(click(node))return finish(selector=label)
                    return finish("MEDIA_MISSING")
                }
                if(yt && op in listOf("forward","back")){
                    val seek=visible.singleOrNull{it.className?.toString()=="android.widget.SeekBar" &&
                        it.rangeInfo!=null && it.actionList.contains(AccessibilityNodeInfo.AccessibilityAction.ACTION_SET_PROGRESS)}
                    if(seek!=null){
                        val range=seek.rangeInfo
                        val times=Regex("""(?<![0-9])(?:[0-9]+:)?[0-9]+:[0-5][0-9]""").findAll(seek.labels().joinToString(" ")).map{m->m.value.split(":").fold(0){s,v->60*s+v.toInt()}}.toList()
                        if(times.size>=2 && times[1]>0 && range.max>range.min && seek.refresh() && seek.packageName?.toString()==pkg){
                            val step=(range.max-range.min)*5/times[1]
                            val params=android.os.Bundle().apply{putFloat(AccessibilityNodeInfo.ACTION_ARGUMENT_PROGRESS_VALUE,(range.current+if(op=="back")-step else step).coerceIn(range.min,range.max))}
                            if(seek.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SET_PROGRESS.id,params))return finish(selector="seek:duration")
                        }
                    }
                }
                if(yt && op!="video" && !revealed){
                    val overlay=visible.singleOrNull{it.id()=="player_view" && it.isClickable}
                    if(overlay!=null) revealed=click(overlay)
                }
                later()
            }catch(_:Exception){finish("MEDIA_MISSING")}
        }
        try{launch();handler.postDelayed({tick()},550)}catch(_:Exception){finish("MEDIA_MISSING")}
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
