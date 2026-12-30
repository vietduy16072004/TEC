use serde::Deserialize;
use unicode_normalization::{char::is_combining_mark, UnicodeNormalization};

#[derive(Clone, Deserialize, Debug)]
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
        } else if key != "apexbolt" && key.chars().count() >= 3 && label.starts_with(&(key.clone() + " ")) {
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
        // Prefer a single packaged app over duplicate www.* web shortcuts.
        // Keep ambiguity errors for two native apps or partial name matches.
        #[cfg(windows)]
        if *score == 4 {
            let mut native = matches.iter().filter(|(n,a)| n==score && !a.id.starts_with("www."));
            if let Some((_,app)) = native.next() {
                if app.id.contains('!') && native.next().is_none() {
                    return Ok(app.id.clone());
                }
            }
        }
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
pub(crate) fn windows_list() -> Result<Vec<App>, String> {
    windows_catalog(false)
}
#[cfg(windows)]
fn windows_catalog(refresh:bool) -> Result<Vec<App>, String> {
    use std::{sync::Mutex,time::Instant};
    static CACHE: Mutex<Option<(Instant,Vec<App>)>>=Mutex::new(None);
    let mut cache=CACHE.lock().map_err(crate::error)?;
    if !refresh {
        if let Some((time,apps))=cache.as_ref(){
            if time.elapsed().as_secs()<20 {return Ok(apps.clone())}
        }
    }
    use std::{os::windows::process::CommandExt, path::PathBuf, process::Command};
    let exe = PathBuf::from(std::env::var_os("SystemRoot").ok_or("Missing system folder")?)
        .join("System32/WindowsPowerShell/v1.0/powershell.exe");
    // This fixed query never receives text from the user or a connected phone.
    let result=Command::new(exe).creation_flags(0x08000000).args(["-NoProfile","-NonInteractive","-Command",
 r#"[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $items=@((New-Object -ComObject Shell.Application).Namespace('shell:AppsFolder').Items() | ForEach-Object { if($_.Name -and $_.Path){@{name=$_.Name;id=$_.Path}} }); ConvertTo-Json -InputObject $items -Compress"#]).output().map_err(crate::error)?;
    if !result.status.success() {
        return Err("APP_CATALOG".into());
    }
    let apps: Vec<App> = serde_json::from_slice(&result.stdout).map_err(|_| "APP_CATALOG".to_string())?;
    *cache=Some((Instant::now(),apps.clone()));
    Ok(apps)
}
#[cfg(windows)]
pub fn open(name: &str) -> Result<(), String> {
    use std::{os::windows::process::CommandExt, path::PathBuf, process::Command};
    let id = match resolve(&windows_list()?,name){
        Err(e) if e=="APP_MISSING"=>resolve(&windows_catalog(true)?,name)?,
        result=>result?,
    };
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
    fn apexbolt_never_opens_the_longer_product_by_prefix() {
        let apps = ["Apexbolt Communications", "Apexbolt"].map(|name| App {
            name: name.into(), id: name.into(),
        });
        assert_eq!(resolve(&apps, "Apexbolt").unwrap(), "Apexbolt");
        assert_eq!(resolve(&apps, "Apexbolt Communications").unwrap(), "Apexbolt Communications");
        assert!(resolve(&apps[..1], "Apexbolt").is_err());
    }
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
    fn packaged_app_over_web_shortcut() {
        let mut apps=vec![
            App{name:"Example".into(),id:"www.example.com_xyz!App".into()},
            App{name:"Example".into(),id:"Publisher.Example_xyz!App".into()},
        ];
        assert_eq!(resolve(&apps,"Example").unwrap(),"Publisher.Example_xyz!App");
        apps.push(App{name:"Example".into(),id:"Other.Example_xyz!App".into()});
        assert!(resolve(&apps,"Example").is_err());
    }
    #[cfg(windows)]
    #[test]
    fn os_catalog() {
        let apps = windows_list().unwrap();
        assert!(!apps.is_empty());
        for name in ["Google Chrome","Zalo","LinkedIn","TikTok","File Explorer","Excel","Word","Apexbolt","Apexbolt Communications"] {
            println!("{name}: {}", resolve(&apps,name).is_ok());
        }
        println!(
            "{} registered applications, Spotify found: {}",
            apps.len(),
            resolve(&apps, "Spotify").is_ok()
        );
    }
}

#[tauri::command]
pub async fn app_icons(
    app: tauri::AppHandle,
) -> Result<std::collections::HashMap<String, String>, String> {
    #[cfg(windows)]
    {
        let _ = app;
        tauri::async_runtime::spawn_blocking(|| Ok(shell_icons(windows_list()?)))
            .await
            .map_err(crate::error)?
    }
    #[cfg(target_os = "android")]
    {
        use tauri::Manager;
        let handle = app.state::<tauri::plugin::PluginHandle<tauri::Wry>>();
        let result = handle
            .run_mobile_plugin_async::<serde_json::Value>("appIcons", serde_json::json!({}))
            .await
            .map_err(crate::error)?;
        serde_json::from_value(result["icons"].clone()).map_err(crate::error)
    }
}

#[cfg(windows)]
fn shell_icons(apps: Vec<App>) -> std::collections::HashMap<String, String> {
    use windows::Win32::System::Com::*;
    let mut icons = std::collections::HashMap::new();
    unsafe {
        if CoInitializeEx(None, COINIT_MULTITHREADED).is_err() {
            return icons;
        }
        for app in apps {
            if let Some(icon) = shell_icon(&app.id) {
                icons.insert(app.name, icon);
            }
        }
        CoUninitialize();
    }
    icons
}

#[cfg(windows)]
fn shell_icon(id: &str) -> Option<String> {
    use base64::Engine;
    use windows::{
        core::HSTRING,
        Win32::{Foundation::SIZE, Graphics::Gdi::*, UI::Shell::*},
    };
    let (w, h, mut pixels) = unsafe {
        let path = HSTRING::from(format!(r"shell:AppsFolder\{id}"));
        let item: IShellItemImageFactory = SHCreateItemFromParsingName(&path, None).ok()?;
        let bmp = item
            .GetImage(SIZE { cx: 64, cy: 64 }, SIIGBF_ICONONLY)
            .ok()?;
        let mut obj = BITMAP::default();
        GetObjectW(
            bmp.into(),
            std::mem::size_of::<BITMAP>() as i32,
            Some((&mut obj as *mut BITMAP).cast()),
        );
        let (w, h) = (obj.bmWidth, obj.bmHeight);
        if !(1..=256).contains(&w) || !(1..=256).contains(&h) {
            let _ = DeleteObject(bmp.into());
            return None;
        }
        let mut info = BITMAPINFO::default();
        info.bmiHeader = BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: w,
            biHeight: -h,
            biPlanes: 1,
            biBitCount: 32,
            ..Default::default()
        };
        let mut data = vec![0u8; (w * h * 4) as usize];
        let dc = GetDC(None);
        let lines = GetDIBits(
            dc,
            bmp,
            0,
            h as u32,
            Some(data.as_mut_ptr().cast()),
            &mut info,
            DIB_RGB_COLORS,
        );
        ReleaseDC(None, dc);
        let _ = DeleteObject(bmp.into());
        if lines != h {
            return None;
        }
        (w as u32, h as u32, data)
    };
    if pixels.chunks_exact(4).all(|p| p[3] == 0) {
        return None;
    }
    for p in pixels.chunks_exact_mut(4) {
        p.swap(0, 2);
        let a = p[3] as u32;
        if a > 0 && a < 255 {
            for c in &mut p[..3] {
                *c = ((*c as u32 * 255 + a / 2) / a).min(255) as u8;
            }
        }
    }
    let mut out = Vec::new();
    let mut enc = png::Encoder::new(&mut out, w, h);
    enc.set_color(png::ColorType::Rgba);
    enc.set_depth(png::BitDepth::Eight);
    enc.set_compression(png::Compression::Fast);
    enc.write_header().ok()?.write_image_data(&pixels).ok()?;
    Some(base64::engine::general_purpose::STANDARD.encode(out))
}

#[cfg(windows)]
#[test]
#[ignore = "requires interactive Windows shell"]
fn catalog_icons() {
    let apps = windows_list().unwrap();
    let icons = shell_icons(apps.clone());
    println!("{} / {} icons", icons.len(), apps.len());
    for app in apps {
        if !icons.contains_key(&app.name) {
            println!("Missing {}", app.name);
        }
    }
    assert!(!icons.is_empty());
    assert!(icons.values().all(|png| png.starts_with("iVBORw0KGgo")));
}
