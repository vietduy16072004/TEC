import { sendPath } from "./SendIcon";
import { command, commandLine, website } from "./commands";
import { voiceCommand } from "./transcript";

declare const TecSession: {request(id:number, op:string, arg:string):void};
const root=document.body;
root.innerHTML=`
<style>
*{box-sizing:border-box}
body{margin:0;display:flex;height:100vh;height:100dvh;align-items:end;background:#0003;color:white;font:16px system-ui}
main{width:100%;padding:10px 16px 18px;background:linear-gradient(145deg,#16213cee,#111323f7);border:1px solid #ffffff30;border-radius:26px 26px 0 0}
header,form{display:flex;align-items:center;gap:8px}
header{justify-content:space-between;margin-bottom:8px}
b{font:bold italic 24px system-ui;background:linear-gradient(105deg,#10e2ff,#a26bff);color:transparent;background-clip:text}
button{border:0;color:inherit;background:transparent;min-width:44px;height:44px;border-radius:50%;font-size:22px}
button:active{background:#ffffff24}
form{border-radius:32px;padding:6px;background:#ffffff10;border:1px solid #a7a7ff6b}
input{font:inherit;background:none;min-width:0;flex:1;border:0;color:white;outline:none}
input::placeholder{color:#c8cce1}
#mic,#send{background:linear-gradient(135deg,#3388ff,#8954ff);display:grid;place-items:center}
#mic.live{background:#cc3a65;box-shadow:0 0 16px #ff618f66}
#send:disabled{background:#ffffff12;color:#999eb8}
#info{color:#dde3ff;font-size:14px;line-height:1.5;margin:0 6px 10px}
#info:empty{display:none}
#grant{font-size:15px;color:#b7caff}
</style>
<main><header><button id="expand"><b>TEC</b> ↗</button><button id="close">×</button></header>
<div id="info" role="status"></div><button hidden id="grant"></button>
<form><button type="button" id="mic"><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10a7 7 0 0014 0M12 17v5"/></svg></button>
<input autocomplete="off" maxlength="300"/><button id="send" disabled>
<svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="${sendPath}"/></svg>
</button></form></main>`;
const input=root.querySelector("input")!;
const get=(id:string)=>document.getElementById(id)!;
const send=get("send") as HTMLButtonElement;
const mic=get("mic"),info=get("info"),grant=get("grant");
let id=0, names:string[]=[], vi=false, listening=false, sending=false, timer=0, pending="";
const request=(op:string,arg:object={})=>TecSession.request(id,op,JSON.stringify(arg));
const sync=()=>{send.disabled=sending||(!listening&&!input.value.trim());mic.classList.toggle("live",listening)};
const stop=()=>{clearTimeout(timer);listening=false;sending=false;sync()};
const cancel=()=>{if(listening)request("cancel");stop()};
function start(){
  clearTimeout(timer);sending=false;input.blur();input.value="";info.textContent="";grant.hidden=true;
  listening=true;sync();
  input.placeholder=vi?"Đang nghe…":"Listening…";
  request("start",{vi,hints:localStorage.appHints==="true"});
}
function beginPanel(key:number,apps:string[]){
  id=key;names=apps;vi=(localStorage.lang||navigator.language).startsWith("vi");
  get("close").ariaLabel=vi?"Đóng":"Close";
  get("expand").ariaLabel=vi?"Mở TEC":"Open TEC";
  mic.ariaLabel=vi?"Micrô":"Microphone";send.ariaLabel=vi?"Gửi":"Send";
  input.ariaLabel=vi?"Lệnh":"Command";
  grant.textContent=vi?"Mở quyền ứng dụng":"Open app permissions";
  start();
}
function endPanel(){stop();input.blur();input.value="";pending="";id=0}
function remember(){
  if(pending) localStorage.setItem("tec.panel.history."+Date.now(),pending);
  pending="";
}
function completed(key:number,ok:boolean){
  if(id!==key)return;
  sending=false;
  if(ok)remember();
  else info.textContent=vi?"Không mở được. Kiểm tra lại tên ứng dụng.":"Could not open. Check the app name.";
  sync();
}
function run(){
  if(sending||!input.value.trim())return;
  const line=voiceCommand(commandLine(input.value),names,false,website);
  const result=command(line);
  if(result.target==="time"){
    info.textContent=new Date().toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"});
    pending=line;remember();return;
  }
  if(result.target==="app"){
    const matches=names.filter(n=>n.toLowerCase()===result.query?.toLowerCase());
    if(matches.length!==1){
      info.textContent=vi?"Chưa khớp tên ứng dụng. Sửa lệnh hoặc nói lại.":"No unique app match. Edit the command or try again.";
      return;
    }
    result.query=matches[0];
  }else if(!["settings","calculator","site","web","youtube","chrome"].includes(result.target)){
    info.textContent=vi?"Hãy mở TEC để dùng lệnh này.":"Open TEC to use this command.";return;
  }
  pending=line;sending=true;sync();request("run",result);
}
function voiceFrame(key:number,frame:{phase:string,text?:string,error?:string}){
  if(id!==key||!listening)return;
  clearTimeout(timer);
  if(frame.text)input.value=frame.text;
  if(frame.phase==="done"||frame.error){
    const submit=sending;stop();input.placeholder=vi?"Nhập lệnh…":"Type a command…";
    if(frame.error){
      grant.hidden=frame.error!=="MIC_DENIED";
      info.textContent=!grant.hidden?(vi?"Cần cấp quyền micrô cho TEC.":"Allow microphone access for TEC."):
        (vi?"Chưa nghe rõ. Thử lại hoặc nhập lệnh.":"Try speaking again or type a command.");
    }else if(submit || (localStorage.quickVoice!=="false" && /^(mở|bật|open|launch)\s/i.test(commandLine(input.value))))run();
    return;
  }
  timer=window.setTimeout(()=>request("poll"),100);
}
function dismiss(){cancel();request("dismiss")}
root.onclick=e=>{if(e.target===root)dismiss()};
get("close").onclick=dismiss;
get("expand").onclick=()=>{cancel();pending="";request("run",{target:"expand"})};
grant.onclick=()=>request("run",{target:"permissions"});
mic.onclick=()=>{if(listening){cancel();input.focus()}else start()};
input.onfocus=()=>{cancel();input.placeholder=vi?"Nhập lệnh…":"Type a command…"};
input.oninput=()=>{info.textContent="";sync()};
root.querySelector("form")!.onsubmit=e=>{
  e.preventDefault();
  if(listening){sending=true;clearTimeout(timer);sync();request("stop")}else run();
};
Object.assign(window,{beginPanel,endPanel,completed,voiceFrame});
