use argon2::{password_hash::SaltString, Argon2, PasswordHash, PasswordHasher, PasswordVerifier};
use axum::{
    extract::{DefaultBodyLimit, Path, State},
    http::{HeaderMap, StatusCode},
    routing::{get, post},
    Json, Router,
};
use hmac::{Hmac, Mac};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    env,
    sync::Arc,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tokio::sync::Mutex;
use tokio_postgres::{Client, NoTls, Transaction};
use tower_http::services::ServeDir;
use uuid::Uuid;

type Reply = Result<Json<Value>, ErrMsg>;
struct ErrMsg(StatusCode, &'static str);
impl axum::response::IntoResponse for ErrMsg {
    fn into_response(self) -> axum::response::Response {
        (self.0, Json(json!({"error":self.1}))).into_response()
    }
}
fn bad(s: &'static str) -> ErrMsg {
    ErrMsg(StatusCode::BAD_REQUEST, s)
}
fn denied() -> ErrMsg {
    ErrMsg(
        StatusCode::UNAUTHORIZED,
        "Session expired or device revoked",
    )
}
impl From<tokio_postgres::Error> for ErrMsg {
    fn from(e: tokio_postgres::Error) -> Self {
        eprintln!("Database operation failed ({:?})", e.code());
        ErrMsg(StatusCode::INTERNAL_SERVER_ERROR, "Database unavailable")
    }
}
fn id() -> String {
    Uuid::new_v4().to_string()
}
fn hash(text: &str) -> String {
    hex::encode(Sha256::digest(text))
}
fn envval(name: &str) -> String {
    env::var(name).expect(name)
}
fn field<'a>(v: &'a Value, k: &str, max: usize) -> Result<&'a str, ErrMsg> {
    v[k].as_str()
        .filter(|s| !s.trim().is_empty() && s.len() <= max && !s.contains('\0'))
        .ok_or(bad("Check the required fields and their lengths"))
}
fn ok() -> Reply {
    Ok(Json(json!({"ok":true})))
}
struct Server {
    db: Mutex<Client>,
    local: bool,
    notify: tokio::sync::broadcast::Sender<String>,
    limits: Mutex<HashMap<String, (Instant, u32)>>,
    http: reqwest::Client,
}
type App = Arc<Server>;

