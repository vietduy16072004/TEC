import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
const base = "http://127.0.0.1:48190";
assert.equal((await (await fetch(base + "/health")).json()).local, true);
const outbox = "infrastructure/local/outbox";
const owned = [];
const uuid = randomUUID;
const accounts = [];
async function call(op, body = {}, token = "", expected = 200) {
  const r = await fetch(base + "/v1/" + op, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify(body),
  });
  const j = await r.json();
  assert.equal(r.status, expected, op + " " + (j.error || "unexpected status"));
  return j;
}
function code(email, purpose) {
  for (const name of fs
    .readdirSync(outbox)
    .filter((n) => n.endsWith(".json"))) {
    const file = outbox + "/" + name;
    const mail = JSON.parse(fs.readFileSync(file, "utf8"));
    if (mail.email === email && mail.purpose === purpose) {
      owned.push(file);
      return mail.code;
    }
  }
  throw Error("Missing email");
}
async function signup() {
  const u = {
    email: "test-" + uuid() + "@example.invalid",
    password: uuid(),
    label: "Fixture",
    device: uuid(),
    platform: "Windows",
  };
  await call("register", u);
  await call("login", u, "", 400);
  const v = { email: u.email, code: code(u.email, "verify") };
  await call("verify", v);
  await call("verify", v, "", 400);
  u.token = (await call("login", u)).token;
  accounts.push(u);
  await call("link", { verifier: uuid() }, u.token);
  return u;
}
try {
  const a = await signup(),
    b = await signup();
  const phone = { ...a, device: uuid(), platform: "Android" };
  const t = (await call("login", phone)).token;
  await call("login", { ...phone, device: uuid() }, "", 400);
  assert.equal((await call("overview", {}, a.token)).devices.length, 2);
  await call("checkout", { plan: "Pro" }, a.token);
  assert.equal((await call("overview", {}, a.token)).plan, "Pro");
  console.log(
    "PASS registration, verification, session, device quota and sandbox checkout",
  );
  if (process.env.TEC_TEST_BINARY) {
    const { spawnSync } = await import("node:child_process");
    const run = spawnSync(
      process.env.TEC_TEST_BINARY,
      ["--ignored", "docker_sync"],
      { env: { ...process.env, TEC_TEST_TOKEN: b.token }, encoding: "utf8" },
    );
    console.log(run.stdout);
    if (run.status !== 0) throw Error("Device sync integration failed");
  }
  const data = {
    kind: "note",
    items: [{ eid: uuid(), payload: uuid() }],
    after: 0,
  };
  await call("sync", data, a.token);
  await call("sync", data, a.token);
  assert.equal((await call("sync", { ...data, items: [] }, t)).items.length, 1);
  assert.equal(
    (await call("sync", { ...data, items: [] }, b.token)).items.some(
      (i) => i.eid === data.items[0].eid,
    ),
    false,
  );
  await call("sync", { ...data, kind: "history" }, t, 400);
  await call("snapshot", { payload: "encrypted-backup" }, a.token);
  const snap = (await call("overview", {}, a.token)).backups[0];
  assert.equal((await call("restore", snap, t)).payload, "encrypted-backup");
  await call("restore", snap, b.token, 400);
  console.log(
    "PASS sync deduplication, private history, account isolation, backup and restore",
  );
  const socket = new WebSocket("ws://127.0.0.1:48190/events");
  const event = () =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        socket.close();
        reject(Error("WebSocket timeout"));
      }, 6000);
      socket.onmessage = (e) => {
        clearTimeout(timer);
        resolve(e.data);
      };
    });
  const ready = event();
  socket.onopen = () => socket.send(t);
  assert.equal(await ready, "ready");
  const refresh = event();
  const cmd = { id: uuid(), target: phone.device, payload: uuid() };
  await call("send", cmd, a.token, 400);
  await call("allow", { enabled: true }, t);
  assert.equal(await refresh, "refresh");
  socket.close();
  console.log("PASS authenticated WebSocket notification");
  await call("send", cmd, b.token, 400);
  await call("send", cmd, a.token);
  await call("send", cmd, a.token, 400);
  assert.equal((await call("poll", {}, t)).payload, cmd.payload);
  assert.equal((await call("poll", {}, t)).id, undefined);
  await call("reply", { id: cmd.id, status: "accepted" }, t);
  await call("reply", { id: cmd.id, status: "accepted" }, t, 400);
  await call("reply", { id: cmd.id, status: "completed" }, t);
  assert.equal((await call("result", cmd, a.token)).status, "completed");
  await call("revoke", { target: phone.device }, a.token);
  await call("overview", {}, t, 401);
  await call("login", phone, "", 400);
  console.log(
    "PASS cross-account command denial, consent, receipt, replay protection and revocation",
  );
  await call("usage", { micros: 510 }, a.token);
  await call("usage", { micros: 510 }, a.token);
  await call("support", { text: "local fixture" }, a.token);
  const info = await call("overview", {}, a.token);
  assert.equal(info.tickets.length, 1);
  assert.equal(info.usage, 510);
  await call("forgot", { email: b.email });
  const password = uuid();
  await call("reset", {
    email: b.email,
    password,
    code: code(b.email, "reset"),
  });
  await call("overview", {}, b.token, 401);
  b.password = password;
  b.token = (await call("login", b)).token;
  await call("logout-all", {}, b.token);
  await call("overview", {}, b.token, 401);
  b.token = (await call("login", b)).token;
  console.log("PASS ticket, metering, password reset and global sign-out");
} finally {
  for (const a of accounts) {
    await call("delete", { password: a.password }, a.token);
    await call("overview", {}, a.token, 401);
  }
  owned.forEach((f) => fs.unlinkSync(f));
  console.log("PASS test accounts deleted");
}
