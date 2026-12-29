use anyhow::{ensure, Result};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use uuid::Uuid;

pub fn id() -> String {
    Uuid::new_v4().to_string()
}
pub const KINDS: [&str; 8] = [
    "note",
    "profile",
    "memory",
    "conversation",
    "reminder",
    "workflow",
    "draft",
    "history",
];
pub fn init(db: &Connection) -> Result<()> {
    db.execute_batch("BEGIN IMMEDIATE;
 CREATE TABLE IF NOT EXISTS prefs(k TEXT PRIMARY KEY,v TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS changes(
 seq INTEGER PRIMARY KEY AUTOINCREMENT, eid TEXT UNIQUE NOT NULL, object TEXT NOT NULL,
 kind TEXT NOT NULL, body TEXT, created INTEGER NOT NULL, origin TEXT NOT NULL, parents TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS stream ON changes(kind,seq);
 CREATE TABLE IF NOT EXISTS superseded(eid TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS executed(id TEXT PRIMARY KEY,expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS inbox(id TEXT PRIMARY KEY,name TEXT,data TEXT);
 CREATE TABLE IF NOT EXISTS entries(id INTEGER PRIMARY KEY,kind TEXT NOT NULL,body TEXT NOT NULL,created INTEGER DEFAULT(unixepoch()));")?;
    if pref(db, "device")?.is_empty() {
        set(db, "device", &id())?;
    }
    db.execute_batch("INSERT INTO changes(eid,object,kind,body,created,origin,parents)
 SELECT lower(hex(randomblob(16))),lower(hex(randomblob(16))),kind,body,created,(SELECT v FROM prefs WHERE k='device'),'[]' FROM entries;
 DROP TABLE entries; COMMIT;")?;
    Ok(())
}
pub fn pref(db: &Connection, k: &str) -> Result<String> {
    Ok(db
        .query_row("SELECT v FROM prefs WHERE k=?", [k], |r| r.get(0))
        .optional()?
        .unwrap_or_default())
}
pub fn set(db: &Connection, k: &str, v: &str) -> Result<()> {
    db.execute("INSERT OR REPLACE INTO prefs VALUES(?,?)", (k, v))?;
    Ok(())
}
#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct Change {
    eid: String,
    object: String,
    kind: String,
    body: Option<String>,
    created: i64,
    origin: String,
    parents: Vec<String>,
}
pub fn append(db: &Connection, c: &Change) -> Result<()> {
    ensure!(
        c.eid.len() <= 64
            && c.object.len() <= 64
            && c.origin.len() <= 64
            && c.parents.len() <= 128
            && c.parents.iter().all(|s| s.len() <= 64)
            && c.body.as_ref().is_none_or(|s| s.len() <= 32768),
        "Invalid record size"
    );
    if db.execute("INSERT OR IGNORE INTO changes(eid,object,kind,body,created,origin,parents) VALUES (?,?,?,?,?,?,?)",params![c.eid,c.object,c.kind,c.body,c.created,c.origin,serde_json::to_string(&c.parents)?])?>0{
 for parent in &c.parents{
 ensure!(db.query_row("SELECT object,kind FROM changes WHERE eid=?",[parent],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?))).optional()?==Some((c.object.clone(),c.kind.clone())),"Missing or invalid revision");
 db.execute("INSERT OR IGNORE INTO superseded VALUES(?)",[parent])?;
 }}
    Ok(())
}
// Stable event IDs make retries safe if the activity closes before clearing the queue.
pub fn panel_history(db: &Connection, ms: i64, body: String) -> Result<()> {
    let origin = pref(db, "device")?;
    let eid = format!("panel-{origin}-{ms}");
    append(db, &Change {
        object: eid.clone(),
        eid,
        kind: "history".into(),
        body: Some(body),
        created: ms / 1000,
        origin,
        parents: vec![],
    })
}

// Write syncable deletions in one transaction, including history beyond the UI limit.
pub fn delete_history(db: &Connection, ids: Option<Vec<i64>>) -> Result<()> {
    let tx = db.unchecked_transaction()?;
    let origin = pref(&tx, "device")?;
    let mut selected = ids.map(|v| v.into_iter().collect::<std::collections::HashSet<_>>());
    let mut groups = std::collections::BTreeMap::<String, (Vec<String>, bool)>::new();
    {
        let mut stmt = tx.prepare("SELECT seq, object, eid, body IS NOT NULL FROM changes
            WHERE kind='history' AND eid NOT IN (SELECT eid FROM superseded)")?;
        let mut rows = stmt.query([])?;
        while let Some(row) = rows.next()? {
            let live = row.get::<_, bool>(3)?;
            if let Some(set) = selected.as_mut() {
                if !live || !set.remove(&row.get::<_, i64>(0)?) { continue; }
            }
            let group = groups.entry(row.get(1)?).or_default();
            group.0.push(row.get(2)?);
            group.1 |= live;
        }
    }
    ensure!(selected.is_none_or(|s| s.is_empty()), "History changed. Refresh and retry.");
    for (object, (parents, live)) in groups {
        if live {
            append(&tx, &Change { eid: id(), object, kind: "history".into(), body: None,
                created: crate::link::now(), origin: origin.clone(), parents })?;
        }
    }
    tx.commit()?;
    Ok(())
}

#[test]
fn assistant_history_retry_preserves_original_time() {
    let db = Connection::open_in_memory().unwrap();
    init(&db).unwrap();
    for _ in 0..2 {
        panel_history(&db, 1800000000123, "Open Clock".into()).unwrap();
    }
    let rows = records(&db, "history", None, None, None, false).unwrap();
    assert_eq!(rows.as_array().unwrap().len(), 1);
    assert_eq!(rows[0]["created"], 1800000000);
    delete_history(&db, None).unwrap();
    panel_history(&db, 1800000000123, "Open Clock".into()).unwrap();
    assert_eq!(records(&db, "history", None, None, None, false).unwrap(), json!([]));
}

#[test]
fn history_batch_preserves_notes_and_clears_beyond_first_page() {
    let db = Connection::open_in_memory().unwrap();
    init(&db).unwrap();
    records(&db, "note", Some("keep".into()), None, None, false).unwrap();
    for n in 0..105 { records(&db, "history", Some(n.to_string()), None, None, false).unwrap(); }
    assert!(delete_history(&db, Some(vec![1,2])).is_err());
    delete_history(&db, Some(vec![2,3])).unwrap();
    let count = || db.query_row("SELECT count(*) FROM changes WHERE kind='history' AND body IS NOT NULL AND eid NOT IN (SELECT eid FROM superseded)", [], |r| r.get::<_,i64>(0)).unwrap();
    assert_eq!(count(),103);
    delete_history(&db,None).unwrap();
    assert_eq!(count(),0);
    assert_eq!(records(&db,"note",None,None,None,false).unwrap()[0]["body"],"keep");
}

pub fn records(
    db: &Connection,
    kind: &str,
    body: Option<String>,
    remove: Option<i64>,
    edit: Option<i64>,
    resolve: bool,
) -> Result<Value> {
    ensure!(KINDS.contains(&kind), "Invalid list");
    if body.is_some() || remove.is_some() {
        let tx = db.unchecked_transaction()?;
        if let Some(s) = &body {
            ensure!(!s.trim().is_empty(), "Enter some text first");
        }
        let mut object = id();
        let mut parents = vec![];
        if let Some(seq) = remove.or(edit) {
            let (obj,eid):(String,String)=tx.query_row("SELECT object,eid FROM changes WHERE seq=? AND kind=? AND eid NOT IN (SELECT eid FROM superseded)",(seq,kind),|r|Ok((r.get(0)?,r.get(1)?))).map_err(|_|anyhow::anyhow!("This item changed. Refresh before editing."))?;
            object = obj;
            parents.push(eid);
            if resolve {
                parents=tx.prepare("SELECT eid FROM changes WHERE object=? AND kind=? AND eid NOT IN (SELECT eid FROM superseded)")?.query_map((&object,kind),|r|r.get(0))?.collect::<rusqlite::Result<_>>()?;
            }
        }
        append(
            &tx,
            &Change {
                eid: id(),
                object,
                kind: kind.into(),
                body,
                created: crate::link::now(),
                origin: pref(&tx, "device")?,
                parents,
            },
        )?;
        tx.commit()?;
    }
    let mut st=db.prepare("WITH live AS (SELECT *,count(*) OVER(PARTITION BY object) revisions FROM changes WHERE kind=? AND eid NOT IN (SELECT eid FROM superseded))
 SELECT seq,body,created,revisions,object FROM live WHERE body IS NOT NULL OR revisions>1 ORDER BY seq DESC LIMIT ?")?;
    let rows=st.query_map((kind,if kind=="history"{100}else{-1}),|r|{
 let body:Option<String>=r.get(1)?;
 Ok(json!({"id":r.get::<_,i64>(0)?,"kind":kind,"body":body.as_deref().unwrap_or(""),"deleted":body.is_none(),"created":r.get::<_,i64>(2)?,"conflict":r.get::<_,i64>(3)?>1,"object":r.get::<_,String>(4)?}))
 })?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(json!(rows))
}

// The cursor is a local journal position on the sender, acknowledged only after commit.
pub fn batch(db: &Connection, kind: &str, after: i64) -> Result<Value> {
    let mut st=db.prepare("SELECT seq,eid,object,kind,body,created,origin,parents FROM changes WHERE kind=? AND seq>? ORDER BY seq LIMIT 16")?;
    let mut rows = st.query((kind, after))?;
    let mut pos = after;
    let mut changes = Vec::new();
    while let Some(r) = rows.next()? {
        pos = r.get(0)?;
        changes.push(Change {
            eid: r.get(1)?,
            object: r.get(2)?,
            kind: r.get(3)?,
            body: r.get(4)?,
            created: r.get(5)?,
            origin: r.get(6)?,
            parents: serde_json::from_str(&r.get::<_, String>(7)?)?,
        });
    }
    Ok(json!({"pos":pos,"items":changes,"ack":cursor(db,kind)?}))
}
fn cursor(db: &Connection, kind: &str) -> Result<i64> {
    Ok(pref(db, &format!("received:{kind}"))?.parse().unwrap_or(0))
}
pub fn receive(db: &Connection, kind: &str, b: &Value) -> Result<()> {
    let tx = db.unchecked_transaction()?;
    let items: Vec<Change> = serde_json::from_value(b["items"].clone())?;
    ensure!(items.len() <= 16, "Oversize batch");
    for c in items {
        ensure!(c.kind == kind, "Wrong collection");
        append(&tx, &c)?;
    }
    let pos = b["pos"]
        .as_i64()
        .unwrap_or_default()
        .max(cursor(&tx, kind)?);
    set(&tx, &format!("received:{kind}"), &pos.to_string())?;
    set(
        &tx,
        &format!("sent:{kind}"),
        &b["ack"].as_i64().unwrap_or_default().to_string(),
    )?;
    tx.commit()?;
    Ok(())
}
