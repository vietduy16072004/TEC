use crate::{store::*, wire::*};
use anyhow::{bail, ensure, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::Connection;
use serde_json::{json, Value};
#[cfg(windows)]
use std::{
    net::{TcpListener, UdpSocket},
    thread,
    time::Duration,
};
use std::{
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};
pub type Shared = Arc<Mutex<Space>>;
pub struct Space {
    pub db: Connection,
    pub key: Vec<u8>,
    invite: Option<Value>,
    pending: String,
    last: i64,
    #[cfg(windows)]
    listening: bool,
    offer: Option<Value>,
}
pub fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}
fn field<'a>(v: &'a Value, k: &str) -> Result<&'a str> {
    v[k].as_str().ok_or_else(|| anyhow::anyhow!("Missing {k}"))
}
fn lock(s: &Shared) -> Result<std::sync::MutexGuard<'_, Space>> {
    s.lock()
        .map_err(|_| anyhow::anyhow!("TEC storage unavailable"))
}
fn validate_file(v: &Value) -> Result<()> {
    let name = field(v, "name")?;
    ensure!(
        !name.is_empty()
            && name.len() <= 255
            && !name.contains(['/', '\\', ':'])
            && !name.chars().any(char::is_control),
        "Invalid filename"
    );
    ensure!(
        STANDARD.decode(field(v, "data")?)?.len() <= 2 * 1024 * 1024,
        "File exceeds 2 MB"
    );
    Ok(())
}
impl Space {
    pub fn new(db: Connection, key: Vec<u8>) -> Self {
        Self {
            db,
            key,
            invite: None,
            pending: String::new(),
            last: 0,
            #[cfg(windows)]
            listening: false,
            offer: None,
        }
    }
    fn permissions(&self) -> Result<Vec<String>> {
        Ok(serde_json::from_str(&pref(&self.db, "permissions")?).unwrap_or_default())
    }
    fn peer(&self) -> Result<String> {
        pref(&self.db, "peer")
    }
    fn reset(&mut self, peer: &str, host: &str) -> Result<()> {
        let tx = self.db.unchecked_transaction()?;
        tx.execute_batch(
            "DELETE FROM prefs WHERE k LIKE 'received:%' OR k LIKE 'sent:%' OR k IN ('permissions','vpn','route');",
        )?;
        set(&tx, "peer", peer)?;
        set(&tx, "host", host)?;
        tx.commit()?;
        self.pending.clear();
        self.invite = None;
        self.last = 0;
        self.offer = None;
        Ok(())
    }
    fn expire(&mut self) {
        if self
            .invite
            .as_ref()
            .is_some_and(|q| q["until"].as_i64().unwrap_or_default() <= now())
        {
            self.invite = None;
            self.pending.clear();
        }
    }
    fn status(&mut self) -> Result<Value> {
        self.expire();
        let files = self
            .db
            .prepare("SELECT id,name FROM inbox")?
            .query_map([], |r| {
                Ok(json!({"id":r.get::<_,String>(0)?,"name":r.get::<_,String>(1)?}))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(
            json!({"me":public(&self.key),"peer":self.peer()?,"invite":self.invite,"pending":self.pending,"online":now()-self.last<20,"permissions":self.permissions()?,"host":pref(&self.db,"host")?,"vpn":pref(&self.db,"vpn")?,"route":pref(&self.db,"route")?,"addresses":vpn_ips(),"files":files,"offer":self.offer.as_ref().map(|f|&f["name"])}),
        )
    }
    #[cfg(any(windows, test))]
    fn handle(&mut self, remote: &str, v: &Value) -> Result<Value> {
        self.expire();
        let op = field(v, "op")?;
        ensure!(field(v, "to")? == public(&self.key), "Wrong device");
        if op == "join" {
            let q = self
                .invite
                .as_ref()
                .ok_or_else(|| anyhow::anyhow!("QR expired or already used"))?;
            ensure!(
                q["token"] == v["token"] && self.pending.is_empty() && self.peer()?.is_empty(),
                "Invalid or used QR"
            );
            self.pending = remote.into();
            return Ok(json!({"pending":true}));
        }
        ensure!(
            !remote.is_empty() && self.peer()? == remote,
            "Device is not approved"
        );
        let rights = self.permissions()?;
        self.last = now();
        if op == "ping" {
            return Ok(
                json!({"permissions":rights,"offer":self.offer.as_ref().map(|o|&o["name"])}),
            );
        }
        if op == "unlink" {
            self.reset("", "")?;
            return Ok(json!({}));
        }
        let allow = |k: &str| -> Result<()> {
            ensure!(rights.iter().any(|p| p == k), "Permission denied for {k}");
            Ok(())
        };
        if op == "sync" {
            let k = field(v, "kind")?;
            ensure!(KINDS.contains(&k) && k != "history", "Private collection");
            allow(k)?;
            receive(&self.db, k, &v["batch"])?;
            return batch(&self.db, k, v["batch"]["ack"].as_i64().unwrap_or_default());
        }
        let expires = v["expires"].as_i64().unwrap_or_default();
        ensure!(
            expires >= now() && expires <= now() + 45,
            "Expired request. Check both clocks."
        );
        let rid = field(v, "id")?;
        uuid::Uuid::parse_str(rid)?;
        self.db
            .execute("DELETE FROM executed WHERE expires<?", [now() - 60])?;
        ensure!(
            self.db
                .execute("INSERT OR IGNORE INTO executed VALUES(?,?)", (rid, expires))?
                == 1,
            "Duplicate request"
        );
        match op {
            "vision" => allow("vision")?,
            "browser" => allow("browser")?,
            "ai" => {
                allow("ai")?;
            }
            "draft" => {
                allow("draft")?;
                records(
                    &self.db,
                    "draft",
                    Some(field(v, "body")?.into()),
                    None,
                    None,
                    false,
                )?;
            }
            "send" => {
                allow("files")?;
                validate_file(v)?;
                ensure!(
                    self.db
                        .query_row("SELECT count(*) FROM inbox", [], |r| r.get::<_, usize>(0))?
                        < 25,
                    "PC inbox full"
                );
                self.db.execute(
                    "INSERT INTO inbox VALUES(?,?,?)",
                    (rid, field(v, "name")?, field(v, "data")?),
                )?;
            }
            "pull" => {
                allow("files")?;
                let file = self
                    .offer
                    .as_ref()
                    .ok_or_else(|| anyhow::anyhow!("No file available"))?;
                ensure!(v["name"] == file["name"], "File changed");
                return Ok(file.clone());
            }
            "run" => {
                allow("control")?;
                let steps = v["steps"]
                    .as_array()
                    .ok_or_else(|| anyhow::anyhow!("Missing steps"))?;
                ensure!((1..=5).contains(&steps.len()), "Choose one to five actions");
                for step in steps {
                    ensure!(
                        matches!(
                            field(step, "target")?,
                            "notepad" | "calculator" | "chrome" | "chrome_store" | "chrome_extensions" | "app" | "web" | "youtube" | "site"
                        ) && step["query"].as_str().unwrap_or("").len() <= 1024,
                        "Action not allowed"
                    );
                }
                for step in steps {
                    #[cfg(windows)]
                    crate::launch(field(step, "target")?, step["query"].as_str().unwrap_or(""))
                        .map_err(anyhow::Error::msg)?;
                    #[cfg(not(windows))]
                    let _ = step;
                }
            }
            _ => bail!("Unsupported request"),
        }
        Ok(json!({"ok":true}))
    }
}
#[cfg(windows)]
pub fn listen(shared: &Shared) -> Result<()> {
    use std::sync::atomic::{AtomicUsize, Ordering};
    let mut state = lock(shared)?;
    if state.listening {
        return Ok(());
    }
    let tcp = TcpListener::bind(("0.0.0.0", PORT))?;
    tcp.set_nonblocking(true)?;
    let udp = UdpSocket::bind(("0.0.0.0", PORT))?;
    udp.set_nonblocking(true)?;
    state.listening = true;
    let shared = shared.clone();
    thread::spawn(move || {
        let active = Arc::new(AtomicUsize::new(0));
        loop {
            thread::sleep(Duration::from_millis(75));
            let Ok(mut st) = lock(&shared) else { break };
            st.expire();
            if st.invite.is_none() && st.peer().unwrap_or_default().is_empty() {
                drop(tcp);
                drop(udp);
                st.listening = false;
                break;
            }
            let mut b = [0; 32];
            if let Ok((5, addr)) = udp.recv_from(&mut b) {
                if lan(addr.ip()) && &b[..5] == b"TEC5?" {
                    let _ = udp.send_to(public(&st.key).as_bytes(), addr);
                }
            }
            if let Ok((socket, addr)) = tcp.accept() {
                if !(lan(addr.ip())
                    || (vpn(addr.ip())
                        && st
                            .permissions()
                            .unwrap_or_default()
                            .iter()
                            .any(|k| k == "vpn")))
                    || active.load(Ordering::Relaxed) >= 6
                {
                    continue;
                }
                let key = st.key.clone();
                let s = shared.clone();
                let counter = active.clone();
                counter.fetch_add(1, Ordering::Relaxed);
                thread::spawn(move || {
                    let _ = (|| -> Result<()> {
                        let mut wire = Wire::open(socket, &key, None)?;
                        let v = wire.recv()?;
                        let result = dispatch(&s, &wire.peer, &v, vpn(addr.ip()))
                            .unwrap_or_else(|e| json!({"error":e.to_string()}));
                        wire.send(&result)
                    })();
                    counter.fetch_sub(1, Ordering::Relaxed);
                });
            }
        }
    });
    Ok(())
}
#[cfg(windows)]
fn dispatch(s: &Shared, peer: &str, v: &Value, via_vpn: bool) -> Result<Value> {
    let result = {
        let mut st = lock(s)?;
        if via_vpn {
            ensure!(
                st.permissions()?.iter().any(|k| k == "vpn")
                    && st.peer()? == peer
                    && v["op"] != "join",
                "VPN permission denied"
            );
        }
        st.handle(peer, v)?
    };
    if v["op"] != "ai" && v["op"] != "vision" && v["op"] != "browser" {
        return Ok(result);
    }
    // Do not hold the SQLite or pairing lock during inference.
    let answer = if v["op"]=="browser" {crate::browser::remote(v)?} else if v["op"] == "vision" {
        crate::ai::phone_vision(s, v)?
    } else {
        crate::ai::local(v)?
    };
    let st = lock(s)?;
    let permissions = st.permissions()?;
    ensure!(
        st.peer()? == peer
            && permissions.iter().any(|k| v["op"] == k.as_str())
            && (!via_vpn || permissions.iter().any(|k| k == "vpn")),
        "Access revoked"
    );
    Ok(answer)
}
fn rpc(key: &[u8], peer: &str, ips: &[String], mut req: Value) -> Result<(Value, String)> {
    req["to"] = json!(peer);
    let (mut w, host) = connect(ips, peer, key)?;
    ensure!(w.peer == peer, "PC identity changed");
    if req["op"] == "ai" || req["op"] == "vision" || req["op"] == "browser" {
        w.wait_ai()?;
    }
    w.send(&req)?;
    let res = w.recv().map_err(|_| {
        anyhow::anyhow!("Connection interrupted. Check the PC before retrying. TEC did not resend.")
    })?;
    if let Some(e) = res["error"].as_str() {
        bail!("{e}")
    }
    Ok((res, host))
}
fn client(s: &Shared, mut v: Value) -> Result<Value> {
    let op = field(&v, "op")?.to_owned();
    let st = lock(s)?;
    let key = st.key.clone();
    let peer = st.peer()?;
    let addr = pref(&st.db, "host")?;
    let vpn_host = pref(&st.db, "vpn")?;
    let hosts = if vpn_host.is_empty() {
        vec![addr]
    } else {
        vec![addr, vpn_host]
    };
    drop(st);
    if op == "join" {
        ensure!(peer.is_empty(), "Disconnect the current PC first");
        let q = &v["qr"];
        let pin = field(q, "pc")?;
        ensure!(
            pin.len() == 43 && q["until"].as_i64().unwrap_or_default() > now(),
            "Expired or invalid QR"
        );
        let ips: Vec<String> = serde_json::from_value(q["ips"].clone())?;
        ensure!(
            ips.iter().all(|s| s.parse().is_ok_and(lan)),
            "Pair on the same LAN first."
        );
        let (_, host) = rpc(&key, pin, &ips, json!({"op":"join","token":q["token"]}))?;
        lock(s)?.reset(pin, &host)?;
        return Ok(json!({"pending":true}));
    }
    ensure!(!peer.is_empty(), "Pair a PC first");
    if op == "refresh" {
        let (res, host) = rpc(&key, &peer, &hosts, json!({"op":"ping"}))?;
        let rights: Vec<String> = serde_json::from_value(res["permissions"].clone())?;
        let local = {
            let mut state = lock(s)?;
            ensure!(state.peer()? == peer, "Pairing changed");
            state.last = now();
            if host.parse().is_ok_and(lan) {
                set(&state.db, "host", &host)?;
            }
            set(
                &state.db,
                "route",
                if host.parse().is_ok_and(vpn) {
                    "VPN"
                } else {
                    "LAN"
                },
            )?;
            state.permissions()?
        };
        for kind in local
            .iter()
            .filter(|k| rights.contains(k) && KINDS.contains(&k.as_str()) && *k != "history")
        {
            let b = {
                let state = lock(s)?;
                ensure!(
                    state.peer()? == peer && state.permissions()?.contains(kind),
                    "Permissions changed"
                );
                let ack = pref(&state.db, &format!("sent:{kind}"))?
                    .parse()
                    .unwrap_or(0);
                batch(&state.db, kind, ack)?
            };
            let (reply, _) = rpc(
                &key,
                &peer,
                std::slice::from_ref(&host),
                json!({"op":"sync","kind":kind,"batch":b}),
            )?;
            let state = lock(s)?;
            ensure!(
                state.peer()? == peer && state.permissions()?.contains(kind),
                "Permissions changed"
            );
            receive(&state.db, kind, &reply)?;
        }
        return Ok(res);
    }
    ensure!(
        matches!(
            op.as_str(),
            "send" | "draft" | "pull" | "run" | "unlink" | "ai" | "vision" | "browser"
        ),
        "Invalid command"
    );
    v["expires"] = json!(now() + 30);
    v["id"] = json!(id());
    let (reply, host) = rpc(&key, &peer, &hosts, v)?;
    let st = lock(s)?;
    ensure!(st.peer()? == peer, "Pairing changed");
    set(
        &st.db,
        "route",
        if host.parse().is_ok_and(vpn) {
            "VPN"
        } else {
            "LAN"
        },
    )?;
    Ok(reply)
}
fn local(s: &Shared, v: Value) -> Result<Value> {
    let op = field(&v, "op")?;
    let mut state = lock(s)?;
    state.expire();
    match op {
        "status" => {}
        "invite" => {
            ensure!(cfg!(windows) && state.peer()?.is_empty(), "Unpair first");
            let ips = addresses();
            ensure!(!ips.is_empty(), "Connect to a private Wi-Fi or LAN first");
            state.pending.clear();
            state.invite =
                Some(json!({"pc":public(&state.key),"ips":ips,"token":id(),"until":now()+120}));
            drop(state);
            #[cfg(windows)]
            listen(s)?;
            return lock(s)?.status();
        }
        "approve" => {
            ensure!(
                cfg!(windows)
                    && !state.pending.is_empty()
                    && state.pending == field(&v, "peer")?
                    && state.invite.is_some(),
                "Pairing request expired"
            );
            let peer = state.pending.clone();
            state.reset(&peer, "")?;
        }
        "revoke" => {
            state.reset("", "")?;
        }
        "vpn" => {
            let addr = field(&v, "address")?.trim();
            ensure!(
                !state.peer()?.is_empty() && (addr.is_empty() || addr.parse().is_ok_and(vpn)),
                "Enter the paired PC’s Tailscale IPv4 address."
            );
            set(&state.db, "vpn", addr)?;
            set(&state.db, "route", "")?;
        }
        "permission" => {
            let name = field(&v, "name")?;
            ensure!(
                (KINDS.contains(&name) && name != "history")
                    || matches!(name, "control" | "files" | "ai" | "vpn" | "vision" | "browser"),
                "Unsupported access"
            );
            let mut list = state.permissions()?;
            list.retain(|n| n != name);
            if v["enabled"] == true {
                list.push(name.into())
            } else if name == "files" {
                state.offer = None
            }
            set(&state.db, "permissions", &serde_json::to_string(&list)?)?;
        }
        "offer" => {
            ensure!(
                state.permissions()?.iter().any(|n| n == "files"),
                "Enable file sharing first"
            );
            validate_file(&v)?;
            state.offer = Some(v);
        }
        "clear" => state.offer = None,
        "discard" => {
            state
                .db
                .execute("DELETE FROM inbox WHERE id=?", [field(&v, "id")?])?;
        }
        #[cfg(windows)]
        "save" => {
            let (name, data): (String, String) = state.db.query_row(
                "SELECT name,data FROM inbox WHERE id=?",
                [field(&v, "id")?],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )?;
            let ext = name.rsplit('.').next().unwrap_or("").to_lowercase();
            let suffix = match ext.as_str() {
                "jpg" | "jpeg" | "png" | "pdf" | "txt" | "mp3" | "mp4" => ext.as_str(),
                _ => "bin",
            };
            let dir = std::path::PathBuf::from(
                std::env::var_os("USERPROFILE")
                    .ok_or_else(|| anyhow::anyhow!("Missing home folder"))?,
            )
            .join("Downloads/TEC");
            std::fs::create_dir_all(&dir)?;
            let path = dir.join(format!("TEC-{}.{}", id(), suffix));
            std::fs::write(&path, STANDARD.decode(data)?)?;
            return Ok(json!({"path":path}));
        }
        _ => {
            drop(state);
            if op == "unlink" {
                let _ = client(s, v);
                lock(s)?.reset("", "")?;
                return lock(s)?.status();
            }
            return client(s, v);
        }
    }
    state.status()
}
#[tauri::command]
pub async fn space(
    app: tauri::AppHandle,
    state: tauri::State<'_, Shared>,
    request: Value,
) -> Result<Value, String> {
    let shared = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<Value, String> {
        #[cfg(target_os = "android")]
        identity(&app, &shared)?;
        #[cfg(windows)]
        let _ = app;
        local(&shared, request).map_err(crate::error)
    })
    .await
    .map_err(crate::error)?
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fresh() -> Space {
        let db = Connection::open_in_memory().unwrap();
        init(&db).unwrap();
        Space::new(db, keys().unwrap())
    }
    fn grant(st: &Space, rights: &str) {
        set(&st.db, "permissions", rights).unwrap()
    }
    fn journal(s: &Space) -> Vec<Value> {
        serde_json::from_value(records(&s.db, "note", None, None, None, false).unwrap()).unwrap()
    }
    fn send(a: &Space, b: &Space) {
        receive(&b.db, "note", &batch(&a.db, "note", 0).unwrap()).unwrap()
    }
    #[test]
    fn upgrade_and_conflicts() -> Result<()> {
        let a = fresh();
        let b = fresh();
        a.db.execute_batch("CREATE TABLE entries(id INTEGER PRIMARY KEY,kind TEXT,body TEXT,created INTEGER);INSERT INTO entries VALUES(1,'note','old',1);")?;
        init(&a.db)?;
        init(&a.db)?;
        send(&a, &b);
        send(&a, &b);
        assert_eq!(journal(&b).len(), 1);
        records(&a.db, "note", Some("A".into()), None, Some(1), false)?;
        records(&b.db, "note", Some("B".into()), None, Some(1), false)?;
        send(&a, &b);
        send(&b, &a);
        assert_eq!(journal(&a).len(), 2);
        assert!(journal(&b).iter().all(|r| r["conflict"] == true));
        records(&a.db, "note", Some("merged".into()), None, Some(2), true)?;
        send(&a, &b);
        assert_eq!(journal(&b).len(), 1);
        records(
            &a.db,
            "note",
            None,
            journal(&a)[0]["id"].as_i64(),
            None,
            false,
        )?;
        records(
            &b.db,
            "note",
            Some("offline".into()),
            None,
            journal(&b)[0]["id"].as_i64(),
            false,
        )?;
        send(&a, &b);
        send(&b, &a);
        assert_eq!(journal(&a).len(), 2);
        assert!(journal(&b).iter().any(|r| r["deleted"] == true));
        Ok(())
    }
    #[test]
    fn denied_expired_wrong_target_and_duplicate() -> Result<()> {
        let mut pc = fresh();
        let to = public(&pc.key);
        let mut req = json!({"op":"join","to":to,"token":"ticket"});
        pc.invite = Some(json!({"until":now()-1,"token":"ticket"}));
        assert!(pc.handle("phone", &req).is_err());
        pc.invite = Some(json!({"until":now()+60,"token":"ticket"}));
        pc.handle("phone", &req)?;
        assert!(pc.handle("other", &req).is_err());
        pc.reset("phone", "")?;
        assert!(pc.handle("phone", &req).is_err());
        req =
            json!({"to":to,"op":"run","expires":now()+20,"id":id(),"steps":[{"target":"notepad"}]});
        assert!(pc
            .handle("phone", &req)
            .unwrap_err()
            .to_string()
            .contains("Permission"));
        grant(&pc, r#"["control","draft","files"]"#);
        req["id"] = json!(id());
        req["steps"][0]["target"] = json!("invalid");
        assert!(pc.handle("phone", &req).is_err());
        let mut draft = json!({"to":to,"op":"draft","id":id(),"body":"review","expires":now()-1});
        assert!(pc.handle("phone", &draft).is_err());
        draft["expires"] = json!(now() + 20);
        assert!(pc.handle("other", &draft).is_err());
        draft["to"] = json!("other");
        assert!(pc.handle("phone", &draft).is_err());
        draft["to"] = json!(to);
        pc.handle("phone", &draft)?;
        assert!(pc.handle("phone", &draft).is_err());
        assert!(validate_file(&json!({"name":"../bad","data":"eA=="})).is_err());
        pc.reset("", "")?;
        assert!(pc.handle("phone", &json!({"op":"ping","to":to})).is_err());
        Ok(())
    }
    #[cfg(windows)]
    #[test]
    fn live_pair_sync_transfer_revoke() -> Result<()> {
        let s = Arc::new(Mutex::new(fresh()));
        let phone = Arc::new(Mutex::new(fresh()));
        let pin = public(&lock(&s)?.key);
        let q = json!({"ips":["127.0.0.1"],"until":now()+90,"pc":pin,"token":id()});
        lock(&s)?.invite = Some(q.clone());
        listen(&s)?;
        client(&phone, json!({"op":"join","qr":q}))?;
        assert!(client(&phone, json!({"op":"refresh"})).is_err());
        local(
            &s,
            json!({"op":"approve","peer":public(&lock(&phone)?.key)}),
        )?;
        grant(&*lock(&s)?, r#"["note","files","draft"]"#);
        grant(&*lock(&phone)?, r#"["note"]"#);
        for a in [&s, &phone] {
            records(&lock(a)?.db, "note", Some(id()), None, None, false)?;
        }
        for _ in 0..3 {
            client(&phone, json!({"op":"refresh"}))?;
        }
        assert_eq!(journal(&*lock(&s)?).len(), 2);
        assert_eq!(journal(&*lock(&phone)?).len(), 2);
        client(
            &phone,
            json!({"op":"send","name":"demo.txt","data":STANDARD.encode(vec![1;150000])}),
        )?;
        assert_eq!(lock(&s)?.status()?["files"].as_array().unwrap().len(), 1);
        local(&s, json!({"op":"offer","name":"sample.txt","data":"eA=="}))?;
        assert_eq!(
            client(&phone, json!({"op":"pull","name":"sample.txt"}))?["data"],
            "eA=="
        );
        client(&phone, json!({"op":"draft","body":"draft only"}))?;
        local(&s, json!({"op":"revoke"}))?;
        assert!(client(&phone, json!({"op":"refresh"})).is_err());
        Ok(())
    }
}

#[cfg(all(test, windows))]
mod network_tests {
    use super::*;
    #[test]
    fn vpn_and_ai_access() -> Result<()> {
        for (addr, ok) in [
            ("100.63.255.255", false),
            ("100.64.0.0", true),
            ("100.127.255.255", true),
            ("100.128.0.0", false),
            ("8.8.8.8", false),
        ] {
            assert_eq!(vpn(addr.parse()?), ok)
        }
        let db = Connection::open_in_memory()?;
        init(&db)?;
        let shared = Arc::new(Mutex::new(Space::new(db, keys()?)));
        lock(&shared)?.reset("paired", "127.0.0.1")?;
        let to = public(&lock(&shared)?.key);
        let v = json!({"op":"ping","to":to});
        assert!(dispatch(&shared, "paired", &v, true).is_err());
        assert!(local(&shared, json!({"op":"vpn","address":"8.8.8.8"})).is_err());
        local(&shared, json!({"op":"vpn","address":"100.72.40.9"}))?;
        local(
            &shared,
            json!({"op":"permission","name":"vpn","enabled":true}),
        )?;
        assert!(dispatch(&shared, "other", &v, true).is_err());
        dispatch(&shared, "paired", &v, true)?;
        let request = json!({"op":"ai","to":to,"expires":now()+25,"id":id(),"task":"summary","text":"sample"});
        assert!(dispatch(&shared, "paired", &request, true)
            .unwrap_err()
            .to_string()
            .contains("Permission"));
        let draft = json!({"op":"draft","to":to,"expires":now()+25,"id":id(),"body":"one"});
        local(
            &shared,
            json!({"op":"permission","name":"draft","enabled":true}),
        )?;
        dispatch(&shared, "paired", &draft, false)?;
        assert!(dispatch(&shared, "paired", &draft, true)
            .unwrap_err()
            .to_string()
            .contains("Duplicate"));
        let status = local(&shared, json!({"op":"revoke"}))?;
        assert_eq!(status["vpn"], "");
        assert!(dispatch(&shared, "paired", &v, true).is_err());
        Ok(())
    }
    #[test]
    #[ignore = "requires local model pack"]
    fn paired_cpu() -> Result<()> {
        let make = || -> Result<Shared> {
            let db = Connection::open_in_memory()?;
            init(&db)?;
            Ok(Arc::new(Mutex::new(Space::new(db, keys()?))))
        };
        let pc = make()?;
        let phone = make()?;
        let pin = public(&lock(&pc)?.key);
        let peer = public(&lock(&phone)?.key);
        lock(&pc)?.reset(&peer, "")?;
        lock(&phone)?.reset(&pin, "127.0.0.1")?;
        local(&pc, json!({"op":"permission","name":"ai","enabled":true}))?;
        listen(&pc)?;
        let res = client(
            &phone,
            json!({"op":"ai","task":"ask","lang":"vi","text":"Thủ đô của Việt Nam là gì? Trả lời thật ngắn."}),
        )?;
        println!("Phone response: {}", res["text"]);
        assert!(res["text"].as_str().unwrap().contains("Hà Nội"));
        local(&pc, json!({"op":"revoke"}))?;
        Ok(())
    }
}

#[cfg(all(test, windows))]
mod integration {
    use super::*;
    #[test]
    fn interrupted_request_does_not_replay() -> Result<()> {
        // Use an isolated loopback transport and close before the response.
        let listener = TcpListener::bind(("127.0.0.1", 0))?;
        let port = listener.local_addr()?.port();
        let server = keys()?;
        let pin = public(&server);
        let worker = thread::spawn(move || -> Result<()> {
            let (socket, _) = listener.accept()?;
            let mut wire = Wire::open(socket, &server, None)?;
            assert_eq!(wire.recv()?["op"], "ai");
            Ok(())
        });
        let stream = std::net::TcpStream::connect(("127.0.0.1", port))?;
        let mut client = Wire::open(stream, &keys()?, Some(&pin))?;
        client.wait_ai()?;
        client.send(&json!({"op":"ai"}))?;
        assert!(client.recv().is_err());
        worker.join().unwrap()?;
        Ok(())
    }

    #[test]
    #[ignore = "Interactive Android test. Requires TEC_TEST_MODEL_DIR and a fresh TEC_TEST_DIR."]
    fn android_ai_session() -> Result<()> {
        let dir = std::path::PathBuf::from(std::env::var_os("TEC_TEST_DIR").unwrap());
        std::fs::create_dir(&dir)?;
        let db = Connection::open_in_memory()?;
        init(&db)?;
        let pc = Arc::new(Mutex::new(Space::new(db, keys()?)));
        let pin = public(&lock(&pc)?.key);
        let qr = json!({"ips":["10.0.2.2"],"until":now()+120,"pc":pin,"token":id()});
        lock(&pc)?.invite = Some(qr.clone());
        listen(&pc)?;
        std::fs::write(dir.join("invite.json"), qr.to_string())?;
        let until = now() + 120;
        while now() < until {
            let peer = lock(&pc)?.pending.clone();
            if !peer.is_empty() {
                std::fs::write(dir.join("phone"), &peer)?;
                if std::fs::read_to_string(dir.join("approval"))
                    .unwrap_or_default()
                    .trim()
                    == peer
                {
                    local(&pc, json!({"op":"approve","peer":peer}))?;
                    local(&pc, json!({"op":"permission","name":"ai","enabled":true}))?;
                    break;
                }
            }
            thread::sleep(Duration::from_millis(400));
        }
        ensure!(!lock(&pc)?.peer()?.is_empty(), "No phone approved");
        let end = now() + 210;
        while now() < end && !dir.join("done").exists() {
            thread::sleep(Duration::from_secs(1));
        }
        local(&pc, json!({"op":"revoke"}))?;
        Ok(())
    }
}

#[cfg(target_os = "android")]
pub fn identity(app: &tauri::AppHandle, shared: &Shared) -> Result<(), String> {
    use tauri::Manager;
    let handle = app.state::<tauri::plugin::PluginHandle<tauri::Wry>>();
    let mut st = lock(&shared).map_err(crate::error)?;
    if st.key.is_empty() {
        let res: Value = handle
            .run_mobile_plugin(
                "identity",
                json!({"candidate":STANDARD.encode(keys().map_err(crate::error)?)}),
            )
            .map_err(crate::error)?;
        let bytes = STANDARD
            .decode(res["key"].as_str().unwrap_or(""))
            .map_err(crate::error)?;
        if bytes.len() != 64 {
            return Err("Invalid device identity".into());
        }
        st.key = bytes;
    }
    Ok(())
}
