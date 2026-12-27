package com.vietduy.tec

import android.os.Bundle
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  var assistRequested=false
  val speech by lazy { InlineSpeech(this) }
  val microphonePermission=registerForActivityResult(androidx.activity.result.contract.ActivityResultContracts.RequestPermission()){
    speech.permission(it)
  }
  override fun onNewIntent(intent:android.content.Intent) {
    super.onNewIntent(intent)
    if (intent.action==android.content.Intent.ACTION_ASSIST) assistRequested=true
  }
  override fun onStop(){
    speech.background()
    super.onStop()
  }
  override fun onCreate(savedInstanceState: Bundle?) {
    assistRequested=savedInstanceState==null && intent.action==android.content.Intent.ACTION_ASSIST
    super.onCreate(savedInstanceState)
    val content = findViewById<android.view.View>(android.R.id.content)
    content.setBackgroundColor(android.graphics.Color.rgb(10, 12, 20))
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
