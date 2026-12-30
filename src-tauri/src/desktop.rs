use crate::catalog::fold;
use serde_json::{json, Value};
use windows::{
    core::{BOOL, PCWSTR, PWSTR},
    Win32::{
        Foundation::{CloseHandle, HWND, LPARAM, WPARAM},
        Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW},
        System::{Com::*, Threading::*},
        UI::{Accessibility::*, WindowsAndMessaging::*},
    },
};

struct Window {
    hwnd: HWND,
    pid: u32,
    title: String,
    exe: String,
    labels: Vec<String>,
}
impl Window {
    fn key(&self) -> String {
        format!("{}:{}", self.pid, self.hwnd.0 as usize)
    }
}

// Use executable metadata, not untrusted document or browser tab titles, for matching.
fn labels(path: &[u16]) -> Vec<String> {
    let mut names = Vec::new();
    unsafe {
        let file = PCWSTR(path.as_ptr());
        let n = GetFileVersionInfoSizeW(file, None);
        if n == 0 || n > 4_000_000 {
            return names;
        }
        let mut buf = vec![0u8; n as usize];
        if GetFileVersionInfoW(file, None, n, buf.as_mut_ptr().cast()).is_err() {
            return names;
        }
        let mut ptr = std::ptr::null_mut();
        let mut size = 0;
        if !VerQueryValueW(
            buf.as_ptr().cast(),
            windows::core::w!("\\VarFileInfo\\Translation"),
            &mut ptr,
            &mut size,
        )
        .as_bool()
            || size < 4
        {
            return names;
        }
        let pair = ptr.cast::<u16>();
        let prefix = format!(
            "\\StringFileInfo\\{:04x}{:04x}\\",
            pair.read_unaligned(),
            pair.add(1).read_unaligned()
        );
        for key in ["FileDescription", "ProductName"] {
            let field: Vec<u16> = format!("{prefix}{key}\0").encode_utf16().collect();
            if VerQueryValueW(
                buf.as_ptr().cast(),
                PCWSTR(field.as_ptr()),
                &mut ptr,
                &mut size,
            )
            .as_bool()
                && size > 1
                && size < 512
            {
                let name = String::from_utf16_lossy(std::slice::from_raw_parts(
                    ptr.cast(),
                    size as usize - 1,
                ));
                if !fold(&name).starts_with("microsoft windows operating system") {
                    names.push(name)
                }
            }
        }
    }
    names
}
fn windows() -> Result<Vec<Window>, String> {
    unsafe extern "system" fn collect(hwnd: HWND, data: LPARAM) -> BOOL {
        if IsWindowVisible(hwnd).as_bool()
            && hwnd != GetShellWindow()
            && GetWindow(hwnd, GW_OWNER).is_err()
            && (GetWindowLongW(hwnd, GWL_EXSTYLE) as u32 & WS_EX_TOOLWINDOW.0) == 0
        {
            (*(data.0 as *mut Vec<HWND>)).push(hwnd);
        }
        BOOL(1)
    }
    let mut handles: Vec<HWND> = vec![];
    unsafe {
        EnumWindows(
            Some(collect),
            LPARAM(std::ptr::addr_of_mut!(handles) as isize),
        )
        .map_err(crate::error)?;
    }
    let mut result = vec![];
    for hwnd in handles {
        unsafe {
            let mut pid = 0;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid == 0 || pid == std::process::id() {
                continue;
            }
            let mut title = [0u16; 512];
            let len = GetWindowTextW(hwnd, &mut title);
            if len == 0 {
                continue;
            }
            let Ok(h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
                continue;
            };
            let mut path = vec![0u16; 32768];
            let mut count = 32767;
            let ok = QueryFullProcessImageNameW(
                h,
                PROCESS_NAME_WIN32,
                PWSTR(path.as_mut_ptr()),
                &mut count,
            );
            let _ = CloseHandle(h);
            if ok.is_err() {
                continue;
            }
            let file = String::from_utf16_lossy(&path[..count as usize]);
            let Some(stem) = std::path::Path::new(&file).file_stem() else {
                continue;
            };
            let exe = stem.to_string_lossy().to_lowercase();
            if matches!(
                exe.as_str(),
                "shellexperiencehost"
                    | "startmenuexperiencehost"
                    | "searchhost"
                    | "lockapp"
                    | "securityhealthsystray"
                    | "textinputhost"
                    | "systemsettingsbroker"
            ) {
                continue;
            }
            let mut names = labels(&path);
            names.push(exe.clone());
            if exe == "explorer" {
                let mut class = [0u16; 64];
                let n = GetClassNameW(hwnd, &mut class);
                if String::from_utf16_lossy(&class[..n as usize]) != "CabinetWClass" {
                    continue;
                }
                names = vec!["File Explorer".into(), "Explorer".into()];
            }
            result.push(Window {
                hwnd,
                pid,
                title: String::from_utf16_lossy(&title[..len as usize]),
                exe,
                labels: names,
            });
        }
    }
    Ok(result)
}