pub async fn serve() {
    let local = match envval("TEC_ENV").as_str() {
        "local" => true,
        "production" => false,
        _ => panic!("Set TEC_ENV"),
    };
    if !local {
        for k in [
            "MAIL_KEY",
            "MAIL_FROM",
            "STRIPE_SECRET",
            "STRIPE_WEBHOOK",
            "PRICE_PRO",
            "PRICE_PREMIUM",
            "ORIGIN",
        ] {
            assert!(!envval(k).trim().is_empty(), "{k} is missing")
        }
        assert!(envval("ORIGIN").starts_with("https://"));
    }
    let (db, connection) = tokio_postgres::connect(&envval("DATABASE_URL"), NoTls)
        .await
        .expect("PostgreSQL connection");
    tokio::spawn(async move {
        let _ = connection.await;
        std::process::exit(1)
    });
    let expected = if local { "tec_local" } else { "tec_production" };
    assert_eq!(
        db.query_one("SELECT current_database()", &[])
            .await
            .unwrap()
            .get::<_, String>(0),
        expected
    );
    db.batch_execute(include_str!("../migrations/001_space.sql"))
        .await
        .expect("Schema migration");
    let app = Arc::new(Server {
        db: Mutex::new(db),
        local,
        notify: tokio::sync::broadcast::channel(256).0,
        limits: Mutex::new(HashMap::new()),
        http: reqwest::Client::builder()
            .timeout(Duration::from_secs(12))
            .build()
            .unwrap(),
    });
    let router =
        Router::new()
            .route(
                "/health",
                get(move || async move {
                    Json(json!({"local":local,"version":env!("CARGO_PKG_VERSION")}))
                }),
            )
            .route("/v1/{op}", post(handler))
            .route("/stripe", post(webhook))
            .route("/events", get(events))
            .route(
                "/return",
                get(|| async { "Return to TEC and refresh your plan." }),
            )
            .nest_service("/updates", ServeDir::new("/updates"))
            .layer(DefaultBodyLimit::max(6 * 1024 * 1024))
            .with_state(app);
    let listener = tokio::net::TcpListener::bind("0.0.0.0:8080").await.unwrap();
    axum::serve(listener, router).await.unwrap()
}
async fn challenge(
    a: &Server,
    tx: &Transaction<'_>,
    owner: &str,
    email: &str,
    purpose: &str,
) -> Result<(), ErrMsg> {
    let code = id().replace("-", "");
    tx.execute("INSERT INTO challenges VALUES($1,$2,$3,now()+interval '15 minutes') ON CONFLICT(owner,purpose) DO UPDATE SET digest=excluded.digest, expires=excluded.expires",&[&owner,&purpose,&hash(&code)]).await?;
    if a.local {
        tokio::fs::write(
            format!("/outbox/{}.json", id()),
            json!({"email":email,"purpose":purpose,"code":code}).to_string(),
        )
        .await
        .map_err(|_| bad("Local outbox unavailable"))?;
    } else {
        a.http.post("https://api.resend.com/emails").bearer_auth(envval("MAIL_KEY"))
 .json(&json!({"from":envval("MAIL_FROM"),"to":[email],"subject":format!("TEC {purpose}"),"text":format!("Your TEC {purpose} code is {code}. It expires in 15 minutes.")}))
 .send().await.and_then(|r|r.error_for_status()).map_err(|_|bad("Email delivery unavailable"))?;
    }
    Ok(())
}
async fn password(text: &str, stored: Option<String>) -> Result<String, ErrMsg> {
    if text.len() < 12 || text.len() > 256 {
        return Err(bad("Use a password of 12–256 bytes"));
    }
    let text = text.to_owned();
    tokio::task::spawn_blocking(move || {
        let engine = Argon2::default();
        if let Some(s) = stored {
            let parsed = PasswordHash::new(&s).map_err(|_| bad("Invalid credentials"))?;
            engine
                .verify_password(text.as_bytes(), &parsed)
                .map_err(|_| bad("Invalid credentials"))?;
            return Ok(s);
        }
        let salt = SaltString::encode_b64(Uuid::new_v4().as_bytes()).unwrap();
        engine
            .hash_password(text.as_bytes(), &salt)
            .map(|h| h.to_string())
            .map_err(|_| bad("Password setup failed"))
    })
    .await
    .map_err(|_| bad("Authentication unavailable"))?
}
async fn auth(a: &Server, op: &str, v: &Value) -> Reply {
    let email = field(v, "email", 254)?.trim().to_lowercase();
    if !email.contains('@') || email.chars().any(char::is_whitespace) {
        return Err(bad("Check the email address"));
    }
    {
        let mut map = a.limits.lock().await;
        map.retain(|_, (t, _)| t.elapsed().as_secs() < 60);
        let count = map.entry(email.clone()).or_insert((Instant::now(), 0));
        count.1 += 1;
        if count.1 > 20 || map.len() > 5000 {
            return Err(ErrMsg(
                StatusCode::TOO_MANY_REQUESTS,
                "Try again in a minute",
            ));
        }
    }
    let mut db = a.db.lock().await;
    let tx = db.transaction().await?;
    let user = tx
        .query_opt(
            "SELECT id,pass,verified,plan FROM accounts WHERE email=$1 FOR UPDATE",
            &[&email],
        )
        .await?;
    if op == "register" {
        if user.is_none() {
            let pass = password(field(v, "password", 256)?, None).await?;
            let uid = id();
            tx.execute(
                "INSERT INTO accounts(id,email,pass) VALUES($1,$2,$3)",
                &[&uid, &email, &pass],
            )
            .await?;
            challenge(a, &tx, &uid, &email, "verify").await?;
        }
        tx.commit().await?;
        return ok();
    }
    if matches!(op, "forgot" | "resend") {
        if let Some(u) = user {
            let uid: String = u.get(0);
            challenge(
                a,
                &tx,
                &uid,
                &email,
                if op == "forgot" { "reset" } else { "verify" },
            )
            .await?;
        }
        tx.commit().await?;
        return ok();
    }
    let user = user.ok_or(bad("Invalid credentials"))?;
    let uid: String = user.get(0);
    if matches!(op, "verify" | "reset") {
        let digest = hash(field(v, "code", 64)?.trim());
        if tx.execute("DELETE FROM challenges WHERE owner=$1 AND purpose=$2 AND digest=$3 AND expires>now()",&[&uid,&op,&digest]).await?!=1{return Err(bad("Invalid or expired code"))}
        if op == "reset" {
            let pass = password(field(v, "password", 256)?, None).await?;
            tx.execute("UPDATE accounts SET pass=$2 WHERE id=$1", &[&uid, &pass])
                .await?;
            tx.execute("DELETE FROM sessions WHERE owner=$1", &[&uid])
                .await?;
        }
        tx.execute("UPDATE accounts SET verified=true WHERE id=$1", &[&uid])
            .await?;
        tx.commit().await?;
        return ok();
    }
    password(field(v, "password", 256)?, Some(user.get(1))).await?;
    if !user.get::<_, bool>(2) {
        return Err(bad("Verify your email first"));
    }
    let dev = field(v, "device", 80)?;
    let label = field(v, "label", 60)?;
    let platform = field(v, "platform", 30)?;
    if let Some(d) = tx
        .query_opt(
            "SELECT revoked FROM devices WHERE owner=$1 AND id=$2",
            &[&uid, &dev],
        )
        .await?
    {
        if d.get::<_, bool>(0) {
            return Err(bad("This device was revoked"));
        }
    } else {
        let limit: i64 = match user.get::<_, &str>(3) {
            "Premium" => 10,
            "Pro" => 5,
            _ => 2,
        };
        if tx
            .query_one(
                "SELECT count(*) FROM devices WHERE owner=$1 AND NOT revoked",
                &[&uid],
            )
            .await?
            .get::<_, i64>(0)
            >= limit
        {
            return Err(bad("Device limit reached"));
        }
    }
    tx.execute("INSERT INTO devices(owner,id,label,platform) VALUES($1,$2,$3,$4) ON CONFLICT(owner,id) DO UPDATE SET seen=now(),label=excluded.label,relay=false",&[&uid,&dev,&label,&platform]).await?;
    let token = format!("{}{}", id(), id());
    tx.execute(
        "DELETE FROM sessions WHERE (owner=$1 AND device=$2) OR expires<now()",
        &[&uid, &dev],
    )
    .await?;
    tx.execute(
        "INSERT INTO sessions VALUES($1,$2,$3,now()+interval '12 hours')",
        &[&hash(&token), &uid, &dev],
    )
    .await?;
    tx.commit().await?;
    Ok(Json(json!({"token":token,"owner":uid,"local":a.local})))
}
async fn handler(
    State(a): State<App>,
    Path(op): Path<String>,
    headers: HeaderMap,
    Json(v): Json<Value>,
) -> Reply {
    let op = op.as_str();
    if matches!(
        op,
        "register" | "login" | "verify" | "reset" | "forgot" | "resend"
    ) {
        return auth(&a, op, &v).await;
    }
    let token = hash(
        headers
            .get("authorization")
            .and_then(|x| x.to_str().ok())
            .and_then(|x| x.strip_prefix("Bearer "))
            .ok_or_else(denied)?,
    );
    let mut db = a.db.lock().await;
    let tx = db.transaction().await?;
    let user=tx.query_opt("SELECT a.id,d.id,a.space,a.verifier,a.plan,a.email,d.relay FROM sessions s JOIN accounts a ON s.owner=a.id JOIN devices d ON (d.owner,d.id)=(a.id,s.device) WHERE s.digest=$1 AND s.expires>now() AND NOT d.revoked FOR UPDATE",&[&token]).await?.ok_or_else(denied)?;
    let uid: String = user.get(0);
    let me: String = user.get(1);
    let space: Option<String> = user.get(2);
    tx.execute(
        "UPDATE devices SET seen=now() WHERE owner=$1 AND id=$2",
        &[&uid, &me],
    )
    .await?;
    tx.execute(
        "UPDATE accounts SET plan='Free',paid_until=NULL WHERE id=$1 AND paid_until<now()",
        &[&uid],
    )
    .await?;
    if matches!(
        op,
        "sync" | "snapshot" | "restore" | "send" | "poll" | "reply" | "result"
    ) && space.is_none()
    {
        return Err(bad("Link your Space first"));
    }
    let mut out = json!({"ok":true});
    match op {
        "overview" => {
            let devices=tx.query("SELECT id,label,platform,revoked,relay,seen>now()-interval '25 seconds',extract(epoch from seen)::bigint FROM devices WHERE owner=$1 ORDER BY seen DESC",&[&uid]).await?.iter().map(|r|json!({"id":r.get::<_,String>(0),"label":r.get::<_,String>(1),"platform":r.get::<_,String>(2),"revoked":r.get::<_,bool>(3),"relay":r.get::<_,bool>(4),"online":r.get::<_,bool>(5),"seen":r.get::<_,i64>(6)})).collect::<Vec<_>>();
            let backups=tx.query("SELECT id,extract(epoch from stamp)::bigint FROM snapshots WHERE owner=$1 ORDER BY stamp DESC",&[&uid]).await?.iter().map(|r|json!({"id":r.get::<_,String>(0),"stamp":r.get::<_,i64>(1)})).collect::<Vec<_>>();
            let tickets=tx.query("SELECT id,body,reply FROM tickets WHERE owner=$1 ORDER BY created DESC LIMIT 10",&[&uid]).await?.iter().map(|r|json!({"id":r.get::<_,String>(0),"body":r.get::<_,String>(1),"reply":r.get::<_,Option<String>>(2)})).collect::<Vec<_>>();
            let usage=tx.query_one("SELECT COALESCE(sum(micros),0)::bigint FROM usage WHERE owner=$1 AND month=to_char(now(),'YYYY-MM')",&[&uid]).await?.get::<_,i64>(0);
            let total = tx
                .query_one(
                    "SELECT COALESCE(sum(length(payload)),0)::bigint FROM events WHERE owner=$1",
                    &[&uid],
                )
                .await?
                .get::<_, i64>(0);
            out = json!({"account":uid,"device":me,"email":user.get::<_,String>(5),"space":space,"verifier":user.get::<_,Option<String>>(3),"devices":devices,"usage":usage,"bytes":total,"backups":backups,"tickets":tickets,"plan":user.get::<_,String>(4),"local":a.local});
        }
        "link" => {
            if space.is_some() {
                return Err(bad("A Space is already linked"));
            }
            let verifier = field(&v, "verifier", 512)?;
            tx.execute(
                "UPDATE accounts SET space=$2,verifier=$3 WHERE id=$1",
                &[&uid, &id(), &verifier],
            )
            .await?;
        }
        "logout" | "logout-all" => {
            if op == "logout-all" {
                tx.execute("DELETE FROM sessions WHERE owner=$1", &[&uid])
                    .await?;
            } else {
                tx.execute("DELETE FROM sessions WHERE digest=$1", &[&token])
                    .await?;
            }
            tx.execute("UPDATE devices SET relay=false,seen=now()-interval '1 hour' WHERE owner=$1 AND (id=$2 OR $3)",&[&uid,&me,&(op=="logout-all")]).await?;
        }
        "revoke" => {
            let target = field(&v, "target", 80)?;
            if target == me {
                return Err(bad("Sign out of this device instead"));
            }
            tx.execute(
                "UPDATE devices SET revoked=true,relay=false WHERE owner=$1 AND id=$2",
                &[&uid, &target],
            )
            .await?;
            tx.execute(
                "DELETE FROM sessions WHERE owner=$1 AND device=$2",
                &[&uid, &target],
            )
            .await?;
            tx.execute(
                "DELETE FROM commands WHERE owner=$1 AND (target=$2 OR sender=$2)",
                &[&uid, &target],
            )
            .await?;
        }
        "rename" => {
            tx.execute(
                "UPDATE devices SET label=$3 WHERE owner=$1 AND id=$2",
                &[&uid, &me, &field(&v, "label", 60)?],
            )
            .await?;
        }
        "allow" => {
            let on = v["enabled"] == true;
            tx.execute(
                "UPDATE devices SET relay=$3 WHERE owner=$1 AND id=$2",
                &[&uid, &me, &on],
            )
            .await?;
            if !on {
                tx.execute(
                    "DELETE FROM commands WHERE owner=$1 AND target=$2",
                    &[&uid, &me],
                )
                .await?;
            }
        }
        "sync" => {
            let kind = field(&v, "kind", 32)?;
            if !matches!(
                kind,
                "note" | "profile" | "reminder" | "workflow" | "memory" | "draft" | "conversation"
            ) {
                return Err(bad("Collection unavailable"));
            }
            let rows = v["items"]
                .as_array()
                .filter(|r| r.len() <= 16)
                .ok_or(bad("Invalid batch"))?;
            let after = v["after"].as_i64().unwrap_or(0);
            for row in rows {
                let eid = field(row, "eid", 64)?;
                let payload = field(row, "payload", 300000)?;
                tx.execute("INSERT INTO events(owner,eid,kind,payload) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",&[&uid,&eid,&kind,&payload]).await?;
            }
            if !rows.is_empty() {
                let quota: i64 = match user.get::<_, &str>(4) {
                    "Premium" => 500_000_000,
                    "Pro" => 100_000_000,
                    _ => 20_000_000,
                };
                if tx.query_one("SELECT coalesce(sum(length(payload)),0)::bigint FROM events WHERE owner=$1",&[&uid]).await?.get::<_,i64>(0)>quota{return Err(bad("Space storage limit reached"))}
            }
            let changes=tx.query("SELECT seq,eid,payload FROM events WHERE owner=$1 AND kind=$2 AND seq>$3 ORDER BY seq LIMIT 16",&[&uid,&kind,&after]).await?;
            out = json!({"items":changes.iter().map(|r|json!({"seq":r.get::<_,i64>(0),"eid":r.get::<_,String>(1),"payload":r.get::<_,String>(2)})).collect::<Vec<_>>()});
        }
        "snapshot" => {
            tx.execute(
                "INSERT INTO snapshots(id,owner,payload) VALUES($1,$2,$3)",
                &[&id(), &uid, &field(&v, "payload", 5000000)?],
            )
            .await?;
            tx.execute("DELETE FROM snapshots WHERE owner=$1 AND id NOT IN (SELECT id FROM snapshots WHERE owner=$1 ORDER BY stamp DESC LIMIT 5)",&[&uid]).await?;
        }
        "restore" => {
            let row = tx
                .query_opt(
                    "SELECT payload FROM snapshots WHERE owner=$1 AND id=$2",
                    &[&uid, &field(&v, "id", 64)?],
                )
                .await?
                .ok_or(bad("Backup unavailable"))?;
            out = json!({"payload":row.get::<_,String>(0)});
        }
        "send" => {
            let target = field(&v, "target", 80)?;
            let rid = field(&v, "id", 64)?;
            if target==me || tx.query_opt("SELECT 1 FROM devices WHERE owner=$1 AND id=$2 AND NOT revoked AND relay AND seen>now()-interval '25 seconds'",&[&uid,&target]).await?.is_none(){return Err(bad("Device offline or access denied"))}
            if tx.execute("INSERT INTO commands(owner,id,sender,target,payload,expires) VALUES($1,$2,$3,$4,$5,now()+interval '30 seconds') ON CONFLICT DO NOTHING",&[&uid,&rid,&me,&target,&field(&v,"payload",8000)?]).await?!=1{return Err(bad("Duplicate request"))}
        }
        "poll" => {
            tx.execute(
                "DELETE FROM commands WHERE owner=$1 AND expires <now()-interval '10 minutes'",
                &[&uid],
            )
            .await?;
            if user.get::<_, bool>(6) {
                if let Some(r)=tx.query_opt("UPDATE commands SET status='offered' WHERE owner=$1 AND id=(SELECT id FROM commands WHERE owner=$1 AND target=$2 AND expires>now() AND status='pending' ORDER BY expires LIMIT 1) RETURNING id,sender,payload",&[&uid,&me]).await?{
 out=json!({"id":r.get::<_,String>(0),"sender":r.get::<_,String>(1),"payload":r.get::<_,String>(2)});
 }
            }
        }
        "reply" => {
            let state = field(&v, "status", 32)?;
            if !matches!(state, "accepted" | "declined" | "failed" | "completed") {
                return Err(bad("Invalid result"));
            }
            let previous = if matches!(state, "completed" | "failed") {
                "accepted"
            } else {
                "offered"
            };
            if tx.execute("UPDATE commands SET status=$4 WHERE owner=$1 AND target=$2 AND id=$3 AND status=$5 AND expires>now() AND EXISTS(SELECT 1 FROM devices WHERE owner=$1 AND id=$2 AND relay AND NOT revoked)",&[&uid,&me,&field(&v,"id",64)?,&state,&previous]).await?!=1{return Err(bad("Command expired or cancelled"))}
        }
        "result" => {
            let r=tx.query_opt("SELECT CASE WHEN status IN ('pending','offered') AND expires<=now() THEN 'expired' ELSE status END FROM commands WHERE owner=$1 AND sender=$2 AND id=$3",&[&uid,&me,&field(&v,"id",64)?]).await?.ok_or(bad("Command unavailable"))?;
            out = json!({"status":r.get::<_,String>(0)});
        }
        "usage" => {
            let micros = v["micros"]
                .as_i64()
                .filter(|x| (0..=1_000_000_000).contains(x))
                .ok_or(bad("Invalid usage"))?;
            tx.execute("INSERT INTO usage VALUES($1,$2,to_char(now(),'YYYY-MM'),$3) ON CONFLICT(owner,device,month) DO UPDATE SET micros=greatest(usage.micros,excluded.micros)",&[&uid,&me,&micros]).await?;
        }
        "support" => {
            tx.execute(
                "INSERT INTO tickets(id,owner,body) VALUES($1,$2,$3)",
                &[&id(), &uid, &field(&v, "text", 3000)?],
            )
            .await?;
        }
        "delete" => {
            password(
                field(&v, "password", 256)?,
                Some(
                    tx.query_one("SELECT pass FROM accounts WHERE id=$1", &[&uid])
                        .await?
                        .get(0),
                ),
            )
            .await?;
            tx.execute("DELETE FROM accounts WHERE id=$1", &[&uid])
                .await?;
        }
        "checkout" => {
            let plan = field(&v, "plan", 16)?;
            if !matches!(plan, "Free" | "Pro" | "Premium") {
                return Err(bad("Unknown plan"));
            }
            if a.local {
                tx.execute("UPDATE accounts SET plan=$2 WHERE id=$1", &[&uid, &plan])
                    .await?;
                tx.execute(
                    "INSERT INTO purchases(id,owner,plan) VALUES($1,$2,$3)",
                    &[&id(), &uid, &plan],
                )
                .await?;
                out = json!({"simulated":true});
            } else {
                if plan == "Free" {
                    return Err(bad("Your pass expires automatically"));
                }
                let order = id();
                tx.execute(
                    "INSERT INTO purchases(id,owner,plan) VALUES($1,$2,$3)",
                    &[&order, &uid, &plan],
                )
                .await?;
                let url = format!("{}/return", envval("ORIGIN"));
                let price = envval(if plan == "Pro" {
                    "PRICE_PRO"
                } else {
                    "PRICE_PREMIUM"
                });
                let result = a
                    .http
                    .post("https://api.stripe.com/v1/checkout/sessions")
                    .bearer_auth(envval("STRIPE_SECRET"))
                    .form(&[
                        ("mode", "payment"),
                        ("client_reference_id", &order),
                        ("line_items[0][price]", &price),
                        ("line_items[0][quantity]", "1"),
                        ("success_url", &url),
                        ("cancel_url", &url),
                    ])
                    .send()
                    .await
                    .and_then(|r| r.error_for_status())
                    .map_err(|_| bad("Checkout unavailable"))?
                    .json::<Value>()
                    .await
                    .map_err(|_| bad("Checkout response invalid"))?;
                tx.execute(
                    "UPDATE purchases SET reference=$2 WHERE id=$1",
                    &[&order, &field(&result, "id", 256)?],
                )
                .await?;
                out = json!({"url":field(&result,"url",4096)?});
            }
        }
        _ => return Err(bad("Unknown request")),
    }
    tx.commit().await?;
    if matches!(
        op,
        "send" | "reply" | "revoke" | "allow" | "logout-all" | "delete" | "rename"
    ) {
        let _ = a.notify.send(uid);
    }
    Ok(Json(out))
}

