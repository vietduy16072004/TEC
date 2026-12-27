package com.vietduy.tec

import android.Manifest.permission.CAMERA
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.*
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.view.*
import android.widget.*
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import com.google.zxing.*
import com.google.zxing.common.HybridBinarizer
import com.journeyapps.barcodescanner.*
import org.json.JSONObject
import kotlin.concurrent.thread

class PairScanner:ComponentActivity() {
    private fun t(en:String,vi:String)=if(intent.getStringExtra("lang")=="vi-VN") vi else en
    private val cloud by lazy {intent.getBooleanExtra("cloud",false)}
    private lateinit var preview:BarcodeView
    private lateinit var message:TextView
    private lateinit var light:Button
    private lateinit var permissions:Button
    private var torch=false
    private var running=false
    private var reading=false
    private var foreground=false
    private val dp get()=resources.displayMetrics.density
    private fun px(n:Int)=(n*dp).toInt()
    private val hint get()=t("Center the QR code from your PC in the frame","Đưa mã QR trên máy tính vào khung")
    private val camera=registerForActivityResult(ActivityResultContracts.RequestPermission()){
        if(it) startCamera() else {
            message.text=t("Allow camera access or choose an image.","Hãy cấp quyền camera hoặc chọn ảnh.")
            permissions.visibility=View.VISIBLE
        }
    }
    private val picker=registerForActivityResult(ActivityResultContracts.GetContent()){uri->
        if(uri==null) return@registerForActivityResult
        reading=true
        pauseCamera()
        thread {
            val data=runCatching { readImage(uri) }.getOrNull()
            runOnUiThread {
                if(isDestroyed || isFinishing) return@runOnUiThread
                reading=false
                startCamera()
                accept(data)
            }
        }
    }
    private fun readImage(uri:Uri):String? {
        val opts=BitmapFactory.Options().apply {inJustDecodeBounds=true}
        contentResolver.openInputStream(uri)?.use{BitmapFactory.decodeStream(it,null,opts)}
        require(opts.outWidth>0 && opts.outHeight>0)
        opts.inJustDecodeBounds=false
        while(maxOf(opts.outWidth,opts.outHeight)/opts.inSampleSize.coerceAtLeast(1)>2048)
            opts.inSampleSize=opts.inSampleSize.coerceAtLeast(1)*2
        val bmp=contentResolver.openInputStream(uri)?.use{BitmapFactory.decodeStream(it,null,opts)} ?: return null
        val w=bmp.width
        val h=bmp.height
        val pixels=IntArray(w*h)
        bmp.getPixels(pixels,0,w,0,0,w,h)
        bmp.recycle()
        val binary=BinaryBitmap(HybridBinarizer(RGBLuminanceSource(w,h,pixels)))
        return com.google.zxing.qrcode.QRCodeReader().decode(binary,mapOf(DecodeHintType.TRY_HARDER to true)).text
    }
    private fun accept(raw:String?) {
        if(isFinishing || reading) return
        val data=runCatching{JSONObject(raw.orEmpty())}.getOrNull()
        val valid=data!=null && if(cloud) data.optString("type")=="TEC-LAN-1" else data.has("pc") && data.has("token")
        if(!valid){
            message.text=if(cloud)t("Use a QR code from TEC Cloud → Local server","Dùng mã từ TEC Cloud → Máy chủ cục bộ")
                else t("Use a QR code from Space → Devices","Dùng mã từ Không gian → Thiết bị")
            return
        }
        setResult(RESULT_OK,Intent().putExtra("SCAN_RESULT",raw))
        finish()
    }
    override fun onCreate(savedInstanceState:Bundle?) {
        super.onCreate(savedInstanceState)
        val root=FrameLayout(this).apply {setBackgroundColor(0xff080b17.toInt());safeArea()}
        preview=BarcodeView(this).apply {
            decoderFactory=DefaultDecoderFactory(listOf(BarcodeFormat.QR_CODE))
        }
        root.addView(preview)
        val overlay=object:View(this) {
            private val paint=Paint(Paint.ANTI_ALIAS_FLAG)
            override fun onDraw(c:Canvas) {
                val side=preview.framingRectSize?.width ?: return
                val r=RectF((width-side)/2f,(height-side)/2f,(width+side)/2f,(height+side)/2f)
                val radius=px(17).toFloat()
                paint.style=Paint.Style.FILL
                paint.color=0xa3080a17.toInt()
                c.drawPath(Path().apply{
                    fillType=Path.FillType.EVEN_ODD
                    addRect(0f,0f,width.toFloat(),height.toFloat(),Path.Direction.CW)
                    addRoundRect(r,radius,radius,Path.Direction.CW)
                },paint)
                paint.style=Paint.Style.STROKE
                paint.strokeWidth=4f*dp
                paint.strokeCap=Paint.Cap.ROUND
                paint.color=Color.WHITE
                paint.setShadowLayer(3f*dp,0f,0f,0xbb080b17.toInt())
                repeat(4){
                    c.save()
                    c.rotate(it*90f,r.centerX(),r.centerY())
                    c.drawPath(Path().apply{
                        moveTo(r.left,r.top+px(34))
                        lineTo(r.left,r.top+radius)
                        quadTo(r.left,r.top,r.left+radius,r.top)
                        lineTo(r.left+px(34),r.top)
                    },paint)
                    c.restore()
                }
            }
        }
        root.addView(overlay)
        fun button(title:String,gravity:Int,click:()->Unit):Button {
            val b=Button(this).apply {
                text=title
                textSize=14f
                isAllCaps=false
                setTextColor(Color.WHITE)
                background=GradientDrawable().apply{
                    setColor(0xc5212441.toInt())
                    cornerRadius=24*dp
                    setStroke(px(1),0x557f93ff)
                }
                setPadding(px(16),px(8),px(16),px(8))
                minHeight=px(46)
                minWidth=px(48)
                setOnClickListener{click()}
            }
            root.addView(b,FrameLayout.LayoutParams(-2,-2,gravity).apply{setMargins(px(14),px(12),px(14),px(20))})
            return b
        }
        button("←",Gravity.START or Gravity.TOP){finish()}.apply {contentDescription=t("Back","Quay lại");textSize=22f}
        light=button(t("Flash","Đèn pin"),Gravity.END or Gravity.TOP){
            torch=!torch
            preview.setTorch(torch)
            light.text=if(torch)t("Flash off","Tắt đèn") else t("Flash","Đèn pin")
        }
        light.visibility=if(packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_FLASH)) View.VISIBLE else View.GONE
        light.isEnabled=false
        val label=TextView(this).apply{
            text=if(cloud)"TEC Cloud" else t("TEC Space","TEC · Không gian")
            gravity=Gravity.CENTER
            setTextColor(Color.WHITE)
            textSize=21f
            setTypeface(null,Typeface.BOLD)
        }
        root.addView(label,FrameLayout.LayoutParams(-1,-2,Gravity.TOP))
        message=TextView(this).apply{
            text=hint
            gravity=Gravity.CENTER
            setTextColor(Color.WHITE)
            textSize=16f
            setShadowLayer(3f*dp,0f,dp,Color.BLACK)
            setPadding(px(20),0,px(20),0)
        }
        root.addView(message,FrameLayout.LayoutParams(-1,-2,Gravity.TOP))
        permissions=button(t("App permissions","Quyền ứng dụng"),Gravity.CENTER){appPermissions()}
        permissions.visibility=View.GONE
        button(t("Choose from photos","Chọn từ thư viện ảnh"),Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL){
            if(!reading) picker.launch("image/*")
        }
        preview.addOnLayoutChangeListener{_,_,_,_,_,_,_,_,_->
            val side=minOf((preview.width*.77f).toInt(),(preview.height*.49f).toInt(),px(360))
            if(side>0){
                preview.framingRectSize=Size(side,side)
                label.translationY=((preview.height-side)/2-px(53)).coerceAtLeast(px(60)).toFloat()
                message.translationY=((preview.height+side)/2+px(20)).toFloat()
                overlay.invalidate()
            }
        }
        preview.addStateListener(object:CameraPreview.StateListener{
            override fun previewSized(){overlay.invalidate()}
            override fun previewStarted(){light.isEnabled=true}
            override fun previewStopped(){light.isEnabled=false}
            override fun cameraClosed(){}
            override fun cameraError(error:Exception){
                running=false
                message.text=t("Camera unavailable. Choose a photo or reopen the scanner.","Không thể mở camera. Hãy chọn ảnh hoặc mở lại trình quét.")
            }
        })
        setContentView(root)
        if(savedInstanceState==null && checkSelfPermission(CAMERA)!=PackageManager.PERMISSION_GRANTED) camera.launch(CAMERA)
    }
    private fun startCamera(){
        if(!foreground || running || reading || isFinishing)return
        if(checkSelfPermission(CAMERA)!=PackageManager.PERMISSION_GRANTED){
            permissions.visibility=View.VISIBLE
            return
        }
        permissions.visibility=View.GONE
        message.text=hint
        running=true
        preview.decodeContinuous { result -> accept(result.text) }
        preview.resume()
    }
    private fun pauseCamera(){
        if(running){
            preview.stopDecoding()
            preview.pause()
            running=false
        }
    }
    override fun onResume(){super.onResume();foreground=true;startCamera()}
    override fun onPause(){foreground=false;pauseCamera();super.onPause()}
}
