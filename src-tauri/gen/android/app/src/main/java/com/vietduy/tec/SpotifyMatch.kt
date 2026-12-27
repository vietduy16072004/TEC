package com.vietduy.tec

internal object SpotifyMatch {
    fun row(text:String, name:String):Boolean {
        if(name.isBlank()) return false
        val rest=text.removePrefix(name)
        return rest!=text && listOf(", playlist"," • playlist",", danh sách phát"," • danh sách phát"," playlist •"," danh sách phát •")
            .any { rest==it || rest.startsWith("$it ") || rest.startsWith("$it,") }
    }
    fun seconds(value:String?):Int? {
        val (minutes,seconds)=value?.split(":")?.takeIf { it.size==2 } ?: return null
        return (minutes.toIntOrNull() ?: return null)*60+(seconds.toIntOrNull() ?: return null)
    }
    // Null means no matching control, false means it is already playing.
    fun control(action:String, labels:List<String>, player:Boolean, playlist:Boolean, name:String):Boolean? {
        if(action=="next") return if(labels.any { it in setOf("next","next track","skip to next","bài tiếp theo","tiếp theo","chuyển sang bài tiếp theo") }) true else null
        if(action=="previous") return if(labels.any { it in setOf("previous","previous track","skip to previous","trước","bài trước","trước đó") }) true else null
        if(action=="playList" && !playlist || action=="resume" && !player) return null
        val suffix=if(name.isBlank()) "" else " $name"
        if(labels.any { it in setOf("pause","tạm dừng","pause$suffix","tạm dừng$suffix") }) return false
        if(labels.any { it in setOf("play","phát","resume","phát tiếp","play$suffix","phát$suffix") }) return true
        return null
    }
}