async fn webhook(State(a): State<App>, headers: HeaderMap, body: String) -> Reply {
    if a.local {
        return Err(bad("Payments disabled locally"));
    }
    let signature = headers
        .get("stripe-signature")
        .and_then(|h| h.to_str().ok())
        .ok_or_else(denied)?;
    let stamp = signature
        .split(',')
        .find_map(|p| p.strip_prefix("t="))
        .ok_or_else(denied)?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs();
    if now.abs_diff(stamp.parse::<u64>().map_err(|_| denied())?) > 300 {
        return Err(denied());
    }
    let mut mac = Hmac::<Sha256>::new_from_slice(envval("STRIPE_WEBHOOK").as_bytes()).unwrap();
    mac.update(format!("{stamp}.{body}").as_bytes());
    if !signature
        .split(',')
        .filter_map(|p| p.strip_prefix("v1="))
        .filter_map(|s| hex::decode(s).ok())
        .any(|sig| mac.clone().verify_slice(&sig).is_ok())
    {
        return Err(denied());
    }
    let event: Value = serde_json::from_str(&body).map_err(|_| bad("Invalid event"))?;
    let session = &event["data"]["object"];
    if matches!(
        event["type"].as_str(),
        Some("checkout.session.completed" | "checkout.session.async_payment_succeeded")
    ) && session["payment_status"] == "paid"
    {
        let mut db = a.db.lock().await;
        let tx = db.transaction().await?;
        if let Some(r)=tx.query_opt("UPDATE purchases SET reference='paid:'||reference WHERE id=$1 AND reference=$2 RETURNING owner,plan",&[&field(session,"client_reference_id",64)?,&field(session,"id",256)?]).await?{
 tx.execute("UPDATE accounts SET plan=$2,paid_until=now()+interval '30 days' WHERE id=$1",&[&r.get::<_,String>(0),&r.get::<_,String>(1)]).await?;
 }
        tx.commit().await?;
    }
    ok()
}

