import { SendIcon } from "./SendIcon";
import { Locale, translator } from "./i18n";
import React, { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Network,
  Sparkles,
  AudioLines,
  ArrowUpRight, ArrowLeft,
  Music2, ShieldCheck, BookOpen,
  Check,
  ChevronDown,
  Clock3,
  Copy,
  Globe2,
  History,
  Mic,
  Monitor,
  NotebookPen,
  Plus,
  Search,
  Cloud,
  Settings2,
  Sun,
  Moon,
  Trash2,
  Square,
  X,
  LoaderCircle,
  Power,
  Volume2,
  MonitorPlay,
} from "lucide-react";
import { CloudPanel } from "./Cloud";
import { AISettings, Intelligence } from "./Intelligence";
import { Compass, Menu, PanelsTopLeft } from "lucide-react";
import { animateWave } from "./wave";
import { playerFor, destination, wakePhrase, selectionCommand, firstChat, firstVideo, naturalLine, quickTarget, transport } from "./commands";
import { record, mobileAction, notice, type Recording } from "./voice";
import { command } from "./commands";
import "./style.css";
import { Space, useSpace, execute, runNamed } from "./Space";

type Entry = {
  id: number;
  kind: string;
  body: string;
  created: number;
  conflict?: boolean;
  deleted?: boolean;
};
type Startup = { enabled: boolean; managed: boolean; packaged: boolean };

