use crate::{catalog::fold, error};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, fs, io::Write, path::PathBuf, sync::Mutex};
use tauri::{AppHandle, Manager};
#[derive(Default, Serialize, Deserialize, Clone)]
pub struct Skill {
    name: String,
    #[serde(default)]
    pub(crate) scanned: bool,
    pub(crate) reuse: bool,
    pub(crate) steps: BTreeMap<String, String>,
    #[serde(default)]
    flows: Vec<Vec<String>>,
}
pub struct Library(pub Mutex<PathBuf>);
impl Library {
    pub(crate) fn update(
        &self,
        name: &str,
        change: impl FnOnce(&mut Skill),
    ) -> Result<Skill, String> {
        let dir = self.0.lock().map_err(error)?;
        fs::create_dir_all(&*dir).map_err(error)?;
        let key = if let Some(host) = name.strip_prefix("https://") {
            format!("web_{}", host.replace('.', "_"))
        } else {
            fold(name)
        };
        if key.contains(['/', '\\', ':']) {
            return Err("INVALID_APP".into());
        }
        if key.is_empty() || key.len() > 150 {
            return Err("INVALID_APP".into());
        }
        let path = dir.join(format!("app-{}.json", key.replace(' ', "-")));
        let mut book: Skill = if path.exists() {
            serde_json::from_slice(&fs::read(&path).map_err(error)?).map_err(error)?
        } else {
            Skill {
                name: name.to_string(),
                reuse: true,
                ..Default::default()
            }
        };
        let flows = book.flows.clone();
        let scanned = book.scanned;
        let old = book.steps.clone();
        let reuse = book.reuse;
        change(&mut book);
        if flows != book.flows
            || scanned != book.scanned
            || old != book.steps
            || reuse != book.reuse
        {
            let mut tmp = tempfile::NamedTempFile::new_in(&*dir).map_err(error)?;
            tmp.write_all(&serde_json::to_vec_pretty(&book).map_err(error)?)
                .map_err(error)?;
            tmp.persist(path).map_err(error)?;
        }
        Ok(book)
    }
}
#[tauri::command]
pub fn library(
    state: tauri::State<Library>,
    name: Option<String>,
    reuse: Option<bool>,
) -> Result<Vec<Skill>, String> {
    if let (Some(n), Some(r)) = (name, reuse) {
        state.update(&n, |s| s.reuse = r)?;
    }
    let dir = state.0.lock().map_err(error)?;
    fs::create_dir_all(&*dir).map_err(error)?;
    let mut rows: Vec<Skill> = fs::read_dir(&*dir)
        .map_err(error)?
        .flatten()
        .filter(|e| e.path().extension().is_some_and(|v| v == "json"))
        .filter_map(|e| serde_json::from_slice(&fs::read(e.path()).ok()?).ok())
        .collect();
    rows.sort_by_key(|s| fold(&s.name));
    Ok(rows)
}
#[tauri::command]
pub async fn media(
    app: AppHandle,
    name: String,
    action: String,
    query: String,
) -> Result<bool, String> {
    if !matches!(
        action.as_str(),
        "play" | "pause" | "previous" | "next" | "forward" | "back" | "video"
    ) || query.len() > 400
        || (action == "video" && (name != "YouTube" || fold(&query).is_empty()))
    {
        return Err("INVALID_MEDIA".into());
    }
    let lib = app.state::<Library>();
    let book = lib.update(&name, |_| {})?;
    let hint = if book.reuse {
        book.steps.get(&action).cloned().unwrap_or_default()
    } else {
        String::new()
    };
    #[cfg(windows)]
    let selector = {
        let (n, a, h) = (name.clone(), action.clone(), hint.clone());
        tauri::async_runtime::spawn_blocking(move || crate::desktop::media(&n, &a, &query, &h))
            .await
            .map_err(error)??
    };
    #[cfg(target_os = "android")]
    let selector = {
        let handle = app.state::<tauri::plugin::PluginHandle<tauri::Wry>>();
        let id = crate::catalog::resolve(&crate::catalog::android_list(&handle).await?, &name)?;
        let result = handle
            .run_mobile_plugin_async::<serde_json::Value>(
                "media",
                serde_json::json!({"id":id,"action":action,"query":query,"hint":hint}),
            )
            .await
            .map_err(error)?;
        result["selector"]
            .as_str()
            .ok_or("MEDIA_MISSING")?
            .to_owned()
    };
    let reused = selector == hint;
    lib.update(&name, |s| {
        s.steps.insert(action, selector);
    })?;
    Ok(reused)
}
#[test]
fn merge_and_disable() {
    let d = tempfile::tempdir().unwrap();
    let l = Library(Mutex::new(d.path().into()));
    for a in ["play", "next", "play"] {
        l.update("YouTube", |s| {
            s.steps.insert(a.into(), a.into());
        })
        .unwrap();
    }
    let b = l.update("youtube", |s| s.reuse = false).unwrap();
    assert_eq!(b.steps.len(), 2);
    assert!(!l.update("YouTube", |_| {}).unwrap().reuse);
    assert_eq!(fs::read_dir(d.path()).unwrap().count(), 1);
    let path = l
        .update("YouTube", |b| {
            b.flows.push(vec!["Home".into(), "History".into()])
        })
        .unwrap();
    assert_eq!(path.flows, l.update("youtube", |_| {}).unwrap().flows);
}

#[tauri::command]
pub fn workflow(
    state: tauri::State<Library>,
    name: String,
    steps: Vec<String>,
    remove: bool,
) -> Result<(), String> {
    if !(2..=8).contains(&steps.len())
        || steps
            .iter()
            .any(|s| s.trim().is_empty() || s.len() > 120 || s.chars().any(char::is_control))
    {
        return Err("BAD_WORKFLOW".into());
    }
    state.update(&name, |book| {
        book.flows.retain(|flow| flow != &steps);
        if !remove {
            book.flows.insert(0, steps);
            book.flows.truncate(30)
        }
    })?;
    Ok(())
}