fn matches_label(label: &str, query: &str) -> bool {
    let label = fold(label);
    let q = fold(query);
    !q.is_empty()
        && (label.replace(' ', "") == q.replace(' ', "")
            || label.strip_prefix("microsoft ") == Some(q.as_str())
            || label.strip_prefix("google ") == Some(q.as_str()))
}
fn close(name: &str, choice: Option<String>) -> Result<Value, String> {
    let available = windows()?;
    let mut candidates: Vec<_> = available
        .iter()
        .filter(|w| w.labels.iter().any(|l| matches_label(l, name)))
        .collect();
    if let Some(key) = choice {
        // A manual choice is bound to both the original process and window.
        candidates = available.iter().filter(|w| w.key() == key).collect();
    } else if candidates.len() != 1 {
        let unmatched = candidates.is_empty();
        if unmatched {
            candidates = available.iter().collect();
        }
        if candidates.is_empty() {
            return Err("WINDOW_MISSING".into());
        }
        return Ok(
            json!({"unmatched":unmatched, "choices":candidates.iter().map(|w|
            json!({"key":w.key(),"title":format!("{} · {}",w.exe,w.title)})).collect::<Vec<_>>() }),
        );
    }
    let w = candidates.first().ok_or("WINDOW_MISSING")?;
    unsafe {
        let mut pid = 0;
        GetWindowThreadProcessId(w.hwnd, Some(&mut pid));
        if pid != w.pid {
            return Err("WINDOW_MISSING".into());
        }
        PostMessageW(Some(w.hwnd), WM_CLOSE, WPARAM(0), LPARAM(0)).map_err(|_| "WINDOW_DENIED")?;
    }
    Ok(json!({}))
}

fn playlist_button(label: &str, name: &str) -> bool {
    let Some((head, _)) = label.split_once('•') else {
        return false;
    };
    let head = head.trim().to_lowercase();
    [" playlist", " danh sách phát", " danh sách phát"]
        .iter()
        .any(|kind| {
            head.strip_suffix(kind)
                .is_some_and(|title| title.trim() == name.trim().to_lowercase())
        })
}

fn open_playlist(name: &str) -> Result<Value, String> {
    spotify("playlist", name)
}

fn spotify(action: &str, name: &str) -> Result<Value, String> {
    let find = || windows().map(|list| list.into_iter().find(|w| w.exe == "spotify"));
    let mut app = find()?;
    if app.is_none() && action != "playlist" && !(action == "playList" && !name.is_empty()) {
        return Err("SPOTIFY_MISSING".into());
    }
    if app.is_none() {
        crate::catalog::open("Spotify")?;
        for _ in 0..20 {
            std::thread::sleep(std::time::Duration::from_millis(350));
            app = find()?;
            if app.is_some() {
                break;
            }
        }
    }
    let win = app.ok_or("SPOTIFY_MISSING")?;
    unsafe {
        if IsIconic(win.hwnd).as_bool() {
            let _ = ShowWindowAsync(win.hwnd, SW_RESTORE);
        }
        let _ = SetForegroundWindow(win.hwnd);
        CoInitializeEx(None, COINIT_MULTITHREADED)
            .ok()
            .map_err(crate::error)?;
        let result = if action == "playlist" {
            library(win.hwnd, name)
        } else {
            playback(win.hwnd, action, name, false)
        };
        CoUninitialize();
        result
    }
}

unsafe fn library(hwnd: HWND, name: &str) -> Result<Value, String> {
    let ui: IUIAutomation =
        CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).map_err(crate::error)?;
    let grids = ui
        .CreatePropertyCondition(
            UIA_ControlTypePropertyId,
            &UIA_DataGridControlTypeId.0.into(),
        )
        .map_err(crate::error)?;
    let buttons = ui
        .CreatePropertyCondition(UIA_ControlTypePropertyId, &UIA_ButtonControlTypeId.0.into())
        .map_err(crate::error)?;
    for attempt in 0..16 {
        let root = ui.ElementFromHandle(hwnd).map_err(crate::error)?;
        let found = root
            .FindAll(TreeScope_Descendants, &grids)
            .map_err(crate::error)?;
        for i in 0..found.Length().map_err(crate::error)? {
            let grid = found.GetElement(i).map_err(crate::error)?;
            let label = grid.CurrentName().map_err(crate::error)?.to_string();
            if !matches!(
                fold(&label).as_str(),
                "your library" | "thu vien cua ban" | "thu vien"
            ) {
                continue;
            }
            let items = grid
                .FindAll(TreeScope_Descendants, &buttons)
                .map_err(crate::error)?;
            let mut matches = vec![];
            for j in 0..items.Length().map_err(crate::error)? {
                let item = items.GetElement(j).map_err(crate::error)?;
                let title = item.CurrentName().map_err(crate::error)?.to_string();
                if playlist_button(&title, name) {
                    matches.push(item);
                }
            }
            if matches.len() > 1 {
                return Err("PLAYLIST_DUPLICATE".into());
            }
            if let Some(button) = matches.first() {
                let invoke: IUIAutomationInvokePattern = button
                    .GetCurrentPatternAs(UIA_InvokePatternId)
                    .map_err(crate::error)?;
                invoke.Invoke().map_err(crate::error)?;
                return Ok(json!({}));
            }
            if items.Length().unwrap_or(0) > 0 && attempt >= 3 {
                return Err("PLAYLIST_MISSING".into());
            }
        }
        std::thread::sleep(std::time::Duration::from_millis(400));
    }
    Err("LIBRARY_MISSING".into())
}

