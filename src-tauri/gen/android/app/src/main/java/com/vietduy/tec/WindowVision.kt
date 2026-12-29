package com.vietduy.tec

import android.accessibilityservice.AccessibilityService
import android.graphics.Bitmap
import android.graphics.Rect
import android.os.Build
import androidx.annotation.RequiresApi
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions

internal data class VisualWord(val label:String,val x:Int,val y:Int)

internal data class Frame(val words:List<VisualWord>,val image:String,val bounds:Rect)

@RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
internal fun AccessibilityService.readWindow(id:Int,bounds:Rect,done:(Frame?)->Unit) {
    takeScreenshotOfWindow(id,mainExecutor,object:AccessibilityService.TakeScreenshotCallback{
        override fun onFailure(code:Int){done(null)}
        override fun onSuccess(result:AccessibilityService.ScreenshotResult){
            val bitmap=runCatching{
                result.hardwareBuffer.use { buffer->
                    val wrapped=Bitmap.wrapHardwareBuffer(buffer,result.colorSpace)?:error("image")
                    try{wrapped.copy(Bitmap.Config.ARGB_8888,false)}finally{wrapped.recycle()}
                }
            }.getOrNull()?:return done(null)
            try{
                val client=TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
                client.process(InputImage.fromBitmap(bitmap,0)).addOnCompleteListener { task->
                    val words=runCatching{task.result.textBlocks.flatMap{it.lines}.flatMap{it.elements}.mapNotNull{
                        val box=it.boundingBox?:return@mapNotNull null
                        VisualWord(it.text,box.centerX()+bounds.left,box.centerY()+bounds.top)
                    }}.getOrNull()
                    val frame=runCatching{
                        val stream=java.io.ByteArrayOutputStream()
                        require(bitmap.compress(Bitmap.CompressFormat.JPEG,86,stream))
                        val area=Rect(bounds.left,bounds.top,bounds.left+bitmap.width,bounds.top+bitmap.height)
                        Frame(words.orEmpty(),"data:image/jpeg;base64,"+android.util.Base64.encodeToString(stream.toByteArray(),android.util.Base64.NO_WRAP),area)
                    }.getOrNull()
                    bitmap.recycle()
                    client.close()
                    done(frame)
                }
            }catch(_:Exception){bitmap.recycle();done(null)}
        }
    })
}
