#[cfg(windows)]
mod ai;
#[cfg(target_os = "android")]
mod android;
#[cfg(windows)]
mod capture;
#[cfg(windows)]
mod desktop;
mod catalog;
mod cloud;
mod lan;
mod link;
#[cfg(windows)]
mod startup;
mod store;
mod wire;
use rusqlite::Connection;
use std::sync::Mutex;
#[cfg(windows)]
use std::{os::windows::process::CommandExt, path::PathBuf, process::Command};
use tauri::Manager;

fn error(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[cfg(windows)]
#[tauri::command]
async fn launch_local(target: String, query: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || launch(&target, &query))
        .await
        .map_err(error)?
}
#[cfg(windows)]
fn launch(target: &str, query: &str) -> Result<(), String> {
    let mut cmd = Command::new(
        PathBuf::from(std::env::var_os("SystemRoot").ok_or("Missing Windows directory")?)
            .join("explorer.exe"),
    );
    match target {
        "app" => return catalog::open(query),
        "web" | "youtube" => {
            let (base, param) = if target == "web" {
                ("https://www.google.com/search", "q")
            } else {
                ("https://www.youtube.com/results", "search_query")
            };
            let mut url = url::Url::parse(base).map_err(error)?;
            url.query_pairs_mut().append_pair(param, query);
            cmd.arg(url.as_str());
        }
        "startup" => {
            cmd.arg("ms-settings:startupapps");
        }
        "chrome" => {
            let paths = ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"];
            let chrome = paths
                .iter()
                .filter_map(std::env::var_os)
                .map(PathBuf::from)
                .map(|p| p.join("Google/Chrome/Application/chrome.exe"))
                .find(|p| p.is_file())
                .ok_or("Chrome is not installed.")?;
            cmd = Command::new(chrome);
        }
        "notepad" | "calculator" => {
            cmd = Command::new(
                PathBuf::from(std::env::var_os("SystemRoot").ok_or("Missing Windows directory")?)
                    .join("System32")
                    .join(if target == "notepad" {
                        "notepad.exe"
                    } else {
                        "calc.exe"
                    }),
            );
        }
        _ => return Err("Unknown action".into()),
    }
    cmd.spawn().map_err(error)?;
    Ok(())
}

#[tauri::command]
fn records(
    db: tauri::State<link::Shared>,
    kind: &str,
    body: Option<String>,
    remove: Option<i64>,
    edit: Option<i64>,
    resolve: Option<bool>,
) -> Result<serde_json::Value, String> {
    let state = db.lock().map_err(error)?;
    store::records(
        &state.db,
        kind,
        body,
        remove,
        edit,
        resolve.unwrap_or(false),
    )
    .map_err(error)
}
#[cfg(windows)]
fn voice_dir() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(error)?;
    let base = exe.parent().ok_or("No application directory")?;
    let local = base.join("voice");
    if local.is_dir() {
        return Ok(local);
    }
    if cfg!(debug_assertions) {
        return Ok(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target/voice"));
    }
    Ok(local)
}
#[cfg(windows)]
#[tauri::command]
async fn transcribe(audio: Vec<i16>, lang: String) -> Result<String, String> {
    if !matches!(lang.as_str(), "en" | "vi") || audio.len() > 16000 * 61 || audio.len() < 4000 {
        return Err("Record between 1 and 60 seconds of speech.".into());
    }
    tauri::async_runtime::spawn_blocking(move||{
 let dir=voice_dir()?.canonicalize().map_err(error)?;
 let exe=dir.join("whisper-cli.exe");
 if !exe.exists()|| !dir.join("base.bin").exists(){return Err("Voice files missing. Run scripts/voice.ps1 and rebuild.".into())}
 let temp=tempfile::tempdir().map_err(error)?;
 let wav=temp.path().join("clip.wav");
 let mut data=b"RIFF\0\0\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x80\x3e\0\0\0\x7d\0\0\x02\0\x10\0data\0\0\0\0".to_vec();
 let size=audio.len() as u32*2;
 data[4..8].copy_from_slice(&(size+36).to_le_bytes());
 data[40..44].copy_from_slice(&size.to_le_bytes());
 data.extend(audio.iter().flat_map(|sample|sample.to_le_bytes()));
 std::fs::write(&wav,data).map_err(error)?;
 let out=Command::new(exe).current_dir(dir).args(["-m","base.bin","-l",&lang,"-nt","-np","-f"]).arg(wav).creation_flags(0x08000000).output().map_err(error)?;
 if !out.status.success(){return Err("Speech recognition failed.".into())}
 let text=String::from_utf8_lossy(&out.stdout).split_whitespace().collect::<Vec<_>>().join(" ");
 if text.is_empty(){return Err("No speech detected.".into())}
 Ok(text)
 }).await.map_err(error)?
}
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = builder
        .invoke_handler(tauri::generate_handler![
            startup::startup,
            ai::assistant,
            launch_local,
            desktop::desktop_action,
            catalog::installed,
            capture::microphones,
            capture::capture,
            records,
            link::space,
            cloud::cloud,
        ])
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }));
    #[cfg(target_os = "android")]
    let builder = builder
        .plugin(
            tauri::plugin::Builder::<tauri::Wry>::new("agent")
                .setup(|app, api| {
                    let handle = api.register_android_plugin("com.vietduy.tec", "AgentPlugin")?;
                    app.manage(handle);
                    Ok(())
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            records,
            link::space,
            cloud::cloud,
            android::phone,
            catalog::installed,
            android::launch,
            android::speak
        ]);
    builder
        .setup(|app| {
            let mut dir = app.path().app_local_data_dir()?;
            if option_env!("TEC_PRODUCTION_URL").is_none() {
                dir.push("Sandbox");
            }
            std::fs::create_dir_all(&dir)?;
            let db = Connection::open(dir.join("tec.sqlite"))?;
            store::init(&db).map_err(std::io::Error::other)?;
            #[cfg(windows)]
            let key =
                wire::windows_key(&dir.join("identity.dpapi")).map_err(std::io::Error::other)?;
            #[cfg(not(windows))]
            let key = vec![];
            let shared = std::sync::Arc::new(Mutex::new(link::Space::new(db, key)));
            #[cfg(windows)]
            if !store::pref(&shared.lock().unwrap().db, "peer")
                .unwrap_or_default()
                .is_empty()
            {
                if let Err(err) = link::listen(&shared) {
                    eprintln!("Cannot listen for TEC devices: {err}");
                }
            }
            #[cfg(windows)]
            if option_env!("TEC_PRODUCTION_URL").is_none() {
                lan::host::init(&shared, &dir);
            }
            app.manage(shared);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("TEC could not start")
}