#[tauri::command]
pub async fn desktop_action(
    action: String,
    name: String,
    choice: Option<String>,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !name.is_empty() && name.len() > 512 {
            return Err("Invalid name".into());
        }
        if matches!(action.as_str(), "resume" | "playList" | "next" | "previous") {
            return spotify(&action, &name);
        }
        if name.trim().is_empty() {
            return Err("Invalid name".into());
        }
        match action.as_str() {
            "close" => close(&name, choice),
            "playlist" => open_playlist(&name),
            _ => Err("Unknown action".into()),
        }
    })
    .await
    .map_err(crate::error)?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scoped() {
        assert!(playlist_button("US Playlist • User", "us"));
        assert!(!playlist_button("Play US", "US"));
        assert!(!playlist_button("US Hits Playlist • User", "US"));
        assert!(matches_label("Google Chrome", "chrome"));
        assert!(!matches_label("Spotify", "spot"));
    }
    #[test]
    #[ignore]
    fn live_close() {
        let name = std::env::var("TEC_TEST_CLOSE").unwrap();
        let result = close(&name, None).unwrap();
        assert!(result.get("choices").is_none(), "Expected one window");
        std::thread::sleep(std::time::Duration::from_secs(2));
        assert!(!windows()
            .unwrap()
            .iter()
            .any(|w| w.labels.iter().any(|l| matches_label(l, &name))));
    }
    #[test]
    #[ignore]
    fn live_library() {
        open_playlist(&std::env::var("TEC_PLAYLIST").unwrap()).unwrap();
    }
}

type Element = IUIAutomationElement;
type UiResult<T> = Result<T, String>;

unsafe fn elements(
    ui: &IUIAutomation,
    parent: &Element,
    kind: UIA_CONTROLTYPE_ID,
) -> UiResult<Vec<Element>> {
    let cond = ui
        .CreatePropertyCondition(UIA_ControlTypePropertyId, &kind.0.into())
        .map_err(crate::error)?;
    let all = parent
        .FindAll(TreeScope_Descendants, &cond)
        .map_err(crate::error)?;
    Ok((0..all.Length().map_err(crate::error)?)
        .filter_map(|i| all.GetElement(i).ok())
        .collect())
}

unsafe fn label(e: &Element) -> String {
    e.CurrentName().map(|s| s.to_string()).unwrap_or_default()
}

fn playlist_title(group: &str) -> Option<&str> {
    let (name, kind) = group.rsplit_once(" - ")?;
    let kind = fold(kind);
    (kind.starts_with("playlist ") || kind.starts_with("danh sach phat ")).then_some(name.trim())
}

unsafe fn player(
    ui: &IUIAutomation,
    root: &Element,
    action: &str,
    name: &str,
) -> UiResult<(Element, String)> {
    let groups = elements(ui, root, UIA_GroupControlTypeId)?;
    for group in groups {
        let text = label(&group);
        if action == "playList" {
            if let Some(title) = playlist_title(&text) {
                if name.is_empty() || title.to_lowercase() == name.to_lowercase() {
                    return Ok((group, title.to_owned()));
                }
            }
        } else if matches!(
            fold(&text).as_str(),
            "player controls"
                | "dieu khien trinh phat"
                | "cac nut dieu khien trinh phat"
                | "dieu khien phat"
        ) {
            return Ok((group, String::new()));
        }
    }
    Err(if action == "playList" {
        "PLAYLIST_PAGE"
    } else {
        "PLAYER_MISSING"
    }
    .into())
}

fn control(action: &str, label: &str, title: &str) -> Option<bool> {
    // true = invoke, false = already playing. Never toggle a Pause button for Play.
    let key = label.trim().to_lowercase();
    let title = title.to_lowercase();
    match action {
        "playList" if !title.is_empty() => {
            for (prefix, play) in [
                ("play ", true),
                ("phát ", true),
                ("pause ", false),
                ("tạm dừng ", false),
            ] {
                if key.strip_prefix(prefix) == Some(title.as_str()) {
                    return Some(play);
                }
            }
            None
        }
        "resume" => match key.as_str() {
            "play" | "phát" => Some(true),
            "pause" | "tạm dừng" => Some(false),
            _ => None,
        },
        "next"
            if matches!(
                key.as_str(),
                "next" | "tiếp" | "tiếp theo" | "bài tiếp theo"
            ) =>
        {
            Some(true)
        }
        "previous"
            if matches!(
                key.as_str(),
                "previous" | "trước" | "trước đó" | "bài trước"
            ) =>
        {
            Some(true)
        }
        _ => None,
    }
}

unsafe fn progress(ui: &IUIAutomation, group: &Element) -> Option<f64> {
    let slider = elements(ui, group, UIA_SliderControlTypeId)
        .ok()?
        .into_iter()
        .next()?;
    let range: IUIAutomationRangeValuePattern =
        slider.GetCurrentPatternAs(UIA_RangeValuePatternId).ok()?;
    range.CurrentValue().ok()
}
unsafe fn track(ui: &IUIAutomation, root: &Element) -> Option<String> {
    elements(ui, root, UIA_GroupControlTypeId)
        .ok()?
        .iter()
        .map(|e| label(e))
        .find(|s| s.starts_with("Now playing: ") || s.starts_with("Đang phát: "))
}

fn restarted(
    before: Option<f64>,
    now: Option<f64>,
    track_before: Option<&str>,
    track_now: Option<&str>,
) -> bool {
    matches!((before,now),(Some(a),Some(b)) if a>3000.0 && b<=1800.0)
        && track_before.is_some()
        && track_before == track_now
}

