import { SendIcon } from "./SendIcon";
import { translator, useT } from "./i18n";
import React, { useState, useEffect, useRef } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { QRCodeSVG } from "qrcode.react";
import {
  Laptop,
  Smartphone,
  RefreshCw,
  ScanLine,
  ArrowRight,
  FolderUp,
  ShieldCheck,
} from "lucide-react";
import { command } from "./commands";
import "./space.css";
const mobile = /Android/i.test(navigator.userAgent);
const collections = {
  note: "Notes",
  profile: "Profile",
  memory: "Memory",
  conversation: "Conversations",
  reminder: "Reminders",
  workflow: "Custom commands",
  draft: "Drafts",
};
type Kind = keyof typeof collections;
type Info = {
  me: string;
  peer: string;
  permissions: string[];
  pending: string;
  invite?: { until: number };
  online: boolean;
  host: string;
  vpn: string;
  route: string;
  addresses: string[];
  offer?: string;
  files: { name: string; id: string }[];
};
type Item = {
  id: number;
  body: string;
  conflict: boolean;
  deleted: boolean;
  object: string;
};
type FileData = { name: string; data: string };
const space = <T = Info,>(op: string, data: object = {}) =>
  invoke<T>("space", { request: { ...data, op } });
const phone = <T,>(op: string, args: object = {}) =>
  invoke<T>("phone", { op, args });
