// Match conversational fillers independently of their order. Keep app names intact.
function applicationName(raw: string) {
  const line = raw
    .normalize("NFC")
    .trim()
    .replace(/[.!?…]+$/u, "");
  if (/[\r\n]/.test(line)) return;
  const words = line.split(/\s+/u);
  const normalized = words.map((w) =>
    w
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replaceAll("đ", "d")
      .replace(/[,!]+$/, ""),
  );
  let left = 0,
    right = words.length;
  function consume(phrases: string[], end = false) {
    for (const phrase of phrases) {
      const n = phrase.split(" ").length;
      if (right - left < n) continue;
      if (
        normalized
          .slice(end ? right - n : left, end ? right : left + n)
          .join(" ") !== phrase
      )
        continue;
      if (end) right -= n;
      else left += n;
      return true;
    }
    return false;
  }
  consume(["hey tec", "tec oi", "tec"]);
  consume([
    "ban co the",
    "co the",
    "toi muon",
    "minh muon",
    "giup toi",
    "giup minh",
    "can you",
    "could you",
    "would you",
  ]);
  consume(["vui long", "lam on", "hay", "please"]);
  const closing = consume(["tat", "dong", "thoat", "close", "quit", "exit"]);
  if (
    !closing &&
    !consume(["khoi dong", "mo", "bat", "open", "launch", "start"])
  )
    return;
  const fillers = [
    "giup cho toi",
    "giup cho minh",
    "cho toi",
    "cho minh",
    "giup toi",
    "giup minh",
    "ho toi",
    "ho minh",
    "dum toi",
    "dum minh",
    "for me",
  ];
  // Leave at least one word for the name, including names like App Store.
  const before = [
    ...fillers,
    "ung dung",
    "phan mem",
    "the app",
    "the application",
    "application",
    "app",
    "giup",
  ];
  while (right - left > 1) {
    const prev = left;
    if (!consume(before)) break;
    if (left === right) {
      left = prev;
      break;
    }
  }
  const after = [
    "duoc khong",
    "duoc ko",
    "nhe",
    "nha",
    "di",
    "voi",
    "len",
    "please",
    ...fillers,
  ];
  while (right - left > 1) {
    const prev = right;
    if (!consume(after, true)) break;
    if (left === right) {
      right = prev;
      break;
    }
  }
  return {
    closing,
    label: words.slice(left, right).join(" ").replace(/,$/, ""),
  };
}

export function command(raw: string) {
  const text = raw.trim().replace(/^(?:hey )?tec[,! ]+/i, "");
  const key = text.replace(/[.!?]+$/, "").toLowerCase();
  const music = text
    .normalize("NFC")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[.!?…]+$/u, "")
    .replace(/^(?:tec ơi[, ]+|spotify[, ]+|hãy |please )/iu, "")
    .replace(
      / (?:giúp tôi|giúp mình|nhé|please|trên spotify|on spotify)$/iu,
      "",
    );
  const list = music.match(
    /^(?:play|phát|phat)(?: nhạc| nhac)? (?:play\s*lists?|lists?|danh sách phát|danh sach phat)(?: (.+))?$/iu,
  );
  if (list)
    return {
      target: "playList",
      query: (list[1] || "")
        .replace(/^(?:đang mở|hiện tại|current)$/iu, "")
        .replace(/^["“]|["”]$/gu, ""),
    };
  const phrase = music
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll("đ", "d");
  if (
    /^(?:play|phat(?: tiep)?|tiep tuc phat|tiep tuc nghe|tiep tuc play|mo)(?: (?:nhac|bai|bai hat|bai nhac)(?: dang nghe| hien tai| dang phat)?| tiep| tiep nhac| nhac tiep| the current (?:track|song)| music)$|^(?:play|resume|resume playback|tiep tuc phat nhac|nghe tiep|phat tiep)$/u.test(
      phrase,
    )
  )
    return { target: "resume", query: "" };
  if (
    /^(?:chuyen bai|chuyen sang bai tiep(?: theo)?|qua bai|bo qua bai|bai tiep(?: theo)?|chuyen bai tiep(?: theo)?|next(?: track| song)?|skip(?: track| song)?)$/u.test(
      phrase,
    )
  )
    return { target: "next", query: "" };
  if (
    /^(?:lui(?: lai)?(?: mot)? bai|lui lai bai truoc|quay lai bai(?: truoc| vua phat)?|bai truoc(?: do)?|ve bai truoc|previous(?: song| track)?|go back one track)$/u.test(
      phrase,
    )
  )
    return { target: "previous", query: "" };
  const app = applicationName(raw);
  if (app?.label) {
    const name = app.label;
    if (app.closing) {
      if (
        /^(?:all|tất cả|mọi ứng dụng|everything)(?:\s|$)/iu.test(name) ||
        /[\\/:;|<>]|\s(?:và|and|then|rồi)\s/iu.test(name)
      )
        return { target: "invalid", query: name };
      return { target: "close", name, query: name };
    }
    const playlist = name.match(
      /^(?:spotify\s+)?(?:play\s*lists?|danh sách phát|danh sach phat)(?:\s+(.+))?$/iu,
    );
    if (playlist) {
      const title = (playlist[1] || "")
        .replace(/\s+(?:trên|tren|trong|on|in)\s+spotify$/iu, "")
        .replace(/^["“]|["”]$/gu, "")
        .trim();
      return { target: "playlist", name: title, query: title };
    }
    if (/^(google )?chrome$/i.test(name))
      return { target: "chrome", name: "Chrome" };
    if (/^(notepad|sổ tay)$/i.test(name))
      return { target: "notepad", name: "Notepad" };
    if (/^(calculator|máy tính)$/i.test(name))
      return { target: "calculator", name: "Calculator" };
    if (/^(settings|cài đặt)$/i.test(name))
      return { target: "settings", name: "Settings" };
    // The native side resolves display names against the OS launcher, never a command line.
    if (
      name.length <= 150 &&
      /[\p{L}\p{N}]/u.test(name) &&
      !/[\\/:;|<>\x00-\x1f]/.test(name) &&
      !/\.(exe|bat|cmd|ps1|lnk|msi|vbs|com|sh|apk)$/i.test(name) &&
      !/\s(?:&|and|và)\s.*\s/i.test(name)
    )
      return { target: "app", query: name, name };
    return { target: "invalid", query: name };
  }
  if (/^(what time is it|time|mấy giờ rồi|bây giờ là mấy giờ)$/.test(key))
    return { target: "time" };
  const search = text.match(
    /^(?:search youtube for|youtube|tìm trên youtube|tìm youtube)[:, ]+(.+)/is,
  );
  if (search) return { target: "youtube", query: search[1] };
  const web = text.match(
    /^(?:search the web for|search for|search|google|tìm trên google|tìm kiếm|tìm)[:, ]+(.+)/is,
  );
  if (web) return { target: "web", query: web[1] };
  return { target: "draft", query: raw };
}
