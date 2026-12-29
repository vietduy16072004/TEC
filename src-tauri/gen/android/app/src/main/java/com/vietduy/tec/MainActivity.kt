package com.vietduy.tec

import android.os.Bundle
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  var assistRequested=false
  var compact=false
  var pauseCount=0
  private var browser: android.webkit.WebView?=null
  override fun onPause(){
    pauseCount++
    super.onPause()
  }
  override fun onWebViewCreate(webView: android.webkit.WebView){
    super.onWebViewCreate(webView)
    browser=webView
    webView.setBackgroundColor(android.graphics.Color.TRANSPARENT)
  }
  private fun sizeWindow(panel:Boolean, keyboard:Boolean){
    // IME insets can exceed the panel height. Give the transparent area
    // room for those insets so the composer stays above the keyboard.
    val height=if(panel && !keyboard) (320 * resources.displayMetrics.density).toInt()
               else android.view.ViewGroup.LayoutParams.MATCH_PARENT
    if(window.attributes.height!=height) window.setLayout(android.view.ViewGroup.LayoutParams.MATCH_PARENT,height)
  }
  fun mode(value:Boolean){
    // A bounded window leaves the launcher visible even when the WebView
    // compositor supplies an opaque surface on a warm start.
    window.setGravity(if(value) android.view.Gravity.BOTTOM else android.view.Gravity.CENTER)
    sizeWindow(value, false)
    if(value){
      window.setDimAmount(0.22f)
      window.addFlags(android.view.WindowManager.LayoutParams.FLAG_DIM_BEHIND)
    } else window.clearFlags(android.view.WindowManager.LayoutParams.FLAG_DIM_BEHIND)
    browser?.setBackgroundColor(android.graphics.Color.TRANSPARENT)
    compact=value
    assistRequested=value
    findViewById<android.view.View>(android.R.id.content)?.setBackgroundColor(
      if(value) android.graphics.Color.TRANSPARENT else android.graphics.Color.rgb(10,12,20))
    browser?.post { browser?.evaluateJavascript("window.dispatchEvent(new Event('tec-assist'))",null) }
  }
  val speech by lazy { InlineSpeech(this) }
  val microphonePermission=registerForActivityResult(androidx.activity.result.contract.ActivityResultContracts.RequestPermission()){
    speech.permission(it)
  }
  override fun onNewIntent(intent:android.content.Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    when(intent.action){
      android.content.Intent.ACTION_ASSIST -> mode(true)
      android.content.Intent.ACTION_MAIN -> mode(false)
    }
  }
  override fun onSaveInstanceState(outState:Bundle){
    outState.putBoolean("compact",compact)
    super.onSaveInstanceState(outState)
  }
  override fun onStop(){
    speech.background()
    super.onStop()
  }
  override fun onCreate(savedInstanceState: Bundle?) {
    compact=savedInstanceState?.getBoolean("compact") ?: (intent.action==android.content.Intent.ACTION_ASSIST)
    super.onCreate(savedInstanceState)
    val content = findViewById<android.view.View>(android.R.id.content)
    mode(compact)
    if(savedInstanceState!=null) assistRequested=false
    window.decorView.setBackgroundColor(android.graphics.Color.TRANSPARENT)
    onBackPressedDispatcher.addCallback(this, object : androidx.activity.OnBackPressedCallback(true) {
      override fun handleOnBackPressed(){
        browser?.evaluateJavascript("window.dispatchEvent(new Event('tec-back'))",null)
          ?: moveTaskToBack(true)
      }
    })
    androidx.core.view.WindowCompat.getInsetsController(window, content).apply {
      isAppearanceLightStatusBars = false
      isAppearanceLightNavigationBars = false
    }
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      sizeWindow(compact, insets.isVisible(WindowInsetsCompat.Type.ime()))
      val safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
      view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
      WindowInsetsCompat.CONSUMED
    }
    ViewCompat.requestApplyInsets(content)
  }
}
