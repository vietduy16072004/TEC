import React, { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { QRCodeSVG } from "qrcode.react";
import { Wifi, ScanLine, ShieldCheck, RefreshCw } from "lucide-react";
import { useT } from "./i18n";
type State = {
  enabled: boolean;
  online: boolean;
  ips: string[];
  ip: string;
  pin: string;
  id: string;
  code: string;
  ttl: number;
  peers: string[];
};
const mobile = /Android/i.test(navigator.userAgent);
const request = <T,>(op: string, data: object = {}) =>
  invoke<T>("cloud", { request: { op: "lan-" + op, data } });
export function Lan({ locked }: { locked: boolean }) {
  const t = useT();
  const [s, set] = useState<State>(),
    [busy, wait] = useState(false),
    [msg, say] = useState("");
  const [choices, list] = useState<string[]>([]),
    [manual, show] = useState(false),
    [ip, host] = useState(""),
    [id, fingerprint] = useState(""),
    [code, enter] = useState("");
  useEffect(() => {
    let live = true,
      reading = false;
    const tick = async () => {
      if (busy || document.hidden || reading) return;
      reading = true;
      try {
        const v = await request<State>("status");
        if (live) set(v);
      } catch (e) {
        if (live) say(String(e));
      } finally {
        reading = false;
      }
    };
    void tick();
    const timer = setInterval(tick, mobile ? 15000 : 4500);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [busy]);
  async function act(op: string, data: object = {}) {
    if (busy) return;
    wait(true);
    say("");
    try {
      if (op === "scan") {
        const { raw } = await invoke<{ raw: string }>("phone", {
          op: "scan",
          args: { lang: document.documentElement.lang, cloud:true },
        });
        let q;
        try {
          q = JSON.parse(raw);
        } catch {
          throw "Invalid TEC code";
        }
        if (
          q?.type !== "TEC-LAN-1" ||
          typeof q.pin !== "string" ||
          q.pin.length !== 43 ||
          typeof q.ip !== "string" ||
          typeof q.code !== "string"
        )
          throw "Invalid TEC code";
        data = q;
        op = "pair";
      }
      if (op === "discover") {
        show(true);
        const ips = await request<string[]>(op);
        list(ips);
        if (!ips.length)
          say("No servers found. Scan the QR code or enter the IP.");
        return;
      }
      const v = await request<State>(op, data);
      set(v);
      if (op === "pair") {
        show(false);
        enter("");
        say("PC paired. Sign in to TEC Cloud.");
      }
    } catch (e) {
      say(String(e));
    } finally {
      wait(false);
    }
  }
  const address = s?.ips?.includes(ip) ? ip : s?.ips?.[0] || "";
  return (
    <section className="card lan">
      <div className="row">
        <Wifi />
        <strong>{t(mobile ? "Wi-Fi connection" : "Local server")}</strong>
        <em className={s?.online ? "on" : ""}>
          {t(s?.online ? "Online" : !s ? "Connecting…" : "Offline")}
        </em>
      </div>
      {msg && <p role="status">{t(msg)}</p>}
      <fieldset disabled={busy}>
        {s &&
          (!mobile ? (
            <>
              <p>
                {t(
                  "Keep TEC and Docker running. Only pair devices on trusted Wi-Fi.",
                )}
              </p>
              <button
                className={s.enabled ? "current" : "primary"}
                role="switch"
                aria-checked={s.enabled}
                onClick={() => act(s.enabled ? "off" : "on")}
              >
                {t("Allow LAN connections")} · {t(s.enabled ? "On" : "Off")}
              </button>
              {s.enabled && (
                <>
                  <div className="row">
                    {s.ips.map((a) => (
                      <button
                        key={a}
                        className={a === address ? "current" : ""}
                        onClick={() => host(a)}
                      >
                        {a}:48191
                      </button>
                    ))}
                  </div>
                  {!address && (
                    <p>{t("Connect to a private Wi-Fi network.")}</p>
                  )}
                  {s.code && address && (
                    <div className="pair">
                      <QRCodeSVG
                        size={180}
                        marginSize={4}
                        value={JSON.stringify({
                          type: "TEC-LAN-1",
                          pin: s.pin,
                          code: s.code,
                          ip: address,
                        })}
                      />
                      <strong>
                        {t("Server ID")} · {s.id}
                      </strong>
                      <p>
                        {t("Pairing code")} · {s.code}
                      </p>
                      <small>
                        {t("Single use ·")} {s.ttl} {t("s remaining")}
                      </small>
                    </div>
                  )}
                  <button
                    disabled={!address || !s.online}
                    onClick={() => act("invite")}
                  >
                    <ScanLine />
                    {t(s.code ? "New QR code" : "Create pairing QR")}
                  </button>
                  <p>
                    {t("Paired phones")} · {s.peers.length}
                  </p>
                  {s.peers.map((peer) => (
                    <div className="row" key={peer}>
                      <ShieldCheck />
                      {peer.slice(0, 10)}
                      <button onClick={() => act("remove", { peer })}>
                        {t("Revoke")}
                      </button>
                    </div>
                  ))}
                </>
              )}
            </>
          ) : s.enabled ? (
            <>
              <p>
                <ShieldCheck size={15} /> {s.ip} · {s.id}
              </p>
              <button onClick={() => act("status")}>
                <RefreshCw size={16} />
                {t("Reconnect")}
              </button>
              <button disabled={locked} onClick={() => act("forget")}>
                {t("Forget PC")}
              </button>
              {locked && (
                <small>{t("Sign out before changing servers.")}</small>
              )}
            </>
          ) : (
            <>
              <p>
                {t(
                  "On your PC, open TEC Cloud → Local server and create a QR code.",
                )}
              </p>
              <div className="row">
                <button
                  className="primary"
                  disabled={locked}
                  onClick={() => act("scan")}
                >
                  <ScanLine size={16} />
                  {t("Scan QR code")}
                </button>
                <button disabled={locked} onClick={() => act("discover")}>
                  {t("Discover servers")}
                </button>
                <button disabled={locked} onClick={() => show(!manual)}>
                  {t("Enter manually")}
                </button>
              </div>
              {manual && (
                <fieldset disabled={locked}>
                  {choices.map((a) => (
                    <button key={a} onClick={() => host(a)}>
                      {a}
                    </button>
                  ))}
                  <label>
                    IP
                    <input
                      value={ip}
                      inputMode="decimal"
                      placeholder="192.168.1.34"
                      onChange={(e) => host(e.target.value.trim())}
                    />
                  </label>
                  <label>
                    {t("Server ID")}
                    <input
                      value={id}
                      maxLength={16}
                      onChange={(e) =>
                        fingerprint(e.target.value.toUpperCase().trim())
                      }
                    />
                  </label>
                  <label>
                    {t("Pairing code")}
                    <input
                      value={code}
                      maxLength={10}
                      onChange={(e) =>
                        enter(e.target.value.toUpperCase().trim())
                      }
                    />
                  </label>
                  <button
                    className="primary"
                    disabled={!ip || id.length !== 16 || code.length !== 10}
                    onClick={() => act("pair", { id, ip, code })}
                  >
                    {t("Connect to PC")}
                  </button>
                </fieldset>
              )}
            </>
          ))}
        {busy && <small>{t("Working…")}</small>}
      </fieldset>
    </section>
  );
}
