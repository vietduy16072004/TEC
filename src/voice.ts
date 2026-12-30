import { invoke } from "@tauri-apps/api/core";
import { cleanSpeech, speechPreview, corroborateOpen, vietnameseLaunch } from "./transcript";
type Frame = {
  phase?: string;
  level?: number;
  done?: boolean;
  reuse?:boolean;
  error?: string;
  text?: string;
  alternatives?:string[];
};
const phone = /Android/i.test(navigator.userAgent);
export const mobileAction = <T>(op: string, args: object = {}) =>
  invoke<T>("phone", { op, args });
export type Recording = { end: (cancel: boolean) => void };
export async function record(
  lang: string,
  level: { current: number },
  ready: (r: Recording) => void,
  preview: (text: string, amp: number) => void,
  processing: () => void,
  quick?: (line:string)=>boolean,
  normalize:(text:string)=>string=cleanSpeech,
  exactLaunch:(raw:string)=>boolean=()=>false,
  catalogRevision:()=>number=()=>0,
  wakeOnly=false,
  background=false,
) {
  const device = localStorage.tecMicrophone || "";
  const call = (op: string) =>
    phone
      ? mobileAction<Frame>("voice", { op:wakeOnly && op==="start"?"wake":op, lang, appHints:!wakeOnly && localStorage.appHints==="true" })
      : invoke<Frame>("capture", { op:background?"wake:"+op:op, device, lang });
  let stop = false,
    cancel = false,
    exposed = false,
    closed = false;
  const end = (discard: boolean) => {
    stop = true;
    cancel = discard;
  };
  const hide = () => {
    if (!background && document.hidden && exposed) end(true);
  };
  document.addEventListener("visibilitychange", hide);
  const started = Date.now();
  let stopping = false;
  let transcript = "";
  let nextPreview = started + 410;
  let inFlight = false;
  let heard = false, retry = false;

  let lastSound=0, candidate="", reusable="";
  let rawPreview="", revision=catalogRevision();
  const resolveFinal=(frame:Frame)=>{
    const line=frame.text || "";
    if(!line || wakeOnly)return line;
    if(lang==="vi")return phone?vietnameseLaunch(line,frame.alternatives??[],exactLaunch):line;
    if(lang!=="en")return line;
    return corroborateOpen(line,phone ? frame.alternatives??[] : [rawPreview],exactLaunch);
  };
  // Whisper can take longer than one poll. Keep stop and cancel responsive.
  function updatePreview() {
    if (phone || stopping || inFlight || !heard || Date.now() < nextPreview)
      return;
    inFlight = true;
    reusable="";
    heard = false;
    nextPreview = Date.now() + 350;
    void call("preview")
      .then((result) => {
        if (!closed && !stop && !cancel && !stopping && result.text?.trim()) {
          rawPreview=result.text;
          const line=speechPreview(normalize(rawPreview));
          if (line) {
            candidate=line;
            if(exactLaunch(result.text)) reusable=result.text;
            transcript=line;
            preview(line,level.current);
          } else if (!retry) { heard=true; retry=true; }
        }
      })
      .catch(() => {
        if (!retry && !stopping) { heard=true; retry=true; }
      })
      .finally(() => {
        inFlight = false;
      });
  }
  try {
    let frame = await call("start");
    for (;;) {
      if (cancel) return "";
      if (frame.error) throw Error(frame.error);
      if (frame.phase === "done") {
        closed = true;
        return resolveFinal(frame);
      }
      if (frame.phase === "processing") {
        processing();
      } else if (
        !exposed &&
        (!phone || frame.phase === "listening" || frame.phase === "starting")
      ) {
        if (!background && document.hidden) return "";
        exposed = true;
        ready({ end });
      }
      level.current = frame.level || 0;
      if(frame.text?.trim()) rawPreview=frame.text;
      if (frame.text?.trim() || revision!==catalogRevision()) {
        revision=catalogRevision();
        candidate=speechPreview(normalize(rawPreview));
        transcript=candidate || transcript;
      }
      if (level.current >= 0.012) { heard = true; retry = false; }
      preview(transcript, level.current);
      if (!phone && quick && !stopping) {
        if (level.current >= 0.035) lastSound=Date.now();
        const quietMs = Date.now()-lastSound;
        // Give a nearly finished preview a chance to avoid a second model run.
        const chainStart=/^(?:open|launch|mở|bật|vào) (?:mess|messenger|youtube|zalo|ab|apexbolt)[.!?…]*$/iu.test(candidate.trim());
        const pause=chainStart?950:520;
        if (lastSound && candidate && quietMs>=pause && (!inFlight || quietMs>=1000) && quick(candidate)) stop=true;
      }
      if(wakeOnly && !phone && !stopping){
        if(level.current>=.035)lastSound=Date.now();
        if(lastSound && Date.now()-lastSound>650)stop=true;
        if(background && Date.now()-started>4500 && !lastSound)return "";
        if(background && Date.now()-started>6500)stop=true;
      }
      if (!wakeOnly && !stop && !frame.done) updatePreview();
      if (Date.now() - started > 70000) throw Error("MIC_TIMEOUT");
      if (!stopping && (stop || frame.done || Date.now() - started >= 60000)) {
        stopping = true;
        processing();
        const fast=!phone && !inFlight && reusable && !heard;
        frame = await call(fast?"finish":"stop");
        if (fast && frame.reuse) { closed=true; return reusable; }
        if (!phone) {
          closed = true;
          return resolveFinal(frame);
        }
        stop = false;
      }
      await new Promise((r) => setTimeout(r, 50));
      frame = await call("poll");
    }
  } finally {
    document.removeEventListener("visibilitychange", hide);
    level.current = 0;
    const abort = !closed;
    closed = true;
    if (abort) await call("cancel").catch(() => {});
  }
}
const notices: Record<string, [string, string]> = {
  MIC_LOCAL:["On-device recognition is unavailable. Use the microphone button.","Máy chưa hỗ trợ nhận dạng ngoại tuyến. Hãy dùng nút micrô."],
  MIC_ACCESS: [
    "Check microphone access and close other recording apps.",
    "Kiểm tra quyền micrô và đóng ứng dụng đang ghi âm.",
  ],
  MIC_TIMEOUT: [
    "No speech detected. Please speak again.",
    "Chưa nghe rõ. Hãy nói lại.",
  ],
  MIC_DENIED: [
    "Allow microphone access in TEC permissions.",
    "Hãy cấp quyền micrô cho TEC.",
  ],
  MIC_SERVICE: [
    "Enable or update your Android speech service.",
    "Bật hoặc cập nhật dịch vụ nhận dạng giọng nói Android.",
  ],
  MIC_NETWORK: [
    "Check your connection or download the speech pack.",
    "Kiểm tra mạng hoặc tải gói nhận dạng giọng nói.",
  ],
  MIC_LANGUAGE: [
    "Install the speech pack or switch TEC language.",
    "Cài gói nhận dạng hoặc đổi ngôn ngữ TEC.",
  ],
  MIC_PAUSED: ["Microphone paused.", "Đã dừng micrô."],
  MIC_SHORT: ["Speak for at least one second.", "Hãy nói ít nhất một giây."],
  MIC_SILENT: [
    "No sound. Select your microphone in Settings.",
    "Không có âm thanh. Hãy chọn micrô trong Cài đặt.",
  ],
  MIC_DEVICE: [
    "Choose an available microphone in Settings.",
    "Chọn micrô khả dụng trong Cài đặt.",
  ],
  MIC_FORMAT: [
    "Unsupported microphone format. Choose another input.",
    "Định dạng âm thanh không hỗ trợ. Hãy chọn micrô khác.",
  ],
  "No speech detected.": [
    "No speech detected. Please try again.",
    "Chưa nghe rõ. Hãy thử lại.",
  ],
  "Speech recognition failed.": [
    "Could not transcribe this recording.",
    "Không thể chuyển bản ghi thành văn bản.",
  ],
  APP_CATALOG: [
    "Could not read installed apps.",
    "Không đọc được danh sách ứng dụng.",
  ],
  SPOTIFY_ACCESS: [
    "Open TEC Settings → Spotify controls and enable TEC in Android Accessibility.",
    "Vào Cài đặt TEC → Điều khiển Spotify và bật TEC trong Trợ năng Android.",
  ],
  SPOTIFY_INSTALL: [
    "Install Spotify on this phone first.",
    "Hãy cài Spotify trên điện thoại này trước.",
  ],
  SPOTIFY_UNAVAILABLE: [
    "Open Spotify and make the player or playlist visible, then retry.",
    "Mở Spotify và hiển thị trình phát hoặc playlist rồi thử lại.",
  ],
  SPOTIFY_BUSY: [
    "Wait for the previous Spotify command.",
    "Hãy đợi lệnh Spotify trước hoàn tất.",
  ],
  PLAYLIST_PAGE: [
    "Open a Spotify playlist or specify its name.",
    "Hãy mở một playlist trên Spotify hoặc nói rõ tên playlist.",
  ],
  PLAYER_MISSING: [
    "Spotify playback controls are unavailable. Open the player and try again.",
    "Không thấy nút điều khiển Spotify. Hãy mở trình phát và thử lại.",
  ],
  PLAYER_AMBIGUOUS: [
    "Multiple matching controls. Open the playlist and try again.",
    "Có nhiều nút trùng tên. Hãy mở playlist rồi thử lại.",
  ],
  PLAYER_DISABLED: [
    "This control is currently unavailable in Spotify.",
    "Spotify đang vô hiệu hóa nút này.",
  ],
  WINDOW_MISSING: [
    "No matching window is open.",
    "Không tìm thấy cửa sổ ứng dụng đang mở.",
  ],
  WINDOW_DENIED: [
    "Windows blocked the close request.",
    "Windows đã chặn yêu cầu đóng cửa sổ.",
  ],
  SPOTIFY_MISSING: [
    "Open Spotify, then try again.",
    "Hãy mở Spotify rồi thử lại.",
  ],
  LIBRARY_MISSING: [
    "Expand Your Library in Spotify, then try again.",
    "Hãy mở rộng Thư viện trong Spotify rồi thử lại.",
  ],
  PLAYLIST_MISSING: [
    "Playlist not visible. Check its name and the library filters.",
    "Không thấy playlist. Hãy kiểm tra tên và bộ lọc trong thư viện Spotify.",
  ],
  PLAYLIST_DUPLICATE: [
    "Multiple playlists have that name. Narrow the list in Spotify.",
    "Có nhiều playlist trùng tên. Hãy lọc thư viện Spotify trước.",
  ],
  APP_MISSING: [
    "App not found. Check the name under Open an app.",
    "Không tìm thấy ứng dụng. Kiểm tra tên trong Mở ứng dụng.",
  ],
};
export function notice(e: unknown, vi: boolean) {
  const s = String(e).replace(/^Error: /, "");
  if (s.includes("APP_MULTIPLE:"))
    return (
      (vi
        ? "Có nhiều ứng dụng trùng tên. Hãy nhập tên đầy đủ. "
        : "Use the full app name. ") + s.split("APP_MULTIPLE:")[1]
    );
  const key = Object.keys(notices).find((k) => s.includes(k));
  return key ? notices[key][vi ? 1 : 0] : s;
}
