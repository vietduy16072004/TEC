import { SendIcon } from "./SendIcon";
import { useT } from "./i18n";
import React, { useEffect, useState, useRef } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  Cloud,
  ShieldCheck,
  HardDrive,
  RefreshCw,
  LockKeyhole,
  Monitor,
  Smartphone,
} from "lucide-react";
import { execute } from "./Space";
import "./cloud.css";
import { Lan } from "./Lan";
type Device = {
  id: string;
  label: string;
  platform: string;
  seen: number;
  online: boolean;
  relay: boolean;
  revoked: boolean;
};
type Overview = {
  account: string;
  email: string;
  space?: string;
  plan: string;
  local: boolean;
  device: string;
  devices: Device[];
  usage: number;
  bytes: number;
  backups: { id: string; stamp: number }[];
  tickets: { id: string; body: string; reply?: string }[];
};
type Incoming = { id: string; sender: string; command: string };
const mobile = /Android/i.test(navigator.userAgent);
const lists = {
  note: "Notes",
  memory: "Memory",
  profile: "Profile",
  workflow: "Commands",
  conversation: "Conversations",
  draft: "Drafts",
  reminder: "Reminders",
};
const date = (seconds: number) => new Date(seconds * 1000).toLocaleString();
const authLabels = {
  login: "Sign in",
  register: "Create account",
  verify: "Verify email",
  forgot: "Request reset",
  reset: "Reset password",
};
export function CloudPanel({
  visible,
  navigate,
}: {
  visible: boolean;
  navigate: (p: string) => void;
}) {
  const tr = useT();
  const [info, config] = useState<{
    version: string;
    local: boolean;
    socket: string;
  }>();
  const [tab, open] = useState("Space"),
    [msg, say] = useState(""),
    [busy, working] = useState(false);
  const [mode, auth] = useState<keyof typeof authLabels>("login"),
    [email, mail] = useState(""),
    [password, pass] = useState(""),
    [code, otp] = useState(""),
    [label, name] = useState("");
  const defaultName = tr(mobile ? "My phone" : "My PC");
  const [overview, set] = useState<Overview>(),
    [token, session] = useState(""),
    [key, secret] = useState(""),
    [entered, input] = useState("");
  const [kinds, select] = useState<string[]>([]),
    [auto, schedule] = useState(false),
    [synced, stamp] = useState("");
  const [device, target] = useState(""),
    [message, write] = useState(""),
    [incoming, offer] = useState<Incoming>(),
    [sent, track] = useState(""),
    [result, status] = useState("");
  const [ticket, support] = useState(""),
    [checkout, url] = useState(""),
    [update, version] = useState<{ version: string; newer: boolean }>();
  const polling = useRef(false),
    last = useRef(0),
    active = useRef("");
  const call = <T,>(op: string, data: object = {}, bearer = token) =>
    invoke<T>("cloud", { request: { op, token: bearer, key, data } });
  const me = overview?.devices.find((d) => d.id === overview.device);
  function reset() {
    active.current = "";
    session("");
    secret("");
    input("");
    set(undefined);
    pass("");
    otp("");
    select([]);
    schedule(false);
    offer(undefined);
    track("");
    status("");
    target("");
    write("");
    support("");
    url("");
    auth("login");
    open("Space");
  }
  async function refresh(t = token) {
    if (!t) return;
    const next = await call<Overview>("overview", {}, t);
    if (t === active.current) set(next);
  }
  function error(e: unknown) {
    if (String(e).includes("Session expired")) reset();
    say(String(e));
  }
  async function act(fn: () => Promise<unknown>, notice = "") {
    if (busy) return;
    working(true);
    say("");
    try {
      await fn();
      if (notice) say(notice);
    } catch (e) {
      error(e);
    } finally {
      working(false);
    }
  }
  useEffect(() => {
    if (isTauri())
      call<{ version: string; local: boolean; socket: string }>("info")
        .then(config)
        .catch(error);
  }, []);
  async function sync() {
    await call("sync", { kinds });
    last.current = Date.now();
    stamp(new Date().toLocaleTimeString());
    await refresh();
  }
  useEffect(() => {
    if (!token) return;
    const tick = async () => {
      if (polling.current || document.hidden || busy) return;
      polling.current = true;
      try {
        await refresh();
        if (token !== active.current) return;
        if (me?.relay && key && !incoming) {
          const cmd = await call<Incoming>("poll");
          if (cmd.id && token === active.current) {
            offer(cmd);
            navigate("Cloud");
          }
        }
        if (sent) {
          const r = await call<{ status: string }>("result", { id: sent });
          status(r.status);
          if (!["pending", "offered", "accepted"].includes(r.status)) track("");
        }
        if (auto && key && kinds.length && Date.now() - last.current > 30000)
          await sync();
      } catch (e) {
        if (active.current === token) error(e);
      } finally {
        polling.current = false;
      }
    };
    const t = setInterval(tick, 6500);
    window.addEventListener("tec-refresh", tick);
    return () => {
      clearInterval(t);
      window.removeEventListener("tec-refresh", tick);
    };
  }, [token, key, auto, kinds, me?.relay, incoming, sent, busy, visible]);
  useEffect(() => {
    if (!token || !info?.socket) return;
    let closed = false,
      timer: number | undefined,
      socket: WebSocket | undefined;
    function connect() {
      if (closed) return;
      try {
        socket = new WebSocket(info!.socket);
        socket.onopen = () => {
          if (!closed) socket?.send(token);
        };
        socket.onmessage = (e) => {
          if (e.data === "refresh")
            window.dispatchEvent(new Event("tec-refresh"));
        };
        socket.onclose = () => {
          if (!closed) timer = window.setTimeout(connect, 12000);
        };
      } catch {
        /* The foreground timer also works in webviews without sockets. */
      }
    }
    connect();
    return () => {
      closed = true;
      clearTimeout(timer);
      socket?.close();
    };
  }, [token, info?.socket]);
  async function authenticate() {
    if (mode === "login") {
      const r = await call<{ token: string }>("login", {
        email,
        password,
        label: label || defaultName,
      });
      active.current = r.token;
      session(r.token);
      pass("");
      await refresh(r.token);
      open("Space");
      return;
    }
    await call(mode, {
      email,
      ...(mode === "register" || mode === "reset" ? { password } : {}),
      ...(mode === "verify" || mode === "reset" ? { code } : {}),
    });
    otp("");
    pass("");
    if (mode === "register" || mode === "forgot") {
      auth(mode === "register" ? "verify" : "reset");
      say(
        info?.local
          ? tr("Read the code in infrastructure/local/outbox on your PC.")
          : tr("Check your inbox for a code."),
      );
    } else {
      auth("login");
      say("You can sign in now.");
    }
  }
  async function unlock() {
    await invoke("cloud", {
      request: { op: "unlock", token, key: entered.trim(), data: {} },
    });
    secret(entered.trim());
    input("");
    await refresh();
  }
  async function answer(accept: boolean) {
    if (!incoming) return;
    const id = incoming.id;
    try {
      await call("reply", { id, status: accept ? "accepted" : "declined" });
      if (accept) {
        try {
          await execute(incoming.command, false);
        } catch (e) {
          await call("reply", { id, status: "failed" });
          throw e;
        }
        await call("reply", { id, status: "completed" });
      }
    } finally {
      offer(undefined);
    }
  }
  const updateBox = (
    <div className="card">
      <strong>
        {tr("Signed updates ·")} {info?.version}
      </strong>
      <p>
        {tr(
          "Check this release channel for a signed package. Installation requires your approval.",
        )}
      </p>
      <button
        className="current"
        onClick={() =>
          act(async () => {
            const u = await call<{ version: string; newer: boolean }>("update");
            version(u);
            say(
              u.newer
                ? tr("Update available · ") + u.version
                : tr("Your version is current."),
            );
          })
        }
      >
        {tr("Check for updates")}
      </button>
      {update?.newer && (
        <button
          onClick={() =>
            act(async () => {
              const u = await call<{ path: string }>("update", {
                download: true,
              });
              say(tr("Verified package saved to ") + u.path);
            })
          }
        >
          {tr("Download")} {update.version}
        </button>
      )}
    </div>
  );
  return (
    <article hidden={!visible} className="space intelligence cloud">
      <div className="heading">
        <h2>TEC Cloud</h2>
        <button onClick={() => navigate("Assistant")}>{tr("Close")}</button>
      </div>
      <div className="device">
        <Cloud />
        <div>
          <strong>
            {overview?.email || tr("One Space across your devices")}
          </strong>
          <small>
            {info?.local ? tr("Local sandbox · Docker") : "TEC Cloud"}{" "}
            {overview && " · " + tr(overview.plan)}
          </small>
        </div>
        {token && (
          <button
            title={tr("Refresh devices")}
            onClick={() => act(() => refresh())}
          >
            <RefreshCw size={16} />
          </button>
        )}
      </div>

      <div className="subnav">
        {(overview
          ? ["Space", "Devices", "Plan", "Help"]
          : ["Space", "Help"]
        ).map((p) => (
          <button
            key={p}
            className={tab === p ? "current" : ""}
            onClick={() => {
              open(p);
              say("");
            }}
          >
            {tr(p)}
          </button>
        ))}
      </div>
      {info?.local && tab === "Space" && visible && <Lan locked={!!token} />}
      {(msg || busy) && (
        <p role="status" className="feedback">
          {busy ? tr("Working…") : tr(msg)}
        </p>
      )}
      <fieldset disabled={busy}>
        {incoming && (
          <div className="card">
            <strong>
              {tr("Command from")}{" "}
              {overview?.devices.find((d) => d.id === incoming.sender)?.label}
            </strong>
            <blockquote>{incoming.command}</blockquote>
            <button onClick={() => act(() => answer(false))}>
              {tr("Decline")}
            </button>
            <button
              className="primary"
              onClick={() => act(() => answer(true), "Command requested")}
            >
              {tr("Run on this device")}
            </button>
          </div>
        )}
        {tab === "Help" ? (
          <>
            <div className="card">
              <strong>
                <ShieldCheck size={18} />
                {tr("Privacy & recovery")}
              </strong>
              <p>
                {tr(
                  "Local features work without an account. Cloud sync sends encrypted revisions of selected collections, including deletions. Keep your recovery key outside TEC. A password reset cannot recover this key.",
                )}
              </p>
              <p>
                {tr(
                  "Account details, device names, collection names, usage totals and support tickets are visible to the service. Raw voice recordings and personal API keys stay off TEC Cloud. Signing out leaves local data intact.",
                )}
              </p>
              <p>
                {tr(
                  "Cloud commands require approval on the target device. LAN and VPN pairing are separate. Revoke a lost device in both Cloud and Space.",
                )}
              </p>
            </div>
            {updateBox}
            {overview && (
              <>
                <div className="card">
                  <strong>{tr("Support")}</strong>
                  <textarea
                    rows={3}
                    placeholder={tr(
                      "Describe the problem. Leave out passwords and recovery keys.",
                    )}
                    value={ticket}
                    onChange={(e) => support(e.target.value)}
                  />
                  <button
                    className="primary"
                    disabled={!ticket.trim()}
                    onClick={() =>
                      act(async () => {
                        await call("support", { text: ticket });
                        support("");
                        await refresh();
                      }, "Ticket created")
                    }
                  >
                    {tr("Create ticket")}
                  </button>
                  {overview.tickets.map((t) => (
                    <p key={t.id}>
                      {t.body}
                      <small>{t.reply || "Awaiting reply"}</small>
                    </p>
                  ))}
                </div>
                <details className="card">
                  <summary>{tr("Delete cloud account")}</summary>
                  <p>
                    {tr(
                      "Removes account, synced data, sessions and online backups. Local copies remain.",
                    )}
                  </p>
                  <input
                    type="password"
                    placeholder={tr("Confirm password")}
                    value={password}
                    onChange={(e) => pass(e.target.value)}
                  />
                  <button
                    className="danger"
                    disabled={!password}
                    onClick={() =>
                      act(async () => {
                        if (
                          window.confirm(
                            tr("Permanently delete this TEC Cloud account?"),
                          )
                        ) {
                          await call("delete", { password });
                          reset();
                        }
                      })
                    }
                  >
                    {tr("Delete permanently")}
                  </button>
                </details>
              </>
            )}
          </>
        ) : !overview ? (
          <form
            className="card"
            onSubmit={(e) => {
              e.preventDefault();
              void act(authenticate);
            }}
          >
            <strong>{tr(authLabels[mode])}</strong>
            {info?.local && !mobile && (
              <details>
                <summary>
                  {tr("Bring an existing Windows Space into this sandbox")}
                </summary>
                <p>
                  {tr(
                    "Copies existing library entries and revisions from TEC 0.8. History, keys and device permissions are excluded. No upload occurs until you choose sync.",
                  )}
                </p>
                <button
                  type="button"
                  className="current"
                  onClick={() =>
                    act(() => call("import"), "Library copied to the sandbox.")
                  }
                >
                  {tr("Import local library")}
                </button>
              </details>
            )}
            <label>
              Email
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => mail(e.target.value)}
              />
            </label>
            {mode !== "verify" && mode !== "forgot" && (
              <label>
                {tr("Password")}
                <input
                  type="password"
                  minLength={12}
                  required
                  placeholder={tr("At least 12 characters")}
                  value={password}
                  onChange={(e) => pass(e.target.value)}
                />
              </label>
            )}
            {mode === "login" && (
              <label>
                {tr("Device name")}
                <input
                  maxLength={60}
                  value={label}
                  placeholder={defaultName}
                  onChange={(e) => name(e.target.value)}
                />
              </label>
            )}
            {(mode === "verify" || mode === "reset") && (
              <label>
                {tr("Email code")}
                <input
                  required
                  value={code}
                  onChange={(e) => otp(e.target.value)}
                />
              </label>
            )}
            <div className="row">
              <button className="primary">{tr(authLabels[mode])}</button>
              <button
                type="button"
                onClick={() => {
                  pass("");
                  auth(mode === "login" ? "register" : "login");
                  say("");
                }}
              >
                {mode === "login"
                  ? tr("Create account")
                  : tr("Back to sign in")}
              </button>
              {mode === "login" && (
                <>
                  <button type="button" onClick={() => auth("forgot")}>
                    {tr("Forgot password?")}
                  </button>
                  <button type="button" onClick={() => auth("verify")}>
                    {tr("Verify email")}
                  </button>
                </>
              )}
              {mode === "verify" && (
                <button
                  type="button"
                  onClick={() =>
                    act(() => call("resend", { email }), "Code requested")
                  }
                >
                  {tr("Resend code")}
                </button>
              )}
            </div>
            <small>
              {tr("Cloud is optional. Your local assistant works offline.")}
            </small>
          </form>
        ) : tab === "Space" ? (
          <>
            {!key ? (
              <div className="card">
                <strong>
                  <LockKeyhole size={16} />
                  {overview.space
                    ? tr("Unlock your Space")
                    : tr("Link this Space")}
                </strong>
                <p>
                  {overview.space
                    ? tr(
                        "Enter the recovery key you saved when linking your first device.",
                      )
                    : tr(
                        "Generate a recovery key and store it safely. This local profile will be linked to your account. Choose what to sync after linking.",
                      )}
                </p>
                {!overview.space && (
                  <button
                    className="current"
                    onClick={() =>
                      act(async () =>
                        input((await call<{ key: string }>("generate")).key),
                      )
                    }
                  >
                    {tr("Generate key")}
                  </button>
                )}
                <input
                  type={overview.space ? "password" : "text"}
                  value={entered}
                  placeholder={tr("Recovery key")}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => input(e.target.value)}
                />
                <div className="row">
                  {!overview.space && (
                    <button
                      disabled={!entered}
                      onClick={() =>
                        act(
                          () => navigator.clipboard.writeText(entered),
                          "Key copied. Store it safely.",
                        )
                      }
                    >
                      {tr("Copy key")}
                    </button>
                  )}
                  <button
                    className="primary"
                    disabled={!entered}
                    onClick={() => act(unlock)}
                  >
                    {overview.space
                      ? tr("Unlock")
                      : tr("I saved the key · Link")}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="card">
                  <strong>
                    <HardDrive size={16} />
                    {tr("Encrypted collections")}
                  </strong>
                  <p>
                    {tr(
                      "Selected records merge with this device. Conflicting edits remain available in the Space library.",
                    )}
                  </p>
                  <div className="row">
                    {Object.entries(lists).map(([k, label]) => (
                      <button
                        key={k}
                        aria-pressed={kinds.includes(k)}
                        className={kinds.includes(k) ? "current" : ""}
                        onClick={() =>
                          select(
                            kinds.includes(k)
                              ? kinds.filter((x) => x !== k)
                              : [...kinds, k],
                          )
                        }
                      >
                        {tr(label)}
                      </button>
                    ))}
                  </div>
                  <div className="row">
                    <button
                      disabled={!kinds.length}
                      className="primary"
                      onClick={() => act(sync, "Sync complete")}
                    >
                      {tr("Sync now")}
                    </button>
                    <button
                      className={auto ? "current" : ""}
                      onClick={() => schedule(!auto)}
                    >
                      {tr("Auto sync ·")} {auto ? tr("On") : tr("Off")}
                    </button>
                    <button
                      disabled={!kinds.length}
                      onClick={() =>
                        act(async () => {
                          await call("snapshot", { kinds });
                          await refresh();
                        }, "Backup created")
                      }
                    >
                      {tr("Back up")}
                    </button>
                  </div>
                  <small>
                    {synced
                      ? tr("Last sync · ") + synced
                      : tr("No sync this session")}{" "}
                    · {(overview.bytes / 1e6).toFixed(2)} {tr("MB stored")}
                  </small>
                </div>
                <div className="card">
                  <strong>{tr("Recovery points")}</strong>
                  <p>
                    {tr(
                      "The latest five backups are kept. Restore adds copies without replacing local records.",
                    )}
                  </p>
                  {overview.backups.map((b) => (
                    <button
                      key={b.id}
                      onClick={() =>
                        act(async () => {
                          if (
                            window.confirm(tr("Add copies of these records?"))
                          ) {
                            const r = await call<{ count: number }>("restore", {
                              id: b.id,
                            });
                            say(r.count + tr(" records restored"));
                          }
                        })
                      }
                    >
                      {tr("Restore ·")} {date(b.stamp)}
                    </button>
                  ))}
                </div>
              </>
            )}
          </>
        ) : tab === "Devices" ? (
          <>
            {overview.devices.map((d) => (
              <div className="device" key={d.id}>
                {d.platform === "Windows" ? <Monitor /> : <Smartphone />}
                <div>
                  <strong>
                    {d.label}
                    {d.id === overview.device ? tr(" · This device") : ""}
                  </strong>
                  <small>
                    {d.revoked
                      ? tr("Revoked")
                      : d.online
                        ? tr("Online")
                        : tr("Last seen ") + date(d.seen)}{" "}
                    · {d.platform}
                  </small>
                </div>
                {!d.revoked && d.id !== overview.device && (
                  <button
                    className="danger"
                    onClick={() =>
                      act(async () => {
                        if (
                          window.confirm(
                            tr("Revoke cloud access for ") + d.label + "?",
                          )
                        ) {
                          await call("revoke", { target: d.id });
                          await refresh();
                        }
                      })
                    }
                  >
                    {tr("Revoke")}
                  </button>
                )}
              </div>
            ))}
            <div className="card">
              <input
                value={label}
                onChange={(e) => name(e.target.value)}
                maxLength={60}
              />
              <button
                onClick={() =>
                  act(async () => {
                    await call("rename", { label });
                    await refresh();
                  })
                }
              >
                {tr("Rename this device")}
              </button>
              <button
                className={me?.relay ? "current" : ""}
                disabled={!key}
                onClick={() =>
                  act(async () => {
                    await call("allow", { enabled: !me?.relay });
                    await refresh();
                  })
                }
              >
                {tr("Receive commands ·")} {me?.relay ? tr("On") : tr("Off")}
              </button>
            </div>
            {key ? (
              <div className="card">
                <strong>{tr("Send a command")}</strong>
                <p>
                  {tr(
                    "Select an online device with receiving enabled. The recipient has 30 seconds to approve.",
                  )}
                </p>
                <div className="row">
                  {overview.devices
                    .filter(
                      (d) =>
                        !d.revoked &&
                        d.id !== overview.device &&
                        d.online &&
                        d.relay,
                    )
                    .map((d) => (
                      <button
                        key={d.id}
                        className={device === d.id ? "current" : ""}
                        onClick={() => target(d.id)}
                      >
                        {d.label}
                      </button>
                    ))}
                </div>
                <input
                  value={message}
                  placeholder={tr("Open Calculator")}
                  onChange={(e) => write(e.target.value)}
                />
                <button
                  className="primary"
                  disabled={!device || !message.trim() || !!sent}
                  onClick={() =>
                    act(async () => {
                      const r = await call<{ id: string }>("send", {
                        target: device,
                        command: message,
                      });
                      track(r.id);
                      status("pending");
                    })
                  }
                >
                  <SendIcon /> {tr("Request action")}
                </button>{" "}
                {tr(result)}
              </div>
            ) : (
              <p>{tr("Unlock your Space to use cloud commands.")}</p>
            )}
          </>
        ) : (
          <>
            <div className="card">
              <strong>
                {overview.local
                  ? tr("Simulated plans · no charges")
                  : tr("30-day passes")}
              </strong>
              <p>
                {tr("Monthly AI cost reported by your devices ·")}{" "}
                {"$" + (overview.usage / 1e6).toFixed(6)}
              </p>
              <button
                onClick={() =>
                  act(async () => {
                    await call("usage");
                    await refresh();
                  }, "Usage updated")
                }
              >
                {tr("Report this device’s estimate")}
              </button>
            </div>
            {["Free", "Pro", "Premium"].map((p, i) => (
              <div className="device" key={p}>
                <div>
                  <strong>{tr(p)}</strong>
                  <small>
                    {[2, 5, 10][i]} {tr("devices ·")} {[20, 100, 500][i]}{" "}
                    {tr("MB of sync storage")}
                  </small>
                </div>
                <button
                  disabled={p === overview.plan || (!overview.local && !i)}
                  className="current"
                  onClick={() =>
                    act(async () => {
                      const r = await call<{ url?: string }>("checkout", {
                        plan: p,
                      });
                      url(r.url || "");
                      await refresh();
                    })
                  }
                >
                  {p === overview.plan
                    ? tr("Current")
                    : overview.local
                      ? tr("Simulate")
                      : tr("Checkout")}
                </button>
              </div>
            ))}
            {checkout && (
              <button
                onClick={() =>
                  act(
                    () => navigator.clipboard.writeText(checkout),
                    "Open the copied Stripe link in your browser.",
                  )
                }
              >
                {tr("Copy secure checkout link")}
              </button>
            )}
          </>
        )}
        {token && (
          <div className="row">
            <button
              onClick={() =>
                act(async () => {
                  try {
                    await call("logout");
                  } finally {
                    reset();
                  }
                })
              }
            >
              {tr("Sign out")}
            </button>
            <button
              onClick={() =>
                act(async () => {
                  await call("logout-all");
                  reset();
                })
              }
            >
              {tr("Sign out everywhere")}
            </button>
          </div>
        )}
      </fieldset>
    </article>
  );
}
