import { sendPath } from "./SendIcon";
import { command, naturalLine, playerFor, destination, selectionCommand, firstChat, firstVideo, quickTarget, transport, website } from "./commands";
import { voiceCommand, vietnameseLaunch } from "./transcript";

import { animateWave } from "./wave";
declare const TecSession: {request(id:number, op:string, arg:string):void};
const root=document.body;
root.innerHTML=`
<style>
*{box-sizing:border-box}
body{margin:0;overflow:hidden;-webkit-text-size-adjust:100%;display:flex;height:100vh;height:100dvh;align-items:end;background:#0003;color:white;font:16px system-ui}
main{width:100%;padding:6px 12px 12px;background:linear-gradient(145deg,#113043ef,#171837f5 65%,#221639ef);border:1px solid #ffffff30;border-radius:26px 26px 0 0}
header,form{display:flex;align-items:center;gap:8px}
header{position:absolute;right:6px;top:1px}main{position:relative}
b{font:bold italic 24px system-ui;background:linear-gradient(105deg,#10e2ff,#a26bff);color:transparent;background-clip:text}
button{border:0;color:inherit;background:transparent;min-width:44px;height:44px;border-radius:50%;font-size:22px}
button:active{background:#ffffff24}
form{min-width:0;border-radius:32px;padding:4px;background:#ffffff10;border:1px solid #a7a7ff6b}
input{font:inherit;background:none;min-width:0;flex:1;border:0;color:white;outline:none}
input::placeholder{color:#c8cce1}
#mic,#send{background:linear-gradient(135deg,#3388ff,#8954ff);display:grid;place-items:center}
#mic.live{background:#cc3a65;box-shadow:0 0 16px #ff618f66}
#send:disabled{background:#ffffff12;color:#999eb8}
#info{color:#dde3ff;font-size:14px;line-height:1.5;margin:0 6px 10px}
#transcript{white-space:pre-wrap;overflow-wrap:anywhere;max-height:24vh;overflow-y:auto;font-size:13px;line-height:1.45;color:#bccef3;margin:0 6px 10px}
#transcript:empty,#info:empty{display:none}
#players button{font-size:14px;color:#adcfff;border-radius:12px}#grant{font-size:15px;color:#b7caff}
canvas{display:block;width:calc(100% - 76px);height:38px;margin:0 auto 4px}
.wrap{position:relative;width:100%;min-width:0}
#ideas{position:absolute;left:12px;right:12px;bottom:calc(100% + 10px);display:flex;gap:6px;overflow:auto;scrollbar-width:none}
#ideas button{flex:none;font-size:13px;height:36px;white-space:nowrap;padding:0 12px;background:#101b2fe8;border:1px solid #ffffff44;border-radius:24px}
body:not(.awake) .wrap{visibility:hidden}
.awake main{transform-origin:bottom center;animation:lift .62s cubic-bezier(.21,.65,.3,1) both}
@keyframes lift{
  0%{transform:translateY(90%) scale(.98);opacity:0}
  40%{transform:translateY(4%) rotate(1.3deg);opacity:.92}
  66%{transform:translateY(-3%) rotate(-.45deg);opacity:1}
  100%{transform:none;opacity:1}
}
body.awake:after{content:"";position:fixed;inset:0;pointer-events:none;border-radius:26px;
  animation:halo 1.95s ease-in-out both}
@keyframes halo{
  0%{opacity:0;box-shadow:inset -8px 0 22px #61ffbf}
  22%{opacity:.94;box-shadow:inset -6px 0 18px #62edff,inset 3px 0 14px #9981ff,inset 0 -4px 12px #6fffc7}
  48%{opacity:.9;box-shadow:inset -3px 0 14px #9274ff,inset 6px 0 18px #61ffba,inset 0 4px 12px #cdeaff}
  72%{opacity:.68;box-shadow:inset 0 -5px 16px #6edcff,inset 4px 0 15px #9981ff,inset -3px 0 12px #65ffc6}
  100%{opacity:0;box-shadow:inset 0 0 9px #91baff}
}
.awake #ideas{animation:suggest .32s .72s backwards}
@keyframes suggest{from{transform:translateY(10px);opacity:0}}
@media(prefers-reduced-motion:reduce){body.awake:after{display:none}.awake #ideas,.awake main{animation:none}}
@media(max-height:300px){#ideas{display:none}}
</style>
<div class="wrap"><aside id="ideas"></aside>
<main><header><button hidden style="display:none" id="expand"></button><button id="close">×</button></header><canvas aria-hidden="true"></canvas>
<div id="info" role="status"></div><div id="transcript" dir="auto"></div><button hidden id="grant"></button>
<button hidden id="review" style="font-size:15px;border-radius:12px"></button><div hidden id="players"><button>Spotify</button><button>YouTube Music</button><button>Zing MP3</button></div>
<form><button type="button" id="mic"><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10a7 7 0 0014 0M12 17v5"/></svg></button>
<input autocomplete="off" maxlength="300"/><button id="send" disabled>
<svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="${sendPath}"/></svg>
</button></form></main></div>`;
const input=root.querySelector("input")!;
const get=(id:string)=>document.getElementById(id)!;
const send=get("send") as HTMLButtonElement;
const mic=get("mic"),info=get("info"),grant=get("grant");
let id=0, names:string[]=[], vi=false, listening=false, sending=false, timer=0, pending="";
const request=(op:string,arg:object={})=>TecSession.request(id,op,JSON.stringify(arg));
const preview=get("transcript");
const sync=()=>{send.disabled=sending||(!listening&&!input.value.trim());mic.classList.toggle("live",listening);
  preview.textContent=input.scrollWidth>input.clientWidth || input.value.length>24 ? input.value : "";
};
new ResizeObserver(sync).observe(input);
let countdown=0,deadline=0,spoken="",skipAuto=false;
let lastVoice=0;
const comparable=(s:string)=>s.trim().toLowerCase().replace(/[.!?…]+$/u,"");
function countVoice(key:number,final:boolean){
  const draft=input.value, line=naturalLine(draft);
  if(skipAuto || sending || !draft.trim() || localStorage.quickVoice==="false" || destination(draft).remote ||
    !(selectionCommand(line)||playerFor(draft)||quickTarget(command(line).target))){
    unqueue();spoken="";return;
  }
  if(comparable(draft)!==spoken){
    spoken=comparable(draft);
    const possibleChain=/^(?:open|launch|mở|bật) (?:mess|messenger|youtube|zalo|ab|apexbolt)[.!?…]*$/iu.test(line);
    deadline=Date.now()+(!final && possibleChain?1200:1000);
  }else if(!final && countdown)return;
  else if(final)deadline=Math.min(deadline,Date.now()+1000);
  unqueue();
  let requestedStop=false;
  const tick=()=>{
    if(id!==key||document.hidden||comparable(input.value)!==spoken){unqueue();return}
    // If the user continues speaking, defer the automatic stop while waiting
    // for the next partial. Cap the extension so noise cannot hold it open.
    if(!final && Date.now()>=deadline && Date.now()<deadline+1200 && Date.now()-lastVoice<320)return;
    const seconds=Math.ceil((deadline-Date.now())/1000);
    if(seconds<=0 && final){unqueue();run();return}
    if(seconds<=0 && !requestedStop){
      requestedStop=true;
      clearTimeout(timer);
      request("stop");
    }
    // A stable video command can finish even if the recognizer never sends a final frame.
    if(Date.now()>=deadline+250 && selectionCommand(draft)?.target==="firstVideo"){
      cancel();run();return;
    }
    info.textContent=seconds<=0?(vi?"Đang xác nhận… · Chạm để hủy":"Finalizing… · Tap to cancel"):
      vi?"Gửi sau "+seconds+" giây · Chạm để hủy":"Sending in "+seconds+"s · Tap to cancel";
  };
  countdown=window.setInterval(tick,80);tick();
}
function unqueue(){
  if(countdown){clearInterval(countdown);countdown=0;info.textContent=""}
}
const stop=()=>{unqueue();clearTimeout(timer);listening=false;sending=false;sync()};
const cancel=()=>{if(listening)request("cancel");stop()};
function start(){
  unqueue();spoken="";skipAuto=false;lastVoice=0;
  sequence++;get("review").hidden=true;get("players").hidden=true;
  queued="";clearTimeout(timer);sending=false;input.blur();input.value="";info.textContent="";grant.hidden=true;
  listening=true;sync();
  input.placeholder=vi?"Đang nghe…":"Listening…";
  request("start",{vi,hints:localStorage.appHints==="true"});
}
let ready=false,queued="";
function appsReady(key:number,apps:string[]){
  if(id!==key)return;
  names=apps;ready=true;
  if(queued && queued===input.value){
    queued="";info.textContent="";run();
  }
}
let level=0,dispose:(()=>void)|undefined;
function beginPanel(key:number,listen=true){
  dispose?.();level=0;root.classList.remove("awake");void root.offsetWidth;root.classList.add("awake");
  dispose=animateWave(root.querySelector("canvas")!,()=>listening?level:0);
  id=key;names=[];ready=false;queued="";vi=(localStorage.lang||navigator.language).startsWith("vi");
  get("close").ariaLabel=vi?"Đóng":"Close";
  get("expand").ariaLabel=vi?"Mở TEC":"Open TEC";
  mic.ariaLabel=vi?"Micrô":"Microphone";send.ariaLabel=vi?"Gửi":"Send";
  input.ariaLabel=vi?"Lệnh":"Command";
  grant.textContent=vi?"Mở quyền ứng dụng":"Open app permissions";
  const ideas=get("ideas");ideas.replaceChildren();
  for(const label of vi?["Tắt nhạc","Mở video đầu tiên","Mở phiên chat đầu tiên","Mở Messenger"]:["Stop music","Open first video","Open first chat","Open Messenger"]){
    const button=document.createElement("button");button.textContent=label;
    button.onclick=()=>{if(!sending){cancel();input.value=label;sync();run()}};
    ideas.append(button);
  }
  if(listen)start();
  else {
    stop();info.textContent="";grant.hidden=true;get("review").hidden=true;get("players").hidden=true;
    input.placeholder=vi?"Nhập lệnh…":"Type a command…";
  }
}
function endPanel(){dispose?.();root.classList.remove("awake");queued="";stop();input.blur();input.value="";preview.textContent="";pending="";id=0}
function remember(){
  if(pending) localStorage.setItem("tec.panel.history."+Date.now(),pending);
  pending="";
}
function completed(key:number,ok:boolean,reason=""){
  if(id!==key)return;
  if(reason){
    sending=false;sync();
    info.textContent=reason==="access"?(vi?"Bật Trợ năng cho TEC để chọn mục.":"Enable TEC Accessibility to select items."):firstChat(naturalLine(pending))?(vi?"Mở danh sách chat Messenger, Apexbolt hoặc Zalo rồi thử lại.":"Open the Messenger, Apexbolt or Zalo chat list and retry."):(vi?"Chưa thấy video có thể chọn trong Chrome hoặc YouTube.":"No selectable video in Chrome or YouTube.");
    return;
  }
  if(id!==key)return;
  sending=false;
  if(ok){
    if(firstVideo(naturalLine(pending)))info.textContent=vi?"Đã gửi yêu cầu chọn video.":"Video requested.";
    else if(transport(command(pending).target))info.textContent=vi?"Đã gửi lệnh đến trình phát.":"Sent to the player.";
    remember();
  }
  else info.textContent=vi?"Không mở được. Kiểm tra lại tên ứng dụng.":"Could not open. Check the app name.";
  sync();
}
let sequence=0;
function mediaState(key:number,state:string,ticket:number){
  if(key!==id || ticket!==sequence || listening || sending)return;
  info.textContent=state==="playing"?(vi?"Thiết bị đang phát âm thanh.":"Audio is playing."):
    state==="paused"?(vi?"Âm thanh đã dừng.":"Audio stopped."):
    (vi?"Đã gửi lệnh. Chưa xác nhận được trạng thái. Hãy chọn trình phát.":"Sent, but playback is unconfirmed. Choose a player.");
  get("players").hidden=state!=="unknown" || command(input.value).target!=="resume";
  if(state==="unknown" && command(input.value).target==="pause")info.textContent=vi?"Đã gửi lệnh dừng. Chưa xác nhận được trạng thái phát.":"Pause sent. Playback status unconfirmed.";
}
function run(){
  unqueue();
  if(sending||!input.value.trim())return;
  sequence++;get("review").hidden=true;get("players").hidden=true;
  if(destination(input.value.trim()).remote){
    info.textContent=vi?"Cần xác nhận trên TEC trước khi gửi đến PC.":"Confirm in TEC before sending to your PC.";
    get("review").textContent=vi?"Xem lại lệnh cho PC ↗":"Review PC command ↗";
    get("review").hidden=false;return;
  }
  const selection=selectionCommand(input.value);
  if(selection){
    pending=input.value;sending=true;sync();request("run",selection);return;
  }
  const player=playerFor(input.value,localStorage.player);
  if(player){
    pending=input.value;sending=true;sync();request("run",{target:"player",query:player});return;
  }
  if(!ready && ["app","notepad"].includes(command(naturalLine(input.value)).target)){
    queued=input.value;
    info.textContent=vi?"Đang tìm ứng dụng…":"Finding app…";
    return;
  }
  const raw=naturalLine(input.value);
  const line=transport(command(raw).target)?raw:voiceCommand(raw,names,false,website);
  const result=command(line);
  if(transport(result.target)){
    pending=line;sending=true;sync();request("run",{target:"transport",query:result.target,sequence});return;
  }
  if(result.target==="time"){
    info.textContent=new Date().toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"});
    pending=line;remember();return;
  }
  if(result.target==="notepad"){result.target="app";result.query="Notepad"}
  if(result.target==="app"){
    const matches=names.filter(n=>n.toLowerCase()===result.query?.toLowerCase());
    if(matches.length!==1){
      info.textContent=vi?"Chưa khớp tên ứng dụng. Sửa lệnh hoặc nói lại.":"No unique app match. Edit the command or try again.";
      return;
    }
    result.query=matches[0];
  }else if(!["settings","calculator","notepad","site","web","youtube","chrome"].includes(result.target)){
    info.textContent=vi?"Chưa hỗ trợ lệnh này ở cửa sổ nổi. Thử “Mở Messenger” hoặc “Phát tiếp”.":"Open TEC to use this command.";return;
  }
  pending=line;sending=true;sync();request("run",result);
}
function voiceFrame(key:number,frame:{phase:string,level?:number,text?:string,error?:string,alternatives?:string[]}){
  if(id!==key||!listening)return;
  clearTimeout(timer);
  level=frame.level??0;
  if(frame.phase==="listening" && level>=0.35)lastVoice=Date.now();
  if(vi && ready && frame.phase==="done" && frame.text && frame.alternatives?.length){
    frame.text=vietnameseLaunch(frame.text,frame.alternatives,line=>{
      const action=command(line);
      return action.target==="app" && names.filter(n=>n.toLowerCase()===action.query?.toLowerCase()).length===1;
    });
  }
  if(frame.text){input.value=frame.text;sync();if(frame.phase!=="done" && !frame.error)countVoice(key,false)}
  if(frame.phase==="done"||frame.error){
    const submit=sending;stop();input.placeholder=vi?"Nhập lệnh…":"Type a command…";
    if(frame.error){
      if(frame.error==="MIC_TIMEOUT" && !skipAuto && !document.hidden &&
         spoken===comparable(input.value) && selectionCommand(input.value)?.target==="firstVideo"){
        countVoice(key,true);return;
      }
      grant.hidden=frame.error!=="MIC_DENIED";
      info.textContent=!grant.hidden?(vi?"Cần cấp quyền micrô cho TEC.":"Allow microphone access for TEC."):
        frame.error==="MIC_SERVICE"?(vi?"Không thể bật nhận dạng giọng nói. Thử lại hoặc nhập lệnh.":"Speech recognition unavailable. Retry or type a command."):
        frame.error==="MIC_NETWORK"?(vi?"Kiểm tra kết nối mạng hoặc nhập lệnh.":"Check your connection or type a command."):
        (vi?"Chưa nghe rõ. Thử lại hoặc nhập lệnh.":"Try speaking again or type a command.");
    }else if(submit)run();
    else countVoice(key,true);
    return;
  }
  timer=window.setTimeout(()=>request("poll"),60);
}
function dismiss(){cancel();request("dismiss")}
root.onclick=e=>{if(e.target===root)dismiss()};
get("close").onclick=dismiss;
get("expand").onclick=()=>{cancel();pending="";request("run",{target:"expand"})};
grant.onclick=()=>request("run",{target:"permissions"});
mic.onclick=()=>{if(listening){cancel();input.focus()}else start()};
input.onfocus=()=>{cancel();input.placeholder=vi?"Nhập lệnh…":"Type a command…"};
info.onclick=()=>{if(countdown){skipAuto=true;unqueue()}};
document.addEventListener("visibilitychange",()=>{if(document.hidden){skipAuto=true;unqueue()}});
input.oninput=()=>{unqueue();sequence++;get("review").hidden=true;get("players").hidden=true;queued="";info.textContent="";sync()};
root.querySelector("form")!.onsubmit=e=>{
  e.preventDefault();
  if(listening){
    if(!input.value.trim()){
      sending=true;clearTimeout(timer);sync();request("stop");return;
    }
    cancel();
    input.placeholder=vi?"Nhập lệnh…":"Type a command…";
  }
  run();
};
get("review").onclick=()=>{
  const line=input.value.trim();
  if(!destination(line).remote)return;
  localStorage.setItem("tec.remoteDraft",JSON.stringify({line,at:Date.now()}));
  get("expand").click();
};
get("players").onclick=e=>{
  if(e.target instanceof HTMLButtonElement){
    input.value=(vi?"Mở ":"Open ")+e.target.textContent;
    run();
  }
};
function selectionFailed(target:string){
  info.textContent=target==="firstChat"?
    (vi?"Không xác định được cuộc trò chuyện. Kiểm tra danh sách chat hoặc thử tên đầy đủ.":"No chat row found. Open Messenger, Apexbolt or Zalo inbox."):
    (vi?"Không thấy video có thể chọn.":"No selectable video found.");
}
Object.assign(window,{selectionFailed,mediaState,beginPanel,appsReady,endPanel,completed,voiceFrame});
