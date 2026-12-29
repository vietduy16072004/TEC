export function greet(raw: string, vi: boolean) {
  const s = raw
    .trim()
    .toLowerCase()
    .replace(/[.!?,…]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^(hey tec|tec ơi) /, "")
    .replace(/^(hello|hi|alo|chào|xin chào)(?: \1){1,2}$/u,"$1");
  const phrases = [
    [
      /^(?:(?:hi|hello|hey|alo|xin chào|chào bạn) )?(?:tec )?(?:(?:can|do) you hear me(?: now)?|is (?:anyone|anybody) there|are you there|(?:bạn |em )?(?:có )?nghe (?:thấy )?(?:tôi|mình|anh)(?: nói)? (?:được )?(?:không|chứ))(?: tec)?$/,
      "Mình nghe rõ bạn rồi. Bạn cần mình giúp gì?",
      "Yes, I can hear you. How can I help?",
    ],
    [
      /^(hi|hello|hey|chào|xin chào|chào bạn|good morning|good evening|alo)( tec)?$|^tec ơi$/,
      "Chào bạn! Mình có thể giúp gì cho bạn?",
      "Hi! How can I help?",
    ],
    [
      /^(bạn là ai|who are you)$/,
      "Mình là TEC, trợ lý AI cá nhân của bạn.",
      "I'm TEC, your personal AI agent.",
    ],
    [
      /^(how are you|bạn khỏe không|bạn khoẻ không)$/,
      "Mình sẵn sàng rồi. Bạn cần gì nào?",
      "I'm ready to help. What do you need?",
    ],
    [
      /^(thanks|thank you|cảm ơn|cảm ơn bạn)( tec)?$/,
      "Rất vui được giúp bạn!",
      "You're welcome!",
    ],
    [/^(tạm biệt|bye|goodbye)( tec)?$/, "Hẹn gặp lại bạn!", "See you!"],
    [
      /^(bạn làm được gì|what can you do|help)$/,
      "Mình có thể mở ứng dụng, tìm trên web và điều khiển nhạc. Thử nói “Mở cho tôi Spotify”.",
      "I can open apps, search the web and control music. Try “Open Spotify”.",
    ],
  ] as const;
  return phrases.find(([re]) => re.test(s))?.[vi ? 1 : 2];
}
export function mediaPlan(raw: string, context = "") {
  const s = raw
    .trim()
    .replace(/[.!?]+$/, "")
    .replace(/^(?:tec ơi[, ]+|please |hãy )/iu, "")
    .replace(/\s+/g, " ");
  const video =
    s.match(
      /^(?:mở|phát|play|open)(?: cho tôi)? (?:(?:youtube (?:và |rồi )?(?:mở |phát )?)?)(?:video |bài hát |bài )*(.+?) (?:trên|on) youtube$/iu,
    ) ??
    s.match(
      /^(?:mở |vào |open |play )?youtube (?:và |rồi )?(?:mở|phát|play|open) (?:video |bài hát |bài )*(.+)$/iu,
    );
  if (video) return { name: "YouTube", action: "video", query: video[1] };
  const [, verb, app] =
    s.match(/^(.+?)(?: (?:trên|on|in|trong) (.+))?$/iu) ?? [];
  if (!verb) return;
  const name = app || context;
  if (!name) return;
  const actions: Record<string, RegExp> = {
    play: /^(?:play|resume|phát|phát tiếp|tiếp tục|phát nhạc)$/iu,
    pause: /^(?:pause|stop|tạm dừng|dừng|dừng nhạc|dừng video)$/iu,
    next: /^(?:next(?: track| video)?|chuyển bài|bài tiếp theo|video tiếp theo)$/iu,
    previous:
      /^(?:prev(?:ious)?(?: track| video)?|lùi lại bài|bài trước|video trước)$/iu,
    forward:
      /^(?:tua(?: tới| nhanh)?|forward|skip forward) 5\s*(?:s|giây|seconds)$/iu,
    back: /^(?:(?:tua )?lùi|rewind|back) 5\s*(?:s|giây|seconds)$/iu,
  };
  const action = Object.keys(actions).find((k) => actions[k].test(verb));
  if (action)
    return {
      name: /^youtube$/i.test(name) ? "YouTube" : name,
      action,
      query: "",
    };
}
