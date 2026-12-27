use serde::Deserialize;
use unicode_normalization::{char::is_combining_mark, UnicodeNormalization};

#[derive(Deserialize, Debug)]
pub struct App {
    pub name: String,
    pub id: String,
}
pub(crate) fn fold(s: &str) -> String {
    s.nfd()
        .filter(|c| !is_combining_mark(*c))
        .flat_map(char::to_lowercase)
        .map(|c| match c {
            'đ' => 'd',
            c if c.is_alphanumeric() || matches!(c, '+' | '#') => c,
            _ => ' ',
        })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}
pub fn resolve(list: &[App], name: &str) -> Result<String, String> {
    let key = fold(name);
    if key.is_empty() || name.len() > 512 {
        return Err("APP_MISSING".into());
    }
    let compact = key.replace(' ', "");
    let mut matches = vec![];
    for a in list {
        let label = fold(&a.name);
        let score = if a.name.trim().to_lowercase() == name.trim().to_lowercase() {
            4
        } else if label == key {
            3
        } else if label.replace(' ', "") == compact {
            2
        } else if key.chars().count() >= 3 && label.starts_with(&(key.clone() + " ")) {
            1
        } else {
            continue;
        };
        matches.push((score, a));
    }
    matches.sort_by_key(|m| std::cmp::Reverse(m.0));
    let Some((score, first)) = matches.first() else {
        return Err("APP_MISSING".into());
    };
    if matches.iter().any(|(n, a)| n == score && a.id != first.id) {
        return Err(format!(
            "APP_MULTIPLE:{}",
            matches
                .iter()
                .filter(|m| m.0 == *score)
                .take(4)
                .map(|m| m.1.name.as_str())
                .collect::<Vec<_>>()
                .join(", ")
        ));
    }
    Ok(first.id.clone())
}
#[cfg(windows)]
fn windows_list() -> Result<Vec<App>, String> {
    use std::{os::windows::process::CommandExt, path::PathBuf, process::Command};
    let exe = PathBuf::from(std::env::var_os("SystemRoot").ok_or("Missing system folder")?)
        .join("System32/WindowsPowerShell/v1.0/powershell.exe");
    // This fixed query never receives text from the user or a connected phone.
    let result=Command::new(exe).creation_flags(0x08000000).args(["-NoProfile","-NonInteractive","-Command",
 r#"[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $items=@((New-Object -ComObject Shell.Application).Namespace('shell:AppsFolder').Items() | ForEach-Object { if($_.Name -and $_.Path){@{name=$_.Name;id=$_.Path}} }); ConvertTo-Json -InputObject $items -Compress"#]).output().map_err(crate::error)?;
    if !result.status.success() {
        return Err("APP_CATALOG".into());
    }
    serde_json::from_slice(&result.stdout).map_err(|_| "APP_CATALOG".to_string())
}
#[cfg(windows)]
pub fn open(name: &str) -> Result<(), String> {
    use std::{os::windows::process::CommandExt, path::PathBuf, process::Command};
    let id = resolve(&windows_list()?, name)?;
    let exe = PathBuf::from(std::env::var_os("SystemRoot").ok_or("Missing system folder")?)
        .join("explorer.exe");
    Command::new(exe)
        .arg(format!(r"shell:AppsFolder\{id}"))
        .creation_flags(0x08000000)
        .spawn()
        .map_err(crate::error)?;
    Ok(())
}
#[cfg(target_os = "android")]
pub async fn android_list(
    handle: &tauri::plugin::PluginHandle<tauri::Wry>,
) -> Result<Vec<App>, String> {
    let value = handle
        .run_mobile_plugin_async::<serde_json::Value>("installed", serde_json::json!({}))
        .await
        .map_err(crate::error)?;
    serde_json::from_value(value["apps"].clone()).map_err(crate::error)
}
#[tauri::command]
pub async fn installed(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    #[cfg(windows)]
    let list = tauri::async_runtime::spawn_blocking(windows_list)
        .await
        .map_err(crate::error)??;
    #[cfg(target_os = "android")]
    let list = {
        use tauri::Manager;
        let handle = app.state::<tauri::plugin::PluginHandle<tauri::Wry>>();
        android_list(&handle).await?
    };
    #[cfg(windows)]
    let _ = app;
    let mut names: Vec<_> = list.into_iter().map(|a| a.name).collect();
    names.sort_by_key(|s| fold(s));
    names.dedup();
    Ok(names)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn matching() {
        let apps = [
            "Spotify",
            "Spotify Lite",
            "Đồng hồ",
            "My Music",
            "My Maps",
            "C++",
        ]
        .into_iter()
        .map(|s| App {
            name: s.into(),
            id: s.into(),
        })
        .collect::<Vec<_>>();
        assert_eq!(resolve(&apps, "SPOTIFY").unwrap(), "Spotify");
        assert_eq!(resolve(&apps, "dong ho").unwrap(), "Đồng hồ");
        assert_eq!(resolve(&apps, "myMusic").unwrap(), "My Music");
        assert!(resolve(&apps, "Spotify.exe").is_err());
        assert!(resolve(&apps, "ABC").is_err());
        assert!(resolve(&apps, "my").is_err());
    }
    #[cfg(windows)]
    #[test]
    #[ignore = "Launches an installed application in the interactive Windows session"]
    fn launch_installed_app() {
        let name = std::env::var("TEC_TEST_APP").expect("Set TEC_TEST_APP to a launcher label");
        crate::launch("app", &name).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn os_catalog() {
        let apps = windows_list().unwrap();
        assert!(!apps.is_empty());
        println!(
            "{} registered applications, Spotify found: {}",
            apps.len(),
            resolve(&apps, "Spotify").is_ok()
        );
    }
}