unsafe fn playback(hwnd: HWND, action: &str, name: &str, inspect: bool) -> UiResult<Value> {
    let ui: IUIAutomation =
        CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).map_err(crate::error)?;
    let root = ui.ElementFromHandle(hwnd).map_err(crate::error)?;
    let mut area = player(&ui, &root, action, name);
    if action == "playList" && !name.is_empty() && area.is_err() {
        if inspect {
            return Err("PLAYLIST_PAGE".into());
        }
        library(hwnd, name)?;
        for _ in 0..16 {
            std::thread::sleep(std::time::Duration::from_millis(300));
            area = player(&ui, &root, action, name);
            if area.is_ok() {
                break;
            }
        }
    }
    let (group, title) = area?;
    let buttons = elements(&ui, &group, UIA_ButtonControlTypeId)?;
    let mut found = buttons
        .iter()
        .filter_map(|e| control(action, &label(e), &title).map(|play| (e, play)));
    let (button, play) = found.next().ok_or("PLAYER_MISSING")?;
    if found.next().is_some() {
        return Err("PLAYER_AMBIGUOUS".into());
    }
    if !button.CurrentIsEnabled().map_err(crate::error)?.as_bool() {
        return Err("PLAYER_DISABLED".into());
    }
    let invoke: IUIAutomationInvokePattern = button
        .GetCurrentPatternAs(UIA_InvokePatternId)
        .map_err(crate::error)?;
    if inspect {
        return Ok(
            json!({"label":label(button),"scope":label(&group),"position":progress(&ui,&group),"track":track(&ui,&root).is_some()}),
        );
    }
    if !play {
        return Ok(json!({"already":true}));
    }
    if action == "previous" {
        let pos = progress(&ui, &group);
        let current = track(&ui, &root);
        invoke.Invoke().map_err(crate::error)?;
        // Spotify may rewind the current song. Retry only on a confirmed rewind.
        std::thread::sleep(std::time::Duration::from_millis(700));
        if restarted(
            pos,
            progress(&ui, &group),
            current.as_deref(),
            track(&ui, &root).as_deref(),
        ) && control(action, &label(button), "") == Some(true)
        {
            invoke.Invoke().map_err(crate::error)?;
        }
    } else {
        invoke.Invoke().map_err(crate::error)?;
    }
    Ok(json!({}))
}

#[cfg(test)]
mod playback_tests {
    use super::*;
    #[test]
    fn scoped_play() {
        assert_eq!(control("resume", "Play US", ""), None);
        assert_eq!(control("resume", "Pause", ""), Some(false));
        assert_eq!(control("playList", "Play US", "US"), Some(true));
        assert_eq!(control("playList", "Play", "US"), None);
        assert_eq!(control("playList", "Pause US", "US"), Some(false));
        assert_eq!(control("playList", "Play US Hits", "US"), None);
        assert!(restarted(Some(90000.), Some(800.), Some("A"), Some("A")));
        assert!(!restarted(Some(90000.), Some(800.), Some("A"), Some("B")));
        assert!(!restarted(Some(90000.), Some(800.), None, None));
    }
    #[test]
    #[ignore]
    fn inspect_controls() {
        let win = windows()
            .unwrap()
            .into_iter()
            .find(|w| w.exe == "spotify")
            .unwrap();
        unsafe {
            CoInitializeEx(None, COINIT_MULTITHREADED).ok().unwrap();
            for cmd in ["resume", "next", "previous", "playList"] {
                let r = playback(win.hwnd, cmd, "", true);
                println!("{cmd} {r:?}");
                r.unwrap();
            }
            CoUninitialize();
        }
    }
}

