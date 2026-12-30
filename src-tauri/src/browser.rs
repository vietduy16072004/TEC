//! Paired, authenticated loopback bridge. Only TEC can originate jobs.
use crate::agent::{validate, Request, Screen};
use ring::hmac;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Read, Write},
    net::{TcpListener, TcpStream},
    path::PathBuf,
    sync::{mpsc, Mutex},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

struct Job {
    body: Value,
    reply: mpsc::SyncSender<Value>,
    expiry: Instant,
    client: String,
    sent: bool,
}
#[derive(Clone, serde::Serialize, serde::Deserialize)]
struct Device {
    key: String,
    name: String,
    paused: bool,
    automation: bool,
    #[serde(skip)]
    seen: Option<Instant>,
    #[serde(skip)]
    origin: String,
    #[serde(skip)]
    tab: i64,
}
impl Device {
    fn online(&self) -> bool {
        !self.paused && self.seen.is_some_and(|t| t.elapsed().as_secs() < 6)
    }
}
struct Bridge {
    path: PathBuf,
    devices: HashMap<String, Device>,
    pair: Option<(String, Instant)>,
    nonces: HashMap<String, Instant>,
    job: Option<Job>,
}
static CHANNEL: Mutex<Option<Bridge>> = Mutex::new(None);
fn mac(key: &str, data: &str) -> String {
    let k = hmac::Key::new(hmac::HMAC_SHA256, key.as_bytes());
    hmac::sign(&k, data.as_bytes())
        .as_ref()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
impl Bridge {
    fn load(path: PathBuf) -> anyhow::Result<Self> {
        let devices = if path.exists() {
            serde_json::from_slice(&crate::wire::protect(&std::fs::read(&path)?, true)?)?
        } else {
            HashMap::new()
        };
        Ok(Self {
            devices,
            path,
            pair: None,
            job: None,
            nonces: HashMap::new(),
        })
    }
    fn save(&mut self, devices: HashMap<String, Device>) -> anyhow::Result<()> {
        let bytes = crate::wire::protect(&serde_json::to_vec(&devices)?, false)?;
        let mut file = tempfile::NamedTempFile::new_in(self.path.parent().unwrap())?;
        file.write_all(&bytes)?;
        file.persist(&self.path)?;
        self.devices = devices;
        Ok(())
    }
    fn poll(&mut self, v: Value) -> Option<String> {
        let id = v["client"].as_str()?;
        uuid::Uuid::parse_str(id).ok()?;
        let raw = v["payload"].as_str()?;
        let p: Value = serde_json::from_str(raw).ok()?;
        let nonce = p["nonce"].as_str()?;
        uuid::Uuid::parse_str(nonce).ok()?;
        if now().abs_diff(p["time"].as_u64()?) > 15000 {
            return None;
        }
        let pairing = p["pairing"] == true;
        let secret = if pairing {
            let (code, t) = self.pair.as_ref()?;
            if t.elapsed().as_secs() >= 120 {
                return None;
            }
            code.clone()
        } else {
            self.devices.get(id)?.key.clone()
        };
        let tag = v["mac"].as_str()?;
        if tag.len() != 64 || !tag.is_ascii() {
            return None;
        }
        let bytes = (0..64)
            .step_by(2)
            .map(|i| u8::from_str_radix(&tag[i..i + 2], 16))
            .collect::<Result<Vec<_>, _>>()
            .ok()?;
        hmac::verify(
            &hmac::Key::new(hmac::HMAC_SHA256, secret.as_bytes()),
            format!("{id}|{raw}").as_bytes(),
            &bytes,
        )
        .ok()?;
        self.nonces.retain(|_, t| t.elapsed().as_secs() < 32);
        if self
            .nonces
            .insert(nonce.to_owned(), Instant::now())
            .is_some()
        {
            return None;
        }
        if pairing {
            let mut next = self.devices.clone();
            next.insert(
                id.into(),
                Device {
                    key: mac(&secret, &format!("device|{id}")),
                    name: if p["browser"] == "Edge" {
                        "Edge"
                    } else {
                        "Chrome"
                    }
                    .into(),
                    paused: false,
                    automation: true,
                    seen: None,
                    origin: String::new(),
                    tab: 0,
                },
            );
            self.save(next).ok()?;
            self.pair = None;
        }
        let d = self.devices.get_mut(id)?;
        d.seen = Some(Instant::now());
        d.origin = p["origin"]
            .as_str()
            .filter(|s| s.starts_with("https://") && s.len() <= 120)
            .unwrap_or("")
            .to_owned();
        d.tab = p["tab"].as_i64().unwrap_or(-1);
        let mut response = json!({});
        if self.job.as_ref().is_some_and(|j| j.expiry < Instant::now()) {
            self.job = None
        }
        if let Some(j) = self.job.as_mut().filter(|j| j.client == id) {
            if !d.automation || d.paused || j.body["origin"] != d.origin || j.body["tab"] != d.tab {
                self.job = None
            } else if j.sent && p["id"] == j.body["id"] {
                let _ = j.reply.try_send(p["result"].clone());
                self.job = None
            } else if !j.sent {
                response = j.body.clone();
                j.sent = true;
            }
        }
        response["nonce"] = json!(nonce);
        response["paused"] = json!(d.paused);
        response["automation"] = json!(d.automation);
        let payload = response.to_string();
        Some(json!({"mac":mac(&secret,&format!("reply|{payload}")),"payload":payload}).to_string())
    }
}
pub fn start(path: PathBuf) {
    let Ok(listener) = TcpListener::bind("127.0.0.1:48209") else {
        return;
    };
    let Ok(b) = Bridge::load(path) else { return };
    *CHANNEL.lock().unwrap() = Some(b);
    std::thread::spawn(move || {
        for mut stream in listener.incoming().flatten() {
            let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
            let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));
            let Ok(input) = read(&stream) else { continue };
            let body = CHANNEL
                .lock()
                .unwrap()
                .as_mut()
                .and_then(|b| b.poll(input))
                .unwrap_or_else(|| "{}".into());
            let _=write!(stream,"HTTP/1.1 200 OK\r\nConnection: close\r\nCache-Control: no-store\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",body.len(),body);
        }
    });
}
#[tauri::command]
pub fn browser_session() -> Result<String, String> {
    let mut guard = CHANNEL.lock().unwrap();
    let b = guard.as_mut().ok_or("BRIDGE_BUSY")?;
    let code = uuid::Uuid::new_v4().simple().to_string();
    b.pair = Some((code.clone(), Instant::now()));
    Ok(code)
}
#[tauri::command]
pub fn browser_manage(op: String, id: Option<String>) -> Result<Value, String> {
    let mut guard = CHANNEL.lock().unwrap();
    let b = guard.as_mut().ok_or("BRIDGE_BUSY")?;
    if op != "status" {
        let id = id.ok_or("NO_BRIDGE")?;
        let mut devices = b.devices.clone();
        let d = devices.get_mut(&id).ok_or("NO_BRIDGE")?;
        match op.as_str() {
            "pause" => d.paused = !d.paused,
            "automation" => d.automation = !d.automation,
            "forget" => {
                devices.remove(&id);
            }
            _ => return Err("INVALID".into()),
        }
        b.save(devices).map_err(crate::error)?;
        if b.job.as_ref().is_some_and(|j| j.client == id) {
            b.job = None
        }
    }
    Ok(json!(b.devices.iter().map(|(id,d)|json!({"id":id,"name":d.name,"connected":d.online(),"origin":if d.online(){d.origin.as_str()}else{""},"paused":d.paused,"automation":d.automation})).collect::<Vec<_>>()))
}