// The socket only carries invalidations. Read protected data through authorized API calls.
async fn events(
    State(a): State<App>,
    ws: axum::extract::WebSocketUpgrade,
) -> axum::response::Response {
    use axum::extract::ws::Message;
    ws.max_message_size(256)
        .on_upgrade(move |mut socket| async move {
            let Ok(Some(Ok(Message::Text(token)))) =
                tokio::time::timeout(Duration::from_secs(5), socket.recv()).await
            else {
                return;
            };
            let digest = hash(token.as_str());
            drop(token);
            let mut rx = a.notify.subscribe();

            let sql = "SELECT owner FROM sessions WHERE digest=$1 AND expires>now()";
            let Ok(Some(row)) = a.db.lock().await.query_opt(sql, &[&digest]).await else {
                return;
            };
            let account: String = row.get(0);
            if socket.send(Message::Text("ready".into())).await.is_err() {
                return;
            }
            loop {
                tokio::select! {
                x=socket.recv()=>if !matches!(x,Some(Ok(Message::Pong(_)))){return},
                event=rx.recv()=>{
                let Ok(owner)=event else{return};
                if owner!=account{continue}
                let valid=a.db.lock().await.query_opt(sql,&[&digest]).await;
                if !matches!(valid,Ok(Some(_))){return}
                if socket.send(Message::Text("refresh".into())).await.is_err(){return}
                },
                _=tokio::time::sleep(Duration::from_secs(30))=>{
                if !matches!(a.db.lock().await.query_opt(sql,&[&digest]).await,Ok(Some(_))){return}
                if socket.send(Message::Ping(Vec::new().into())).await.is_err(){return}
                }
                }
            }
        })
}
