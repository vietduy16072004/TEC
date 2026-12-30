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

// Only complete HTTPS hostnames are launchable. Do not guess a domain suffix.
export function website(raw:string) {
  const match=raw.trim().match(/^(?:(?:hey tec|tec ơi|tec|please|can you|could you|hãy|vui lòng)[,!]?\s+)?(?:open|go to|visit|browse to|truy cập|vào|mở)(?: cho tôi| giúp tôi)?\s+(?:(?:the website|the site|trang web|website|web|trang)\s+)?(.+?)\s*[.!?…]*$/iu);
  if(!match)return;
  const host=match[1].toLowerCase().replace(/^https:\/\//,"").replace(/\/$/,"")
    .replace(/\s+(?:dot|chấm)\s+|\s*\.\s*/gu,".");
  if(host.length>253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)
    || /\.(?:exe|cmd|bat|lnk|vbs|apk|msi|sh|ps|dll|zip|scr)$/i.test(host))return;
  return host;
}

// Only discard acknowledgements preceding a command, never a negation or dictated prose.
export function commandLine(raw:string) {
  return raw.trim().replace(/^(?:(?:ok(?:ay)?|ô kê|ừm?|uh|um|alright|hey tec|tec ơi|please|làm ơn|vui lòng)[\s,.!?…:]+)+(?=(?:open|launch|start|close|exit|quit|go to|visit|search|find|play|pause|stop|next|mở|bật|tắt|đóng|thoát|truy cập|tìm|phát|dừng|chuyển|trên|trong|nhấn|click|select|scroll|cuộn)\s)/iu,"");
}