fn read(stream: &TcpStream) -> std::io::Result<Value> {
    let mut reader = BufReader::new(stream.take(540000));
    let mut line = String::new();
    reader.read_line(&mut line)?;
    let invalid = || std::io::Error::other("Invalid request");
    if line.trim() != "POST /tec HTTP/1.1" {
        return Err(invalid());
    }
    let mut size = 0;
    let mut origin = false;
    loop {
        line.clear();
        if reader.read_line(&mut line)? == 0 {
            return Err(invalid());
        }
        if line == "\r\n" {
            break;
        }
        let lower = line.to_ascii_lowercase();
        if let Some(v) = lower.strip_prefix("content-length:") {
            size = v.trim().parse::<usize>().map_err(|_| invalid())?;
        }
        if lower.starts_with("origin: chrome-extension://") {
            origin = true;
        }
    }
    if !origin || size == 0 || size > 524288 {
        return Err(invalid());
    }
    let mut body = vec![0; size];
    reader.read_exact(&mut body)?;
    serde_json::from_slice(&body).map_err(|_| invalid())
}
fn call(mut body: Value) -> Result<Screen, String> {
    body["id"] = json!(uuid::Uuid::new_v4().to_string());
    let (tx, rx) = mpsc::sync_channel(1);

    {
        let mut guard = CHANNEL.lock().unwrap();
        let b = guard.as_mut().ok_or("NO_BRIDGE")?;
        let mut eligible = b.devices.iter().filter(|(_, d)| {
            d.online() && d.automation && d.origin == body["origin"] && d.tab >= 0
        });
        let (client, d) = eligible.next().ok_or("CHECK_TAB")?;
        if eligible.next().is_some() || b.job.as_ref().is_some_and(|j| j.expiry > Instant::now()) {
            return Err("BRIDGE_BUSY".into());
        }
        body["tab"] = json!(d.tab);
        b.job = Some(Job {
            body,
            client: client.clone(),
            sent: false,
            reply: tx,
            expiry: Instant::now() + Duration::from_secs(10),
        });
    }
    let result = rx
        .recv_timeout(Duration::from_secs(11))
        .map_err(|_| "CHECK_TAB")?;
    if result["beforeStale"] == true {
        return Err("BEFORE_STALE".into());
    }
    if result["uncertain"] == true {
        return Err("UNVERIFIED".into());
    }
    serde_json::from_value(result).map_err(|_| "CHECK_TAB".into())
}
#[tauri::command]
pub async fn first_visible_video(app:Option<String>,launch:Option<bool>,chat:Option<bool>,position:Option<u8>,contact:Option<String>)->Result<(),String>{
    tauri::async_runtime::spawn_blocking(move || {
        let chat=chat.unwrap_or(false);
        let position=position.unwrap_or(1);
        let contact=contact.unwrap_or_default();
        if position==0 || position>99 || contact.chars().count()>64 {return Err("CHECK_TAB".into())}
        let launch=launch.unwrap_or(false);
        let app=app.as_deref().unwrap_or("");
        let origin=match (chat,app) {
            (true,"ab"|"zalo")=>return crate::desktop::inbox(app,launch,position,&contact),
            (true,""|"messenger")=>"https://www.messenger.com",
            (false,""|"youtube")=>"https://www.youtube.com",
            _=>return Err("CHECK_TAB".into()),
        };
        if launch { crate::launch("site",origin)?; }
        let deadline=Instant::now()+Duration::from_secs(10);
        let screen=loop {
            // Retry only read-only discovery while the newly opened tab loads.
            let result=call(json!({"origin":origin,"firstVideo":!chat,"firstChat":chat,"position":position,"contact":contact}));
            let waiting=match &result {
                Ok(page)=>page.controls.iter().all(|c|c.role!="link") && page.scope.is_empty(),
                Err(e)=>e=="CHECK_TAB",
            };
            if !launch || !waiting || Instant::now()>=deadline {break result?}
            std::thread::sleep(Duration::from_millis(250));
        };
        if !screen.scope.starts_with(if chat && (position>1 || !contact.is_empty()) {"selected-chat|"} else if chat {"first-chat|"} else {"first-video|"}){return Err("CHECK_TAB".into())}
        let mut links=screen.controls.iter().filter(|c|c.role=="link");
        let link=links.next().ok_or("VIDEO_MISSING")?;
        if links.next().is_some(){return Err("VIDEO_MISSING".to_owned())}
        let next=call(json!({"origin":origin,"firstVideo":!chat,"firstChat":chat,"position":position,"contact":contact,"scope":screen.scope,"pick":link,"value":""}))?;
        if !next.verified{return Err("UNVERIFIED".to_owned())}
        Ok(())
    }).await.map_err(crate::error)?
}
pub fn execute(r: &Request) -> Result<Screen, String> {
    if !r.name.starts_with("https://") || r.vision {
        return Err("CHECK_TAB".into());
    }
    let screen = call(json!({"origin":r.name}))?;
    if let Some(pick) = &r.pick {
        validate(r, &screen).map_err(|error| {
            if error == "STALE_UI" {
                "BEFORE_STALE".to_string()
            } else {
                error
            }
        })?;
        call(json!({"origin":r.name,"scope":screen.scope,"pick":pick,"value":r.value}))
    } else {
        Ok(screen)
    }
}

