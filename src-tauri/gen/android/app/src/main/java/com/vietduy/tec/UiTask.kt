package com.vietduy.tec

import android.view.accessibility.AccessibilityNodeInfo as Node
import android.os.Bundle
import android.net.Uri
import app.tauri.plugin.JSObject
import org.json.JSONObject
import org.json.JSONArray

internal class StaleControls:Exception()
internal class UiTask(val pkg:String,val request:JSONObject){
    private val host=request.getString("name").takeIf{it.startsWith("https://")}?.removePrefix("https://")
    private data class Item(val role:String,val label:String,val node:Node)
    private var verified=false

    fun inspect(root:Node,perform:Boolean,frame:Frame?=null):JSObject {
        require(root.packageName?.toString()==pkg)
        val words=frame?.words.orEmpty()
        var origin=pkg
        if(host!=null){
            val bar=root.findAccessibilityNodeInfosByViewId("com.android.chrome:id/url_bar")
                .single{it.packageName?.toString()==pkg && it.isVisibleToUser && !it.isFocused}
            val address=bar.text?.toString()?:error("No address")
            val url=Uri.parse(if(address.contains("://"))address else "https://$address")
            require(url.scheme=="https" && url.host==host && url.port==-1)
            origin=host+"|"+address
        }
        val visible=mutableListOf<VisualWord>()
        val queue=java.util.ArrayDeque<Pair<Node,Boolean>>()
        queue.add(root to (host==null))
        val items=mutableListOf<Item>()
        var count=0
        while(queue.isNotEmpty() && count++<900 && items.size<150){
            val (n,parent)=queue.removeFirst()
            if(n.packageName?.toString()!=pkg || n.isPassword)continue
            val inside=parent||n.className?.toString()=="android.webkit.WebView"
            for(i in 0 until n.childCount.coerceAtMost(128))n.getChild(i)?.let{queue.add(it to inside)}
            if(!inside || !n.isVisibleToUser || !n.isEnabled)continue
            val area=android.graphics.Rect().also{n.getBoundsInScreen(it)}
            if((host==null && n==root)||n.className?.toString()=="android.webkit.WebView")visible.addAll(words.filter{area.contains(it.x,it.y)})
            if(n.isScrollable){
                if(n.actionList.any{it.id==Node.ACTION_SCROLL_FORWARD})items.add(Item("scroll","Scroll down",n))
                if(n.actionList.any{it.id==Node.ACTION_SCROLL_BACKWARD})items.add(Item("scroll","Scroll up",n))
            }
            var role=when{
                n.isEditable -> "input"
                n.isClickable && n.isCheckable -> "toggle"
                n.isClickable -> "button"
                else -> continue
            }
            var label=(if(n.isEditable) n.contentDescription ?: (if(android.os.Build.VERSION.SDK_INT>=26)n.hintText else null) ?: n.viewIdResourceName?.substringAfterLast('/')
                else n.contentDescription ?: n.text)?.toString()?.trim().orEmpty()
            if(label.isEmpty()&&role=="button"&&frame!=null){
                label=words.filter{area.contains(it.x,it.y)}.joinToString(" "){it.label}
                if(label.isBlank() && !area.isEmpty && frame.bounds.contains(area.centerX(),area.centerY())){
                    val x=(area.centerX()-frame.bounds.left)*1000/frame.bounds.width()
                    val y=(area.centerY()-frame.bounds.top)*1000/frame.bounds.height()
                    label="Icon [$x,$y]"
                }
                role="visual"
            }
            if(label.length in 1..120)items.add(Item(role,label,n))
        }
        val rows=JSONArray()
        items.forEach{rows.put(JSONObject().put("role",it.role).put("label",it.label))}
        val fingerprint=android.util.Base64.encodeToString(java.security.MessageDigest.getInstance("SHA-256").digest(rows.toString().toByteArray()),android.util.Base64.NO_WRAP)
        val scope="$origin|$fingerprint"
        if(perform){
            if(request.getString("scope")!=scope)throw StaleControls()
            val pick=request.getJSONObject("pick")
            val item=items.single{it.role==pick.getString("role")&&it.label==pick.getString("label")}
            val n=item.node
            require(n.refresh() && n.isVisibleToUser && n.isEnabled && !n.isPassword && n.packageName?.toString()==pkg)
            if(item.role=="scroll"){
                require(n.performAction(if(item.label=="Scroll down")Node.ACTION_SCROLL_FORWARD else Node.ACTION_SCROLL_BACKWARD))
            }else if(item.role=="input"){
                val text=request.getString("value")
                require(n.isEditable && n.performAction(Node.ACTION_SET_TEXT,Bundle().apply{putCharSequence(Node.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,text)}))
                verified=n.refresh() && n.text?.toString()==text
            }else{
                val old=n.isChecked
                require(n.performAction(Node.ACTION_CLICK))
                verified=item.role=="toggle" && n.refresh() && n.isChecked!=old
            }
        }
        return JSObject().apply{put("image",frame?.image.orEmpty());put("visual",visible.take(200).joinToString(" "){it.label});put("scope",scope);put("controls",rows);put("verified",verified)}
    }
}
