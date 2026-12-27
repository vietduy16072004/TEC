//! Optional authenticated bridge to the loopback-only Docker API.
use crate::{
    link::Shared,
    store::{pref, set},
    wire::Wire,
};
use anyhow::{bail, ensure, Context, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use mdns_sd::ServiceDaemon;
use serde_json::{json, Value};
use std::{
    io::Read,
    net::{Ipv4Addr, TcpStream},
    time::Duration,
};
#[cfg(windows)]
use {
    crate::{link::now, wire},
    std::io::Write,
};
const PORT: u16 = 48191;
const SERVICE: &str = "_tec-cloud._tcp.local.";
fn fingerprint(pin: &str) -> String {
    use sha2::{Digest, Sha256};
    format!("{:X}", Sha256::digest(pin.as_bytes()))[..16].into()
}
#[cfg(windows)]
pub mod host {
    use super::*;
    use crate::cloud::{api, http};
    use std::{
        net::TcpListener,
        sync::{Arc, Mutex, OnceLock},
        thread,
    };
    const BASE: &str = "http://127.0.0.1:48190";
    struct Host {
        key: Vec<u8>,
        epoch: u64,
        enabled: bool,
        until: i64,
        code: String,
        attempts: u8,
        clients: Vec<String>,
    }
    static HOST: OnceLock<Mutex<Host>> = OnceLock::new();
    fn get() -> std::sync::MutexGuard<'static, Host> {
        HOST.get().unwrap().lock().unwrap()
    }
    fn interfaces() -> Vec<(Ipv4Addr, Ipv4Addr)> {
        let mut all: Vec<_> = if_addrs::get_if_addrs()
            .unwrap_or_default()
            .into_iter()
            .filter_map(|a| match a.addr {
                if_addrs::IfAddr::V4(v) if v.ip.is_private() && !v.netmask.is_unspecified() => {
                    Some((v.ip, v.netmask))
                }
                _ => None,
            })
            .collect();
        all.sort_by_key(|(ip, _)| !ip.octets().starts_with(&[192, 168]));
        all
    }
    fn local(remote: Ipv4Addr, local: Ipv4Addr) -> bool {
        remote.is_private()
            && interfaces().iter().any(|(ip, mask)| {
                *ip == local
                    && u32::from(*ip) & u32::from(*mask) == u32::from(remote) & u32::from(*mask)
            })
    }
    fn docker() -> bool {
        http()
            .and_then(|c| {
                Ok(c.get(format!("{BASE}/health"))
                    .timeout(Duration::from_secs(2))
                    .send()?
                    .error_for_status()?
                    .json::<Value>()?)
            })
            .is_ok_and(|v| v["local"] == true)
    }
    pub fn init(s: &Shared, dir: &std::path::Path) {
        let Ok(key) = wire::windows_key(&dir.join("lan.dpapi")) else {
            return;
        };
        let (enabled, clients) = {
            let st = s.lock().unwrap();
            (
                pref(&st.db, "lan.on").unwrap_or_default() == "1",
                serde_json::from_str(&pref(&st.db, "lan.peers").unwrap_or_default())
                    .unwrap_or_default(),
            )
        };
        let _ = HOST.set(Mutex::new(Host {
            key,
            epoch: 0,
            enabled: false,
            until: 0,
            code: String::new(),
            attempts: 0,
            clients,
        }));
        if enabled {
            let _ = start(s);
        }
    }
    fn start(s: &Shared) -> Result<()> {
        let mut st = get();
        if st.enabled {
            return Ok(());
        }
        let tcp = TcpListener::bind(("0.0.0.0", PORT)).context("TEC Wi-Fi port unavailable")?;
        tcp.set_nonblocking(true)?;
        st.epoch += 1;
        st.enabled = true;
        let epoch = st.epoch;
        let name = format!("tec-{}", fingerprint(&wire::public(&st.key)).to_lowercase());
        let shared = s.clone();
        thread::spawn(move || {
            let mdns = ServiceDaemon::new().ok();
            if let Some(d) = &mdns {
                if let Ok(info) = mdns_sd::ServiceInfo::new(
                    SERVICE,
                    &name,
                    &format!("{name}.local."),
                    "",
                    PORT,
                    None,
                ) {
                    let _ = d.register(info.enable_addr_auto());
                }
            }
            let limit = Arc::new(());
            loop {
                if get().epoch != epoch {
                    break;
                }
                if let Ok((sock, addr)) = tcp.accept() {
                    if let (std::net::IpAddr::V4(remote), Ok(std::net::SocketAddr::V4(bound))) =
                        (addr.ip(), sock.local_addr())
                    {
                        if Arc::strong_count(&limit) < 9 && local(remote, *bound.ip()) {
                            let guard = limit.clone();
                            let s = shared.clone();
                            thread::spawn(move || {
                                let _guard = guard;
                                let _ = serve(sock, &s, epoch);
                            });
                        }
                    }
                } else {
                    thread::sleep(Duration::from_millis(45));
                }
            }
            if let Some(d) = mdns {
                let _ = d.shutdown();
            }
        });
        Ok(())
    }
    fn serve(mut sock: TcpStream, s: &Shared, epoch: u64) -> Result<()> {
        sock.set_nonblocking(false)?;
        sock.set_write_timeout(Some(Duration::from_secs(3)))?;
        let key = get().key.clone();
        sock.write_all(wire::public(&key).as_bytes())?;
        let mut w = Wire::open(sock, &key, None)?;
        let req = w.recv()?;
        let op = req["op"].as_str().context("Missing operation")?;
        let peer = w.peer.clone();
        let result = (|| -> Result<Value> {
            {
                let mut st = get();
                ensure!(st.enabled && st.epoch == epoch, "Server disabled");
                if op == "@pair" {
                    ensure!(
                        st.until > now() && st.attempts < 5,
                        "Create a new QR code on your PC."
                    );
                    st.attempts += 1;
                    ensure!(req["code"] == st.code, "Invalid pairing code");
                    st.until = 0;
                    st.code.clear();
                    if !st.clients.contains(&peer) {
                        let mut peers = st.clients.clone();
                        peers.push(peer.clone());
                        set(
                            &s.lock().unwrap().db,
                            "lan.peers",
                            &serde_json::to_string(&peers)?,
                        )?;
                        st.clients = peers;
                    }
                    return Ok(json!(true));
                }
                ensure!(st.clients.contains(&peer), "Pair this phone again.");
            }
            match op {
                "@health" => {
                    ensure!(docker(), "Docker is offline");
                    Ok(json!(true))
                }
                "@manifest" => Ok(http()?
                    .get(format!("{BASE}/updates/android.json"))
                    .send()?
                    .error_for_status()?
                    .json()?),
                "@download" => {
                    let digest = req["digest"].as_str().unwrap_or("");
                    ensure!(
                        digest.len() == 64 && digest.bytes().all(|b| b.is_ascii_hexdigit()),
                        "Invalid package"
                    );
                    let mut res = http()?
                        .get(format!("{BASE}/updates/{digest}"))
                        .timeout(Duration::from_secs(180))
                        .send()?
                        .error_for_status()?;
                    let mut buf = vec![0; 192 * 1024];
                    loop {
                        let n = res.read(&mut buf)?;
                        if n == 0 {
                            break;
                        }
                        {
                            let st = get();
                            ensure!(
                                st.epoch == epoch && st.clients.contains(&peer),
                                "Server disabled"
                            );
                        }
                        w.send(&json!({"chunk":STANDARD.encode(&buf[..n])}))?;
                    }
                    Ok(json!(true))
                }
                _ => api(op, req["token"].as_str().unwrap_or(""), req["body"].clone()),
            }
        })();
        match result {
            Ok(v) => w.send(&json!({"value":v})),
            Err(e) => w.send(&json!({"error":e.to_string()})),
        }
    }
    #[cfg(test)]
    pub fn expire_invitation() {
        get().until = now() - 1;
    }
    pub fn command(s: &Shared, op: &str, body: &Value) -> Result<Value> {
        ensure!(HOST.get().is_some(), "Cannot load LAN identity");
        if op == "lan-on" {
            start(s)?;
            set(&s.lock().unwrap().db, "lan.on", "1")?;
        }
        let online = docker();
        let mut st = get();
        match op {
            "lan-off" => {
                st.epoch += 1;
                st.enabled = false;
                st.until = 0;
                set(&s.lock().unwrap().db, "lan.on", "0")?;
            }
            "lan-invite" => {
                ensure!(st.enabled && online, "Start TEC Cloud first");
                st.code = uuid::Uuid::new_v4().simple().to_string()[..10].to_uppercase();
                st.until = now() + 180;
                st.attempts = 0;
            }
            "lan-remove" => {
                let mut peers = st.clients.clone();
                peers.retain(|p| body["peer"] != *p);
                set(
                    &s.lock().unwrap().db,
                    "lan.peers",
                    &serde_json::to_string(&peers)?,
                )?;
                st.clients = peers;
            }
            "lan-on" | "lan-status" => {}
            _ => bail!("Invalid operation"),
        }
        let pin = wire::public(&st.key);
        Ok(
            json!({"enabled":st.enabled,"online":online,"ips":interfaces().iter().map(|i|i.0).collect::<Vec<_>>(),"pin":pin,"id":fingerprint(&pin),"peers":st.clients,"code":if st.until>now() && st.attempts<5{st.code.as_str()}else{""},"ttl":(st.until-now()).max(0)}),
        )
    }
}
#[cfg(any(target_os = "android", test))]
pub mod client {
    use super::*;
    pub fn connect(ip: &str, pin: &str, id: &str, key: &[u8]) -> Result<Wire> {
        let addr: Ipv4Addr = ip.parse().context("Enter a private IPv4 address")?;
        ensure!(addr.is_private(), "Private Wi-Fi only");
        let mut sock =
            TcpStream::connect_timeout(&(addr, PORT).into(), Duration::from_millis(1400))
                .context("PC unreachable. Check Wi-Fi and Windows Firewall.")?;
        sock.set_read_timeout(Some(Duration::from_secs(3)))?;
        let mut b = [0; 43];
        sock.read_exact(&mut b)?;
        let actual = std::str::from_utf8(&b)?;
        ensure!(
            if pin.is_empty() {
                fingerprint(actual) == id
            } else {
                pin == actual
            },
            "Wrong PC. Check the server ID."
        );
        let channel = Wire::open(sock, key, Some(actual))?;
        channel.wait_ai()?;
        Ok(channel)
    }
    pub fn discover() -> Result<Vec<String>> {
        let d = ServiceDaemon::new()?;
        let events = d.browse(SERVICE)?;
        let mut found = vec![];
        let end = std::time::Instant::now() + Duration::from_millis(2800);
        while let Ok(e) =
            events.recv_timeout(end.saturating_duration_since(std::time::Instant::now()))
        {
            if let mdns_sd::ServiceEvent::ServiceResolved(info) = e {
                if info.get_port() == PORT {
                    for ip in info.get_addresses_v4() {
                        if ip.is_private() && !found.contains(&ip.to_string()) {
                            found.push(ip.to_string());
                        }
                    }
                }
            }
            if found.len() >= 8 || std::time::Instant::now() >= end {
                break;
            }
        }
        let _ = d.shutdown();
        Ok(found)
    }
    pub fn call(w: &mut Wire, req: Value, mut file: Option<(&mut Vec<u8>, u64)>) -> Result<Value> {
        w.send(&req)?;
        loop {
            let reply = w.recv()?;
            if let Some(e) = reply["error"].as_str() {
                bail!("{}", e)
            }
            if let Some(b) = reply["chunk"].as_str() {
                let (out, max) = file.as_mut().context("Unexpected download")?;
                let part = STANDARD.decode(b)?;
                ensure!(
                    !part.is_empty() && part.len() + out.len() <= *max as usize,
                    "Invalid package size"
                );
                out.extend(part);
            } else {
                return reply.get("value").cloned().context("Invalid response");
            }
        }
    }
}
#[cfg(target_os = "android")]
pub mod mobile {
    use super::*;
    use std::cell::RefCell;
    use tauri::Manager;
    thread_local! {static ROUTE:RefCell<Option<Shared>>=const{RefCell::new(None)};}
    pub fn load(s: &Shared) -> Result<()> {
        let yes = !pref(&s.lock().unwrap().db, "lan.pin")?.is_empty();
        ROUTE.with(|r| r.replace(yes.then(|| s.clone())));
        Ok(())
    }
    pub fn paired() -> bool {
        ROUTE.with(|r| r.borrow().is_some())
    }
    fn permission(app: &tauri::AppHandle, discover: bool) -> Result<()> {
        app.state::<tauri::plugin::PluginHandle<tauri::Wry>>()
            .run_mobile_plugin::<Value>("localNetwork", json!({"discover":discover}))
            .map_err(|e| anyhow::anyhow!("{e}"))?;
        Ok(())
    }
    pub fn exchange(req: Value, file: Option<(&mut Vec<u8>, u64)>) -> Result<Option<Value>> {
        let Some(s) = ROUTE.with(|r| r.borrow().clone()) else {
            return Ok(None);
        };
        let (pin, ip, key) = {
            let st = s.lock().unwrap();
            (
                pref(&st.db, "lan.pin")?,
                pref(&st.db, "lan.ip")?,
                st.key.clone(),
            )
        };
        ensure!(!pin.is_empty() && key.len() == 64, "Pair this phone again.");
        let mut w = match client::connect(&ip, &pin, "", &key) {
            Ok(w) => w,
            Err(e) => {
                let mut next = None;
                for addr in client::discover().unwrap_or_default().iter().take(6) {
                    if let Ok(w) = client::connect(addr, &pin, "", &key) {
                        set(&s.lock().unwrap().db, "lan.ip", addr)?;
                        next = Some(w);
                        break;
                    }
                }
                next.ok_or(e)?
            }
        };
        Ok(Some(client::call(&mut w, req, file)?))
    }
    pub fn command(app: &tauri::AppHandle, s: &Shared, op: &str, v: &Value) -> Result<Value> {
        match op {
            "lan-discover" => {
                permission(app, true)?;
                return Ok(json!(client::discover()?));
            }
            "lan-forget" => {
                let st = s.lock().unwrap();
                set(&st.db, "lan.pin", "")?;
                set(&st.db, "lan.ip", "")?;
            }
            "lan-pair" => {
                permission(app, false)?;
                crate::link::identity(app, s).map_err(anyhow::Error::msg)?;
                let key = s.lock().unwrap().key.clone();
                let ip = v["ip"].as_str().unwrap_or("");
                let pin = v["pin"].as_str().unwrap_or("");
                let id = v["id"].as_str().unwrap_or("");
                let mut w = client::connect(ip, pin, id, &key)?;
                client::call(&mut w, json!({"op":"@pair","code":v["code"]}), None)?;
                let st = s.lock().unwrap();
                let tx = st.db.unchecked_transaction()?;
                set(&tx, "lan.ip", ip)?;
                set(&tx, "lan.pin", &w.peer)?;
                tx.commit()?;
            }
            "lan-status" => {}
            _ => bail!("Invalid operation"),
        }
        load(s)?;
        let online = if paired() {
            crate::link::identity(app, s).map_err(anyhow::Error::msg)?;
            let _ = permission(app, true);
            exchange(json!({"op":"@health"}), None).is_ok()
        } else {
            false
        };
        let st = s.lock().unwrap();
        Ok(
            json!({"enabled":paired(),"ip":pref(&st.db,"lan.ip")?,"online":online,"id":fingerprint(&pref(&st.db,"lan.pin")?)}),
        )
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    #[test]
    #[ignore = "Interactive Android Wi-Fi test. Set TEC_LAN_TEST_DIR to an empty temporary folder."]
    fn android_wifi() -> Result<()> {
        use std::sync::{Arc, Mutex};
        let dir = tempfile::tempdir()?;
        let path = std::path::PathBuf::from(std::env::var("TEC_LAN_TEST_DIR")?).join("invite.json");
        let db = rusqlite::Connection::open_in_memory()?;
        crate::store::init(&db)?;
        let s = Arc::new(Mutex::new(crate::link::Space::new(db, wire::keys()?)));
        host::init(&s, dir.path());
        host::command(&s, "lan-on", &json!({}))?;
        let q = host::command(&s, "lan-invite", &json!({}))?;
        let mut out = std::fs::File::create_new(&path)?;
        out.write_all(&serde_json::to_vec(&q)?)?;
        drop(out);
        for _ in 0..180 {
            if !host::command(&s, "lan-status", &json!({}))?["peers"]
                .as_array()
                .unwrap()
                .is_empty()
            {
                std::fs::remove_file(&path)?;
                std::thread::sleep(Duration::from_secs(65));
                return Ok(());
            }
            std::thread::sleep(Duration::from_secs(1));
        }
        std::fs::remove_file(&path)?;
        bail!("No Android pairing")
    }
    #[test]
    fn private_targets_only() {
        for ip in ["8.8.8.8", "127.0.0.1", "::1", "192.168.0.1:80", "0.0.0.0"] {
            assert!(client::connect(ip, "", "", &[]).is_err())
        }
    }
    #[test]
    #[ignore = "requires a private LAN interface, local Docker and free TCP port 48191"]
    fn lan_docker() -> Result<()> {
        use std::sync::{Arc, Mutex};
        let dir = tempfile::tempdir()?;
        let db = rusqlite::Connection::open_in_memory()?;
        crate::store::init(&db)?;
        let s = Arc::new(Mutex::new(crate::link::Space::new(db, wire::keys()?)));
        host::init(&s, dir.path());
        let cmd = |op: &str, v: Value| host::command(&s, op, &v);
        assert_eq!(cmd("lan-status", json!({}))?["enabled"], false);
        cmd("lan-on", json!({}))?;
        let stale = cmd("lan-invite", json!({}))?;
        host::expire_invitation();
        let mut probe = client::connect(
            stale["ips"][0].as_str().unwrap(),
            stale["pin"].as_str().unwrap(),
            "",
            &wire::keys()?,
        )?;
        assert!(
            client::call(&mut probe, json!({"op":"@pair","code":stale["code"]}), None).is_err()
        );
        let q = cmd("lan-invite", json!({}))?;
        let ip = q["ips"][0].as_str().context("No IPv4")?;
        let pin = q["pin"].as_str().unwrap();
        let key = wire::keys()?;
        let open = || client::connect(ip, pin, "", &key);
        let send = |r| client::call(&mut open()?, r, None);
        let health = || send(json!({"op":"@health"}));
        assert!(health().is_err());
        assert!(client::connect(ip, "wrong", "", &key).is_err());
        assert!(send(json!({"op":"@pair","code":"wrong"})).is_err());
        let pair = json!({"op":"@pair","code":q["code"]});
        let mut manual = client::connect(ip, "", q["id"].as_str().unwrap(), &key)?;
        client::call(&mut manual, pair.clone(), None)?;
        assert!(send(pair).is_err());
        assert_eq!(health()?, true);
        let env = send(json!({"op":"@manifest"}))?;
        assert!(env["signature"].is_string());
        let signed: Value = serde_json::from_str(env["payload"].as_str().unwrap())?;
        let mut file = vec![];
        client::call(
            &mut open()?,
            json!({"op":"@download","digest":signed["digest"]}),
            Some((&mut file, signed["size"].as_u64().unwrap())),
        )?;
        use sha2::{Digest, Sha256};
        assert_eq!(format!("{:x}", Sha256::digest(file)), signed["digest"]);
        assert!(send(json!({"op":"overview","token":"invalid","body":{}})).is_err());
        println!("LAN {ip} mDNS {:?}", client::discover()?);
        cmd("lan-remove", json!({"peer":wire::public(&key)}))?;
        assert!(health().is_err());
        cmd("lan-off", json!({}))?;
        std::thread::sleep(Duration::from_millis(200));
        assert!(open().is_err());
        Ok(())
    }
}
