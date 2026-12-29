import { SendIcon } from "./SendIcon";
import { useT } from "./i18n";
import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Cpu,
  Cloud,
  ShieldCheck,
  Copy,
  NotebookPen,
  Sparkles,
  LoaderCircle,
} from "lucide-react";
import "./intelligence.css";

type Config = {
  mode: "local" | "hybrid";
  local: boolean;
  hasKey: boolean;
  limit: number;
  spent: number;
  model: string;
};
type Answer = {
  provider: string;
  text: string;
  ms: number;
  cost?: number;
  truncated: boolean;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    total_tokens?: number;
  };
};
const api = <T = Config,>(op: string, fields: object = {}) =>
  invoke<T>("assistant", { request: { op, ...fields } });
const money = (v: number) => "$" + (v / 1000000).toFixed(6);
const tasks = {
  ask: "Ask",
  analyze: "Analyze",
  summary: "Summarize",
  draft: "Draft",
};
const mobile = /Android/i.test(navigator.userAgent);
export function AISettings() {
  const tr = useT();
  const [config, set] = useState<Config>();
  const [mode, choose] = useState("local"),
    [budget, limit] = useState("0"),
    [key, write] = useState(""),
    [msg, say] = useState("");
  const [saving, busy] = useState(false);
  function apply(c: Config) {
    set(c);
    choose(c.mode);
    limit(String(c.limit / 1000000));
    write("");
  }
  useEffect(() => {
    api("status")
      .then(apply)
      .catch((e) => say(String(e)));
  }, []);
  async function save(forget = false) {
    busy(true);
    say("");
    try {
      const amount = Number(budget);
      if (!Number.isFinite(amount) || amount < 0 || amount > 100)
        throw Error("Set a budget from $0 to $100.");
      apply(
        await api("settings", {
          mode: forget ? "local" : mode,
          key: forget ? "" : key.trim(),
          forget,
          limit: Math.round(amount * 1000000),
        }),
      );
      say(
        forget
          ? tr("Key removed. Local only is active.")
          : tr("AI settings saved."),
      );
    } catch (e) {
      say(String(e));
    } finally {
      busy(false);
    }
  }
  return (
    <div className="intelligence space">
      <h3>
        <Sparkles size={17} />
        {tr("Intelligence")}
      </h3>
      {config && (
        <div className="card">
          <strong>
            <Cpu size={17} /> Qwen2.5 · 1.5B
          </strong>
          <p>
            {config.local
              ? tr("Local model installed. Runs on this PC.")
              : tr("Place the ai folder from the TEC AI pack next to TEC.exe.")}
          </p>
          <div className="row">
            {["local", "hybrid"].map((v) => (
              <button
                disabled={saving}
                key={v}
                aria-pressed={mode === v}
                className={mode === v ? "current" : ""}
                onClick={() => choose(v)}
              >
                {v === "local" ? tr("Local only") : tr("Hybrid")}
              </button>
            ))}
          </div>
          {mode === "hybrid" ? (
            <>
              <p>
                {tr(
                  "Local by default. OpenAI receives only the text or images you approve and TEC’s task instructions. Your key stays on this Windows account.",
                )}
              </p>
              <label>
                {tr("OpenAI API key")}
                <input
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={key}
                  placeholder={
                    config.hasKey ? tr("Saved · enter a replacement") : "sk-…"
                  }
                  onChange={(e) => write(e.target.value)}
                />
              </label>
              <label>
                {tr("Monthly limit in USD")}
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={budget}
                  onChange={(e) => limit(e.target.value)}
                />
              </label>
              <small>
                {config.model} · {money(config.spent)}{" "}
                {tr(
                  "estimated this month (UTC). $0 blocks requests. Includes reservations for interrupted requests. This limit covers only this installation.",
                )}
              </small>
            </>
          ) : (
            <p>
              {tr(
                "OpenAI requests are blocked. The phone always uses local AI on the paired PC.",
              )}
            </p>
          )}
          <div className="row">
            <button
              disabled={saving}
              className="primary"
              onClick={() => save()}
            >
              {tr("Save AI settings")}
            </button>
            {config.hasKey && (
              <button
                disabled={saving}
                className="danger"
                onClick={() => save(true)}
              >
                {tr("Remove key")}
              </button>
            )}
          </div>
        </div>
      )}
      {msg && <p role="status">{tr(msg)}</p>}
    </div>
  );
}
export function Intelligence({
  text,
  write,
  lang,
  permission,
  settings,
  useText,
}: {
  text: string;
  write: (s: string) => void;
  lang: string;
  permission: boolean;
  settings: () => void;
  useText: (s: string) => void;
}) {
  const tr = useT();
  const [config, set] = useState<Config>(),
    [result, answer] = useState<Answer>();
  const [task, select] = useState<keyof typeof tasks>("ask"),
    [busy, wait] = useState(false),
    [message, say] = useState(""),
    [review, confirm] = useState(false);
  useEffect(() => {
    if (!mobile)
      api("status")
        .then(set)
        .catch((e) => say(String(e)));
  }, []);
  const bytes = new TextEncoder().encode(text.trim()).length;
  const [useMemory, remember] = useState(false);
  const invalid = busy || !bytes || bytes > 6500;
  async function run(cloud = false) {
    if (invalid || (cloud && !review)) return;
    wait(true);
    say("");
    answer(undefined);
    confirm(false);
    const data = { text: text.trim(), lang, task, memory: "" };
    if (!cloud && !mobile && useMemory) {
      const items = await invoke<{ body: string; conflict: boolean }[]>(
        "records",
        { kind: "memory" },
      );
      data.memory = Array.from(
        items
          .filter((r) => !r.conflict)
          .map((r) => r.body)
          .join("\n"),
      )
        .slice(0, 390)
        .join("");
    }
    try {
      const res = mobile
        ? await invoke<Answer>("space", { request: { op: "ai", ...data } })
        : await api<Answer>(cloud ? "cloud" : "local", {
            ...data,
            approved: cloud,
          });
      answer(res);
    } catch (e) {
      say(String(e));
    } finally {
      if (cloud)
        api("status")
          .then(set)
          .catch(() => {});
      wait(false);
    }
  }
  async function keep(copy: boolean) {
    try {
      if (copy) await navigator.clipboard.writeText(result!.text);
      else await invoke("records", { kind: "draft", body: result!.text });
      say(copy ? tr("Copied") : tr("Saved to Space · Drafts"));
    } catch (e) {
      say(String(e));
    }
  }
  return (
    <div className="intelligence space">
      <div className="device">
        <Cpu />
        <div>
          <strong>{mobile ? tr("Paired Windows PC") : tr("Local AI")}</strong>
          <small>Qwen2.5 · {lang === "vi" ? "Tiếng Việt" : "English"}</small>
        </div>
        <button onClick={settings}>
          {mobile ? tr("Devices") : tr("Settings")}
        </button>
      </div>
      <div className="subnav">
        {(Object.keys(tasks) as (keyof typeof tasks)[]).map((k) => (
          <button
            key={k}
            disabled={busy}
            className={k === task ? "current" : ""}
            onClick={() => {
              select(k);
              confirm(false);
              answer(undefined);
              say("");
            }}
          >
            {tr(tasks[k])}
          </button>
        ))}
      </div>
      <textarea
        aria-label={tr("AI input")}
        rows={5}
        disabled={busy}
        value={text}
        placeholder={
          lang === "vi"
            ? "Nhập nội dung hoặc đọc vào micrô trong Trợ lý…"
            : tr("Write here or dictate in Assistant first…")
        }
        onChange={(e) => {
          write(e.target.value);
          confirm(false);
          answer(undefined);
          say("");
        }}
      />
      <small>
        {bytes.toLocaleString()} / 6,500 bytes ·{" "}
        {mobile
          ? tr("Sent to the paired PC only")
          : useMemory
            ? tr("Local AI can also read the latest memory entries")
            : tr("Only this text and task instructions are used")}
      </small>
      {!mobile && (
        <button
          type="button"
          aria-pressed={useMemory}
          className={useMemory ? "current" : ""}
          onClick={() => remember(!useMemory)}
        >
          {tr("Local memory ·")} {useMemory ? tr("On") : tr("Off")}
        </button>
      )}
      {mobile && !permission && (
        <p>{tr("Connect to the PC and allow Local AI in Space → Devices.")}</p>
      )}
      {!mobile && config && !config.local && (
        <p>{tr("Install the AI pack to run locally.")}</p>
      )}
      <div className="row">
        <button
          className="primary"
          disabled={invalid || (mobile ? !permission : !config?.local)}
          onClick={() => run()}
        >
          <Sparkles size={16} />
          {tr("Run locally")}
        </button>
        {config?.mode === "hybrid" && (
          <button disabled={invalid} onClick={() => confirm(!review)}>
            <Cloud size={16} />
            {tr("Review for OpenAI")}
          </button>
        )}
      </div>
      {review && config && (
        <div className="card">
          <strong>
            <ShieldCheck size={16} />
            {tr("Send to")} {config.model}?
          </strong>
          <p>
            {tr(tasks[task])} · {lang === "vi" ? tr("Vietnamese") : "English"}
          </p>
          <blockquote>{text.trim()}</blockquote>
          <small>
            {money(config.spent)} of {money(config.limit)}{" "}
            {tr(
              "used or reserved. Up to 512 output tokens. No notes or prior messages are attached.",
            )}
          </small>
          {!config.hasKey ? (
            <button onClick={settings}>{tr("Add API key")}</button>
          ) : (
            <div className="row">
              <button onClick={() => confirm(false)}>{tr("Cancel")}</button>
              <button
                className="primary"
                disabled={invalid}
                onClick={() => run(true)}
              >
                <SendIcon /> {tr("Send once")}
              </button>
            </div>
          )}
        </div>
      )}
      {busy && (
        <p role="status">
          <LoaderCircle className="spin" size={16} />{" "}
          {tr("Working… Keep this view open to see the answer.")}
        </p>
      )}
      {result && (
        <div className="card">
          <strong>{result.provider}</strong>
          <small>
            {(result.ms / 1000).toFixed(1)} s ·{" "}
            {result.usage?.total_tokens ?? "—"} tokens{" "}
            {result.cost !== undefined && " · " + money(result.cost)}
          </small>
          <p>{result.text}</p>
          {result.truncated && <small>{tr("Output limit reached")}</small>}
          <div className="row">
            <button onClick={() => keep(true)}>
              <Copy size={16} />
              {tr("Copy")}
            </button>
            <button onClick={() => keep(false)}>
              <NotebookPen size={16} />
              {tr("Save draft")}
            </button>
            <button onClick={() => useText(result.text)}>
              {tr("Edit in Assistant")}
            </button>
          </div>
        </div>
      )}
      {message && (
        <p className="feedback" role="status">
          {tr(message)}
        </p>
      )}
    </div>
  );
}