const short = (s: string) => s.slice(0, 10);
export function useSpace() {
  const [info, set] = useState<Info>();
  const [remote, right] = useState<{ permissions: string[]; offer?: string }>();
  const [error, warn] = useState("");
  const [stamp, tick] = useState(0);
  const active = useRef(false);
  async function refresh() {
    if (!isTauri() || active.current || document.hidden) return;
    active.current = true;
    try {
      const current = await space("status");
      set(current);
      if (mobile && current.peer) {
        const p = await space<{ permissions: string[]; offer?: string }>(
          "refresh",
        );
        right(p);
        set(await space("status"));
        tick(Date.now());
      } else right(undefined);
      warn("");
    } catch (e) {
      right(undefined);
      warn(
        String(e) === "Device is not approved"
          ? "Approve this phone on your PC. If access was revoked, forget the PC and pair again."
          : String(e),
      );
    } finally {
      active.current = false;
    }
  }
  useEffect(() => {
    void refresh();
    const id = setInterval(refresh, mobile ? 8000 : 2500);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return { info, remote, error, refresh, stamp, set };
}
type Link = ReturnType<typeof useSpace>;
export async function execute(text: string, pc: boolean) {
  const steps = text
    .trim()
    .split(/\r?\n/)
    .filter((s) => s.trim())
    .map(command);
  const allowed = ["calculator", "chrome", "chrome_extensions", "chrome_store", "notepad", "app", "web", "youtube", "site"];
  if (
    !steps.length ||
    steps.length > 5 ||
    steps.some((s) => !allowed.includes(s.target))
  )
    throw Error("Use 1–5 app or search commands, one per line.");
  if (pc) await space("run", { steps });
  else
    for (const step of steps)
      await invoke(mobile ? "launch" : "launch_local", {
        target: step.target,
        query: step.query || "",
      });
}
export async function runNamed(raw: string, pc: boolean) {
  const rows = await invoke<Item[]>("records", { kind: "workflow" });
  const matches = rows.filter(
    (r) =>
      !r.deleted &&
      r.body.split("\n")[0].trim().toLowerCase() === raw.trim().toLowerCase(),
  );
  if (!matches.length) return false;
  if (matches.length > 1 || matches[0].conflict)
    throw Error("Resolve duplicate commands in Space first.");
  const steps = matches[0].body.split("\n").slice(1).join("\n");
  if (
    !window.confirm(
      translator(document.documentElement.lang)("Run on ") +
        (pc ? "PC" : translator(document.documentElement.lang)("this device")) +
        "?\n" +
        steps,
    )
  )
    throw Error("Cancelled");
  await execute(steps, pc);
  return true;
}
export function Space({
  link,
  pc,
  target,
  useText,
}: {
  link: Link;
  pc: boolean;
  target: (b: boolean) => void;
  useText: (s: string) => void;
}) {
  const tr = useT();
  const { info, remote, error, refresh, set } = link;
  const [page, tab] = useState("Devices");
  const [msg, say] = useState(""),
    [busy, wait] = useState(false);
  const [qr, code] = useState(""),
    [paste, manual] = useState(false);
  const [kind, choose] = useState<Kind>("note"),
    [rows, show] = useState<Item[]>([]),
    [body, write] = useState(""),
    [edit, select] = useState<number>();
  const [file, pick] = useState<FileData>();
  const [address, ip] = useState<string>();
  const [unpair, confirm] = useState(false);
  const [version, update] = useState(0);
  const [clock, time] = useState(Date.now());
  useEffect(() => {
    const i = setInterval(() => time(Date.now()), 1000);
    return () => clearInterval(i);
  }, []);
  useEffect(() => {
    if (page !== "Library") return;
    let live = true;
    invoke<Item[]>("records", { kind })
      .then((r) => {
        if (live) show(r);
      })
      .catch((e) => say(String(e)));
    return () => {
      live = false;
    };
  }, [
    kind,
    page,
    version,
    link.stamp,
    info?.online && Math.floor(clock / 6000),
  ]);
  async function act(f: () => Promise<unknown>, success = "") {
    if (busy) return;
    wait(true);
    say("");
    try {
      await f();
      say(success);
      update((n) => n + 1);
      await refresh();
    } catch (e) {
      say(String(e));
    } finally {
      wait(false);
    }
  }
  const local = (op: string, data: object = {}) =>
    act(async () => set(await space(op, data)));
  const pair = (raw: string) => {
    const q = JSON.parse(raw);
    if (
      typeof q.pc !== "string" ||
      !/^[A-Za-z0-9_-]{43}$/.test(q.pc) ||
      !Array.isArray(q.ips) ||
      typeof q.token !== "string" ||
      !Number.isInteger(q.until)
    )
      throw Error("Invalid TEC code");
    say("");
    code(raw);
  };
  const clear = () => {
    select(undefined);
    write("");
  };
  function save(options: object) {
    return act(async () => {
      await invoke("records", { kind, ...options });
      clear();
    });
  }
  if (!info) return <p role="status">{tr(error || "Opening Space…")}</p>;
  const { peer, pending, invite, permissions } = info;
  const online = mobile ? !!remote : info.online;
  const access = mobile ? remote?.permissions : permissions;
  const allowed = access?.includes("files");
  return (
    <div className="space">
      <div className="subnav">
        {["Devices", "Library", "Transfer"].map((p) => (
          <button
            key={p}
            className={page === p ? "current" : ""}
            onClick={() => {
              tab(p);
              say("");
              confirm(false);
            }}
          >
            {tr(p)}
          </button>
        ))}
      </div>
      {msg && (
        <p className="feedback" role="status">
          {tr(msg)}
        </p>
      )}
      {error && <p role="alert">{tr(error)}</p>}
      <fieldset disabled={busy}>
        {page === "Devices" && (
          <>
            <div className="device">
              {mobile ? <Smartphone /> : <Laptop />}
              <div>
                <strong>{mobile ? tr("This phone") : tr("This PC")}</strong>
                <small>{short(info.me)}</small>
              </div>
              {peer && (
                <>
                  <ArrowRight />
                  <div>
                    <strong>{mobile ? tr("Windows PC") : "Android"}</strong>
                    <small>{short(peer)}</small>
                  </div>
                  <em className={online ? "on" : ""}>
                    {online
                      ? mobile && info.route
                        ? info.route
                        : tr("Online")
                      : tr("Offline")}
                  </em>
                </>
              )}
            </div>
            {!peer ? (
              <section className="pair">
                <h3>
                  {tr("Connect your")} {mobile ? "PC" : tr("phone")}
                </h3>
                <p>
                  {tr(
                    "Use the same private Wi-Fi network. Compare the device IDs on both screens before approving.",
                  )}
                </p>
                {mobile ? (
                  <>
                    {!qr ? (
                      <>
                        <button
                          className="primary"
                          onClick={() =>
                            act(async () =>
                              pair(
                                (
                                  await phone<{ raw: string }>("scan", {
                                    lang: document.documentElement.lang,
                                  })
                                ).raw,
                              ),
                            )
                          }
                        >
                          <ScanLine /> {tr("Scan QR code")}
                        </button>
                        <button onClick={() => manual(!paste)}>
                          {tr("Enter code")}
                        </button>
                        {paste && (
                          <textarea
                            placeholder={tr(
                              "Paste the pairing code from your PC",
                            )}
                            onChange={(e) => {
                              try {
                                pair(e.target.value);
                                say("");
                              } catch {
                                say("Invalid pairing code");
                              }
                            }}
                          />
                        )}
                      </>
                    ) : (
                      <>
                        <p>
                          {tr("Connect to PC")}{" "}
                          <b>{short(JSON.parse(qr).pc)}</b>?
                        </p>
                        <button onClick={() => code("")}>{tr("Cancel")}</button>
                        <button
                          className="primary"
                          onClick={() =>
                            act(async () => {
                              await space("join", { qr: JSON.parse(qr) });
                              code("");
                              set(await space("status"));
                            })
                          }
                        >
                          {tr("Request pairing")}
                        </button>
                      </>
                    )}
                  </>
                ) : pending ? (
                  <>
                    <p>
                      {tr("Allow Android device")} <b>{short(pending)}</b>?
                    </p>
                    <button onClick={() => local("revoke")}>
                      {tr("Reject")}
                    </button>
                    <button
                      className="primary"
                      onClick={() => local("approve", { peer: pending })}
                    >
                      {tr("Approve phone")}
                    </button>
                  </>
                ) : invite ? (
                  <>
                    <QRCodeSVG
                      value={JSON.stringify(invite)}
                      size={202}
                      marginSize={4}
                    />
                    <small>
                      {tr("Single use ·")}{" "}
                      {Math.max(0, Math.ceil(invite.until - clock / 1000))}{" "}
                      {tr("s remaining")}
                    </small>
                    <button onClick={() => local("revoke")}>
                      {tr("Cancel")}
                    </button>
                    <button
                      onClick={() =>
                        act(
                          () =>
                            navigator.clipboard.writeText(
                              JSON.stringify(invite),
                            ),
                          "Pairing code copied",
                        )
                      }
                    >
                      {tr("Copy code")}
                    </button>
                  </>
                ) : (
                  <button className="primary" onClick={() => local("invite")}>
                    {tr("Create pairing QR")}
                  </button>
                )}
              </section>
            ) : (
              <>
                {mobile && (
                  <div className="row">
                    <button
                      className={!pc ? "current" : ""}
                      onClick={() => target(false)}
                    >
                      {tr("This phone")}
                    </button>
                    <button
                      className={pc ? "current" : ""}
                      disabled={!access?.includes("control")}
                      onClick={() => target(true)}
                    >
                      {tr("Run on PC")}
                    </button>
                    <button
                      title={tr("Sync now")}
                      onClick={() => void refresh()}
                    >
                      <RefreshCw size={16} />
                      {tr("Sync")}
                    </button>
                  </div>
                )}
                <div className="card vpn">
                  <strong>{tr("Private network")}</strong>
                  {mobile ? (
                    <>
                      <p>
                        {tr(
                          "Connect both devices to Tailscale and enable Private network on the PC. TEC tries LAN first and never resends a submitted command.",
                        )}
                      </p>
                      <label>
                        {tr("PC Tailscale IPv4")}
                        <input
                          inputMode="decimal"
                          value={address ?? info.vpn}
                          placeholder="100.x.x.x"
                          onChange={(e) => ip(e.target.value)}
                        />
                      </label>
                      <div className="row">
                        <button
                          className="current"
                          onClick={() =>
                            local("vpn", { address: address ?? info.vpn })
                          }
                        >
                          {tr("Save route")}
                        </button>
                        <button
                          onClick={() => {
                            ip("");
                            local("vpn", { address: "" });
                          }}
                        >
                          {tr("LAN only")}
                        </button>
                      </div>
                    </>
                  ) : (
                    <p>
                      {info.addresses.length
                        ? tr("VPN address · ") + info.addresses.join(", ")
                        : tr(
                            "No Tailscale IPv4 detected. Connect this PC to your private network first.",
                          )}
                    </p>
                  )}
                </div>
                <h3>
                  <ShieldCheck size={16} />{" "}
                  {mobile ? tr("Sync with PC") : tr("Phone permissions")}
                </h3>
                <p>
                  {tr(
                    "Enable a collection on both devices to share its existing records, revisions and future changes. Local copies remain after disconnecting.",
                  )}
                </p>
                <section className="panel">
                  {Object.entries({
                    ...collections,
                    ...(mobile
                      ? {}
                      : {
                          ai: "Local AI on this PC",
                          vision:
                            "Allow phone to spend OpenAI budget on Vision",
                          vpn: "Private network (Tailscale)",
                          browser: "Share active website labels and allow phone navigation",
                          control: "Run apps & searches",
                          files: "Share selected files",
                        }),
                  }).map(([k, label]) => (
                    <div key={k}>
                      <span>
                        {tr(label)}
                        {mobile && !access?.includes(k) && (
                          <small>{tr("Waiting for PC permission")}</small>
                        )}
                        {k === "draft" && !mobile && (
                          <small>{tr("Also allow incoming drafts")}</small>
                        )}
                      </span>
                      <button
                        className="toggle grant"
                        role="switch"
                        aria-label={tr(label)}
                        aria-checked={permissions.includes(k)}
                        onClick={() =>
                          local("permission", {
                            name: k,
                            enabled: !permissions.includes(k),
                          })
                        }
                      >
                        <i aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </section>
                {unpair ? (
                  <div className="row">
                    <button onClick={() => confirm(false)}>
                      {tr("Cancel")}
                    </button>
                    <button
                      className="danger"
                      onClick={() =>
                        act(async () => {
                          set(await space(mobile ? "unlink" : "revoke"));
                          target(false);
                          confirm(false);
                          pick(undefined);
                        })
                      }
                    >
                      {tr("Confirm disconnect")}
                    </button>
                  </div>
                ) : (
                  <button className="danger" onClick={() => confirm(true)}>
                    {mobile ? tr("Forget PC") : tr("Revoke phone")}
                  </button>
                )}
              </>
            )}
          </>
        )}
        {page === "Library" && (
          <>
            <div className="row kinds">
              {Object.entries(collections).map(([k, label]) => (
                <button
                  key={k}
                  className={kind === k ? "current" : ""}
                  onClick={() => {
                    choose(k as Kind);
                    clear();
                    show([]);
                  }}
                >
                  {tr(label)}
                </button>
              ))}
            </div>
            <div className="card">
              <strong>
                {edit ? tr("Edit") : tr("New")} · {tr(collections[kind])}
              </strong>
              {kind === "workflow" && (
                <p>
                  {tr(
                    "First line is the command name. Add up to five app or search commands below, one per line. Type or say the name in Assistant.",
                  )}
                </p>
              )}
              {kind === "reminder" && (
                <p>
                  {tr(
                    "Save the date and task together. These entries do not trigger alerts.",
                  )}
                </p>
              )}
              <textarea
                value={body}
                rows={3}
                placeholder={
                  kind === "workflow"
                    ? tr("Start work\nOpen Chrome\nOpen Calculator")
                    : tr("Write here…")
                }
                onChange={(e) => write(e.target.value)}
              />
              <div className="row">
                {edit && <button onClick={clear}>{tr("Cancel")}</button>}
                <button
                  className="primary"
                  disabled={!body.trim()}
                  onClick={() => save({ body, edit })}
                >
                  {tr("Save")}
                </button>
                {kind === "draft" && mobile && (
                  <button
                    disabled={!body.trim() || !access?.includes("draft")}
                    onClick={() =>
                      act(() => space("draft", { body }), "Saved to PC drafts")
                    }
                  >
                    <SendIcon /> {tr("Send draft to PC")}
                  </button>
                )}
              </div>
            </div>
            {rows.map((r) => (
              <div className="card" key={r.id}>
                {r.conflict && (
                  <small>
                    {tr("Conflict ·")} {r.object.slice(0, 6)}{" "}
                    {tr("· Review both versions")}
                  </small>
                )}
                <p>{r.deleted ? tr("Deleted on another device") : r.body}</p>
                <div className="row">
                  {r.conflict ? (
                    <button
                      className="current"
                      onClick={() => {
                        if (
                          window.confirm(
                            tr("Replace the other versions with this choice?"),
                          )
                        )
                          void save(
                            r.deleted
                              ? { remove: r.id, resolve: true }
                              : { body: r.body, edit: r.id, resolve: true },
                          );
                      }}
                    >
                      {r.deleted
                        ? tr("Keep deletion")
                        : tr("Keep this version")}
                    </button>
                  ) : (
                    <>
                      <button
                        onClick={() => {
                          select(r.id);
                          write(r.body);
                          document.querySelector("article")?.scrollTo(0, 0);
                        }}
                      >
                        {tr("Edit")}
                      </button>
                      {kind === "workflow" ? (
                        <button
                          className="current"
                          onClick={() =>
                            act(
                              () => runNamed(r.body.split("\n")[0], pc),
                              "Actions requested",
                            )
                          }
                        >
                          {tr("Run on")} {pc ? "PC" : tr("this device")}
                        </button>
                      ) : (
                        <button onClick={() => useText(r.body)}>
                          {tr("Use in Assistant")}
                        </button>
                      )}
                      <button
                        className="danger"
                        onClick={() => {
                          if (window.confirm(tr("Delete this item?")))
                            void save({ remove: r.id });
                        }}
                      >
                        {tr("Delete")}
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </>
        )}
        {page === "Transfer" && (
          <>
            <div className="card">
              <FolderUp />
              <h3>{tr("Share a file")}</h3>
              <p>
                {!allowed
                  ? tr("Connect and enable file sharing on the PC.")
                  : tr(
                      "Select one file up to 2 MB. Files are never opened automatically.",
                    )}
              </p>
              {allowed && (
                <>
                  {mobile ? (
                    <button
                      className="current"
                      onClick={() =>
                        act(async () => pick(await phone<FileData>("pick")))
                      }
                    >
                      {tr("Choose file")}
                    </button>
                  ) : (
                    <input
                      type="file"
                      aria-label={tr("Choose file")}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        pick(undefined);
                        if (!f) return;
                        if (f.size > 2097152) {
                          say("Choose a file up to 2 MB.");
                          return;
                        }
                        const reader = new FileReader();
                        reader.onload = () =>
                          pick({
                            name: f.name,
                            data: String(reader.result).split(",")[1],
                          });
                        reader.readAsDataURL(f);
                      }}
                    />
                  )}
                  {file && (
                    <div>
                      <p>{file.name}</p>
                      <button
                        className="primary"
                        onClick={() =>
                          act(
                            async () => {
                              await space(mobile ? "send" : "offer", file);
                              pick(undefined);
                            },
                            mobile
                              ? tr("Delivered to PC inbox")
                              : tr("Available to your phone"),
                          )
                        }
                      >
                        <SendIcon /> {mobile ? tr("Send to PC") : tr("Share with phone")}
                      </button>
                    </div>
                  )}
                  {!mobile && info.offer && (
                    <button onClick={() => local("clear")}>
                      {tr("Stop sharing")} {info.offer}
                    </button>
                  )}
                  {mobile && remote?.offer && (
                    <button
                      className="primary"
                      onClick={() =>
                        act(
                          async () =>
                            phone(
                              "export",
                              await space("pull", { name: remote.offer }),
                            ),
                          "File saved",
                        )
                      }
                    >
                      {tr("Save")} {remote.offer}
                    </button>
                  )}
                </>
              )}
            </div>
            {info.files.map((f) => (
              <div className="card" key={f.id}>
                <p>{f.name}</p>
                <button
                  onClick={() =>
                    act(async () => {
                      const result = await space<{ path: string }>("save", {
                        id: f.id,
                      });
                      window.alert(tr("Saved to ") + result.path);
                    })
                  }
                >
                  {tr("Save to Downloads")}
                </button>
                <button
                  className="danger"
                  onClick={() => local("discard", { id: f.id })}
                >
                  {tr("Discard")}
                </button>
              </div>
            ))}
          </>
        )}
      </fieldset>
    </div>
  );
}
