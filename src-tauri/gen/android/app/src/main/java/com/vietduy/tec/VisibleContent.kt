package com.vietduy.tec

import java.text.Normalizer
import java.util.Locale

internal object VisibleContent {
    private val playlist = Regex("""\b(?:danh sách (?:nhạc(?: kết hợp)?|kết hợp|phát)|tuyển tập|(?:my |youtube )?mix(?:es)?|playlists?|radio|bản phối)\b""")
    private val controls = Regex("""^(?:lưu|thêm vào|chia sẻ|tạo|save|add to|share|create)\b""")
    fun isPlaylist(label: String): Boolean =
        !controls.containsMatchIn(label) && playlist.containsMatchIn(label)

    private val separator = Regex("""[,•·\n\r|]|\s+\d{1,2}:\d{2}\b""")
    private val prefix = Regex("""^(?:(?:chưa đọc|unread|đã ghim|pinned)[,: ]+|(?:cuộc trò chuyện với|chat with|conversation with|tin nhắn từ) )+""")
    private val marks = Regex("""\p{M}+""")
    private val spaces = Regex("""\s+""")
    fun title(label: String): String = separator.split(label.trim().replaceFirst(prefix,""),2)
        .first().trim().trimEnd(':').replace(spaces," ")
    fun key(name: String): String = Normalizer.normalize(name.lowercase(Locale.ROOT), Normalizer.Form.NFD)
        .replace(marks,"").replace('đ','d').replace(symbols," ").trim().replace(spaces," ")
    private val symbols=Regex("""[^\p{L}\p{N}]+""")

    // Lower scores are only eligible after the exact-name pass finishes.
    fun score(title:String, wanted:String):Int {
        val name=key(title)
        if(name.isBlank() || wanted.isBlank())return 0
        if(name==wanted)return 3
        val words=name.split(' ')
        val query=wanted.split(' ')
        if(query.size>=2 && name.startsWith("$wanted "))return 2
        if(words.size>=2 && (title.endsWith("…") || title.endsWith("...")) &&
            name.length>=5 && wanted.startsWith(name))return 2
        val initials=words.joinToString(""){it.take(1)}
        if(words.size>=2 && query.all{it.length==1} && query.joinToString("")==initials)return 1
        if(words.size>=2 && wanted==initials)return 1
        if(words.size==query.size && words.size>=2 &&
            words.indices.all{words[it].startsWith(query[it])})return 1
        return 0
    }
}
