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
  ArrowUpRight,
  BookOpen,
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
import { Orb } from "./Orb";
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
const native = isTauri();
const android = /Android/i.test(navigator.userAgent);
const tabs = [
  ["Assistant", AudioLines],
  ["Notes", BookOpen],
  ["History", History],
  ["Space", Network],
] as const;
const actions = [
  ["Search the web", Globe2, "Search for ", "Tìm kiếm "],
  ["Open an app", MonitorPlay, "Open ", "Mở "],
] as const;
function App() {
  const link = useSpace();
  const [pc, target] = useState(false);
  const pending = useRef(false);
  useEffect(() => {
    target(false);
  }, [link.info?.peer]);
  const [dark, theme] = useState(localStorage.theme !== "light");
  const [lang, language] = useState(localStorage.lang || "en");
  const tr = translator(lang);
  const [speak, setSpeak] = useState(localStorage.speak !== "false");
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
      localStorage.tecWelcome1 ? "Assistant" : "Welcome",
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
  const [compact, setCompact] = useState<boolean | undefined>(android && native ? undefined : false);
  const [listenOnOpen, armMic] = useState(false);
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
    if (native) return invoke<Entry[]>("records", { kind, body, remove });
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
  function change(p: string, back=false) {
    if (!idle || deleting) return;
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
  function reply(value: string) {
    value = tr(value);
    say(value);
    if (speak && android) {
      void invoke("speak", { lang, text: value }).catch(() =>
        say(value + tr(" · Voice unavailable")),
      );
    } else if (speak && window.speechSynthesis) {
      const line = new SpeechSynthesisUtterance(value);
      line.lang = vi ? "vi-VN" : "en-US";
      speechSynthesis.cancel();
      speechSynthesis.speak(line);
    }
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
  // Consume each system invocation once, after the local target and composer reset.
  useEffect(() => {
    if (!listenOnOpen) return;
    armMic(false);
    if (compact && assistant && idle && !document.hidden) void microphone();
  }, [listenOnOpen, compact, assistant, idle]);
  async function microphone(cancel = false) {
    if (activeTask) return;
    if (stop.current) {
      reviewVoice.current = true;
      if (sendVoice.current) return;
      stop.current.end(cancel);
      return;
    }
    if (!idle || pending.current) return;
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
      const normalize=(line:string)=>text.trim()?cleanSpeech(line):voiceCommand(commandLine(line),names,pc,website);
      const heard = await record(
        lang,
        level,
        (r) => {
          stop.current = r;
          setStage("listening");
        },
        (line, amp) => {
          preview(line);
          bars((prev) => [...prev.slice(-37), amp]);
        },
        () => setStage("processing"),
        handsFree && !pc && !text.trim() ? (line) =>
          !!greet(line, vi) || ["time","app","calculator","chrome","notepad","site"].includes(command(line).target) : undefined,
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
      if(heard && !greet(heard,vi) && !text.trim()){
        preview(normalize(heard));
        await Promise.race([lookup,new Promise(resolve=>setTimeout(resolve,launchCandidate(heard) || /^(?:open|launch|mở|bật|đóng|close) /iu.test(commandLine(heard))?1200:180))]);
      }
      const value = normalize(heard);
      if (heard && !value) throw Error("MIC_TIMEOUT");
      if (value) {
        const combined = text.trimEnd() ? text.trimEnd() + " " + value : value;
        const automatic = !reviewVoice.current && handsFree &&
          !text.trim() &&
          !pc &&
          (greet(value, vi) ||
            ["time", "app", "calculator", "chrome", "notepad", "site"].includes(
              command(value).target,
            ));
        if (sendVoice.current || automatic) {
          submitted = combined.trim();
          showSentVoice(submitted);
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
      preview("");
      setStage("idle");
    }
    // Pass the final transcript to the dispatcher directly. Do not wait for
    // a textarea render or replay a submit through a React effect.
    if (submitted) await run(undefined, submitted);
  }
  useEffect(() => {
    const back=()=>{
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
    window.addEventListener("tec-back",back);
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.code === "Space" && assistant && !e.repeat) {
        e.preventDefault();
        document.getElementById("mic")?.click();
      }
      if(e.key==="Escape")back();
    };
    window.addEventListener("keydown", key);
    return () => {window.removeEventListener("keydown", key);window.removeEventListener("tec-back",back)};
  });
  const [windowChoices, setWindowChoices] = useState<
    { key: string; title: string }[]
  >([]);
  const [desktopBusy, setDesktopBusy] = useState(false);
  useEffect(() => setWindowChoices([]), [text, page, pc]);
  async function run(choice?: string, voiceText?: string) {
    const raw = commandLine(voiceText ?? text);
    if (!raw || !idle) return;
    choose(false);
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
    if (!pc && !voiceText && action.target === "app" && action.query && hasCustomAlias(action.query)) {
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
    } catch (e) {
      const code = String(e);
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
                ? "Không tìm thấy nút phù hợp. Mở trình phát và hiện các nút điều khiển."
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
  const title = recording
    ? tr("Listening…")
    : stage === "processing"
      ? tr("Transcribing…")
      : stage === "opening"
        ? tr("Connecting…")
        : vi
          ? "Tôi có thể giúp gì?"
          : tr("How can I help?");
  // Avoid flashing the full interface inside a newly created assistant window.
  if (compact === undefined) return null;
  return (
    <Locale.Provider value={lang}>
      <div className={(dark ? "shell dark" : "shell light")+(compact && assistant?" compact-assist":"")}>
        <header>
          <button
            className="logo"
            onClick={() => change("Assistant")}
            aria-label={tr("TEC Home")}
          >
            <img src="/logo.svg" alt="" />
          </button>
          <nav>
            {tabs.map(([name, Icon]) => (
              <button
                key={name}
                className={page === name ? "current" : ""}
                disabled={!idle}
                onClick={() => change(name)}
              >
                <Icon size={17} />
                {tr(name)}
              </button>
            ))}
          </nav>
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
            {compact && <div className="assist-bar">
              <button onClick={()=>{setCompact(false);void mobileAction("assistant",{expand:true})}} aria-label={vi?"Mở TEC":"Open TEC"}><img src="/logo.svg" width="68" alt="TEC"/><ArrowUpRight size={16}/></button>
              <button className="page-close" aria-label={tr("Close")} onClick={()=>{if(recording) void microphone(true);void mobileAction("assistant",{dismiss:true})}}><X/></button>
            </div>}
            <section className="hero">
              <div className="orb">
                {!compact && <Orb dark={dark} level={level} active={recording} />}
              </div>
              <h1>{tr(title)}</h1>
              <div className="subtitle" role="status">
                {tr(status) ||
                  (pc
                    ? tr("Run on PC · ") + link.info?.peer.slice(0, 6)
                    : "") ||
                  (recording
                    ? (vi ? "Nhấn nút gửi hoặc ■ để xem lại." : "Tap Send or ■ to review.")
                    : idle
                      ? vi
                        ? "Nhấn micrô hoặc nhập nội dung bên dưới."
                        : tr("Tap the microphone or type below.")
                      : tr("Processing on this device"))}
              </div>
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
                  <span>{vi ? "Đã gửi" : "Sent"}</span>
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
                    android ? mobileAction("permissions") : change("Settings")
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
                      write(e.target.value);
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
          <article key={page}>
            <div className="heading">
              <h2>{page==="Library"?libraryTitle:tr(page)}</h2>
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
                <button className="page-close" aria-label={tr("Close")} title={tr("Close")} onClick={() => change(page==="Library"?(trail.current.pop()??"Settings"):"Assistant",true)}>
                  <X />
                </button>
              )}
            </div>
            {problem && <p role="alert">{tr(problem)}</p>}
            {page === "Library" ? (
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
                settings={() => change(android ? "Space" : "Settings")}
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
                <button className="cloud-entry" onClick={() => change("Cloud")}>
                  <Cloud size={18} />
                  <span>
                    <strong>TEC Cloud</strong>
                    <small>
                      {vi
                        ? "Tài khoản, sao lưu và hỗ trợ"
                        : "Account, backup & support"}
                    </small>
                  </span>
                  <ArrowUpRight size={16} />
                </button>
                <button className="cloud-entry library-link" onClick={()=>change("Library")}>
                  <Library size={20}/><span>{libraryTitle}<small>{vi?"Cách gọi, lệnh và thao tác đã học":"Voice aliases, commands and learned actions"}</small></span>
                  <ArrowUpRight size={16}/>
                </button>
                {android ? (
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
                            ? "Chọn TEC trong cài đặt Android để gọi Trợ lý bằng phím tắt hệ thống."
                            : "Choose TEC in Android settings to use the system assistant shortcut."}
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
                    <div className={vi ? "access-guide" : undefined}>
                      <span role="status">{access===true ? (vi?"Trợ năng đã bật":"Accessibility enabled") :
                        access===false ? (vi?"Trợ năng chưa bật cho TEC":"Access not granted or Accessibility is off") :
                        (vi?"Chưa rõ trạng thái Trợ năng":"Accessibility status unavailable")}
                        {access!==true && (vi ? <small>Bạn vẫn có thể mở ứng dụng.</small> : <small>Launching apps needs no Accessibility access. If Android denies access and you trust TEC, open App info → ⋮ → Allow restricted settings if available, then enable TEC in Accessibility.</small>)}
                      </span>
                      {vi && access!==true && (
                        <details>
                          <summary>Nếu Android chặn quyền</summary>
                          <small>
                            Chỉ tiếp tục nếu bạn tin tưởng TEC. Mở Thông tin ứng dụng,
                            nhấn ⋮ rồi chọn “Cho phép cài đặt bị hạn chế” (nếu có).
                            Sau đó, bật TEC trong mục Trợ năng.
                          </small>
                        </details>
                      )}
                      {access!==true && (
                        <button className="link" onClick={()=>mobileAction("permissions").catch(e=>warn(notice(e,vi)))}>
                          {vi ? <>Thông tin ứng dụng <ArrowUpRight /></> : "App info"}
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
                {!android && (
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
                    <AISettings />
                    <BrowserSettings vi={vi} />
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
                <h3>{tr("Preferences")}</h3>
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
                      {vi ? "Phản hồi ngay khi nói" : "Quick voice replies"}
                      <small>
                        {vi
                          ? "Tự gửi lời chào, hỏi giờ và mở ứng dụng hoặc trang HTTPS trên thiết bị này sau khi nói."
                          : "Automatically submit greetings, time checks and requests to open apps or HTTPS sites after dictation."}
                      </small>
                    </span>
                    <button
                      type="button"
                      className="toggle"
                      role="switch"
                      aria-label={
                        vi ? "Phản hồi ngay khi nói" : "Quick voice replies"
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
                <p>
                  {tr(
                    "Notes and the last 100 commands are stored on this device.",
                  )}{" "}
                  {android
                    ? tr(
                        "Voice input uses the Android speech service, which may use the network.",
                      )
                    : tr("Voice recordings are temporary.")}
                </p>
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
                    {rows.map((e) => (
                      <div key={e.id}>
                        {page==="History" && !e.deleted && <input type="checkbox" className="history-check"
                          disabled={!!deletion} aria-label={(vi?"Chọn ":"Select ")+e.body} checked={selected.includes(e.id)}
                          onChange={()=>{ask(undefined);selectHistory(ids=>ids.includes(e.id)?ids.filter(id=>id!==e.id):[...ids,e.id])}}/>}
                        <span>
                          {e.deleted ? tr("Deleted") : e.body}
                          <small>
                            {new Date(e.created * 1000).toLocaleString()}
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
            ) : android && link.info?.peer ? (
              <button
                className="destination"
                disabled={!idle}
                onClick={() => {
                  if (!pc && !link.remote?.permissions.some(k=>k==="control"||k==="browser"))
                    change("Space");
                  else target(!pc);
                }}
              >
                {pc
                  ? tr("PC · ") + link.info.peer.slice(0, 6)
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
