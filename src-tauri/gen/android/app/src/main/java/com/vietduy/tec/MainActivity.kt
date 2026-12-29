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
  fun mode(value:Boolean){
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
    mode(intent.action==android.content.Intent.ACTION_ASSIST)
  }
  override fun onStop(){
    speech.background()
    super.onStop()
  }
  override fun onCreate(savedInstanceState: Bundle?) {
    assistRequested=savedInstanceState==null && intent.action==android.content.Intent.ACTION_ASSIST
    super.onCreate(savedInstanceState)
    val content = findViewById<android.view.View>(android.R.id.content)
    mode(assistRequested)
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
      val safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
      view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
      WindowInsetsCompat.CONSUMED
    }
    ViewCompat.requestApplyInsets(content)
  }
}