fn media_label(action: &str, label: &str) -> bool {
    let label = label.split('(').next().unwrap_or("").trim();
    let k = fold(label);
    match action {
        "play" => matches!(k.as_str(), "play" | "phat" | "resume" | "tiep tuc"),
        "pause" => matches!(k.as_str(), "pause" | "tam dung"),
        "next" => matches!(
            k.as_str(),
            "next" | "next track" | "next video" | "tiep theo" | "bai tiep theo"
        ),
        "previous" => matches!(
            k.as_str(),
            "previous" | "previous track" | "previous video" | "truoc" | "bai truoc"
        ),
        "forward" | "back" => matches!(
            k.as_str(),
            "seek slider"
                | "seek"
                | "thanh tua"
                | "thanh truot tim kiem"
                | "playback position"
                | "progress"
        ),
        _ => false,
    }
}
pub fn media(name: &str, action: &str, query: &str, hint: &str) -> Result<String, String> {
    let yt = fold(name) == "youtube";
    if action == "video" {
        crate::launch("youtube", query)?;
    }
    unsafe {
        CoInitializeEx(None, COINIT_MULTITHREADED)
            .ok()
            .map_err(crate::error)?;
        let result = (|| {
            let ui: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER)
                .map_err(crate::error)?;
            let by_type = |t: UIA_CONTROLTYPE_ID| {
                ui.CreatePropertyCondition(UIA_ControlTypePropertyId, &t.0.into())
                    .map_err(crate::error)
            };
            let slider = matches!(action, "forward" | "back");
            let cond = by_type(if slider {
                UIA_SliderControlTypeId
            } else if action == "video" {
                UIA_HyperlinkControlTypeId
            } else {
                UIA_ButtonControlTypeId
            })?;
            // Query the learned accessible name first. A miss (e.g. language change)
            // falls back to role-based discovery. Never replay coordinates.
            let learned = hint
                .strip_prefix(if slider { "slider:" } else { "button:" })
                .filter(|label| media_label(action, label))
                .and_then(|label| {
                    ui.CreatePropertyCondition(
                        UIA_NamePropertyId,
                        &windows::core::BSTR::from(label).into(),
                    )
                    .ok()
                })
                .and_then(|exact| ui.CreateAndCondition(&cond, &exact).ok());
            for _ in 0..if action == "video" { 16 } else { 1 } {
                if action == "video" {
                    std::thread::sleep(std::time::Duration::from_millis(450));
                }
                let mut found = Vec::new();
                for w in windows()? {
                    let browser =
                        matches!(w.exe.as_str(), "chrome" | "msedge" | "firefox" | "brave");
                    if yt {
                        if !browser || !w.title.to_lowercase().contains("youtube") {
                            continue;
                        }
                    } else if browser || !w.labels.iter().any(|s| matches_label(s, name)) {
                        continue;
                    }
                    let Ok(mut root) = ui.ElementFromHandle(w.hwnd) else {
                        continue;
                    };
                    if yt {
                        let Ok(doc) = root
                            .FindFirst(TreeScope_Descendants, &by_type(UIA_DocumentControlTypeId)?)
                        else {
                            continue;
                        };
                        let Ok(addr) = doc
                            .GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId)
                        else {
                            continue;
                        };
                        let Ok(url) =
                            url::Url::parse(&addr.CurrentValue().unwrap_or_default().to_string())
                        else {
                            continue;
                        };
                        if !matches!(
                            url.host_str(),
                            Some("www.youtube.com" | "youtube.com" | "m.youtube.com")
                        ) {
                            continue;
                        }
                        if action == "video"
                            && (url.path() != "/results"
                                || !url
                                    .query_pairs()
                                    .any(|(k, v)| k == "search_query" && v == query))
                        {
                            continue;
                        }
                        root = doc;
                    }
                    let cached = learned
                        .as_ref()
                        .and_then(|rule| root.FindAll(TreeScope_Descendants, rule).ok())
                        .filter(|hits| {
                            hits.Length().unwrap_or(0) > 0
                                && (0..hits.Length().unwrap_or(0)).any(|i| {
                                    hits.GetElement(i).is_ok_and(|n| {
                                        n.CurrentIsEnabled().unwrap_or_default().as_bool()
                                            && !n.CurrentIsOffscreen().unwrap_or(BOOL(1)).as_bool()
                                    })
                                })
                        });
                    let Ok(nodes) = cached
                        .map(Ok)
                        .unwrap_or_else(|| root.FindAll(TreeScope_Descendants, &cond))
                    else {
                        continue;
                    };
                    for i in 0..nodes.Length().unwrap_or(0).min(600) {
                        let Ok(el) = nodes.GetElement(i) else {
                            continue;
                        };
                        if !el.CurrentIsEnabled().unwrap_or_default().as_bool()
                            || el.CurrentIsOffscreen().unwrap_or(BOOL(1)).as_bool()
                        {
                            continue;
                        }
                        let label = el.CurrentName().unwrap_or_default().to_string();
                        let key = if action == "video" {
                            if !format!(" {} ", fold(&label))
                                .contains(&format!(" {} ", fold(query)))
                            {
                                continue;
                            }
                            "link:title".to_string()
                        } else {
                            if !yt && matches!(action, "next" | "previous") {
                                let id = el
                                    .CurrentAutomationId()
                                    .unwrap_or_default()
                                    .to_string()
                                    .to_lowercase();
                                if !["player", "track", "media", "playback"]
                                    .iter()
                                    .any(|term| id.contains(term) || fold(&label).contains(term))
                                {
                                    continue;
                                }
                            }
                            if !media_label(action, &label)
                                || label.len() > 90
                                || (label.contains('(')
                                    && !["(k)", "(Shift+N)", "(Shift+P)"].iter().any(|shortcut| {
                                        label
                                            .split_once('(')
                                            .is_some_and(|(_, tail)| tail == &shortcut[1..])
                                    }))
                            {
                                continue;
                            }
                            format!("{}:{}", if slider { "slider" } else { "button" }, label)
                        };
                        found.push((el, key));
                    }
                }
                if found.is_empty() {
                    continue;
                }
                if found.iter().any(|(_, k)| k == hint) {
                    found.retain(|(_, k)| k == hint);
                }
                if found.len() != 1 {
                    return Err("MEDIA_AMBIGUOUS".into());
                }
                let (el, key) = found.pop().unwrap();
                if slider {
                    let range: IUIAutomationRangeValuePattern = el
                        .GetCurrentPatternAs(UIA_RangeValuePatternId)
                        .map_err(crate::error)?;
                    let max = range.CurrentMaximum().map_err(crate::error)?;
                    let now = range.CurrentValue().map_err(crate::error)?;
                    if !yt || max <= 0.0 {
                        return Err("MEDIA_MISSING".into());
                    }
                    range
                        .SetValue(
                            (now + if action == "forward" { 5.0 } else { -5.0 })
                                .max(0.0)
                                .min(max),
                        )
                        .map_err(crate::error)?;
                } else {
                    let button: IUIAutomationInvokePattern = el
                        .GetCurrentPatternAs(UIA_InvokePatternId)
                        .map_err(crate::error)?;
                    button.Invoke().map_err(crate::error)?;
                }
                return Ok(key);
            }
            Err("MEDIA_MISSING".to_string())
        })();
        CoUninitialize();
        result
    }
}
#[test]
fn media_controls() {
    assert!(media_label("play", "Play (k)"));
    assert!(media_label("pause", "Tạm dừng (k)"));
    assert!(!media_label("next", "Next payment"));
    assert!(!media_label("play", "Play all"));
}

