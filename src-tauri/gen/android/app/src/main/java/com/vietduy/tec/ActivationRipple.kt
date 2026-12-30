package com.vietduy.tec

import android.content.Context
import android.graphics.*
import android.view.View

/** One pass, independent of WebView startup and speech callbacks. */
internal class ActivationRipple(context:Context):View(context){
    // Move a soft light/shadow front across the display without sampling other apps.
    private val brush = Paint(Paint.ANTI_ALIAS_FLAG)
    private val transform = Matrix()
    private var diagonal = 0f
    private var last=0L
    private var elapsed=0L
    init {
        importantForAccessibility=IMPORTANT_FOR_ACCESSIBILITY_NO
        visibility=INVISIBLE
    }
    override fun onSizeChanged(w:Int,h:Int,oldw:Int,oldh:Int){
        diagonal = kotlin.math.hypot(w.toFloat(), h.toFloat())
        if (diagonal <= 0f) return
        brush.shader = RadialGradient(0f, 0f, diagonal,
            intArrayOf(0x00000000, 0x00000000, 0x2117233b, 0x08336aaa,
                0x3bcaf9ff, 0x15c4bbff, 0x00c4bbff),
            floatArrayOf(0f, .56f, .71f, .79f, .84f, .90f, 1f), Shader.TileMode.CLAMP)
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
        val t = elapsed / 560f
        if (t >= 1f || diagonal <= 0f) { stop(); return }
        val scale = .16f + 1.45f * (1f - (1f - t) * (1f - t))
        transform.setScale(scale, scale)
        transform.postTranslate(width.toFloat(), height.toFloat())
        brush.shader.setLocalMatrix(transform)
        brush.alpha = (255 * minOf(1f, (1f - t) * 3f)).toInt()
        canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat(), brush)
        postInvalidateOnAnimation()
    }
}
