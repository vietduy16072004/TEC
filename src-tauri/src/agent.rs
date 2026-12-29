use crate::{catalog::fold, error, skills::Library};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager};

#[derive(Clone, Deserialize, Serialize, Debug, PartialEq, Eq)]
pub struct Control {
    pub role: String,
    pub label: String,
}
#[derive(Clone, Deserialize, Serialize)]
pub struct Request {
    pub name: String,
    pub goal: String,
    #[serde(default)]
    pub vision: bool,
    pub pick: Option<Control>,
    pub value: String,
    pub scope: String,
    pub snapshot: String,
}
#[derive(Serialize, Deserialize)]
pub struct Screen {
    pub scope: String,
    pub controls: Vec<Control>,
    pub verified: bool,
    #[serde(default)]
    pub visual: String,
    #[serde(default)]
    pub image: String,
}
fn digest(s: &str) -> String {
    format!("{:x}", Sha256::digest(s.as_bytes()))
}
pub(crate) fn signature(screen: &Screen) -> String {
    digest(&serde_json::to_string(&(&screen.scope, &screen.controls)).unwrap())
}
fn selector(c: &Control) -> String {
    format!("{}:{}", c.role, digest(&c.label))
}
fn route(r: &Request) -> String {
    format!(
        "ui:{}",
        digest(&format!(
            "{}|{}|{}",
            fold(&r.name),
            r.scope.split('|').next().unwrap_or(""),
            fold(&r.goal)
        ))
    )
}
#[tauri::command]
pub async fn interact(
    app: AppHandle,
    request: Request,
    next_goal: Option<String>,
    extension: Option<bool>,
) -> Result<serde_json::Value, String> {
    #[cfg(target_os = "android")]
    if extension == Some(true) {
        return Err("NO_BRIDGE".into());
    }
    let mut r = request;
    r.name = r.name.trim().to_owned();
    if fold(&r.name).is_empty()
        || r.name.len() > 120
        || r.goal.len() > 800
        || r.value.len() > 2000
        || r.goal.trim().is_empty()
    {
        return Err("BAD_TASK".into());
    }
    if let Some(c) = &r.pick {
        if !matches!(
            c.role.as_str(),
            "input" | "button" | "link" | "tab" | "menu" | "toggle" | "visual" | "scroll"
        ) || (c.role == "input") != (!r.value.is_empty())
            || r.scope.is_empty()
            || r.snapshot.is_empty()
        {
            return Err("BAD_TASK".into());
        }
    }
    if r.name.starts_with("https://") {
        let url = url::Url::parse(&r.name).map_err(error)?;
        if format!("https://{}", url.host_str().ok_or("BAD_TASK")?) != r.name {
            return Err("BAD_TASK".into());
        }
    }
    let lib = app.state::<Library>();
    let book = lib.update(&r.name, |_| {})?;
    let mut inspect = r.clone();
    inspect.pick = None;
    inspect.value.clear();
    #[cfg(windows)]
    let screen = {
        let task = r.clone();
        tauri::async_runtime::spawn_blocking(move || {
            if extension == Some(true) {
                crate::browser::execute(&task)
            } else {
                crate::desktop::interact(&task)
            }
        })
        .await
        .map_err(error)??
    };
    #[cfg(target_os = "android")]
    let screen: Screen = {
        let handle = app.state::<tauri::plugin::PluginHandle<tauri::Wry>>();
        let id = if r.name.starts_with("https://") {
            String::new()
        } else {
            crate::catalog::resolve(&crate::catalog::android_list(&handle).await?, &r.name)?
        };
        let result = handle
            .run_mobile_plugin_async::<serde_json::Value>(
                "interact",
                serde_json::json!({"id":id,"request":r}),
            )
            .await
            .map_err(error)?;
        serde_json::from_value(result).map_err(error)?
    };
    if r.pick.is_none() && !book.scanned {
        lib.update(&r.name, |s| s.scanned = true)?;
    }
    let snapshot = signature(&screen);
    let changed = r.pick.is_some() && (screen.verified || snapshot != r.snapshot);
    if let Some(c) = &r.pick {
        if changed && !screen.controls.is_empty() {
            lib.update(&r.name, |s| {
                s.steps.insert(route(&r), selector(c));
            })?;
        }
    }
    inspect.scope = screen.scope.clone();
    if let Some(goal) = next_goal.filter(|g| !g.is_empty() && g.len() <= 800) {
        inspect.goal = goal;
    }
    let hint = if book.reuse && (r.pick.is_none() || changed) {
        book.steps
            .get(&route(&inspect))
            .and_then(|key| screen.controls.iter().position(|c| selector(c) == *key))
    } else {
        None
    };
    Ok(serde_json::json!({"screen":screen,"snapshot":snapshot,"changed":changed,"hint":hint}))
}
#[cfg(windows)]
pub fn validate(r: &Request, screen: &Screen) -> Result<usize, String> {
    let pick = r.pick.as_ref().ok_or("BAD_TASK")?;
    if r.scope != screen.scope || r.snapshot != signature(screen) {
        return Err("STALE_UI".into());
    }
    let mut hits = screen
        .controls
        .iter()
        .enumerate()
        .filter(|(_, c)| *c == pick);
    let i = hits.next().ok_or("STALE_UI")?.0;
    if hits.next().is_some() {
        return Err("AMBIGUOUS_UI".into());
    }
    Ok(i)
}
#[cfg(all(test, windows))]
#[test]
fn stale_and_duplicate() {
    let c = Control {
        label: "Folders".into(),
        role: "button".into(),
    };
    let mut s = Screen {
        scope: "a".into(),
        controls: vec![c.clone()],
        image: String::new(),
        visual: String::new(),
        verified: false,
    };
    let mut r = Request {
        name: "app".into(),
        goal: "task".into(),
        vision: false,
        value: String::new(),
        pick: Some(c.clone()),
        scope: "a".into(),
        snapshot: signature(&s),
    };
    assert_eq!(validate(&r, &s), Ok(0));
    s.controls.push(c);
    assert!(validate(&r, &s).is_err());
    r.snapshot = signature(&s);
    assert!(validate(&r, &s).is_err());
}

#[cfg(all(test, windows))]
#[test]
#[ignore = "requires TECFormFixture"]
fn form_fixture() {
    let mut r = Request {
        name: "TECFormFixture".into(),
        goal: "click".into(),
        vision: false,
        value: String::new(),
        scope: String::new(),
        snapshot: String::new(),
        pick: None,
    };
    let s = crate::desktop::interact(&r).unwrap();
    r.scope = s.scope.clone();
    r.snapshot = signature(&s);
    r.pick = Some(Control {
        label: "Folders".into(),
        role: "button".into(),
    });
    let next = crate::desktop::interact(&r).unwrap();
    assert_ne!(signature(&next), r.snapshot);
    assert!(next.controls.iter().any(|c| c.label == "Archive"));
    assert!(crate::desktop::interact(&r).is_err());
}

#[cfg(all(test, windows))]
#[test]
#[ignore = "requires TECFormFixture and Windows OCR language pack"]
fn vision_fixture() {
    let request = Request {
        name: "TECFormFixture".into(),
        goal: "Folders".into(),
        value: String::new(),
        scope: String::new(),
        snapshot: String::new(),
        pick: None,
        vision: true,
    };
    let screen = crate::desktop::interact(&request).unwrap();
    assert!(
        screen.visual.to_lowercase().contains("folders"),
        "{}",
        screen.visual
    );
}