export function naturalLine(raw:string) {
  // Only remove polite prefixes when the next word is an action.
  return commandLine(raw.normalize("NFC")).replace(/^(?:(?:tec ơi|hey tec|này tec|bạn có thể|mình muốn|tôi muốn|cho mình|giúp mình|could you|can you|please|làm ơn|vui lòng)[\s,.:!?]+)+(?=(?:mở|bật|vào|phát|dừng|tạm dừng|chuyển|open|launch|play|pause|resume|next|previous)(?:\s|[.!?]|$))/iu,"")
    .replace(/^(?:vào|truy cập ứng dụng|mở hộ|mở giùm)(?: cho)?(?: mình| tôi)?\s+/iu,"Mở ")
    .replace(/^(mở|bật) (mess|messenger|zalo|youtube|ab|apexbolt) (?:lên )?(?:đi|giúp tôi|giúp mình|nhé|nha)[.!?…]*$/iu,"$1 $2")
    .replace(/^(?:bring up|pull up)\s+/iu,"Open ")
    .replace(/^(play|pause|resume|next|previous|phát tiếp|phát nhạc|tạm dừng|bài tiếp theo|bài trước) (?:please|giúp mình|giúp tôi|đi|nhé|nha)[.!?]*$/iu,"$1");
}
export function playerFor(text:string,preferred=""){
  const match=naturalLine(text).match(/^(?:phát(?: tiếp)?(?: nhạc)?|mở nhạc|play(?: music)?|resume(?: playback)?)(?: (?:trên|on|in) (spotify|youtube music|zing mp3))?[.!?]*$/iu);
  if(!match)return "";
  return ["Spotify","YouTube Music","Zing MP3"].find(name=>name.toLowerCase()===(match[1]||preferred).toLowerCase())||"";
}
export function destination(text:string) {
  const match=text.trim().match(/^(.*\S)\s+(?:trên (?:máy tính|pc)|on (?:my )?(?:computer|pc))[.!?]*$/iu);
  return {remote:!!match,line:match?.[1]??text};
}
export function wakePhrase(text:string) {
  return /^(?:(?:hi\s+)?(?:tét|téc|tec)|t[\s.-]+[ae][\s.-]+c|tê\s+[aeê]\s+(?:xê|cờ)|ti\s+[ia]\s+(?:xi|si))[.!?…]*$/iu.test(text.normalize("NFC").trim())?"":undefined;
}
export function chatApp(text:string){
  const app=text.trim().match(/\s+(?:trên |của |trong |on |in )?(ab|apexbolt|messenger|zalo)[.!?…]*$/iu)?.[1];
  return !app?"":/^(ab|apexbolt)$/i.test(app)?"ab":app.toLowerCase();
}
export function chatSelection(text:string){
  const clean=naturalLine(text).replace(/[.!?…]+$/u,"").trim();
  const body=clean.replace(/\s+(?:trên |của |trong |on |in )?(?:ab|apexbolt|messenger|zalo)$/iu,"");
  const match=body.match(/^(?:(?:cuộn|kéo|cuộc) xuống (?:rồi |để )?)?(?:mở|vào|nhấn|bấm|chọn|tìm(?: kiếm)?)(?: vào)? (?:tin nhắn|(?:phiên|phin|phiêu|phim|phiến|phien|đoạn) (?:chat|chát|chắt)|cuộc (?:trò chuyện|hội thoại)|chat)(?: (.+))?$/iu);
  const english=body.match(/^(?:open|select) (?:the )?(first|second|third|fourth|fifth|\d+)(?:st|nd|rd|th)? (?:chat|message|conversation)$/iu);
  if(!match && !english)return;
  const tail=match?.[1]??english?.[1]??"";
  const word=tail.toLowerCase().replace(/^(?:thứ|số) /u,"");
  const vi=["","một","hai","ba","bốn","năm","sáu","bảy","tám","chín","mười"];
  const en=["","first","second","third","fourth","fifth"];
  const position=["","đầu","đầu tiên","nhất"].includes(word)?1:
    /^[1-9]\d?$/.test(word)?Number(word):word==="tư"?4:Math.max(vi.indexOf(word),en.indexOf(word));
  if(position>0)return {position,contact:""};
  // Bare names are common in spoken Vietnamese. Never reinterpret a bad index as a name.
  if(/^(?:thứ|số|đầu|\d+)(?:\s|$)/iu.test(tail))return;
  const name=tail.replace(/^(?:của|với|tên|theo tên) /iu,"").trim();
  if(/^[\p{L}][\p{L}\p{M}\d .'-]{0,63}$/u.test(name) &&
     !/(?:^|\s)(?:rồi|và|gửi|sau đó|xóa|xoá|nhắn|của|với|theo tên)(?:\s|$)/iu.test(name))
    return {position:1,contact:name};
}
export function firstChat(text:string){return !!chatSelection(text)}
export function firstVideo(text:string){
  return /^(?:(?:nhấn|bấm|chọn|mở)(?: vào)? video đầu(?: tiên)?|(?:click|open|select|play) (?:the )?first video)[.!?]*$/iu.test(text.trim());
}
// Only combine an explicit app launch with a selection valid for that app.
export function selectionCommand(text:string){
  const line=naturalLine(text).replace(/\s+/g," ");
  const pair=line.match(/^(?:mở|bật|vào|open) (youtube|messenger|mess|ab|apexbolt|zalo)[,….]*\s+(?:(?:và|rồi|sau đó|and|then)\s+)?(.+)$/iu);
  let action=pair?.[2]??line;
  const app=pair?.[1].toLowerCase().replace(/^apexbolt$/,"ab").replace(/^mess$/,"messenger");
  if(app==="youtube")action=action.replace(/^(?:xem|coi|phát) video đầu(?: tiên)?(?: đi| nhé)?[.!?…]*$/iu,"mở video đầu tiên");
  if(app && app!=="youtube" && !chatSelection(action)){
    const person=action.match(/^(?:kiếm|tìm(?: kiếm)?) (.+)$/iu)?.[1];
    if(person && !/^(?:video|ảnh|app|ứng dụng|tin nhắn|chat|cuộc|phiên|thứ|số|nhạc|trên|\d)(?: |$)/iu.test(person) &&
        !/(?:^| )(?:không|đừng|mở|gọi|gửi|rồi|và|sau đó|xóa|xoá|nhắn|trên|tắt|đóng|chuyển|bật)(?: |$)/iu.test(person))
      action="mở tin nhắn "+person;
  }
  if(app && app!=="youtube" && /^mở (?:cái|mục) (?:thứ |số )?(?:[1-9]\d?|một|hai|ba|bốn|năm|sáu|bảy|tám|chín|mười)[.!?…]*$/iu.test(action))
    action=action.replace(/^mở (?:cái|mục)/iu,"mở tin nhắn");
  if(firstVideo(action) && (!app||app==="youtube"))
    return {target:"firstVideo",query:app??"",launch:!!app};
  const chat=chatSelection(action), suffix=chatApp(action);
  if(!chat || app==="youtube" || (app && suffix && app!==suffix))return;
  return {target:"firstChat",query:app||suffix,launch:!!app,...chat};
}
export function quickTarget(target:string) {
  return ["time","app","calculator","chrome","notepad","site","resume","next","previous","pause"].includes(target);
}
export function transport(target:string) {
  return ["resume","next","previous","pause"].includes(target);
}

export function command(raw: string) {
  raw=naturalLine(raw);
  if (/^(?:stop(?: music| playback| the music)?|tắt nhạc|dừng|ngừng nhạc|pause(?: music| playback)?|tạm dừng(?: nhạc| phát nhạc)?|dừng nhạc|ngừng phát nhạc)[.!?…]*$/iu.test(raw)) return {target:"pause",query:""};
  const chromeRequest=raw.toLowerCase().replace(/[.!?]+$/,"").replace(/\s+/g," ");
  if(/^(?:add|install|thêm|cài|cài đặt) (?:an? |the )?(?:chrome )?(?:extensions?|tiện ích(?: mở rộng)?)(?: (?:on |to |trên |vào |cho )?(?:google )?chrome)?$|^(?:open|mở) chrome web store$/u.test(chromeRequest))
    return {target:"chrome_store",name:"Chrome Web Store"};
  if(/^(?:open|manage|mở|quản lý) (?:chrome )?(?:extensions?|tiện ích(?: mở rộng)?)(?: (?:on |trên |của )?(?:google )?chrome)?$/u.test(chromeRequest))
    return {target:"chrome_extensions",name:"Chrome Extensions"};
  const shortcut=applicationName(raw);
  if(shortcut && !shortcut.closing && /^a[.\s]*b$/i.test(shortcut.label)){
    const name="Apexbolt";
    return {target:"app",name,query:name};
  }
  const host=website(raw);
  if(host)return {target:"site",name:host,query:"https://"+host};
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
    /^(?:lui(?: lai)?(?: mot)? bai|lui lai bai truoc|quay lai bai(?: truoc| vua phat)?|bai truoc(?: do)?|ve bai truoc|prev(?:ious)?(?: song| track)?|go back one track)$/u.test(
      phrase,
    )
  )
    return { target: "previous", query: "" };
  const app = shortcut;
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
  const lookup=text.match(/^(?:(?:please|can you|could you|hãy|làm ơn)\s+)?(?:look up|search the internet for|search for|tìm giúp tôi|tìm cho tôi|tra cứu|tìm trên mạng)\s+(.+)$/iu);
  if(lookup)return {target:"web",query:lookup[1]};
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
