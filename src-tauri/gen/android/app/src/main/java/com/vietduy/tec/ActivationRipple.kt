package com.vietduy.tec

import android.content.Context
import android.graphics.*
import android.view.View

/** One pass, independent of WebView startup and speech callbacks. */
internal class ActivationRipple(context:Context):View(context){
    private val brush=Paint(Paint.ANTI_ALIAS_FLAG).apply{style=Paint.Style.STROKE}
    private var last=0L
    private var elapsed=0L
    init {
        importantForAccessibility=IMPORTANT_FOR_ACCESSIBILITY_NO
        visibility=INVISIBLE
    }
    override fun onSizeChanged(w:Int,h:Int,oldw:Int,oldh:Int){
        if(w>0 && h>0)brush.shader=LinearGradient(0f,h.toFloat(),w.toFloat(),0f,
            intArrayOf(0xff27edff.toInt(),0xff6695ff.toInt(),0xffca88ff.toInt()),null,Shader.TileMode.CLAMP)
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
        val t=elapsed/920f
        if(t>=1f){stop();return}
        val radius=(.04f+1.12f*t)*kotlin.math.hypot(width.toFloat(),height.toFloat())
        val density=resources.displayMetrics.density
        val fade=minOf(1f,(1f-t)*4)
        for(i in 0..2){
            val r=radius-i*17*density
            if(r<=0)continue
            brush.strokeWidth=(19-i*4)*density
            brush.alpha=(fade*(32-7*i)).toInt()
            canvas.drawCircle(width.toFloat(),height.toFloat(),r,brush)
            brush.strokeWidth=(2.3f-.5f*i)*density
            brush.alpha=(fade*(185-48*i)).toInt()
            canvas.drawCircle(width.toFloat(),height.toFloat(),r,brush)
        }
        postInvalidateOnAnimation()
    }
}