#[test]
#[ignore = "requires TECPlayerFixture.exe in the interactive session"]
fn live_media_fixture() {
    let first = media("TECPlayerFixture", "play", "", "").unwrap();
    assert_eq!(first, "button:Play");
    std::thread::sleep(std::time::Duration::from_millis(250));
    assert_eq!(
        media("TECPlayerFixture", "play", "", &first).unwrap(),
        first
    );
    std::thread::sleep(std::time::Duration::from_millis(250));
    assert_eq!(
        media("TECPlayerFixture", "play", "", &first).unwrap(),
        "button:Phát"
    );
}

use crate::agent::{Control, Request, Screen};
pub fn interact(r: &Request) -> Result<Screen, String> {
    unsafe {
        CoInitializeEx(None, COINIT_MULTITHREADED)
            .ok()
            .map_err(crate::error)?;
        let result = inspect_task(r);
        CoUninitialize();
        result
    }
}
unsafe fn inspect_task(r: &Request) -> Result<Screen, String> {
    let ui: IUIAutomation =
        CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).map_err(crate::error)?;
    let site = r.name.strip_prefix("https://");
    let mut candidates = vec![];
    for w in windows()? {
        let browser = matches!(w.exe.as_str(), "chrome" | "msedge" | "firefox" | "brave");
        if site.is_some() && !browser
            || site.is_none() && (browser || !w.labels.iter().any(|s| matches_label(s, &r.name)))
        {
            continue;
        }
        if let Ok((root, scope)) = task_root(&ui, &w, site) {
            candidates.push((w, root, scope));
        }
    }
    if candidates.len() != 1 {
        return Err(if candidates.is_empty() {
            "NO_UI"
        } else {
            "AMBIGUOUS_UI"
        }
        .into());
    }
    let (w, root, scope) = candidates.pop().unwrap();
    let (screen, items) = controls(&ui, &root, scope, w.hwnd, r.vision)?;
    let Some(c) = &r.pick else { return Ok(screen) };
    let index = crate::agent::validate(r, &screen).map_err(|e| {
        if e == "STALE_UI" {
            "BEFORE_STALE".to_string()
        } else {
            e
        }
    })?;
    let el = &items[index];
    if !el.CurrentIsEnabled().unwrap_or_default().as_bool()
        || el.CurrentIsPassword().unwrap_or(BOOL(1)).as_bool()
        || (if c.role == "scroll" {
            false
        } else if c.role == "visual" {
            !el.CurrentName()
                .map_err(crate::error)?
                .to_string()
                .trim()
                .is_empty()
        } else {
            el.CurrentName().map_err(crate::error)?.to_string().trim() != c.label
        })
    {
        return Err("STALE_UI".into());
    }
    if task_root(&ui, &w, site)?.1 != screen.scope {
        return Err("STALE_UI".into());
    }
    let mut verified = false;
    match c.role.as_str() {
        "scroll" => {
            let p: IUIAutomationScrollPattern = el
                .GetCurrentPatternAs(UIA_ScrollPatternId)
                .map_err(crate::error)?;
            let before = p.CurrentVerticalScrollPercent().map_err(crate::error)?;
            p.Scroll(
                ScrollAmount_NoAmount,
                if c.label == "Scroll down" {
                    ScrollAmount_LargeIncrement
                } else {
                    ScrollAmount_LargeDecrement
                },
            )
            .map_err(crate::error)?;
            verified = p.CurrentVerticalScrollPercent().is_ok_and(|v| v != before);
        }
        "input" => {
            let field: IUIAutomationValuePattern = el
                .GetCurrentPatternAs(UIA_ValuePatternId)
                .map_err(crate::error)?;
            if field.CurrentIsReadOnly().map_err(crate::error)?.as_bool() {
                return Err("READ_ONLY".into());
            }
            field
                .SetValue(&windows::core::BSTR::from(&r.value))
                .map_err(crate::error)?;
            verified = field.CurrentValue().is_ok_and(|v| v.to_string() == r.value);
        }
        "toggle" => {
            let p: IUIAutomationTogglePattern = el
                .GetCurrentPatternAs(UIA_TogglePatternId)
                .map_err(crate::error)?;
            let old = p.CurrentToggleState().map_err(crate::error)?;
            p.Toggle().map_err(crate::error)?;
            verified = p.CurrentToggleState().is_ok_and(|v| v != old);
        }
        "tab" => {
            let p: IUIAutomationSelectionItemPattern = el
                .GetCurrentPatternAs(UIA_SelectionItemPatternId)
                .map_err(crate::error)?;
            p.Select().map_err(crate::error)?;
            verified = p.CurrentIsSelected().is_ok_and(|v| v.as_bool());
        }
        _ => {
            let p: IUIAutomationInvokePattern = el
                .GetCurrentPatternAs(UIA_InvokePatternId)
                .map_err(crate::error)?;
            p.Invoke().map_err(crate::error)?;
        }
    }
    std::thread::sleep(std::time::Duration::from_millis(600));
    let (root, next) = task_root(&ui, &w, site).map_err(|_| "LEFT_UI")?;
    let mut after = controls(&ui, &root, next, w.hwnd, r.vision)
        .map_err(|_| "LEFT_UI")?
        .0;
    after.verified = verified;
    Ok(after)
}
unsafe fn task_root(
    ui: &IUIAutomation,
    w: &Window,
    site: Option<&str>,
) -> Result<(IUIAutomationElement, String), String> {
    let mut root = ui.ElementFromHandle(w.hwnd).map_err(crate::error)?;
    let mut scope = format!("{}|{}", w.exe, w.key());
    if let Some(host) = site {
        let doc = ui
            .CreatePropertyCondition(
                UIA_ControlTypePropertyId,
                &UIA_DocumentControlTypeId.0.into(),
            )
            .map_err(crate::error)?;
        root = root
            .FindFirst(TreeScope_Descendants, &doc)
            .map_err(crate::error)?;
        let address: IUIAutomationValuePattern = root
            .GetCurrentPatternAs(UIA_ValuePatternId)
            .map_err(crate::error)?;
        let url = url::Url::parse(&address.CurrentValue().map_err(crate::error)?.to_string())
            .map_err(crate::error)?;
        if url.scheme() != "https" || url.host_str() != Some(host) || url.port().is_some() {
            return Err("NO_UI".into());
        }
        scope = format!("{}|{}|{}", host, w.key(), url);
    }
    Ok((root, scope))
}
unsafe fn controls(
    ui: &IUIAutomation,
    root: &IUIAutomationElement,
    scope: String,
    hwnd: HWND,
    vision: bool,
) -> Result<(Screen, Vec<IUIAutomationElement>), String> {
    let mut items = vec![];
    let mut controls = vec![];
    let (words, image, rect) = if vision {
        crate::vision::capture(hwnd, root.CurrentBoundingRectangle().map_err(crate::error)?)?
    } else {
        (vec![], String::new(), Default::default())
    };
    let mut visual = String::new();
    let types = [
        (UIA_ButtonControlTypeId, "button"),
        (UIA_EditControlTypeId, "input"),
        (UIA_HyperlinkControlTypeId, "link"),
        (UIA_TabItemControlTypeId, "tab"),
        (UIA_MenuItemControlTypeId, "menu"),
        (UIA_CheckBoxControlTypeId, "toggle"),
    ];
    let mut condition = ui.CreateFalseCondition().map_err(crate::error)?;
    for (id, _) in types {
        let c = ui
            .CreatePropertyCondition(UIA_ControlTypePropertyId, &id.0.into())
            .map_err(crate::error)?;
        condition = ui.CreateOrCondition(&condition, &c).map_err(crate::error)?;
    }
    let nodes = root
        .FindAll(TreeScope_Descendants, &condition)
        .map_err(crate::error)?;
    for i in 0..nodes.Length().unwrap_or(0).min(900) {
        let Ok(n) = nodes.GetElement(i) else { continue };
        if !n.CurrentIsEnabled().unwrap_or_default().as_bool()
            || n.CurrentIsPassword().unwrap_or(BOOL(1)).as_bool()
            || n.CurrentIsOffscreen().unwrap_or(BOOL(1)).as_bool()
        {
            continue;
        }
        let label = n
            .CurrentName()
            .unwrap_or_default()
            .to_string()
            .trim()
            .to_owned();
        if label.is_empty()
            && vision
            && n.CurrentControlType().ok() == Some(UIA_ButtonControlTypeId)
        {
            let bounds = n.CurrentBoundingRectangle().unwrap_or_default();
            let text = words
                .iter()
                .filter(|w| w.inside(bounds))
                .map(|w| w.text.as_str())
                .collect::<Vec<_>>()
                .join(" ");
            let text = if text.is_empty() {
                let x =
                    (bounds.left + bounds.right - 2 * rect.left) * 500 / (rect.right - rect.left);
                let y =
                    (bounds.top + bounds.bottom - 2 * rect.top) * 500 / (rect.bottom - rect.top);
                if !(0..=1000).contains(&x) || !(0..=1000).contains(&y) {
                    continue;
                }
                format!("Icon [{x},{y}]")
            } else {
                text
            };
            if text.len() <= 120 {
                controls.push(Control {
                    role: "visual".into(),
                    label: text,
                });
                items.push(n);
            }
            continue;
        }
        if label.len() > 240 || label.is_empty() {
            continue;
        }
        let Some((_, role)) = types
            .iter()
            .find(|(id, _)| n.CurrentControlType().ok() == Some(*id))
        else {
            continue;
        };
        controls.push(Control {
            role: role.to_string(),
            label,
        });
        items.push(n);
        if items.len() >= 150 {
            break;
        }
    }
    if let Ok(sc) = ui.CreatePropertyCondition(UIA_IsScrollPatternAvailablePropertyId, &true.into())
    {
        let mut options = vec![root.clone()];
        if let Ok(found) = root.FindAll(TreeScope_Descendants, &sc) {
            for i in 0..found.Length().unwrap_or(0).min(32) {
                if let Ok(el) = found.GetElement(i) {
                    options.push(el)
                }
            }
        }
        for el in options {
            if el.CurrentIsOffscreen().unwrap_or(BOOL(1)).as_bool() {
                continue;
            }
            if let Ok(scroll) =
                el.GetCurrentPatternAs::<IUIAutomationScrollPattern>(UIA_ScrollPatternId)
            {
                if scroll
                    .CurrentVerticallyScrollable()
                    .unwrap_or_default()
                    .as_bool()
                {
                    for label in ["Scroll down", "Scroll up"] {
                        items.push(el.clone());
                        controls.push(Control {
                            role: "scroll".into(),
                            label: label.into(),
                        });
                    }
                    break;
                }
            }
        }
    }
    if vision {
        visual = words
            .iter()
            .take(200)
            .map(|w| w.text.as_str())
            .collect::<Vec<_>>()
            .join(" ");
    }
    Ok((
        Screen {
            visual,
            image,
            scope,
            controls,
            verified: false,
        },
        items,
    ))
}

