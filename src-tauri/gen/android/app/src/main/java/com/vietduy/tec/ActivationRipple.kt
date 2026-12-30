package com.vietduy.tec

import android.content.Context
import android.graphics.*
import android.view.View

/** One pass, independent of WebView startup and speech callbacks. */
internal class ActivationRipple(context:Context):View(context){
    // Move a soft light/shadow front across the display without sampling other apps.
    private val brush = Paint(Paint.ANTI_ALIAS_FLAG)
    private val transform = Matrix()
    private var radius = 0f
    private var last=0L
    private var elapsed=0L
    init {
        importantForAccessibility=IMPORTANT_FOR_ACCESSIBILITY_NO
        visibility=INVISIBLE
    }
    override fun onSizeChanged(w:Int,h:Int,oldw:Int,oldh:Int){
        if(w<=0 || h<=0)return
        // A distant centre keeps the front nearly vertical, with a slight bow at mid-screen.
        radius = maxOf(w,h)*1.85f
        val band=w*.34f/radius
        brush.shader=RadialGradient(0f,0f,radius,
            intArrayOf(0x00100b30,0x00100b30,0x19101838,0x255341ae,
                0x19a7ceff,0x41edffff,0x26469aff,0x1647ffbf,0x0047ffbf),
            floatArrayOf(0f,1f-band*2f,1f-band*1.62f,1f-band*1.42f,
                1f-band*1.18f,1f-band,1f-band*.87f,1f-band*.56f,1f),Shader.TileMode.CLAMP)
    }
    fun play(){
        if(android.os.Build.VERSION.SDK_INT>=26 && !android.animation.ValueAnimator.areAnimatorsEnabled())return
        elapsed=0
        last=0
        visibility=VISIBLE
        postInvalidateOnAnimation()
    }
    fun stop(){visibility=INVISIBLE}
    override fun onDraw(canvas:Canvas){
        val now=android.os.SystemClock.uptimeMillis()
        // Do not skip the whole wave on a cold start.
        if(last!=0L)elapsed+=(now-last).coerceAtMost(85)
        last=now
        val t=elapsed/880f
        if(t>=1f || radius<=0f){stop();return}
        val progress=t*(1.3f-.3f*t)
        val front=width*(1.22f-1.68f*progress)
        transform.setTranslate(front+radius-width*.34f,height*.5f)
        brush.shader.setLocalMatrix(transform)
        brush.alpha=(255*minOf(1f,t*7f,(1f-t)*4f)).toInt()
        canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat(), brush)
        postInvalidateOnAnimation()
    }
}
