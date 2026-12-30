package com.vietduy.tec

import java.text.Normalizer
import java.util.Locale

internal object VisibleContent {
    private val playlist = Regex("""\b(?:danh sách (?:nhạc(?: kết hợp)?|kết hợp|phát)|tuyển tập|(?:my |youtube )?mix(?:es)?|playlists?)\b""")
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
        .replace(marks,"").replace('đ','d').trim().replace(spaces," ")
}
