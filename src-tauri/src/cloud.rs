use crate::{
    link::Shared,
    store::{self, id, pref, set},
};
use aes_gcm::{
    aead::{Aead, AeadCore, OsRng, Payload},
    Aes256Gcm, KeyInit,
};
use anyhow::{bail, ensure, Context, Result};
use base64::{
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD as URL},
    Engine,
};
use ed25519_dalek::{Signature, VerifyingKey};
use reqwest::blocking::Client;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{io::Read, sync::MutexGuard, time::Duration};
use tauri::Manager;
const PROD: Option<&str> = option_env!("TEC_PRODUCTION_URL");
fn server() -> &'static str {
    PROD.unwrap_or("http://127.0.0.1:48190")
}
fn lock(s: &Shared) -> Result<MutexGuard<'_, crate::link::Space>> {
    s.lock()
        .map_err(|_| anyhow::anyhow!("Local storage unavailable"))
}
fn text<'a>(v: &'a Value, k: &str) -> Result<&'a str> {
    v[k].as_str().context("Missing cloud field")
}
pub(crate) fn http() -> Result<Client> {
    Ok(Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .no_proxy()
        .timeout(Duration::from_secs(18))
        .connect_timeout(Duration::from_secs(4))
        .build()?)
}
pub(crate) fn api(op: &str, token: &str, body: Value) -> Result<Value> {
    ensure!(
        op.bytes().all(|b| b.is_ascii_lowercase() || b == b'-'),
        "Invalid operation"
    );
    #[cfg(target_os = "android")]
    if let Some(response) =
        crate::lan::mobile::exchange(json!({"op":op,"token":token,"body":body}), None)?
    {
        return Ok(response);
    }
    let mut send = http()?.post(format!("{}/v1/{op}", server())).json(&body);
    if !token.is_empty() {
        send = send.bearer_auth(token);
    }
    let res = send
        .send()
        .map_err(|_| anyhow::anyhow!("TEC Cloud is offline. Local features remain available."))?;
    let status = res.status();
    let v: Value = res.json().context("Unexpected cloud response")?;
    if !status.is_success() {
        bail!("{}", v["error"].as_str().unwrap_or("Cloud request failed"))
    }
    Ok(v)
}
fn cipher(key: &str) -> Result<Aes256Gcm> {
    Aes256Gcm::new_from_slice(
        &URL.decode(key.trim())
            .map_err(|_| anyhow::anyhow!("Check your recovery key"))?,
    )
    .map_err(|_| anyhow::anyhow!("Invalid recovery key"))
}
fn seal(key: &Aes256Gcm, context: &str, item: &Value) -> Result<String> {
    let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
    let bytes = key
        .encrypt(
            &nonce,
            Payload {
                msg: &serde_json::to_vec(item)?,
                aad: context.as_bytes(),
            },
        )
        .map_err(|_| anyhow::anyhow!("Cannot encrypt record"))?;
    Ok(STANDARD.encode([nonce.as_slice(), &bytes].concat()))
}
fn open(key: &Aes256Gcm, context: &str, item: &str) -> Result<Value> {
    let raw = STANDARD.decode(item)?;
    ensure!(raw.len() >= 28, "Invalid encrypted record");
    let data = key
        .decrypt(
            (&raw[..12]).into(),
            Payload {
                msg: &raw[12..],
                aad: context.as_bytes(),
            },
        )
        .map_err(|_| anyhow::anyhow!("Check the recovery key or record integrity"))?;
    Ok(serde_json::from_slice(&data)?)
}
fn sync(s: &Shared, token: &str, key: &Aes256Gcm, space: &str, kind: &str) -> Result<()> {
    ensure!(
        store::KINDS.contains(&kind) && kind != "history",
        "Private collection"
    );
    let send = format!("cloud:{space}:{kind}:out");
    let recv = format!("cloud:{space}:{kind}:in");
    for _ in 0..100 {
        let (batch, after) = {
            let st = lock(s)?;
            let offset = pref(&st.db, &send)?.parse().unwrap_or(0);
            (
                store::batch(&st.db, kind, offset)?,
                pref(&st.db, &recv)?.parse::<i64>().unwrap_or(0),
            )
        };
        let mut items = vec![];
        for change in batch["items"].as_array().unwrap() {
            let eid = text(change, "eid")?;
            items.push(
                json!({"eid":eid,"payload":seal(key,&format!("{space}:{kind}:{eid}"),change)?}),
            );
        }
        let reply = api(
            "sync",
            token,
            json!({"items":items,"after":after,"kind":kind}),
        )?;
        let rows = reply["items"].as_array().context("Missing records")?;
        let st = lock(s)?;
        let tx = st.db.unchecked_transaction()?;
        for row in rows {
            let eid = text(row, "eid")?;
            let c = open(key, &format!("{space}:{kind}:{eid}"), text(row, "payload")?)?;
            ensure!(
                c["kind"] == kind && c["eid"] == eid,
                "Invalid sync response"
            );
            store::append(&tx, &serde_json::from_value(c)?)?;
            set(&tx, &recv, &row["seq"].to_string())?;
        }
        set(&tx, &send, &batch["pos"].to_string())?;
        tx.commit()?;
        if rows.len() < 16 && items.len() < 16 {
            return Ok(());
        }
    }
    bail!("More records are available. Sync again.")
}
fn verify(env: &Value, pin: &str, platform: &str) -> Result<Value> {
    let raw = text(env, "payload")?;
    let signature = Signature::from_slice(&STANDARD.decode(text(env, "signature")?)?)?;
    let pubkey: [u8; 32] = URL
        .decode(pin)?
        .try_into()
        .map_err(|_| anyhow::anyhow!("Update signing key not configured"))?;
    VerifyingKey::from_bytes(&pubkey)?.verify_strict(raw.as_bytes(), &signature)?;
    let v: Value = serde_json::from_str(raw)?;
    ensure!(
        v["platform"] == platform
            && v["channel"]
                == if PROD.is_none() {
                    "local"
                } else {
                    "production"
                },
        "Wrong update channel"
    );
    let digest = text(&v, "digest")?;
    ensure!(
        digest.len() == 64 && digest.bytes().all(|b| b.is_ascii_hexdigit()),
        "Invalid digest"
    );
    Ok(v)
}
fn update(app: &tauri::AppHandle, download: bool) -> Result<Value> {
    let os = if cfg!(windows) { "windows" } else { "android" };
    let client = http()?;
    #[cfg(target_os = "android")]
    let remote = crate::lan::mobile::exchange(json!({"op":"@manifest"}), None)?;
    #[cfg(windows)]
    let remote: Option<Value> = None;
    let envelope: Value = if let Some(v) = remote {
        v
    } else {
        client
            .get(format!("{}/updates/{os}.json", server()))
            .send()?
            .error_for_status()?
            .json()?
    };
    let v = verify(&envelope, env!("TEC_PIN"), os)?;
    let newer = semver::Version::parse(text(&v, "version")?)?
        > semver::Version::parse(env!("CARGO_PKG_VERSION"))?;
    if !download || !newer {
        return Ok(json!({"version":v["version"],"newer":newer}));
    }
    let size = v["size"].as_u64().context("Missing update size")?;
    ensure!(size > 0 && size <= 200_000_000, "Invalid update size");
    let digest = text(&v, "digest")?;
    let mut bytes = vec![];
    #[cfg(target_os = "android")]
    crate::lan::mobile::exchange(
        json!({"op":"@download","digest":digest}),
        Some((&mut bytes, size)),
    )?;
    if bytes.is_empty() {
        client
            .get(format!("{}/updates/{digest}", server()))
            .timeout(Duration::from_secs(180))
            .send()?
            .error_for_status()?
            .take(size + 1)
            .read_to_end(&mut bytes)?;
    }
    ensure!(
        bytes.len() as u64 == size && format!("{:x}", Sha256::digest(&bytes)) == digest,
        "File verification failed"
    );
    let dir = if cfg!(windows) {
        app.path().download_dir()?
    } else {
        app.path().app_cache_dir()?
    };
    std::fs::create_dir_all(&dir)?;
    let path = dir.join(if cfg!(windows) {
        "TEC-update.exe"
    } else {
        "TEC-update.apk"
    });
    std::fs::write(&path, bytes)?;
    #[cfg(target_os = "android")]
    app.state::<tauri::plugin::PluginHandle<tauri::Wry>>()
        .run_mobile_plugin::<Value>("installUpdate", json!({}))
        .map_err(|_| anyhow::anyhow!("Could not launch installer"))?;
    Ok(json!({"path":path}))
}
fn run(app: &tauri::AppHandle, s: &Shared, v: Value) -> Result<Value> {
    let op = text(&v, "op")?;
    let token = v["token"].as_str().unwrap_or("");
    let mut body = v["data"].clone();
    if PROD.is_none() {
        #[cfg(windows)]
        if op.starts_with("lan-") {
            return crate::lan::host::command(s, op, &body);
        }
        #[cfg(target_os = "android")]
        {
            crate::lan::mobile::load(s)?;
            if op.starts_with("lan-") {
                return crate::lan::mobile::command(app, s, op, &body);
            }
            if crate::lan::mobile::paired() && op != "info" {
                crate::link::identity(app, s).map_err(anyhow::Error::msg)?;
            }
        }
    }
    match op {
        "info" => {
            return Ok(
                json!({"local":PROD.is_none(),"socket":if cfg!(target_os="android") && PROD.is_none(){String::new()}else{format!("{}/events",server().replacen("http","ws",1))},"version":env!("CARGO_PKG_VERSION"),"device":pref(&lock(s)?.db,"device")?}),
            )
        }
        "update" => return update(app, body["download"] == true),
        "generate" => return Ok(json!({"key":URL.encode(Aes256Gcm::generate_key(&mut OsRng))})),
        #[cfg(windows)]
        "import" => {
            ensure!(PROD.is_none(), "Import is sandbox only");
            let file = app.path().app_local_data_dir()?.join("tec.sqlite");
            ensure!(file.is_file(), "No previous Space found on this PC");
            let old = rusqlite::Connection::open_with_flags(
                file,
                rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
            )?;
            let st = lock(s)?;
            ensure!(
                pref(&st.db, "cloud_owner")?.is_empty(),
                "Import before linking a cloud account"
            );
            let tx = st.db.unchecked_transaction()?;
            for kind in store::KINDS.iter().filter(|k| **k != "history") {
                let mut pos = 0;
                loop {
                    let b = store::batch(&old, kind, pos)?;
                    let rows = b["items"].as_array().unwrap();
                    for row in rows {
                        store::append(&tx, &serde_json::from_value(row.clone())?)?;
                    }
                    if rows.len() < 16 {
                        break;
                    }
                    pos = b["pos"].as_i64().unwrap();
                }
            }
            tx.commit()?;
            return Ok(json!({"ok":true}));
        }
        "login" => {
            body["device"] = json!(pref(&lock(s)?.db, "device")?);
            body["platform"] = json!(if cfg!(windows) { "Windows" } else { "Android" });
            return api(op, "", body);
        }
        "unlock" | "sync" | "snapshot" | "restore" | "send" | "poll" => {
            let key = cipher(text(&v, "key")?)?;
            let overview = api("overview", token, json!({}))?;
            let owner = text(&overview, "account")?;
            let db_owner = pref(&lock(s)?.db, "cloud_owner")?;
            ensure!(
                db_owner.is_empty() || db_owner == owner,
                "Local data belongs to another account. Use a separate OS profile."
            );
            if op == "unlock" && overview["space"].is_null() {
                let verifier = seal(&key, owner, &json!("TEC Space"))?;
                api("link", token, json!({"verifier":verifier}))?;
            } else {
                ensure!(
                    open(&key, owner, text(&overview, "verifier")?)? == "TEC Space",
                    "Invalid key"
                );
            }
            if op == "unlock" {
                set(&lock(s)?.db, "cloud_owner", owner)?;
                return Ok(json!({"ok":true}));
            }
            ensure!(db_owner == owner, "Unlock your Space first");
            let space = text(&overview, "space")?;
            if op == "send" {
                let target = text(&body, "target")?;
                let sender = text(&overview, "device")?;
                let rid = id();
                let encrypted = seal(
                    &key,
                    &format!("{space}:{sender}:{target}:{rid}"),
                    &body["command"],
                )?;
                api(
                    op,
                    token,
                    json!({"target":target,"id":rid,"payload":encrypted}),
                )?;
                return Ok(json!({"id":rid}));
            }
            if op == "poll" {
                let mut message = api(op, token, json!({}))?;
                if message["id"].is_string() {
                    let aad = format!(
                        "{space}:{}:{}:{}",
                        text(&message, "sender")?,
                        text(&overview, "device")?,
                        text(&message, "id")?
                    );
                    message["command"] = open(&key, &aad, text(&message, "payload")?)?;
                }
                return Ok(message);
            }
            if op == "restore" {
                let res = api(op, token, json!({"id":body["id"]}))?;
                let data = open(&key, &format!("{space}:snapshot"), text(&res, "payload")?)?;
                let st = lock(s)?;
                let tx = st.db.unchecked_transaction()?;
                let rows = data.as_array().context("Invalid backup")?;
                for r in rows {
                    let kind = text(r, "kind")?;
                    ensure!(
                        store::KINDS.contains(&kind) && kind != "history",
                        "Unexpected collection"
                    );
                    let change = json!({"eid":id(),"object":id(),"body":r["body"],"created":crate::link::now(),"kind":kind,"parents":[],"origin":pref(&tx,"device")?});
                    store::append(&tx, &serde_json::from_value(change)?)?;
                }
                tx.commit()?;
                return Ok(json!({"count":rows.len()}));
            }
            let kinds = body["kinds"]
                .as_array()
                .filter(|k| !k.is_empty())
                .context("Select at least one collection")?;
            let mut data = vec![];
            for k in kinds {
                let kind = k.as_str().context("Unknown collection")?;
                ensure!(
                    store::KINDS.contains(&kind) && kind != "history",
                    "Private collection"
                );
                if op == "sync" {
                    sync(s, token, &key, space, kind)?
                } else {
                    let rows = store::records(&lock(s)?.db, kind, None, None, None, false)?;
                    for r in rows
                        .as_array()
                        .unwrap()
                        .iter()
                        .filter(|r| r["deleted"] != true)
                    {
                        data.push(json!({"kind":kind,"body":r["body"]}))
                    }
                }
            }
            if op == "snapshot" {
                ensure!(!data.is_empty(), "Nothing to back up");
                api(
                    op,
                    token,
                    json!({"payload":seal(&key,&format!("{space}:snapshot"),&json!(data))?}),
                )?;
            }
            return Ok(json!({"ok":true}));
        }
        "usage" => {
            let st = lock(s)?;
            let period: String =
                st.db
                    .query_row("SELECT strftime('usd:%Y-%m','now')", [], |r| r.get(0))?;
            body = json!({"micros":pref(&st.db,&period)?.parse::<i64>().unwrap_or(0)});
        }
        "register" | "verify" | "resend" | "forgot" | "reset" | "overview" | "revoke"
        | "logout" | "logout-all" | "allow" | "reply" | "result" | "delete" | "support"
        | "checkout" | "rename" => {}
        _ => bail!("Unsupported request"),
    }
    let deleting = if op == "delete" {
        Some(api("overview", token, json!({}))?)
    } else {
        None
    };
    let result = api(op, token, body)?;
    if let Some(u) = deleting {
        let st = lock(s)?;
        if pref(&st.db, "cloud_owner")? == text(&u, "account")? {
            set(&st.db, "cloud_owner", "")?;
        }
    }
    Ok(result)
}
#[tauri::command]
pub async fn cloud(
    app: tauri::AppHandle,
    state: tauri::State<'_, Shared>,
    request: Value,
) -> Result<Value, String> {
    let shared = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || run(&app, &shared, request).map_err(crate::error))
        .await
        .map_err(crate::error)?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn encryption_is_bound_to_space_and_record() -> Result<()> {
        let key = cipher(&URL.encode(Aes256Gcm::generate_key(&mut OsRng)))?;
        let other = cipher(&URL.encode(Aes256Gcm::generate_key(&mut OsRng)))?;
        let record = json!({"body":"private note"});
        let v = seal(&key, "space:note:item", &record)?;
        assert_eq!(open(&key, "space:note:item", &v)?, record);
        assert!(open(&other, "space:note:item", &v).is_err());
        assert!(open(&key, "other:note:item", &v).is_err());
        Ok(())
    }
    #[test]
    fn updates_reject_modified_metadata() -> Result<()> {
        use ed25519_dalek::{Signer, SigningKey};
        let signer = SigningKey::from_bytes(&[7; 32]);
        let pin = URL.encode(signer.verifying_key().to_bytes());
        let payload=json!({"platform":"windows","version":"2.0.0","channel":"local","digest":"0".repeat(64)}).to_string();
        let mut m = json!({"payload":payload,"signature":STANDARD.encode(signer.sign(payload.as_bytes()).to_bytes())});
        if PROD.is_none() {
            verify(&m, &pin, "windows")?;
        }
        assert!(verify(&m, &pin, "android").is_err());
        m["payload"] = json!(payload.replace("2.0.0", "3.0.0"));
        assert!(verify(&m, &pin, "windows").is_err());
        Ok(())
    }
    #[test]
    #[ignore = "requires isolated Docker sandbox and a temporary session"]
    fn docker_sync() -> Result<()> {
        use crate::{link::Space, store, wire};
        let token = std::env::var("TEC_TEST_TOKEN")?;
        ensure!(PROD.is_none(), "Local only");
        let space = api("overview", &token, json!({}))?["space"]
            .as_str()
            .unwrap()
            .to_string();
        let key = cipher(&URL.encode(Aes256Gcm::generate_key(&mut OsRng)))?;
        let fresh = || -> Result<Shared> {
            let db = rusqlite::Connection::open_in_memory()?;
            store::init(&db)?;
            Ok(std::sync::Arc::new(std::sync::Mutex::new(Space::new(
                db,
                wire::keys()?,
            ))))
        };
        let (a, b) = (fresh()?, fresh()?);
        let notes =
            |s: &Shared| store::records(&s.lock().unwrap().db, "note", None, None, None, false);
        for st in [&a, &b] {
            store::records(&lock(st)?.db, "note", Some(id()), None, None, false)?;
        }
        for st in [&a, &b, &a, &b] {
            sync(st, &token, &key, &space, "note")?;
        }
        assert_eq!(notes(&a)?.as_array().unwrap().len(), 2);
        assert_eq!(notes(&b)?.as_array().unwrap().len(), 2);
        Ok(())
    }
}