fn inbox_score(title: &str, query: &str) -> u8 {
    let name = fold(title);
    if name.is_empty() || query.is_empty() { return 0; }
    if name == query { return 3; }
    let words: Vec<_> = name.split_whitespace().collect();
    let parts: Vec<_> = query.split_whitespace().collect();
    if parts.len() >= 2 && name.starts_with(&format!("{query} ")) { return 2; }
    if words.len() < 2 { return 0; }
    if (title.ends_with('…') || title.ends_with("...")) && name.len() >= 5 && query.starts_with(&name) { return 2; }
    let initials: String = words.iter().filter_map(|w| w.chars().next()).collect();
    u8::from(initials == query.replace(' ', "") ||
        (words.len() == parts.len() && words.iter().zip(parts).all(|(w,p)| w.starts_with(p))))
}

pub fn inbox(app: &str, launch: bool, position: u8, contact: &str) -> UiResult<()> {
    let names: &[&str] = match app {
        "ab" => &["Apexbolt", "Apexbolt Communications", "Apexbolt Communication"],
        "zalo" => &["Zalo"],
        _ => return Err("APP_MISSING".into()),
    };
    if launch {
        let mut opened = false;
        for name in names {
            match crate::catalog::open(name) {
                Ok(()) => { opened = true; break; }
                Err(e) if e == "APP_MISSING" => continue,
                Err(e) => return Err(e),
            }
        }
        if !opened { return Err("APP_MISSING".into()); }
    }
    unsafe {
        CoInitializeEx(None, COINIT_MULTITHREADED).ok().map_err(crate::error)?;
        let result = select_inbox(names, launch, position, contact);
        CoUninitialize();
        result
    }
}