import { cleanSpeech, hasCustomAlias, voiceCommand, launchCandidate } from "./transcript";
import { greet, mediaPlan } from "./dialog";
import { website, commandLine } from "./commands";
import { BrowserSettings } from "./BrowserSettings";
import { TaskPanel } from "./TaskPanel";
import { task, type Task } from "./tasks";
import { Library } from "lucide-react";
import { AppLibrary } from "./AppLibrary";
import "./v4.css";
const native = isTauri();
const android = /Android/i.test(navigator.userAgent);
const floating = native && !android && getCurrentWindow().label==="floating";
function Wave({level}:{level:{current:number}}){
  const ref=useRef<HTMLCanvasElement>(null);
  useEffect(()=>animateWave(ref.current!,()=>level.current),[level]);
  return <canvas className="ribbon" ref={ref} aria-hidden="true"/>;
}
const tabs = [
  ["Assistant", AudioLines],
  ["Explore", Compass],
  ["History", History],
  ["Notes", BookOpen],
  ["Space", Network],
] as const;
const actions = [
  ["Search the web", Globe2, "Search for ", "Tìm kiếm "],
  ["Open an app", MonitorPlay, "Open ", "Mở "],
] as const;
function App() {
  const link = useSpace();
  const [collapsed,collapse]=useState(false);
  const [drawer,setDrawer]=useState(false);
  const [recent,setRecent]=useState<Entry[]>([]);
  const [step,setStep]=useState(0);
  const [revision,refresh]=useState(0);
  const [pc, target] = useState(false);
  const pending = useRef(false);
  const chosenPeer=useRef<string|undefined>(undefined);
  const [dark, theme] = useState(localStorage.theme !== "light");
  const [lang, language] = useState(localStorage.lang || "en");
  const tr = translator(lang);
  const [speak, setSpeak] = useState(localStorage.speak !== "false");
  const [player,setPlayer]=useState(localStorage.player||"");
  const [section,openSection]=useState("");
  const [voices,setVoices]=useState<{id:string,local:boolean}[]>([]);
  const [voice,setVoice]=useState("");
  const voiceKey="tec.voice."+lang;
  const [appHints,hints]=useState(localStorage.appHints==="true");
  const [handsFree, setHandsFree] = useState(
    localStorage.quickVoice !== "false",
  );
  const [activeTask, setTask] = useState<Task & {launchFirst?:boolean}>();
  const mediaApp = useRef("");
  const reviewVoice = useRef(false);
  const sendVoice = useRef(false);
  const [sendingVoice, setSendingVoice] = useState(false);
  const [sentVoice, showSentVoice] = useState("");
  const [page, go] = useState(
      floating || localStorage.tecWelcome1 ? "Assistant" : "Welcome",
    ),
    [text, write] = useState(""),
    [status, say] = useState("");
  const [stage, setStage] = useState("idle"),
    [list, show] = useState<Entry[]>([]),
    [query, filter] = useState("");
  const [boot, setBoot] = useState<Startup>(),
    [problem, warn] = useState(""),
    [busy, working] = useState(false);
  const level = useRef(0),
    stop = useRef<Recording | null>(null),
    input = useRef<HTMLTextAreaElement>(null);
  const recording = stage === "listening",
    idle = stage === "idle",
    vi = lang === "vi";
  const kind = page === "Notes" ? "note" : "history";
  const [note, editNote] = useState<string | null>(null);
  const liveText = useRef<HTMLDivElement>(null);
  async function saveNote() {
    if (!note?.trim() || busy || page !== "Notes") return;
    working(true);
    warn("");
    try {
      const updated = await entries("note", note.trim());
      show(updated);
      filter("");
      editNote(null);
    } catch (error) {
      warn(String(error));
    } finally {
      working(false);
    }
  }
  const [selected, selectHistory] = useState<number[]>([]);
  const [deletion, confirmHistory] = useState<"all"|"selected">();
  const [deleting, deletingHistory] = useState(false);
  const [compact, setCompact] = useState<boolean | undefined>(android && native ? undefined : floating);
  const [listenOnOpen, armMic] = useState(floating);
  const [access, setAccess] = useState<boolean>();
  async function deleteHistory(){
    if(!deletion || deleting)return;
    const all=deletion==="all";
    deletingHistory(true);
    try {
      const next=native ? await invoke<Entry[]>("records",all ? {kind:"history",clearHistory:true} : {kind:"history",historyIds:selected})
        : (await entries("history")).filter(e=>!all && !selected.includes(e.id));
      if(!native)localStorage.setItem("history",JSON.stringify(next));
      show(next);
      selectHistory([]);
      confirmHistory(undefined);
      ask(undefined);
    } catch(e){warn(String(e))}
    finally{deletingHistory(false)}
  }
  const [confirm, ask] = useState<number>();
  const [apps, choose] = useState(false);
  const libraryTitle=vi?"Thư viện ứng dụng và website":"App & website library";
  const trail=useRef<string[]>([]);
  const assistant = page === "Assistant";
  function focus() {
    requestAnimationFrame(() => input.current?.focus());
  }
  useEffect(() => {
    localStorage.theme = dark ? "dark" : "light";
    if (native && !android)
      getCurrentWindow()
        .setTheme(localStorage.theme)
        .catch(() => {});
  }, [dark]);
  useEffect(() => {
    localStorage.lang = lang;
    document.documentElement.lang = lang;
    localStorage.speak = String(speak);
  }, [lang, speak]);
  async function startup(change?: boolean) {
    if (!native) {
      warn("Open the Windows app to change startup settings.");
      return;
    }
    working(true);
    warn("");
    try {
      setBoot(await invoke<Startup>("startup", { change }));
    } catch (e) {
      warn(String(e));
    } finally {
      working(false);
    }
  }
  useEffect(() => {
    const refresh = () => {
      if (!android && page === "Settings") void startup();
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [page]);
  // A system voice session can finish before the Tauri activity exists.
  // Persist its successful commands in the normal history on the next resume.
  const [panelRevision, refreshPanel] = useState(0);
  useEffect(() => {
    if (!android || !native) return;
    let draining=false;
    const drain=async()=>{
      if(draining || document.hidden)return;
      draining=true;
      try {
        const keys=Object.keys(localStorage).filter(k=>/^tec\.panel\.history\.\d{13}$/.test(k)).sort();
        for(const key of keys){
          const body=localStorage.getItem(key);
          if(!body)continue;
          await invoke("records",{kind:"history",body,panelTime:Number(key.slice(-13))});
          localStorage.removeItem(key);
        }
        if(keys.length)refreshPanel(n=>n+1);
      }catch(e){warn(String(e))}
      finally{draining=false}
    };
    void drain();
    window.addEventListener("storage",drain);
    window.addEventListener("focus",drain);
    document.addEventListener("visibilitychange",drain);
    return ()=>{
      window.removeEventListener("storage",drain);
      window.removeEventListener("focus",drain);
      document.removeEventListener("visibilitychange",drain);
    };
  },[]);
  async function entries(kind: string, body?: string, remove?: number) {
    if (native) {
      const rows=await invoke<Entry[]>("records", { kind, body, remove });
      if(kind==="history" && (body || remove!==undefined))refresh(n=>n+1);
      return rows;
    }
    const items: Entry[] = JSON.parse(localStorage.getItem(kind) || "[]");
    if (body)
      items.unshift({ kind, body, id: Date.now(), created: Date.now() / 1000 });
    const next = items.filter((e) => e.id !== remove);
    localStorage.setItem(kind, JSON.stringify(next));
    return next;
  }
  useEffect(() => {
    let current = true;
    if (page === "Notes" || page === "History")
      entries(kind)
        .then((rows) => {
          if (current) show(rows);
        })
        .catch((e) => warn(String(e)));
    return () => {
      current = false;
    };
  }, [page, panelRevision, link.stamp, link.info?.online && Math.floor(Date.now() / 6000)]);
  useEffect(()=>{
    if(floating || page==="Welcome" || (android&&!drawer))return;
    let live=true;
    const update=()=>entries("history").then(rows=>{
      if(live)setRecent(rows.filter(row=>!row.deleted).slice(0,3));
    }).catch(()=>{});
    void update();
    window.addEventListener("focus",update);
    return ()=>{live=false;window.removeEventListener("focus",update)};
  },[drawer,page,panelRevision,revision,list]);
  function closePanel(expand=false){
    stop.current?.end(true);
    if(floating)void invoke("panel",{action:expand?"expand":"close"});
    else void mobileAction("assistant",expand?{expand:true}:{dismiss:true});
  }
  function change(p: string, back=false) {
    if (!idle || deleting) return;
    if(p==="Settings" && !back)settingsOffset.current=0;
    openSection("");
    setDrawer(false);
    if(floating && p!=="Assistant"){closePanel(true);return}
    if(compact && p!=="Assistant"){setCompact(false);void mobileAction("assistant",{expand:true})}
    selectHistory([]);
    confirmHistory(undefined);
    warn("");
    say("");
    choose(false);
    ask(undefined);
    filter("");
    show([]);
    showSentVoice("");
    if(p==="Assistant")trail.current=[];
    else if(!back && p!==page && page!=="Welcome")trail.current.push(page);
    go(p);
  }
  function draft(value: string) {
    change("Assistant");

    write(value);
    focus();
  }
  useEffect(()=>{
    if(page!=="Settings" || section!=="voice")return;
    let live=true;
    setVoice(localStorage.getItem(voiceKey)||"");
    setVoices([]);
    if(android){
      void mobileAction<{voices:{id:string,local:boolean}[]}>("speech",{lang,listVoices:true})
        .then(r=>{if(live)setVoices(r.voices||[])}).catch(()=>{});
      return ()=>{live=false};
    }
    const update=()=>setVoices(window.speechSynthesis?.getVoices().filter(v=>v.lang.startsWith(lang)).map(v=>({id:v.name,local:v.localService}))||[]);
    update();window.speechSynthesis?.addEventListener("voiceschanged",update);
    return ()=>window.speechSynthesis?.removeEventListener("voiceschanged",update);
  },[page,lang,section]);
  const tones=[
    ["Mộc","Tự nhiên",1,1],["An","Trầm, thong thả",.79,.89],["Mai","Sáng, nhanh",1.14,1.08],
    ["Lam","Dịu, chậm",1.05,.86],["Minh","Chắc, gọn",.89,1.09],["Hạ","Cao, nhẹ",1.21,.96]
  ] as const;
  function readAloud(value:string,id=localStorage.getItem(voiceKey)||""){
    const profile=id.match(/^tec-tone-(\d+):(.*)$/);
    const tone=vi && profile?tones[Number(profile[1])]:undefined;
    const pitch=tone?.[2]??1,rate=tone?.[3]??1;
    if(tone && profile)id=profile[2];
    if(android)void mobileAction("speech",{lang,text:value,voice:id,pitch,rate}).catch(()=>warn(tr("Voice unavailable")));
    else if(window.speechSynthesis){
      const line=new SpeechSynthesisUtterance(value);
      line.pitch=pitch;line.rate=rate;
      line.lang=vi?"vi-VN":"en-US";
      line.voice=speechSynthesis.getVoices().find(v=>v.name===id && v.lang.startsWith(lang))??null;
      speechSynthesis.cancel();speechSynthesis.speak(line);
    }
  }
  function reply(value: string) {
    value = tr(value);
    say(value);
    if(speak)readAloud(value);
  }
  function acknowledge() {
    reply(vi ? "Được thôi." : "Sure.");
  }
  const [partial, preview] = useState("");
  useEffect(() => {
    const el = liveText.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [partial, stage]);
  const [wave, bars] = useState<number[]>([]);
  const [micHelp, helpMic] = useState(false);
  const [devices, setDevices] = useState<{ default?: string; names: string[] }>(
    { names: [] },
  );
  const [mic, setMic] = useState(localStorage.tecMicrophone || "");
  const [catalog, setCatalog] = useState<string[]>();
  const [appFilter, findApp] = useState("");
  useEffect(() => {
    if (!android && native && page === "Settings")
      invoke<typeof devices>("microphones")
        .then(setDevices)
        .catch((e) => warn(notice(e, vi)));
  }, [page, vi]);
  useEffect(() => {
    if (!android || !native) return;
    const handle = async () => {
      if (document.hidden) return;
      void mobileAction<{enabled:boolean}>("spotify",{action:"status"}).then(s=>setAccess(s.enabled)).catch(()=>setAccess(undefined));
      const r = await mobileAction<{ requested: boolean; compact?:boolean }>("assistant").catch(
        () => null,
      );
      setCompact(current => r ? !!r.compact : current ?? false);
      if (r?.requested) {
        setTask(undefined);
        showSentVoice("");
        trail.current=[];
        go("Assistant");

        choose(false);
        target(false);
        write("");
        say("");
        armMic(true);
      }
    };
    void handle();
    window.addEventListener("tec-assist", handle);
    window.addEventListener("focus", handle);
    document.addEventListener("visibilitychange", handle);
    return () => {
      window.removeEventListener("tec-assist", handle);
      window.removeEventListener("focus", handle);
      document.removeEventListener("visibilitychange", handle);
    };
  }, []);
  useEffect(() => {
    if (!apps) return;
    let live = true;
    findApp("");
    setCatalog(undefined);
    if (pc) {
      choose(false);
      draft(vi ? "Mở " : "Open ");
      return;
    }
    invoke<string[]>("installed")
      .then((list) => {
        if (live) setCatalog(list);
      })
      .catch((e) => {
        if (live) {
          choose(false);
          say(notice(e, vi));
        }
      });
    return () => {
      live = false;
    };
  }, [apps, pc]);
  useEffect(()=>{
    if(!android || !native || !idle || activeTask || page==="Welcome")return;
    const readDraft=()=>{
      if(document.hidden)return;
      const key="tec.remoteDraft";
      const item=localStorage.getItem(key);
      if(!item)return;
      localStorage.removeItem(key);
      try{
        const {line,at}=JSON.parse(item);
        if(typeof line!=="string" || !destination(line).remote || !Number.isFinite(at) || Math.abs(Date.now()-at)>30000)return;
        if(text.trim() && !window.confirm(vi?"Thay bản nháp bằng lệnh cho PC?":"Replace your draft with the PC command?"))return;
        change("Assistant");write(line);
        say(vi?"Kiểm tra lệnh rồi nhấn Gửi để xác nhận PC.":"Review the command and press Send to confirm the PC.");
      }catch{/* Ignore invalid drafts. */}
    };
    readDraft();
    window.addEventListener("focus",readDraft);
    document.addEventListener("visibilitychange",readDraft);
    return ()=>{window.removeEventListener("focus",readDraft);document.removeEventListener("visibilitychange",readDraft)};
  },[text,page,idle,activeTask,vi]);
  // Consume each system invocation once, after the local target and composer reset.
  useEffect(() => {
    if (!listenOnOpen) return;
    armMic(false);
    if (compact && assistant && idle && !document.hidden) void microphone();
  }, [listenOnOpen, compact, assistant, idle]);
  const [waiting,setWaiting]=useState(false);
  const wakeSession=useRef<AbortController|null>(null);
  const [canDownload,allowDownload]=useState(false);
  const [missingPack,setMissingPack]=useState("");
  const [backgroundWake,setBackgroundWake]=useState(false);
  const [wakeState,setWakeState]=useState("");
  const wakeMessages:Record<string,[string,string]>={
    loading:["Đang chuẩn bị micrô…","Preparing microphone…"],
    listening:["Đang nghe · Gọi “Hi TEC” hoặc “TEC”","Listening · Say “Hi TEC” or “TEC”"],
    sound:["Đã nghe âm thanh · Đang chờ câu gọi","Sound detected · Waiting for the wake phrase"],
    media:["Đang phát âm thanh · Hãy gọi đầy đủ “Hi Tét”","Media playing · Say the full greeting “Hi Tét”"],
    silenced:["Android đang chặn âm thanh từ micrô. Kiểm tra quyền micrô và ứng dụng đang ghi âm.","Android has silenced the microphone. Check microphone access and other recording apps."],
    call:["Tạm dừng trong cuộc gọi","Paused during a call"],
    locked:["Tạm dừng khi khóa máy","Paused while locked"],
    inApp:["TEC đang dùng micrô trong ứng dụng","Microphone in use by TEC"],
    retry:["Đang kết nối lại micrô…","Reconnecting microphone…"],
    opening:["Đã nhận câu gọi · Đang mở trợ lý…","Wake phrase detected · Opening assistant…"],
    panel:["Trợ lý nổi đang mở","Assistant panel open"],
    failed:["Đã nhận câu gọi nhưng bảng nổi chưa hiện. Kiểm tra trợ lý mặc định.","Wake phrase detected but the panel did not appear. Check the default assistant."]
  };
  const [wakeError,setWakeError]=useState("");
  const [assistantSelected,setAssistantSelected]=useState(false);
  const [offerPlayers,showPlayers]=useState(false);
  const [savedVoice,saveVoice]=useState("");
  useEffect(()=>{
    if(page!=="Settings" || !android || !native)return;
    const check=()=>{void mobileAction<{selected:boolean,canDownload:boolean,wakeActive:boolean,wakeState:string,wakeError:string}>("assistant",{status:true})
      .then(r=>{setBackgroundWake(!!r.wakeActive);setWakeState(r.wakeState||"");setWakeError(r.wakeError||"");setAssistantSelected(!!r.selected);allowDownload(!!r.canDownload)}).catch(()=>setAssistantSelected(false))};
    check();
    const poll=section==="wake"?window.setInterval(check,2000):0;
    window.addEventListener("focus",check);
    document.addEventListener("visibilitychange",check);
    return ()=>{clearInterval(poll);window.removeEventListener("focus",check);document.removeEventListener("visibilitychange",check)};
  },[page,section]);
  // A separate capture owner lets manual recording and TEC Mini preempt wake listening.
  useEffect(()=>{
    if(android||floating||!native||!backgroundWake||!idle)return;
    let closed=false, mic:Recording|undefined;
    const listen=async()=>{
      let failures=0;
      while(!closed){
        try{
          if(!await invoke<boolean>("mini_visible") && !closed){
            const heard=await record(lang,{current:0},r=>{mic=r;if(closed)r.end(true)},
              ()=>{},()=>{},undefined,cleanSpeech,undefined,undefined,true,true);
            mic=undefined;
            failures=0;
            if(!closed && wakePhrase(heard)!==undefined){
              await invoke("panel",{action:"wake"});
            }
          }
        }catch(e){
          if(closed)return;
          if(!/MIC_TIMEOUT|MIC_SILENT|MIC_SHORT/.test(String(e)) && !await invoke<boolean>("mini_visible").catch(()=>false) && ++failures>=3){
            setBackgroundWake(false);setWakeError(String(e));say(notice(e,vi));return;
          }
        }
        await new Promise(resolve=>setTimeout(resolve,closed?0:450));
      }
    };
    void listen();
    return ()=>{closed=true;mic?.end(true)};
  },[backgroundWake,idle,lang]);
  const [probeResult,setProbeResult]=useState("");
  const [probing,setProbing]=useState(false);
  useEffect(()=>{
    if(section!=="wake" || page!=="Settings")setProbeResult("");
  },[section,page]);
  const probe=useRef<AbortController|null>(null);
  useEffect(()=>()=>{probe.current?.abort()},[section,page]);
  async function testCommand(){
    if(pending.current || !idle || activeTask || scheduled || document.hidden)return;
    const session=new AbortController();
    probe.current=session;
    pending.current=true;
    setProbing(true);
    setStage("opening");
    setProbeResult(vi?"Đang mở micrô…":"Opening microphone…");
    const abort=()=>session.abort();
    const timeout=window.setTimeout(abort,20000);
    let processing=0;
    try{
      const result=await record(lang,{current:0},mic=>{
        if(session.signal.aborted){mic.end(true);return}
        session.signal.addEventListener("abort",()=>mic.end(true),{once:true});
        setProbeResult(vi?"Nói một lệnh để thử…":"Say a test command…");
      },line=>{if(line && !session.signal.aborted)setProbeResult(line)},()=>{
        if(!processing)processing=performance.now();
      });
      if(session.signal.aborted)return;
      const duration=processing ? Math.round(performance.now()-processing) : null;
      const timing=duration===null?"":(vi?" · Xử lý cuối ":" · Final processing ")+duration+" ms";
      setProbeResult(result ? result+timing : notice("MIC_TIMEOUT",vi));
    }catch(e){
      if(!session.signal.aborted)setProbeResult(notice(e,vi));
    }finally{
      clearTimeout(timeout);
      if(session.signal.aborted)setProbeResult("");
      probe.current=null;
      pending.current=false;
      setProbing(false);
      setStage("idle");
    }
  }
  async function waitForWake(test=false){
    if(pending.current || !idle || activeTask || text.trim() || pc)return;
    change("Assistant");
    const session=new AbortController();
    wakeSession.current=session;
    const abort=()=>session.abort();
    const hide=()=>{if(document.hidden)abort()};
    document.addEventListener("visibilitychange",hide);
    window.addEventListener("blur",abort);
    const deadline=window.setTimeout(abort,300000);
    pending.current=true;
    setMissingPack("");setWaiting(true);setStage("waiting");
    let next:string|undefined;
    try{
      while(!session.signal.aborted){
        say(vi?"Đang chờ “Hi Tét” trên thiết bị…":"Listening locally for “Hi Tét”…");
        try{
          const heard=await record(lang,level,r=>{
            if(session.signal.aborted)r.end(true);
            else session.signal.addEventListener("abort",()=>r.end(true),{once:true});
          },()=>{},()=>{},undefined,cleanSpeech,undefined,undefined,true);
          if(session.signal.aborted || document.hidden)break;
          next=wakePhrase(heard);
          if(next!==undefined)break;
        }catch(e){
          if(!String(e).includes("MIC_TIMEOUT"))throw e;
        }
        await new Promise(resolve=>setTimeout(resolve,450));
      }
    }catch(e){
      if(String(e).includes("MIC_LANGUAGE"))setMissingPack(lang);
      say(notice(e,vi));
    }
    finally{
      clearTimeout(deadline);
      document.removeEventListener("visibilitychange",hide);
      window.removeEventListener("blur",abort);
      wakeSession.current=null;pending.current=false;setWaiting(false);setStage("idle");
    }
    if(session.signal.aborted || document.hidden){say(vi?"Đã dừng nghe câu gọi.":"Wake listening stopped.");return}
    if(next===undefined)return;
    if(test){say(vi?"Đã nhận câu gọi Tét.":"Wake phrase detected.");return}
    try{
      if(android)await mobileAction("assistant",{show:true});
      else await invoke("panel",{action:"wake"});
    }catch(e){say(notice(e,vi))}
  }
  const [scheduled,schedule]=useState("");
  const [seconds,setSeconds]=useState(2);
  const voiceDue=useRef({line:"",time:0});
  const [inProgress,setInProgress]=useState(0);
  const spokenKey=(line:string)=>line.trim().toLowerCase().replace(/[.!?…]+$/u,"");
  function queueVoice(line:string){
    if(voiceDue.current.line!==spokenKey(line))voiceDue.current={line:spokenKey(line),time:Date.now()+1000};
    write(line);say("");setSeconds(1);schedule(line);
  }
  useEffect(()=>{
    if(!scheduled)return;
    if(text!==scheduled||!idle||pc||!handsFree||!assistant||activeTask||drawer||apps||document.hidden){schedule("");return}
    const abort=()=>schedule("");
    const end=voiceDue.current.time;
    const interval=setInterval(()=>setSeconds(Math.max(1,Math.ceil((end-Date.now())/1000))),150);
    const timeout=setTimeout(()=>{
      if(!document.hidden){schedule("");showSentVoice(scheduled);void run(undefined,scheduled)}
    },Math.max(0,end-Date.now()));
    document.addEventListener("visibilitychange",abort);
    return ()=>{clearTimeout(timeout);clearInterval(interval);document.removeEventListener("visibilitychange",abort)};
  },[scheduled,text,idle,pc,handsFree,assistant,activeTask,drawer,apps]);
  async function microphone(cancel = false) {
    schedule("");
    if (activeTask) return;
    setMissingPack("");
    if (stop.current) {
      reviewVoice.current = true;
      if (sendVoice.current) return;
      stop.current.end(cancel);
      return;
    }
    if (!idle || pending.current) return;
    voiceDue.current={line:"",time:0};
    reviewVoice.current = false;
    sendVoice.current = false;
    setSendingVoice(false);
    let submitted = "";
    showSentVoice("");
    pending.current = true;
    say("");
    choose(false);
    helpMic(false);
    preview("");
    bars([]);

    setStage("opening");
    window.speechSynthesis?.cancel();
    try {
      let names:string[]=pc?[]:catalog??[];
      let revision=0;
      const lookup=pc||text.trim()?Promise.resolve():invoke<string[]>("installed")
        .then(list=>{names=list;revision++}).catch(()=>{});
      const normalize=(line:string)=>selectionCommand(line)?naturalLine(line):text.trim()||transport(command(line).target)?cleanSpeech(line):voiceCommand(naturalLine(line),names,pc,website);
      const heard = await record(
        lang,
        level,
        (r) => {
          stop.current = r;
          setStage("listening");
        },
        (line, amp) => {
          preview(line);
          if(handsFree && !pc && !text.trim() && !reviewVoice.current && !sendVoice.current && line && !destination(line).remote &&
              (quickTarget(command(line).target)||playerFor(line)||(android?selectionCommand(line)?.launch:!!selectionCommand(line)))){
            if(voiceDue.current.line!==spokenKey(line))voiceDue.current={line:spokenKey(line),time:Date.now()+1000};
            setInProgress(Math.max(0,Math.ceil((voiceDue.current.time-Date.now())/1000))||-1);
          }else{voiceDue.current={line:"",time:0};setInProgress(0)}
          bars((prev) => [...prev.slice(-37), amp]);
        },
        () => setStage("processing"),
        handsFree && !pc && !text.trim() ? (line) =>
          !!greet(line, vi) || !!selectionCommand(line)||quickTarget(command(line).target) : undefined,
        normalize,
        (line) => {
          if (pc || text.trim()) return false;
          const raw = commandLine(cleanSpeech(line)).replace(/[.!?…]+$/u,"").trim();
          const name = raw.match(/^(?:open|launch|mở|bật)\s+(.+)$/iu)?.[1];
          return !!name && names.filter(n=>n.toLowerCase()===name.toLowerCase()).length===1
            && command(raw).target==="app";
        },
        ()=>revision,
      );
      if(heard && !greet(heard,vi) && !text.trim() && !selectionCommand(heard) && command(heard).target==="app"){
        preview(normalize(heard));
        await Promise.race([lookup,new Promise(resolve=>setTimeout(resolve,launchCandidate(heard) || /^(?:open|launch|mở|bật|đóng|close) /iu.test(commandLine(heard))?180:80))]);
      }
      const value = destination(heard).remote ? heard : normalize(heard);
      if (heard && !value) throw Error("MIC_TIMEOUT");
      if (value) {
        const combined = text.trimEnd() ? text.trimEnd() + " " + value : value;
        const automatic = !destination(heard).remote && !reviewVoice.current && handsFree &&
          !text.trim() &&
          !pc &&
          (greet(value, vi) ||
            (android?selectionCommand(value)?.launch:!!selectionCommand(value)) || !!playerFor(value) || quickTarget(command(value).target));
        if(automatic && !sendVoice.current)queueVoice(combined.trim());
        else if (sendVoice.current) {
          submitted = combined.trim();
          showSentVoice(text.trim()?submitted:heard);
          write("");
        } else {
          write(combined);
          say(tr("Review the text before continuing."));
        }
      }
    } catch (e) {
      helpMic(
        String(e).includes("MIC_DENIED") || String(e).includes("MIC_ACCESS"),
      );
      say(notice(e, vi));
    } finally {
      pending.current = false;
      stop.current = null;
      setInProgress(0);preview("");
      setStage("idle");
    }
    // Pass the final transcript to the dispatcher directly. Do not wait for
    // a textarea render or replay a submit through a React effect.
    if (submitted) await run(undefined, submitted);
  }
  useEffect(() => {
    const back=()=>{
      if(scheduled){schedule("");return}
      if(probe.current){probe.current.abort();return}
      if(wakeSession.current){wakeSession.current.abort();return}
      if(section){openSection("");return}
      if(drawer){setDrawer(false);return}
      if(floating){closePanel();return}
      if(compact && !activeTask) {
        if(recording) void microphone(true);
        void mobileAction("assistant",{dismiss:true});
      } else if(recording) void microphone(true);
      else if(apps) choose(false);
      else if(activeTask)setTask(undefined);
      else if(deletion && !deleting)confirmHistory(undefined);
      else if(confirm!==undefined)ask(undefined);
      else if(selected.length)selectHistory([]);
      else if(!assistant && page!=="Welcome"){
        if(idle && !deleting)change(trail.current.pop()??"Assistant",true);
      } else if(android)void mobileAction("assistant",{dismiss:true});
      else say("");
    };
    const showMicrophone=(e:StorageEvent)=>{
      if(!floating && !android && e.key==="tec.showMicrophone"){change("Settings");openSection("device")}
    };
    window.addEventListener("storage",showMicrophone);
    window.addEventListener("tec-back",back);
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.code === "Space" && assistant && !e.repeat) {
        e.preventDefault();
        document.getElementById("mic")?.click();
      }
      if(e.key==="Escape")back();
    };
    window.addEventListener("keydown", key);
    return () => {window.removeEventListener("storage",showMicrophone);window.removeEventListener("keydown", key);window.removeEventListener("tec-back",back)};
  });
  const [windowChoices, setWindowChoices] = useState<
    { key: string; title: string }[]
  >([]);
  const [desktopBusy, setDesktopBusy] = useState(false);
  useEffect(() => setWindowChoices([]), [text, page, pc]);
  async function run(choice?: string, voiceText?: string) {
    schedule("");
    if(pending.current)return;
    showPlayers(false);
    const requested=naturalLine(voiceText??text);
    const {line:raw,remote}=destination(requested);
    if(android && remote){
      if(!idle || pending.current)return;
      if(!link.remote?.permissions.includes("control") || !link.info?.peer){
        say(vi?"Kiểm tra kết nối và quyền điều khiển PC trong Không gian.":"Check PC connection and control permission in Space.");return;
      }
      if(!window.confirm((vi?"Gửi đến PC ":"Send to PC ")+link.info.peer.slice(0,6)+" · "+raw))return;
      pending.current=true;
      try{
        await execute(raw,true);say(tr("Requested on PC."));write("");await entries("history",requested);
      }catch(e){say(notice(e,vi))}finally{pending.current=false}
      return;
    }
    const selection=selectionCommand(raw);
    if(android && !pc && selection?.launch){
      pending.current=true;
      try{
        await mobileAction("assistant",{selection});
        write("");say("");
      }catch{say(vi?"Chọn TEC làm trợ lý và bật Trợ năng.":"Select TEC as assistant and enable accessibility.")}
      finally{pending.current=false}
      return;
    }
    if(!android && !pc && selection){
      const chat=selection.target==="firstChat";
      const app=selection.query==="ab"?"Apexbolt":selection.query==="zalo"?"Zalo":chat?"Messenger":"YouTube";
      pending.current=true;setDesktopBusy(true);
      try{
        await invoke("first_visible_video",{chat,app:selection.query,launch:selection.launch,
          ...("position" in selection?{position:selection.position,contact:selection.contact}:{})});
        say(chat?(vi?"Đã chọn cuộc trò chuyện trên ":"Selected a conversation in ")+app+".":vi?"Đã mở video trên YouTube.":"Opened video on YouTube.");
        write("");await entries("history",raw);
      }catch(e){
        write(raw);
        say(String(e).includes("UNVERIFIED")?(vi?"Chưa xác nhận được. Hãy kiểm tra trước khi thử lại.":"Check the result before retrying."):
          app==="Apexbolt" || app==="Zalo"?(vi?"Kiểm tra danh sách trò chuyện và tên trên ":"Check the conversation list and name in ")+app+".":
          chat?(vi?"Kiểm tra tên và quyền của tiện ích TEC trên www.messenger.com.":"Check the name and TEC extension access on www.messenger.com."):(vi?"Kiểm tra video và quyền của tiện ích TEC trên www.youtube.com.":"Check the video and TEC extension access on www.youtube.com."));
      }finally{pending.current=false;setDesktopBusy(false)}
      return;
    }
    if(android && firstChat(raw)){
      say(vi?"Mở danh sách chat Messenger, Apexbolt hoặc Zalo rồi gọi trợ lý nổi.":"Invoke TEC over the Messenger, Apexbolt or Zalo chat list.");return;
    }
    if(android && firstVideo(raw)){
      say(vi?"Gọi trợ lý nổi trên video trong Chrome hoặc YouTube và bật Trợ năng cho TEC.":"Enable TEC Accessibility and invoke the overlay over Chrome or YouTube.");return;
    }
    if (!raw || !idle) return;
    choose(false);
    if(pc && (!link.remote || !chosenPeer.current || chosenPeer.current!==link.info?.peer)){
      say(vi?"PC đã ngắt kết nối. Chọn lại thiết bị.":"PC disconnected. Select the device again.");return;
    }
    const welcome = greet(raw, vi);
    if (welcome) {
      reply(welcome);
      write("");
      return;
    }
    const job = task(raw);
    if (job && (!pc || job.name.startsWith("https://"))) {
      if (pc && !link.remote?.permissions.includes("browser")) {
        say(vi ? "Trên PC, mở Không gian và bật quyền điều hướng trình duyệt." : "Enable browser navigation in Space on the PC.");
        return;
      }
      setTask({...job,launchFirst:!pc && /^(open|launch|mở|truy cập)\s/iu.test(raw)});
      return;
    }
    const plan = pc ? undefined : mediaPlan(raw, mediaApp.current || (/^(?:pause|stop|tạm dừng|dừng nhạc)[.!?]*$/iu.test(raw)?"Spotify":""));
    let action = command(raw);
    if (!pc && action.target === "app" && action.query && hasCustomAlias(action.query)) {
      const names = await invoke<string[]>("installed").catch(() => []);
      action = command(voiceCommand(raw, names, false, website));
    }
    if (!plan && action.target === "invalid") {
      say(
        vi
          ? "Hãy nhập tên ứng dụng, không kèm đường dẫn hay lệnh khác."
          : "Enter an app name without a path or extra commands.",
      );
      return;
    }
    if (pending.current) return;
    pending.current = true;
    try {
      const chosen=playerFor(raw,player);
      if(!pc && native && chosen){
        setDesktopBusy(true);
        if(android)await invoke("launch",{target:"player",query:chosen});
        else await invoke("media",{name:chosen,action:"play",query:""});
        say((vi?"Đã gửi yêu cầu phát đến ":"Playback requested in ")+chosen);write("");
        await entries("history",raw);return;
      }
      if (!pc && native && transport(action.target) && !/spotify/iu.test(raw)) {
        setDesktopBusy(true);
        let result="sent";
        if(android){
          const active=async()=> (await mobileAction<{active:boolean}>("playback")).active;
          const before=await active().catch(()=>false);
          await invoke("launch",{target:"transport",query:action.target});
          if(["resume","pause"].includes(action.target)){
            await new Promise(resolve=>setTimeout(resolve,900));
            const after=await active().catch(()=>undefined);
            result=action.target==="resume"&&after?"playing":action.target==="pause"&&before&&after===false?"paused":"unknown";
          }
        }else result=await invoke<string>("transport",{action:action.target});
        showPlayers(result==="unknown" && action.target==="resume");
        say(result==="playing"?(vi?"Thiết bị đang phát âm thanh.":"Audio is playing."):
          result==="paused"?(vi?"Âm thanh đã dừng.":"Audio stopped."):
          result==="unknown"?(vi?"Đã gửi lệnh. Chưa xác nhận được trạng thái.":"Sent. Playback status unconfirmed."):
          (vi?"Đã gửi lệnh đến trình phát.":"Sent to the player."));
        write("");
        await entries("history",raw);
        return;
      }
      if (
        plan &&
        !(
          plan.name.toLowerCase() === "spotify" &&
          ["play", "next", "previous"].includes(plan.action) &&
          ["resume", "next", "previous"].includes(action.target)
        )
      ) {
        setDesktopBusy(true);
        acknowledge();
        const reused = await invoke<boolean>("media", plan);
        mediaApp.current = plan.name;
        say(
          plan.name +
            " · " +
            (reused
              ? vi
                ? "Đã dùng lại thao tác"
                : "Reused control"
              : vi
                ? "Đã gửi thao tác và lưu mẫu"
                : "Control requested and saved"),
        );
        write("");
        await entries("history", raw);
        return;
      }
      if (
        action.target === "resume" ||
        action.target === "playList" ||
        action.target === "next" ||
        action.target === "previous"
      ) {
        if (pc || !native) {
          say(
            vi
              ? "Hãy chạy lệnh này trực tiếp trong TEC trên Windows."
              : "Run this command directly in TEC on Windows.",
          );
          return;
        }
        setDesktopBusy(true);
        acknowledge();
        setWindowChoices([]);
        say(vi ? "Đang điều khiển Spotify…" : "Controlling Spotify…");
        const result = android
          ? await mobileAction<{ already?: boolean }>("spotify", {
              action: action.target,
              name: action.query || "",
            })
          : await invoke<{ already?: boolean }>("desktop_action", {
              action: action.target,
              name: action.query || "",
              choice: null,
            });
        mediaApp.current = "Spotify";
        const messages = {
          resume: [
            "Resuming the current track.",
            "Đang phát tiếp bài hiện tại.",
          ],
          playList: ["Playing the playlist.", "Đang phát danh sách nhạc."],
          next: [
            "Skipping to the next track.",
            "Đang chuyển sang bài tiếp theo.",
          ],
          previous: [
            "Going back to the previous track.",
            "Đang quay lại bài trước.",
          ],
        };
        reply(
          result.already
            ? vi
              ? "Nhạc đang phát."
              : "Already playing."
            : messages[action.target as keyof typeof messages][vi ? 1 : 0],
        );
        write("");
        await entries("history", raw);
        return;
      }
      if (action.target === "close" || action.target === "playlist") {
        setWindowChoices([]);
        if ((android && action.target === "close") || pc || !native) {
          say(
            vi
              ? "Hãy chạy lệnh này trực tiếp trong TEC trên Windows."
              : "Run this command directly in TEC on Windows.",
          );
          return;
        }
        const name = action.query || "";
        const display =
          windowChoices.find((w) => w.key === choice)?.title ?? name;
        if (!name) {
          say(
            vi
              ? "Bạn muốn mở playlist nào trên Spotify?"
              : "Which Spotify playlist would you like to open?",
          );
          return;
        }
        setDesktopBusy(true);
        say(
          action.target === "playlist"
            ? vi
              ? "Đang tìm trong thư viện Spotify…"
              : "Searching your Spotify library…"
            : vi
              ? "Đang tìm cửa sổ…"
              : "Looking for the window…",
        );
        if (android) {
          await mobileAction("spotify", { action: action.target, name });
          mediaApp.current = "Spotify";
          reply(
            (vi ? "Đã yêu cầu mở playlist " : "Requested playlist ") +
              name +
              " · Spotify",
          );
          write("");
          await entries("history", raw);
          return;
        }
        const result = await invoke<{
          unmatched?: boolean;
          choices?: { key: string; title: string }[];
        }>("desktop_action", {
          action: action.target,
          name,
          choice: choice ?? null,
        });
        if (result.choices) {
          setWindowChoices(result.choices);
          say(
            result.unmatched
              ? vi
                ? "Không khớp tên ứng dụng. Chọn cửa sổ cần đóng."
                : "No exact app match. Choose the window to close."
              : vi
                ? "Chọn cửa sổ bạn muốn đóng."
                : "Choose the window to close.",
          );
          return;
        }
        mediaApp.current = action.target === "playlist" ? "Spotify" : "";
        reply(
          action.target === "close"
            ? (vi ? "Đã gửi yêu cầu đóng " : "Requested to close ") +
                display +
                "."
            : (vi ? "Đã yêu cầu mở playlist " : "Requested playlist ") +
                name +
                " · Spotify",
        );
        write("");
        await entries("history", raw);
        return;
      }
      if (action.target === "draft" && native && (await runNamed(raw, pc))) {
        reply(pc ? tr("Actions requested on PC.") : tr("Actions requested."));
        write("");
        return;
      }
      if (pc) {
        if (!link.remote?.permissions.includes("control"))
          throw Error("PC offline or control disabled. Check Space.");
        await execute(raw, true);
        reply("Requested on PC.");
        write("");
        await entries("history", raw);
        return;
      }
      if (action.target === "draft") {
        if (
          native &&
          (!android || link.remote?.permissions.includes("ai")) &&
          (raw.endsWith("?") ||
            /^(?:what|why|who|how|when|where|tại sao|vì sao|ai là|giải thích|cho tôi biết) /iu.test(
              raw,
            ))
        ) {
          setDesktopBusy(true);
          say(vi ? "Đang suy nghĩ…" : "Thinking…");
          const answer = await invoke<{ text: string }>(
            android ? "space" : "assistant",
            {
              request: {
                op: android ? "ai" : "local",
                task: "ask",
                lang,
                text: raw,
                memory: "",
                approved: false,
              },
            },
          );
          reply(answer.text);
          write("");
          await entries("history", raw);
          return;
        }
        say(
          vi
            ? "TEC chưa hiểu lệnh này. Hãy thử diễn đạt lại hoặc chọn ✨ để hỏi AI."
            : "Command not recognized. Try rephrasing or tap ✨ to ask AI.",
        );
        return;
      }
      if (action.target === "time")
        reply(
          new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
        );
      else {
        if(android && ["chrome_extensions","chrome_store"].includes(action.target)){
          say(vi?"Chọn PC đã ghép đôi để quản lý tiện ích Chrome trên Windows.":"Choose a paired PC to manage Chrome extensions on Windows.");
          return;
        }
        if (!android && action.target === "settings") {
          change("Settings");
          write("");
          return;
        }
        if (!native) throw Error("Open the Windows app to run this command.");
        setDesktopBusy(true);
        acknowledge();
        await invoke(android ? "launch" : "launch_local", {
          target:
            android && action.target === "notepad" ? "app" : action.target,
          query:
            android && action.target === "notepad"
              ? "Notepad"
              : action.query || "",
        });
        mediaApp.current = action.name || "";
        say(
          (vi ? "Đã gửi yêu cầu mở " : tr("Requested ")) +
            (action.name || (action.target === "web" ? "Google" : "YouTube")) +
            ".",
        );
      }
      await entries("history", raw);
      write("");
      if(floating && action.target!=="time")closePanel();
    } catch (e) {
      const code = String(e);
      if(code.includes("MEDIA_MISSING") && action.target==="resume")showPlayers(true);
      if(voiceText)write(voiceText);
      reply(
        code.includes("APP_NOT_FOREGROUND")
          ? vi?"Android chưa chuyển ứng dụng. Hãy thử mở từ màn hình chính và kiểm tra khóa ứng dụng.":"Android did not switch apps. Try the launcher and check app lock."
          : code.includes("MEDIA_ACCESS")
          ? vi
            ? "Hãy bật TEC trong Trợ năng để điều khiển media."
            : "Enable TEC in Accessibility for media controls."
          : code.includes("MEDIA_AMBIGUOUS")
            ? vi
              ? "Có nhiều kết quả. Hãy chọn thủ công hoặc nói tên cụ thể hơn."
              : "Multiple matches. Choose manually or be more specific."
            : code.includes("MEDIA_MISSING")
              ? vi
                ? "Không tìm thấy trình phát hoặc nút điều khiển. Hãy mở ứng dụng nhạc."
                : "No matching control. Open the player and show its controls."
              : notice(e, vi),
      );
    } finally {
      setDesktopBusy(false);
      pending.current = false;
    }
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      say("Copied to clipboard.");
    } catch {
      say("Select the text and press Ctrl+C to copy.");
    }
  }
  const rows = list.filter((e) =>
    e.body.toLowerCase().includes(query.toLowerCase()),
  );
  const title = waiting?(vi?"Đang chờ câu gọi":"Waiting for wake phrase"):recording
    ? tr("Listening…")
    : stage === "processing"
      ? tr("Transcribing…")
      : stage === "opening"
        ? tr("Connecting…")
        : vi
          ? "Xin chào, mình là TEC."
          : "Hi, I’m TEC.";
  const explore=vi?"Khám phá":"Explore";
  const samples=vi?["Mở Messenger","Phát tiếp nhạc","Mấy giờ rồi?"]:["Open Messenger","Resume playback","What time is it?"];
  const guide=vi?[
    "Chạm micrô và nói “Mở Messenger”. Bạn cũng có thể gõ lệnh rồi nhấn gửi.",
    "Vào Thư viện, chọn ứng dụng và thêm cách gọi riêng, kể cả một chữ cái.",
    "Khi có trình phát đang hoạt động, hãy thử nói “Tạm dừng” hoặc “Bài tiếp theo”.",
    "Mở Không gian để ghép đôi. Trên điện thoại, chọn PC trước khi gửi lệnh cho máy tính.",
    "Vào Cài đặt → Gọi TEC bằng giọng nói. Nhấn Thử nói, rồi gọi “Hi Tét”."
  ]:[
    "Tap the microphone and say “Open Messenger”, or type a command and press Send.",
    "Pick an app in Library and add a spoken shortcut, even a single letter.",
    "With a player active, try “Pause” or “Next track”.",
    "Pair your devices in Space. On your phone, select the PC before sending a command.",
    "In Settings → Wake by voice, select Test and say “Hi Tét”."
  ];
  const settingsOffset=useRef(0);
  const settingsPage=useRef<HTMLElement>(null);
  React.useLayoutEffect(()=>{
    if(page==="Settings" && !section && settingsPage.current)
      settingsPage.current.scrollTop=settingsOffset.current;
  },[page,section]);
  if(compact===undefined)return null;
  // Prefer different installed speakers. Android often lists local and network copies.
  const sources=new Map<string,typeof voices[number]>();
  for(const v of voices){
    const key=v.id.replace(/[-_](?:local|network|online)$/i,"");
    if(!sources.has(key)||v.local)sources.set(key,v);
  }
  const speakers=Array.from(sources.values()).sort((a,b)=>Number(b.local)-Number(a.local)||a.id.localeCompare(b.id));
  const profiles=tones.map(([name,style],i)=>{
    const source=speakers[i%speakers.length];
    return {name,style,id:"tec-tone-"+i+":"+(source?.id||""),local:source?.local};
  });
  const groups=[
    ["wake",vi?"Gọi TEC bằng giọng nói":"Wake by voice"],
    ["device",android?(vi?"Trợ lý và quyền":"Assistant and permissions"):(vi?"Micrô và Windows":"Microphone and Windows")],
    ["voice",vi?"Thư viện giọng đọc":"Voice library"],["music",vi?"Trình phát nhạc":"Music player"],
    ["prefs",vi?"Tùy chọn":"Preferences"],...android?[]:[["ai","AI"],["browser",vi?"Trình duyệt":"Browser"]]
  ];
  const chooser=<button className="cloud-entry" onClick={()=>mobileAction("assistant",{settings:true}).catch(e=>warn(notice(e,vi)))}>
    <Settings2/><span>{vi?"Chọn trợ lý mặc định":"Choose default assistant"}<small>{assistantSelected?(vi?"Đang dùng TEC":"Using TEC"):(vi?"Ứng dụng mặc định → Trợ lý kỹ thuật số → TEC":"Default apps → Digital assistant → TEC")}</small></span><ArrowUpRight/></button>;
  const walkthrough=<GuideCarousel {...{guide,step,setStep,vi}}/>;
  function settingCard([key,title]:string[],index:number){
    const Icon=[AudioLines,android?ShieldCheck:Monitor,Volume2,Music2,Settings2,Sparkles,Globe2][index];
    return <button key={key} className={"feature feature-"+key} onClick={()=>{
      settingsOffset.current=settingsPage.current?.scrollTop??0;
      openSection(key);
    }}><span className="gem"><Icon aria-hidden/></span><span>{title}</span></button>
  }
  const suggestions=<div className="suggestions">{samples.map(s=><button key={s} onClick={()=>draft(s)}><ArrowUpRight/>{s}</button>)}</div>;
  // Avoid flashing the full interface inside a newly created assistant window.

  return (
    <Locale.Provider value={lang}>
      <div className={(dark ? "shell dark" : "shell light")+(compact && assistant?" compact-assist":"")+(collapsed?" collapsed":"")+(floating?" desktop-mini":"")}>
        {!compact && page!=="Welcome" && <>
          {drawer && <button className="shade" onClick={()=>setDrawer(false)} aria-label={tr("Close")}/>}
          <aside className={"rail"+(drawer?" open":"")}>
            <button className="logo" onClick={()=>change("Assistant")}><img src="/logo.svg" alt="TEC"/></button>
            {tabs.map(([name,Icon])=><button key={name} className={page===name?"current":""} disabled={!idle} onClick={()=>change(name)}>
              <Icon/>{name==="Explore"?explore:tr(name)}</button>)}
            {!!recent.length && <small>{vi?"Gần đây":"Recent"}</small>}
            {recent.map(row=><button className="recent" key={row.id} disabled={!idle} onClick={()=>draft(row.body)}><Clock3/><span>{row.body}</span></button>)}
            <button className="fresh" disabled={!idle} onClick={()=>{setTask(undefined);draft("")}}><Plus/>{vi?"Lệnh mới":"New command"}</button>
            <button disabled={!idle} onClick={()=>change("Settings")}><Settings2/>{tr("Settings")}</button>
          </aside>
        </>}
        <header>
          {!android && page!=="Welcome" && <button className="collapse" aria-label={vi?"Menu bên":"Sidebar"} aria-expanded={!collapsed} onClick={()=>collapse(v=>!v)}><Menu/></button>}
          {page!=="Welcome" && <button className="hamburger" disabled={!idle} aria-label="Menu" aria-expanded={drawer} onClick={()=>setDrawer(true)}><Menu/></button>}
          <button className="logo" onClick={()=>change("Assistant")}><img src="/logo.svg" alt="TEC"/></button>
          {!android && native && page!=="Welcome" && <button className="mini" title="Ctrl + Alt + T" disabled={!idle} onClick={()=>invoke("panel",{action:"open"}).catch(e=>warn(String(e)))}><PanelsTopLeft/>{vi?"Trợ lý nổi":"Mini assistant"}</button>}
          {!android && backgroundWake && <button className="mini" onClick={()=>setBackgroundWake(false)}><Mic size={16}/>{vi?"Dừng nghe nền":"Stop wake listening"}</button>}
          <div className="tools">
            <label className="language" title={tr("Recognition language")}>
              <Globe2 size={16} />
              {lang.toUpperCase()}
              <ChevronDown size={14} />
              <select
                aria-label={tr("Recognition language")}
                value={lang}
                disabled={!idle}
                onChange={(e) => language(e.target.value)}
              >
                <option value="en">English</option>
                <option value="vi">Tiếng Việt</option>
              </select>
            </label>
            <button
              title={dark ? tr("Light theme") : tr("Dark theme")}
              aria-label={tr("Toggle theme")}
              onClick={() => theme(!dark)}
            >
              {dark ? <Sun /> : <Moon />}
            </button>
            <button
              aria-label={tr("Settings")}
              title={tr("Settings")}
              disabled={!idle}
              className={page === "Settings" ? "current" : ""}
              onClick={() =>
                change(page === "Settings" ? "Assistant" : "Settings")
              }
            >
              <Settings2 />
            </button>
          </div>
        </header>
        <CloudPanel visible={page === "Cloud"} navigate={change} />
        {page === "Cloud" ? null : page === "Welcome" ? (
          <article className="space welcome">
            <img src="/logo.svg" alt="TEC" />
            <h2>{tr("Your personal AI agent")}</h2>
            <p>
              {tr(
                "Speak or type in English or Vietnamese. Use the sparkle button for local AI. Review commands before running them.",
              )}
            </p>
            <div className="card">
              <strong>{tr("Start on this device")}</strong>
              <p>
                {tr(
                  "Notes and history stay on this device until you choose what to share. Microphone input starts only when requested. Android speech services may use the network.",
                )}
              </p>
              <div className="row">
                <button
                  className="primary"
                  onClick={() => {
                    localStorage.tecWelcome1 = "1";
                    change("Assistant");
                  }}
                >
                  {tr("Continue offline")}
                </button>
                <button
                  onClick={() => {
                    localStorage.tecWelcome1 = "1";
                    change("Cloud");
                  }}
                >
                  <Cloud size={16} />
                  {tr("Connect TEC Cloud")}
                </button>
              </div>
            </div>
            <small>
              {tr(
                "Settings → TEC Cloud → Help includes privacy, support and signed updates.",
              )}
            </small>
          </article>
        ) : assistant ? (
          <main>
            {compact && <div className="assist-bar" data-tauri-drag-region="">
              <span data-tauri-drag-region="" style={{flex:1}}/>
              <button className="page-close" aria-label={tr("Close")} onClick={()=>{closePanel()}}><X/></button>
            </div>}
            <section className="hero">
              <Wave level={level}/>
              {android && canDownload && missingPack===lang && idle && <button className="primary" onClick={async()=>{
                try{
                  await mobileAction("voice",{op:"download",lang});
                  setMissingPack("");say(vi?"Đã yêu cầu Android tải gói. Hãy thử lại sau khi tải xong.":"Download requested from Android. Retry after installation.");
                }catch(e){say(notice(e,vi))}
              }}>{vi?"Yêu cầu tải gói tiếng Việt":"Request English speech pack"}</button>}
              {floating && !scheduled && !status && !text && <div className="mini-ideas">
                {(vi?["Tắt nhạc","Mở video đầu tiên","Mở phiên chat đầu tiên"]:["Stop music","Open first video","Open first chat"]).map(label=>
                  <button key={label} onClick={()=>{stop.current?.end(true);write(label);say(vi?"Nhấn Gửi để xác nhận.":"Tap Send to confirm.")}}>{label}</button>)}
              </div>}
              {!!inProgress && !scheduled && <button className="primary" onClick={()=>{reviewVoice.current=true;setInProgress(0)}}>
                {inProgress<0?(vi?"Đang xác nhận… · Hủy":"Finalizing… · Cancel"):vi?"Gửi sau "+inProgress+" giây · Hủy":"Sending in "+inProgress+"s · Cancel"}
              </button>}
              {scheduled && <button className="primary" onClick={()=>schedule("")}>{vi?"Gửi sau "+seconds+" giây · Hủy":"Sending in "+seconds+"s · Cancel"}</button>}
              {waiting && <button className="primary" onClick={()=>wakeSession.current?.abort()}><Square/>{vi?"Dừng nghe":"Stop listening"}</button>}
              {offerPlayers && idle && <div className="suggestions">{["Spotify","YouTube Music","Zing MP3"].map(name=>
                <button key={name} onClick={()=>{showPlayers(false);draft((vi?"Mở ":"Open ")+name)}}>{name}</button>)}</div>}
              <h1>{tr(title)}</h1>
              <div className="subtitle" role="status" hidden={!!scheduled}>
                {tr(status) ||
                  (pc
                    ? tr("Run on PC · ") + link.info?.peer.slice(0, 6)
                    : "") ||
                  (recording
                    ? handsFree?(vi?"Lệnh nhanh tự gửi sau 1 giây.":"Quick commands send after 1 second."):(vi?"Nhấn Gửi hoặc dừng để xem lại.":"Send or stop to review.")
                    : idle
                      ? vi
                        ? "Nhấn micrô hoặc nhập nội dung bên dưới."
                        : tr("Tap the microphone or type below.")
                      : tr("Processing on this device"))}
              </div>
              {!compact && idle && !activeTask && !apps && !text && !pc && <>
                <button className="discover" onClick={()=>change("Explore")}><span><strong>{explore} TEC</strong><small>{vi?"Thử lệnh và xem hướng dẫn":"Try commands and see how they work"}</small></span><Compass/></button>
                {suggestions}
              </>}
            </section>
            {activeTask && (
              <TaskPanel
                task={activeTask}
                remote={android && pc && activeTask.name.startsWith("https://")}
                android={android}
                vi={vi}
                close={() => setTask(undefined)}
              />
            )}
            <div className="commands">
              {sentVoice && (
                <div className="sent-voice" role="status">
                  <AudioLines size={17} aria-hidden="true" />
                  <span>{vi ? "Đã nghe" : "Heard"}</span>
                  <bdi>{sentVoice}</bdi>
                </div>
              )}
              {windowChoices.length > 0 && (
                <section className="window-choices">
                  {windowChoices.map((w) => (
                    <button key={w.key} onClick={() => run(w.key, sentVoice || undefined)}>
                      {w.title}
                    </button>
                  ))}
                  <button
                    onClick={() => {
                      setWindowChoices([]);
                      say("");
                    }}
                  >
                    {tr("Cancel")}
                  </button>
                </section>
              )}
              {idle && micHelp && (
                <button
                  className="mic-help"
                  onClick={() =>
                    android ? mobileAction("permissions") : floating ?
                      (localStorage.setItem("tec.showMicrophone",String(Date.now())), closePanel(true)) : change("Settings")
                  }
                >
                  {android
                    ? vi
                      ? "Quyền ứng dụng"
                      : "App permissions"
                    : vi
                      ? "Chọn micrô"
                      : "Choose microphone"}
                </button>
              )}
              <div className="composer">
                <button
                  id="mic"
                  disabled={!idle && !recording}
                  className={"mic " + (recording ? "live" : "")}
                  title={
                    android
                      ? tr("Voice input")
                      : tr("Microphone · Ctrl + Space")
                  }
                  aria-label={
                    recording ? tr("Stop recording") : tr("Start recording")
                  }
                  onClick={() => microphone()}
                >
                  {recording ? (
                    <Square fill="currentColor" />
                  ) : idle ? (
                    <Mic />
                  ) : (
                    <LoaderCircle className="spin" />
                  )}
                </button>
                {recording || stage === "processing" ? (
                  <div className="dictation">
                    <div
                      className="live-text"
                      role="status"
                      ref={liveText}
                      dir="auto"
                    >
                      {text && text.trimEnd() + " "}
                      {partial || (!text.trim() && (
                        <span>
                          {recording ? tr("Listening…") : tr("Transcribing…")}
                        </span>
                      ))}
                    </div>
                    {recording && (
                      <div className="level-bars" aria-hidden="true">
                        {Array.from({ length: 38 }, (_, i) => (
                          <i
                            key={i}
                            style={{
                              height:
                                3 +
                                Math.round(
                                  11 *
                                    Math.sqrt(wave[i - 38 + wave.length] || 0),
                                ),
                            }}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <textarea
                    readOnly={!idle || desktopBusy}
                    rows={1}
                    ref={input}
                    value={text}
                    placeholder={
                      vi ? "Nhập lệnh cho TEC…" : tr("Ask TEC to do something…")
                    }
                    onChange={(e) => {
                      choose(false);

                      showSentVoice("");
                      schedule("");write(e.target.value);
                      say("");
                    }}
                    onKeyDown={(e) => {
                      if (
                        e.key === "Enter" &&
                        !e.shiftKey &&
                        !e.nativeEvent.isComposing
                      ) {
                        e.preventDefault();
                        void run();
                      }
                    }}
                  />
                )}
                {idle && !compact && (
                  <button
                    className="ai-open"
                    title={tr("Ask AI, analyze, summarize or draft")}
                    aria-label={tr("Open AI workspace")}
                    onClick={() => change("Intelligence")}
                  >
                    <Sparkles />
                    <span>AI</span>
                  </button>
                )}
                {text && idle && (
                  <button
                    title={tr("Clear")}
                    onClick={() => {
                      write("");

                      say("");
                    }}
                  >
                    <X />
                  </button>
                )}
                {text && idle && !android && (
                  <button title={tr("Copy text")} onClick={() => copy(text)}>
                    <Copy />
                  </button>
                )}
                {recording || (stage === "processing" && !reviewVoice.current && !sendingVoice) ? (
                  <>
                  {recording && <button
                    onClick={() => microphone(true)}
                    aria-label={tr("Cancel recording")}
                    title={tr("Cancel recording")}
                  >
                    <X />
                  </button>}
                  <button className="send" title={vi ? "Gửi lời nói" : "Send voice command"}
                    aria-label={vi ? "Gửi lời nói" : "Send voice command"}
                    onClick={() => { if (stop.current && !sendVoice.current && !reviewVoice.current) { sendVoice.current = true; setSendingVoice(true); stop.current.end(false); setStage("processing"); } }}>
                    <SendIcon size={23} />
                  </button>
                  </>
                ) : idle ? (
                  <button
                    className="send"
                    title={tr("Run command")}
                    aria-label={tr("Run command")}
                    disabled={!text.trim() || !idle || desktopBusy}
                    onClick={() => run()}
                  >
                    <SendIcon size={23} />
                  </button>
                ) : null}
              </div>
              <div className="quick">
                {actions.map(([label, Icon, en, v]) => (
                  <button
                    key={label}
                    disabled={!idle}
                    onClick={() => {
                      if (label === "Open an app") {
                        choose(!apps);
                        return;
                      }
                      draft((vi ? v : en) + text);
                    }}
                  >
                    <Icon />
                    {tr(label)}
                  </button>
                ))}
              </div>
              {apps && (
                <div
                  className="apps"
                  role="group"
                  aria-label={tr("Open an app")}
                >
                  <input
                    type="search"
                    autoFocus
                    placeholder={vi ? "Tìm ứng dụng…" : "Find an app…"}
                    value={appFilter}
                    onChange={(e) => findApp(e.target.value)}
                  />
                  {!catalog ? (
                    <p>{tr("Working…")}</p>
                  ) : (
                    catalog
                      .filter((a) =>
                        a.toLowerCase().includes(appFilter.toLowerCase()),
                      )
                      .map((a) => (
                        <button
                          key={a}
                          onClick={() => draft((vi ? "Mở " : "Open ") + a)}
                        >
                          {a}
                          <ArrowUpRight />
                        </button>
                      ))
                  )}
                  {catalog &&
                    !catalog.some((a) =>
                      a.toLowerCase().includes(appFilter.toLowerCase()),
                    ) && <p>{tr("No matches")}</p>}
                </div>
              )}
            </div>
          </main>
        ) : (
          <article ref={settingsPage} key={page+section} className={page==="Settings"?(section?"settings-detail":"settings-home"):""}>
            <div className="heading">
              <h2>{section?groups.find(([key])=>key===section)?.[1]:page==="Library"?libraryTitle:page==="Explore"?explore:tr(page)}</h2>
              {page === "Notes" ? (
                <button
                  className="primary"
                  disabled={note !== null}
                  onClick={() => editNote("")}
                >
                  <Plus />
                  {tr("New note")}
                </button>
              ) : (
                <button className="page-close" aria-label={section?(vi?"Quay lại":"Back"):tr("Close")} title={section?(vi?"Quay lại":"Back"):tr("Close")} onClick={() => section?openSection(""):change(trail.current.pop()??"Assistant",true)}>
                  {section?<ArrowLeft/>:<X/>}
                </button>
              )}
            </div>
            {problem && <p role="alert">{tr(problem)}</p>}
            {page==="Explore"? <section className="explore">
              {walkthrough}
              {android && chooser}
              <h3>{vi?"Thử một lệnh":"Try a command"}</h3>{suggestions}
              <div className="tiles">{([
                ["Library",Library,vi?"Ứng dụng và web":"Apps and websites"],
                ["Space",Network,tr("Space")],
                ["Notes",BookOpen,tr("Notes")],
                ["Settings",AudioLines,vi?"Cài đặt giọng nói":"Voice settings"]
              ] as const).map(([name,Icon,label])=><button key={name} onClick={()=>change(name)}><Icon/>{label}</button>)}</div>
            </section> : page === "Library" ? (
                <AppLibrary
                  vi={vi}
                  connected={pc}
                  run={(line,edit)=>{
                    change("Assistant");
                    if(edit){write(line);requestAnimationFrame(()=>input.current?.focus());}
                    else void run(undefined,line);
                  }}
                  replay={(name, goals) => {
                    change("Assistant");
                    setTask({ name, goals });
                  }}
                />
            ) : page === "Intelligence" ? (
              <Intelligence
                text={text}
                write={write}
                lang={lang}
                permission={!!link.remote?.permissions.includes("ai")}
                settings={() => {change(android ? "Space" : "Settings");if(!android)openSection("ai")}}
                useText={(s) => {
                  target(false);
                  draft(s);
                }}
              />
            ) : page === "Space" ? (
              <Space
                link={link}
                pc={pc}
                target={target}
                useText={(s) => {
                  target(false);
                  draft(s);
                }}
              />
            ) : page === "Settings" ? (
              <>
                {!section && <div className="settings-guide">{walkthrough}{android && chooser}</div>}
                {!section && <div className="settings-index">
                  <h3>{vi?"Trợ lý và giọng nói":"Assistant and voice"}</h3>
                  <div className="feature-grid">{groups.slice(0,3).map(settingCard)}</div>
                  <h3>{vi?"Công cụ và tùy chỉnh":"Tools and preferences"}</h3>
                  <div className="feature-grid">{groups.slice(3).map((item,i)=>settingCard(item,i+3))}</div>
                  <h3>{vi?"Tài khoản và thư viện":"Account and library"}</h3>
                  <div className="feature-grid">
                    <button className="feature feature-cloud" onClick={()=>{settingsOffset.current=settingsPage.current?.scrollTop??0;change("Cloud")}}>
                      <span className="gem"><Cloud/></span><span>TEC Cloud<small>{vi?"Tài khoản, sao lưu và hỗ trợ":"Account, backup & support"}</small></span><ArrowUpRight/>
                    </button>
                    <button className="feature feature-library" onClick={()=>{settingsOffset.current=settingsPage.current?.scrollTop??0;change("Library")}}>
                      <span className="gem"><Library/></span><span>{libraryTitle}<small>{vi?"Cách gọi, lệnh và thao tác đã học":"Voice aliases, commands and learned actions"}</small></span><ArrowUpRight/>
                    </button>
                  </div>
                </div>}
                {section==="device" && android ? (
                  <section className="panel">
                    <div>
                      <span>{vi?"Gợi ý tên ứng dụng đã cài":"Installed app hints"}<small>{vi?"Chia sẻ tên ứng dụng với dịch vụ giọng nói Android nếu được hỗ trợ. Dịch vụ có thể dùng mạng.":"Share app names with supported Android speech services. They may use the network."}</small></span>
                      <button className="toggle" role="switch" aria-label={vi?"Gợi ý ứng dụng":"App hints"} aria-checked={appHints} onClick={()=>{localStorage.appHints=String(!appHints); hints(!appHints)}}><i /></button>
                    </div>
                    <div>
                      <AudioLines />
                      <span>
                        {vi
                          ? "Trợ lý kỹ thuật số mặc định"
                          : "Default digital assistant"}
                        <small>
                          {vi
                            ? assistantSelected?"Đã chọn TEC. Trong cài đặt nút nguồn, chọn Trợ lý kỹ thuật số nếu máy hỗ trợ.":"Chọn TEC trong cài đặt Android để gọi Trợ lý bằng phím tắt hệ thống."
                            : assistantSelected?"TEC selected. Enable the power button shortcut if available.":"Choose TEC in Android settings to use the system assistant shortcut."}
                        </small>
                      </span>
                      <button
                        className="link"
                        onClick={() =>
                          mobileAction("assistant", { settings: true }).catch(
                            (e) => warn(String(e)),
                          )
                        }
                      >
                        {vi ? "Mở" : "Open"}
                        <ArrowUpRight />
                      </button>
                    </div>
                    <div>
                      <AudioLines />
                      <span>
                        {vi
                          ? "Điều khiển ứng dụng và web"
                          : "App and web controls"}
                        <small>
                          {vi
                            ? "Khi bạn yêu cầu, TEC dùng Trợ năng để đọc nhãn, nhấn nút và điền thông tin. Nội dung chỉ được xử lý trên điện thoại này."
                            : "Optional. On your command, TEC uses Accessibility to read labels, tap controls and fill fields in the app or site you select. Screen contents stay on this phone."}
                        </small>
                      </span>
                      <button
                        className="link"
                        onClick={() =>
                          mobileAction("spotify", { action: "settings" }).catch(
                            (e) => warn(notice(e, vi)),
                          )
                        }
                      >
                        {vi ? "Mở" : "Open"}
                        <ArrowUpRight />
                      </button>
                    </div>
                    <div className="access-guide">
                      <span role="status">{access===true ? (vi?"Trợ năng đã bật":"Accessibility enabled") :
                        access===false ? (vi?"Trợ năng chưa bật cho TEC":"Access not granted or Accessibility is off") :
                        (vi?"Chưa rõ trạng thái Trợ năng":"Accessibility status unavailable")}
                        {access!==true && <small>{vi?"Mở ứng dụng không cần Trợ năng.":"Opening apps does not require Accessibility."}</small>}
                      </span>
                      {access!==true && (
                        <details>
                          <summary>{vi?"Nếu Android chặn quyền":"If Android blocks access"}</summary>
                          <small>
                            {vi?<>Chỉ tiếp tục nếu bạn tin tưởng TEC. Mở Thông tin ứng dụng,
                            nhấn ⋮ rồi chọn “Cho phép cài đặt bị hạn chế” (nếu có).
                            Sau đó, bật TEC trong mục Trợ năng.</>:"Only if you trust TEC, open App info → ⋮ → Allow restricted settings (if available). Then enable TEC under Accessibility."}
                          </small>
                        </details>
                      )}
                      {access!==true && (
                        <button className="link" onClick={()=>mobileAction("permissions").catch(e=>warn(notice(e,vi)))}>
                          {vi?"Thông tin ứng dụng":"App info"}<ArrowUpRight/>
                        </button>
                      )}
                    </div>
                    <div>
                      <Mic />
                      <span>
                        {vi
                          ? "Quyền micrô và camera"
                          : "Microphone and camera permissions"}
                      </span>
                      <button
                        className="link"
                        onClick={() => mobileAction("permissions")}
                      >
                        {vi ? "Mở" : "Open"}
                        <ArrowUpRight />
                      </button>
                    </div>
                  </section>
                ) : null}
                {section==="ai" && !android && <AISettings/>}
                {section==="browser" && !android && <BrowserSettings vi={vi}/>}
                {section==="device" && !android && (
                  <>
                    <h3>{tr("Voice input")}</h3>
                    <section className="panel">
                      <div>
                        <Mic />
                        <span>
                          {vi ? "Micrô" : "Microphone"}
                          <select
                            className="mic-device"
                            aria-label={vi ? "Micrô" : "Microphone"}
                            value={mic}
                            onChange={(e) => {
                              localStorage.tecMicrophone = e.target.value;
                              setMic(e.target.value);
                            }}
                          >
                            <option value="">
                              {vi ? "Mặc định" : "Default"} ·{" "}
                              {devices.default || "—"}
                            </option>
                            {mic && !devices.names.includes(mic) && (
                              <option value={mic}>
                                {mic} · {tr("Offline")}
                              </option>
                            )}
                            {devices.names.map((n) => (
                              <option value={n} key={n}>
                                {n}
                              </option>
                            ))}
                          </select>
                        </span>
                      </div>
                    </section>

                    <h3>Windows</h3>
                    <section className="panel">
                      <div>
                        <Power />
                        <span>
                          {tr("Start TEC when I sign in")}
                          <small>
                            {tr(
                              "Open TEC automatically with the microphone off.",
                            )}
                          </small>
                        </span>
                        <button
                          role="switch"
                          className="toggle"
                          aria-label={tr("Start TEC when I sign in")}
                          aria-checked={!!boot?.enabled}
                          disabled={busy || !boot || boot.managed}
                          onClick={() => startup(!boot?.enabled)}
                        >
                          <i />
                        </button>
                      </div>
                      <div>
                        <Monitor />
                        <span>
                          {tr("Windows startup apps")}
                          <small>
                            {boot?.managed
                              ? tr(
                                  "Windows controls this setting. Check your startup permissions.",
                                )
                              : boot?.packaged
                                ? tr("Managed through the TEC startup task.")
                                : tr("Manage sign-in preferences for this PC.")}
                          </small>
                        </span>
                        <button
                          className="link"
                          onClick={() =>
                            invoke("launch_local", {
                              target: "startup",
                              query: "",
                            }).catch((e) => warn(String(e)))
                          }
                        >
                          {tr("Open settings")}
                          <ArrowUpRight />
                        </button>
                      </div>
                    </section>
                  </>
                )}
                {section==="prefs" && <>
                <section className="panel">
                  <div>
                    <Moon />
                    <span>{tr("Dark theme")}</span>
                    <button
                      role="switch"
                      className="toggle"
                      aria-label={tr("Dark theme")}
                      aria-checked={dark}
                      onClick={() => theme(!dark)}
                    >
                      <i />
                    </button>
                  </div>
                  <div>
                    <AudioLines />
                    <span>
                      {vi ? "Tự gửi sau 1 giây" : "Send after 1 second"}
                      <small>
                        {vi
                          ? "Tự gửi lệnh cục bộ được hỗ trợ. Sửa nội dung hoặc nhấn Hủy để dừng."
                          : "Send supported local commands automatically. Edit or cancel to stop."}
                      </small>
                    </span>
                    <button
                      type="button"
                      className="toggle"
                      role="switch"
                      aria-label={
                        vi ? "Tự gửi sau 1 giây" : "Send after 1 second"
                      }
                      aria-checked={handsFree}
                      onClick={() => {
                        localStorage.quickVoice = String(!handsFree);
                        setHandsFree(!handsFree);
                      }}
                    >
                      <i />
                    </button>
                  </div>
                  <div>
                    <Volume2 />
                    <span>
                      {tr("Read replies aloud")}
                      <small>{tr("Uses available system voices.")}</small>
                    </span>
                    <button
                      role="switch"
                      className="toggle"
                      aria-label={tr("Read replies aloud")}
                      aria-checked={speak}
                      onClick={() => setSpeak(!speak)}
                    >
                      <i />
                    </button>
                  </div>
                </section>
                </>}
                {section==="music" && <section className="voices"><GuideArt step={2} vi={vi}/>
                  <div className="player-options" role="radiogroup" aria-label={vi?"Trình phát nhạc":"Music player"}>
                    {["","Spotify","YouTube Music","Zing MP3"].map(name=>
                      <label key={name} className={player===name?"selected":""}>
                        {!name?<AudioLines aria-hidden/>:name==="Zing MP3"?<b aria-hidden>Z</b>:
                          <img alt="" src={name==="Spotify"?"/apps/spotify.svg":"/apps/youtubemusic.svg"}/>}
                        <span>{name||(vi?"Phiên đang hoạt động":"Active session")}</span>
                        <input type="radio" name="music-player" checked={player===name}
                          onChange={()=>{localStorage.player=name;setPlayer(name)}}/>
                      </label>)}
                  </div>
                </section>}
                {section==="voice" && <section className="voices">
                  {vi && <p>{speakers.length?"Có "+speakers.length+" giọng hệ thống sau khi gộp các bản trùng tên. ":"Đang dùng giọng mặc định. "}Sáu kiểu đọc kết hợp các giọng có sẵn với tốc độ và cao độ riêng.</p>}
                  <button className="save-voice" onClick={()=>{localStorage.setItem(voiceKey,voice);saveVoice(voiceKey)}}>{savedVoice===voiceKey?(vi?"Đã lưu":"Saved"):(vi?"Lưu giọng":"Save voice")}</button>
                  <div className="voice-list">
                  {[...vi?profiles:[],{id:"",local:false},...voices].map((v,i)=>
                    <div key={v.id}>
                      <label><input type="radio" name="speaker" checked={voice===v.id} onChange={()=>{setVoice(v.id);saveVoice("")}}/>
                        <span>{vi && i<6?profiles[i].name:v.id?(vi?(["Trúc","Quân","Linh","Huy","Ngọc","Tùng","Thảo","Hải","Vy","Nam"][i-7]||"Giọng "+(i-6)):v.id):(vi?"Giọng mặc định":"System voice")}
                        <small>{lang.toUpperCase()} · {vi && i<6?profiles[i].style+(v.local===undefined?"":v.local?" · Trên máy":" · Cần mạng"):v.id?(v.local?(vi?"Trên máy":"On device"):(vi?"Cần mạng":"Online")):(vi?"Theo hệ thống":"System default")}</small></span></label>
                      <button onClick={()=>readAloud(vi?"Xin chào, mình là TEC.":"Hello, I’m TEC.",v.id)}>{vi?"Nghe thử":"Preview"}</button>
                    </div>)}
                  </div>
                  {android && <button onClick={()=>mobileAction("assistant",{ttsSettings:true}).catch(e=>warn(notice(e,vi)))}>{vi?"Quản lý giọng Android":"Manage Android voices"}<ArrowUpRight/></button>}
                </section>}
                {section==="wake" && <section className="voices">
                  <GuideArt step={4} vi={vi}/>
                  {!android && <>
                    <p>{vi?"Giữ TEC chạy trên Windows. Khi dùng ứng dụng khác, gọi “Hi Tét”, chờ TEC Mini rồi nói lệnh. Micrô và mô hình ngoại tuyến sẽ sử dụng pin và CPU.":"Keep TEC running and say “Hi Tét” in another app. Wait for TEC Mini, then speak. The local microphone and speech model use CPU and battery."}</p>
                    <label className="wake-switch">{vi?"Nghe khi dùng ứng dụng khác":"Listen across apps"}
                      <button className="toggle" role="switch" aria-label={vi?"Nghe nền":"Background listening"} aria-checked={backgroundWake} onClick={()=>{setBackgroundWake(!backgroundWake);setWakeError("")}}><i/></button>
                    </label>
                    {wakeError && <p role="alert">{notice(wakeError,vi)}</p>}
                  </>}
                  {android && <>{chooser}
                    <p>{vi?"Gọi “Hi TEC”, “TEC”, “Hi Tét”, “Hi Téc”, “Tét”, “Téc” hoặc đánh vần T-A-C, T-E-C. Chờ bảng nổi rồi nói lệnh.":"Say “Hi TEC”, “TEC”, “Hi Tét”, “Hi Téc”, “Tét”, “Téc” or spell T-A-C or T-E-C. Wait for the panel before speaking."}</p>
                    <p>{vi?"Cần Android 12+, quyền micrô và TEC làm trợ lý mặc định. Khi ở màn hình chính hoặc ứng dụng khác, gọi “Hi Tét”. Khi phát nhạc hoặc video, hãy nói đầy đủ “Hi Tét” hoặc “Hi Téc”. Micrô vẫn bật khi yên lặng và tạm dừng khi khóa máy hoặc gọi điện.":"Requires Android 12+, microphone access and TEC as default assistant. Say “Hi Tét” on the home screen or in other apps. During media playback, say the full “Hi Tét” or “Hi Téc” greeting. The microphone stays active in silence and pauses during calls and screen lock."}</p>
                    <label className="wake-switch">{vi?"Nghe khi dùng ứng dụng khác":"Listen across apps"}
                      <button className="toggle" type="button" role="switch" aria-label={vi?"Nghe nền":"Background listening"} aria-checked={backgroundWake} onClick={async()=>{
                        try{await mobileAction("assistant",{backgroundWake:!backgroundWake,lang});setBackgroundWake(!backgroundWake);warn("")}
                        catch{warn(vi?"Chọn TEC làm trợ lý, cấp quyền micrô và thử nhận dạng trên máy trước.":"Select TEC, allow microphone access and test on-device speech first.")}
                      }}><i/></button>
                    </label>
                    {wakeError && <p role="alert">{notice(wakeError,vi)}</p>}
                    {backgroundWake && wakeMessages[wakeState] && <p role="status">{wakeMessages[wakeState][vi?0:1]}</p>}
                    {canDownload && <button onClick={()=>mobileAction("voice",{op:"download",lang}).catch(e=>warn(notice(e,vi)))}>{vi?"Tải gói tiếng Việt":"Download English speech pack"}</button>}
                  </>}
                  <p>{vi?"Thử nhận dạng một câu. TEC không chạy lệnh hay lưu kết quả vào lịch sử.":"Test one phrase. TEC won’t run the command or save it to history."}
                    {android && (vi?" Dịch vụ giọng nói Android có thể dùng mạng.":" Android speech services may use the network.")}</p>
                  <button disabled={!idle && !probing} onClick={()=>probing?probe.current?.abort():void testCommand()}>
                    {probing?(vi?"Hủy thử":"Cancel test"):(vi?"Thử nhận dạng lệnh":"Test command recognition")}
                  </button>
                  {probeResult && <p role="status" style={{overflowWrap:"anywhere"}}>{probeResult}</p>}
                  <button disabled={!idle} onClick={()=>void waitForWake(true)}>{vi?"Thử nói “Hi Tét”":"Test “Hi Tét”"}</button>
                  <p>{vi?"Chỉ thử trong TEC · 5 phút. Câu gọi được xử lý trên máy. Lệnh tiếp theo dùng dịch vụ nhận dạng thông thường.":"In-app session · 5 minutes. Wake detection is local. Follow-up commands use normal speech recognition."}</p>
                  {text.trim() || pc || activeTask ? <p>{vi?"Hãy hoàn tất bản nháp, kết thúc tác vụ và chọn thiết bị này.":"Finish drafts and tasks and select this device first."}</p>:
                    <button onClick={()=>void waitForWake()}>{vi?"Bắt đầu chờ “Hi Tét”":"Listen for “Hi Tét”"}</button>}
                </section>}
                {section==="prefs" && <p>
                  {tr(
                    "Notes and the last 100 commands are stored on this device.",
                  )}{" "}
                  {android
                    ? tr(
                        "Voice input uses the Android speech service, which may use the network.",
                      )
                    : tr("Voice recordings are temporary.")}
                </p>}
              </>
            ) : (
              <>
                {page === "Notes" && note !== null && (
                  <section className="note-editor">
                    <textarea
                      autoFocus
                      rows={4}
                      aria-label={tr("New note")}
                      placeholder={vi ? "Viết ghi chú…" : "Write a note…"}
                      value={note}
                      disabled={busy}
                      onChange={(e) => editNote(e.target.value)}
                    />
                    <div>
                      <button disabled={busy} onClick={() => editNote(null)}>
                        {tr("Cancel")}
                      </button>
                      <button
                        className="primary"
                        disabled={busy || !note.trim()}
                        onClick={saveNote}
                      >
                        <Check />
                        {tr("Save note")}
                      </button>
                    </div>
                  </section>
                )}
                <label className="find">
                  <Search />
                  <input
                    placeholder={tr("Search ") + tr(page).toLowerCase()}
                    value={query}
                    onChange={(e) => filter(e.target.value)}
                  />
                </label>
                {status && <p>{tr(status)}</p>}
                {page==="History" && selected.length>0 && <div className="history-tools">
                  {deletion ? <>
                    <strong role="alert">{deletion==="all"
                      ? vi?"Xóa toàn bộ lịch sử, kể cả các mục ngoài kết quả tìm kiếm?":"Delete all history, including entries outside these results?"
                      : vi?"Xóa "+selected.length+" mục đã chọn?":"Delete "+selected.length+" selected entries?"}</strong>
                    <button disabled={deleting} onClick={()=>confirmHistory(undefined)}>{tr("Cancel")}</button>
                    <button className="danger" disabled={deleting} onClick={deleteHistory}>{tr("Delete")}</button>
                  </> : <>
                    {rows.length>0 && <button onClick={()=>selectHistory([...new Set([...selected,...rows.filter(e=>!e.deleted).map(e=>e.id)])])}>{vi?"Chọn mục hiển thị":"Select visible"}</button>}
                    {selected.length>0 && <>
                      <button onClick={()=>selectHistory([])}>{vi?"Bỏ chọn":"Deselect all"}</button>
                      <button className="danger" onClick={()=>confirmHistory("selected")}>{tr("Delete")} ({selected.length})</button>
                    </>}
                    <button className="danger" onClick={()=>confirmHistory("all")}>{vi?"Xóa toàn bộ lịch sử":"Clear history"}</button>
                  </>}
                </div>}
                {page === "Notes" &&
                note !== null &&
                !rows.length ? null : rows.length === 0 ? (
                  <div className="empty">
                    {kind === "note" ? <NotebookPen /> : <Clock3 />}
                    <h3>
                      {query
                        ? tr("No matches")
                        : kind === "note"
                          ? tr("No notes yet")
                          : tr("No commands yet")}
                    </h3>
                    {!query && (
                      <button
                        onClick={() =>
                          kind === "note" ? editNote(note ?? "") : draft("")
                        }
                      >
                        {kind === "note"
                          ? tr("Create a note")
                          : tr("Go to Assistant")}
                        <ArrowUpRight />
                      </button>
                    )}
                  </div>
                ) : (
                  <section className="panel entries">
                    {rows.map((e,i) => (
                      <div key={e.id} className={page==="History"?"history-row":""}>
                        {page==="History" && (!i || new Date(e.created*1000).toDateString()!==new Date(rows[i-1].created*1000).toDateString()) && <strong className="day">{new Date(e.created*1000).toLocaleDateString(vi?"vi-VN":"en-US",{weekday:"long",day:"numeric",month:"long"})}</strong>}
                        {page==="History" && !e.deleted && <input type="checkbox" className="history-check"
                          disabled={!!deletion} aria-label={(vi?"Chọn ":"Select ")+e.body} checked={selected.includes(e.id)}
                          onChange={()=>{ask(undefined);selectHistory(ids=>ids.includes(e.id)?ids.filter(id=>id!==e.id):[...ids,e.id])}}/>}
                        <span>
                          {e.deleted ? tr("Deleted") : e.body}
                          <small>
                            {new Date(e.created * 1000).toLocaleString(vi?"vi-VN":"en-US",{dateStyle:"short",timeStyle:"short"})}
                          </small>
                        </span>
                        {e.conflict ? (
                          <button onClick={() => change("Space")}>
                            {tr("Conflict · Space")}
                          </button>
                        ) : confirm === e.id ? (
                          <>
                            <button onClick={() => ask(undefined)}>
                              {tr("Cancel")}
                            </button>
                            <button
                              className="danger"
                              onClick={() =>
                                entries(kind, undefined, e.id)
                                  .then(show)
                                  .catch((e) => warn(String(e)))
                              }
                            >
                              {tr("Delete")}
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              title={tr("Copy")}
                              onClick={() => copy(e.body)}
                            >
                              <Copy />
                            </button>
                            <button
                              title={tr("Use in assistant")}
                              onClick={() => draft(e.body)}
                            >
                              <ArrowUpRight />
                            </button>
                            <button
                              title={tr("Delete")}
                              disabled={!!deletion} onClick={() => {selectHistory([]);ask(e.id)}}
                            >
                              <Trash2 />
                            </button>
                          </>
                        )}
                      </div>
                    ))}
                  </section>
                )}
              </>
            )}
          </article>
        )}
        <footer>
          <span>
            <i />
            {recording ? (
              tr("Microphone active")
            ) : android && (link.info?.peer || pc) ? (
              <button
                className="destination"
                disabled={!idle}
                onClick={() => {
                  if (!pc && !link.remote?.permissions.some(k=>k==="control"||k==="browser"))
                    change("Space");
                  else {chosenPeer.current=pc?undefined:link.info?.peer;target(!pc)}
                }}
              >
                {pc
                  ? tr("PC · ") + (chosenPeer.current?.slice(0,6)??"—")
                  : tr("This phone")}{" "}
                <ChevronDown size={13} />
              </button>
            ) : android ? (
              tr("On this phone")
            ) : (
              tr("On this PC")
            )}
          </span>
          <span>
            {android ? (
              <button className="destination" onClick={() => change("Cloud")}>
                <Cloud size={15} />
                TEC Cloud
              </button>
            ) : assistant ? (
              <>
                <kbd>Ctrl</kbd> + <kbd>Space</kbd> {tr("Voice input")}
              </>
            ) : (
              <button className="destination" onClick={() => change("Cloud")}>
                <Cloud size={15} />
                TEC Cloud
              </button>
            )}
          </span>
        </footer>
      </div>
    </Locale.Provider>
  );
}
createRoot(document.getElementById("root")!).render(<App />);

function GuideCarousel({guide,step,setStep,vi}:{guide:string[],step:number,setStep:(n:number)=>void,vi:boolean}){
  const drag=useRef<{id:number,x:number,y:number}|null>(null);
  function finish(el:HTMLDivElement){
    drag.current=null;
    el.style.removeProperty("--drag");
    el.classList.remove("dragging");
  }
  const count=guide.length;
  const previous=useRef(step);
  React.useLayoutEffect(()=>{previous.current=step},[step]);
  return <div className="guide" role="group" aria-label={vi?"Hướng dẫn":"Guide"}>
    <div className="guide-track" onPointerDown={e=>{
      if(!e.isPrimary || e.button!==0)return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current={id:e.pointerId,x:e.clientX,y:e.clientY};
    }} onPointerMove={e=>{
      const start=drag.current,el=e.currentTarget;
      if(!start || start.id!==e.pointerId)return;
      const dx=e.clientX-start.x;
      if(!el.classList.contains("dragging") && Math.abs(dx)<=Math.abs(e.clientY-start.y))return;
      el.classList.add("dragging");
      el.style.setProperty("--drag",Math.max(-el.clientWidth,Math.min(dx,el.clientWidth))+"px");
    }} onPointerUp={e=>{
      const start=drag.current;
      if(!start || start.id!==e.pointerId)return;
      const dx=start.x-e.clientX;
      finish(e.currentTarget);
      if(Math.abs(dx)>Math.min(44,e.currentTarget.clientWidth*.16) && Math.abs(dx)>Math.abs(start.y-e.clientY))
        setStep((step+Math.sign(dx)+count)%count);
    }} onLostPointerCapture={e=>{if(drag.current?.id===e.pointerId)finish(e.currentTarget)}}>
      {guide.map((text,i)=>{
        const half=Math.floor(count/2);
        const offset=(i-step+count+half)%count-half;
        return <div className="guide-slide" key={i} aria-hidden={i!==step} data-far={i!==step && i!==previous.current && previous.current!==step}
          style={{transform:"translate3d(calc("+offset*100+"% + var(--drag, 0px)),0,0)"}}>
          <GuideArt step={i} vi={vi}/>
          <strong>{vi?"TEC làm được gì?":"What can TEC do?"}</strong>
          <p>{text}</p>
        </div>
      })}
    </div>
    {guide.map((text,i)=><button key={i} type="button" aria-label={(vi?"Hướng dẫn ":"Guide ")+(i+1)+" / "+count+" · "+text} aria-pressed={i===step} onClick={()=>setStep(i)}/>)}
  </div>
}

function GuideArt({step,vi}:{step:number,vi:boolean}){
  const Icon=[Mic,BookOpen,AudioLines,Monitor,Mic][step];
  const title=(vi?["Mở Messenger","A · Apexbolt","Tạm dừng","PC của tôi","Hi Tét"]:["Open Messenger","A · Apexbolt","Pause","My PC","Hi Tét"])[step];
  return <svg viewBox="0 0 300 146" className="guide-art" aria-hidden="true">
    <rect x="101" y="5" width="98" height="135" rx="18" fill="#0f2136" stroke="#7294b1" strokeWidth="2"/>
    <path d="M141 13h18M137 133h26" stroke="#99b8cf" strokeWidth="3" strokeLinecap="round"/>
    {step===4&&<><path d="M201 34v20" stroke="#56d5f7" strokeWidth="4"/><circle cx="201" cy="44" r="18" fill="#54bdff44" className="pulse"/></>}
    <circle cx="150" cy="57" r="29" fill="#3e70be66"/><Icon x="135" y="42" width="30" height="30" color="#9bedff"/>
    <rect x="109" y="99" width="82" height="25" rx="12" fill="#435776"/>
    {Array.from({length:15},(_,i)=><path key={i} d={'M'+(115+i*5)+' 112v'+(Math.sin(i*1.5)*7)} stroke={i<8?"#51eee2":"#d7acff"} strokeWidth="3" strokeLinecap="round"/>)}
    <rect x="4" y="62" width="121" height="31" rx="14" fill="#4259ba"/>
    <text x="64" y="82" textAnchor="middle" fontSize="12" fill="white">{title}</text>
    {step===3?<Monitor x="188" y="29" width="104" height="88" color="#6298df"/>:<circle cx="181" cy="112" r="13" fill="#7bdcff44" className="pulse"/>}
  </svg>
}