pub fn remote(v: &Value) -> anyhow::Result<Value> {
    let mut r: Request = serde_json::from_value(v["task"].clone())?;
    anyhow::ensure!(
        r.name.len() <= 120
            && r.value.is_empty()
            && r.pick
                .as_ref()
                .is_none_or(|c| matches!(c.role.as_str(), "link" | "tab" | "scroll")),
        "Navigation only"
    );
    // Keep the browser URL and link targets inside the desktop boundary.
    if r.pick.is_some() {
        let fresh = call(json!({"origin":r.name})).map_err(anyhow::Error::msg)?;
        anyhow::ensure!(
            r.scope == r.snapshot && r.snapshot == crate::agent::signature(&fresh),
            "STALE_UI"
        );
        r.scope = fresh.scope;
    }
    let mut screen = execute(&r).map_err(anyhow::Error::msg)?;
    let snapshot = crate::agent::signature(&screen);
    screen.scope = snapshot.clone();
    Ok(
        json!({"changed":r.pick.is_some()&&(screen.verified||snapshot!=r.snapshot),"screen":screen,"snapshot":snapshot,"hint":null}),
    )
}
#[test]
fn paired_restart_and_revoke() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("test.dat");
    let mut b = Bridge::load(path.clone()).unwrap();
    let id = uuid::Uuid::new_v4().to_string();
    let code = uuid::Uuid::new_v4().simple().to_string();
    b.pair = Some((code.clone(), Instant::now()));
    let poll = |key: &str, pairing: bool| {
        let payload =
            json!({"nonce":uuid::Uuid::new_v4().to_string(),"time":now(),"pairing":pairing})
                .to_string();
        json!({"client":id,"payload":payload,"mac":mac(key,&format!("{id}|{payload}"))})
    };
    assert!(b.poll(poll("invalid", true)).is_none());
    assert!(b.poll(poll(&code, true)).is_some());
    assert!(b.poll(poll(&code, true)).is_none());
    let mut b = Bridge::load(path.clone()).unwrap();
    let key = mac(&code, &format!("device|{id}"));
    let req = poll(&key, false);
    assert!(b.poll(req.clone()).is_some());
    assert!(b.poll(req).is_none());
    b.save(HashMap::new()).unwrap();
    assert!(Bridge::load(path)
        .unwrap()
        .poll(poll(&key, false))
        .is_none());
}

#[test]
#[ignore = "Needs Node 24 and the TEC loopback port"]
fn worker_roundtrip() {
    use std::process::{Command, Stdio};
    let dir = tempfile::tempdir().unwrap();
    start(dir.path().join("browser.dpapi"));
    let code = browser_session().unwrap();
    let mut node = Command::new("node")
        .arg("../tests/bridge-probe.cjs")
        .stdin(Stdio::piped())
        .spawn()
        .unwrap();
    writeln!(node.stdin.take().unwrap(), "{code}").unwrap();
    for _ in 0..60 {
        if browser_manage("status".into(), None).unwrap()[0]["origin"] == "https://example.org" {
            break;
        }
        std::thread::sleep(Duration::from_millis(80));
    }
    let screen = call(json!({"origin":"https://example.org"})).unwrap();
    assert_eq!(screen.scope, "https://example.org|42");
    assert!(node.wait().unwrap().success());
}