unsafe fn select_inbox(names: &[&str], launch: bool, position: u8, contact: &str) -> UiResult<()> {
    let ui: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).map_err(crate::error)?;
    let query = fold(contact);
    if !contact.is_empty() && query.is_empty() { return Err("NO_UI".into()); }
    for attempt in 0..=24 {
        if attempt > 0 {
            if !launch { break; }
            std::thread::sleep(std::time::Duration::from_millis(250));
        }
        let available = windows()?;
        let mut apps = available.iter().filter(|w| w.labels.iter().any(|l| names.iter().any(|n| matches_label(l,n))));
        let Some(w) = apps.next() else { continue };
        if apps.next().is_some() { return Err("AMBIGUOUS".into()); }
        let root = ui.ElementFromHandle(w.hwnd).map_err(crate::error)?;
        // Select only a dedicated inbox, never a message, contact search or send button.
        let mut lists = elements(&ui, &root, UIA_ListControlTypeId)?.into_iter().filter(|e| {
            let id = e.CurrentAutomationId().unwrap_or_default().to_string();
            [label(e),id].iter().any(|v| matches!(fold(v).as_str(),
                "chats"|"chat list"|"conversation list"|"conversations"|"inbox"|"chatlist"|"conversationlist"|
                "danh sach tro chuyen"|"danh sach hoi thoai"|"tin nhan"|"doan chat"))
        });
        let Some(list) = lists.next() else { continue };
        if lists.next().is_some() { return Err("AMBIGUOUS".into()); }
        if let Ok(scroll) = list.GetCurrentPatternAs::<IUIAutomationScrollPattern>(UIA_ScrollPatternId) {
            if scroll.CurrentVerticalScrollPercent().unwrap_or_default() > 0. {
                scroll.SetScrollPercent(-1.,0.).map_err(crate::error)?;
                std::thread::sleep(std::time::Duration::from_millis(260));
            }
        }
        let rows = elements(&ui,&list,UIA_ListItemControlTypeId)?;
        if rows.is_empty() { continue; }
        let index = if query.is_empty() { usize::from(position)-1 } else {
            let scores: Vec<_> = rows.iter().map(|row| {
                let text = label(row);
                let title = text.split(['\n','\r',',','•','·','|']).next().unwrap_or_default().trim();
                inbox_score(title,&query)
            }).collect();
            let best = scores.iter().max().copied().unwrap_or(0);
            if best == 0 || scores.iter().filter(|x| **x == best).count()!=1 { return Err("NO_UI".into()); }
            scores.iter().position(|x| *x==best).ok_or("NO_UI")?
        };
        let row = rows.get(index).ok_or("NO_UI")?;
        let title = label(row);
        if title.trim().is_empty() { return Err("NO_UI".into()); }
        if row.CurrentIsOffscreen().map_err(crate::error)?.as_bool() {
            row.GetCurrentPatternAs::<IUIAutomationScrollItemPattern>(UIA_ScrollItemPatternId)
                .and_then(|p|p.ScrollIntoView()).map_err(crate::error)?;
        }
        if label(row)!=title || row.CurrentIsOffscreen().map_err(crate::error)?.as_bool() ||
            !row.CurrentIsEnabled().map_err(crate::error)?.as_bool() { return Err("BEFORE_STALE".into()); }
        let selection = row.GetCurrentPatternAs::<IUIAutomationSelectionItemPattern>(UIA_SelectionItemPatternId).map_err(crate::error)?;
        selection.Select().map_err(crate::error)?;
        return if selection.CurrentIsSelected().unwrap_or_default().as_bool() { Ok(()) } else { Err("UNVERIFIED".into()) };
    }
    Err("NO_UI".into())
}

#[test]
fn inbox_titles() {
    assert_eq!(inbox_score("Nhóm bơ 🥑", "nhom bo"),3);
    assert_eq!(inbox_score("HỘ KHẨU CHƠI L…", "ho khau choi le"),2);
    assert_eq!(inbox_score("Văn Thiên Trần", "vtt"),1);
    assert_eq!(inbox_score("Mai", "ma"),0);
}
