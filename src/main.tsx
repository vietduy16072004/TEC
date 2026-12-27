import { Locale, translator } from "./i18n";
import React, { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Network,
  Sparkles,
  AudioLines,
  ArrowUp,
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
  const [speak, setSpeak] = useState(localStorage.speak === "true");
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
  const [confirm, ask] = useState<number>();
  const [apps, choose] = useState(false);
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
  }, [page, link.stamp, link.info?.online && Math.floor(Date.now() / 6000)]);
  function change(p: string) {
    if (!idle) return;
    warn("");
    say("");
    choose(false);
    ask(undefined);
    filter("");
    show([]);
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
      const r = await mobileAction<{ requested: boolean }>("assistant").catch(
        () => null,
      );
      if (r?.requested) {
        go("Assistant");

        choose(false);
        target(false);
        say(
          document.documentElement.lang === "vi"
            ? "Nhấn micrô để nói hoặc nhập lệnh."
            : "Tap the microphone or type a command.",
        );
      }
    };
    void handle();
    window.addEventListener("focus", handle);
    document.addEventListener("visibilitychange", handle);
    return () => {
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
  async function microphone(cancel = false) {
    if (stop.current) {
      stop.current.end(cancel);
      return;
    }
    if (!idle || pending.current) return;
    pending.current = true;
    say("");
    choose(false);
    helpMic(false);
    preview("");
    bars([]);
    setStage("opening");
    window.speechSynthesis?.cancel();
    try {
      const value = await record(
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
      );
      if (value) {
        write((old) => (old ? old.trimEnd() + " " + value : value));
        say(tr("Review the text before continuing."));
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
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.code === "Space" && assistant && !e.repeat) {
        e.preventDefault();
        document.getElementById("mic")?.click();
      }
      if (e.key === "Escape") {
        if (recording) void microphone(true);
        else if (apps) choose(false);
        else if (!assistant) change("Assistant");
        else say("");
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const [windowChoices, setWindowChoices] = useState<
    { key: string; title: string }[]
  >([]);
  const [desktopBusy, setDesktopBusy] = useState(false);
  useEffect(() => setWindowChoices([]), [text, page, pc]);
  async function run(choice?: string) {
    const raw = text.trim();
    if (!raw || !idle) return;
    choose(false);
    const action = command(raw);
    if (action.target === "invalid") {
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
        if (!android && action.target === "settings") {
          change("Settings");
          write("");
          return;
        }
        if (!native) throw Error("Open the Windows app to run this command.");
        await invoke(android ? "launch" : "launch_local", {
          target:
            android && action.target === "notepad" ? "app" : action.target,
          query:
            android && action.target === "notepad"
              ? "Notepad"
              : action.query || "",
        });
        reply(
          (vi ? "Đã gửi yêu cầu mở " : tr("Requested ")) +
            (action.name || (action.target === "web" ? "Google" : "YouTube")) +
            ".",
        );
      }
      await entries("history", raw);
      write("");
    } catch (e) {
      say(notice(e, vi));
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
  return (
    <Locale.Provider value={lang}>
      <div className={dark ? "shell dark" : "shell light"}>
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
            <section className="hero">
              <div className="orb">
                <Orb dark={dark} level={level} active={recording} />
              </div>
              <h1>{tr(title)}</h1>
              <div className="subtitle" role="status">
                {tr(status) ||
                  (pc
                    ? tr("Run on PC · ") + link.info?.peer.slice(0, 6)
                    : "") ||
                  (recording
                    ? tr("Tap stop when you finish speaking.")
                    : idle
                      ? vi
                        ? "Nhấn micrô hoặc nhập nội dung bên dưới."
                        : tr("Tap the microphone or type below.")
                      : tr("Processing on this device"))}
              </div>
            </section>
            <div className="commands">
              {windowChoices.length > 0 && (
                <section className="window-choices">
                  {windowChoices.map((w) => (
                    <button key={w.key} onClick={() => run(w.key)}>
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
                      {partial || (
                        <span>
                          {recording ? tr("Listening…") : tr("Transcribing…")}
                        </span>
                      )}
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
                {idle && (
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
                {recording ? (
                  <button
                    onClick={() => microphone(true)}
                    aria-label={tr("Cancel recording")}
                    title={tr("Cancel recording")}
                  >
                    <X />
                  </button>
                ) : (
                  <button
                    className="send"
                    title={tr("Run command")}
                    aria-label={tr("Run command")}
                    disabled={!text.trim() || !idle || desktopBusy}
                    onClick={() => run()}
                  >
                    <ArrowUp />
                  </button>
                )}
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
          <article>
            <div className="heading">
              <h2>{tr(page)}</h2>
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
                <button title={tr("Close")} onClick={() => change("Assistant")}>
                  <X />
                </button>
              )}
            </div>
            {problem && <p role="alert">{tr(problem)}</p>}
            {page === "Intelligence" ? (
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
                {android ? (
                  <section className="panel">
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
                        {vi ? "Điều khiển Spotify" : "Spotify controls"}
                        <small>
                          {vi
                            ? "Tùy chọn. Khi bạn ra lệnh, TEC dùng Trợ năng để đọc và nhấn nút trong Spotify. Nội dung chỉ được xử lý trên điện thoại."
                            : "Optional. On your command, TEC uses Accessibility to read and tap Spotify controls. Screen contents stay on this phone."}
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
                              onClick={() => ask(e.id)}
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
                  if (!pc && !link.remote?.permissions.includes("control"))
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
