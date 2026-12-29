use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

#[tauri::command]
pub fn mini_visible(app:AppHandle)->bool{
    app.get_webview_window("floating").is_some()
}

#[tauri::command]
pub async fn panel(app: AppHandle, action: String) -> Result<(), String> {
    let current = app.get_webview_window("floating");
    if action == "expand" {
        let main = app.get_webview_window("main").ok_or("Missing TEC")?;
        main.unminimize().map_err(super::error)?;
        main.show().map_err(super::error)?;
        main.set_focus().map_err(super::error)?;
    }
    if action=="wake" && current.is_some(){return Ok(())}
    if let Some(w) = current {
        if let (Ok(Some(m)), Ok(pos), Ok(dir)) = (
            w.current_monitor(),
            w.outer_position(),
            app.path().app_local_data_dir(),
        ) {
            let key = format!("mini-{}-{}.json", m.position().x, m.position().y);
            let _ = std::fs::write(dir.join(key), format!("[{},{}]", pos.x, pos.y));
        }
        return w.destroy().map_err(super::error);
    }
    if action != "open" && action != "wake" {
        return Ok(());
    }
    let main = app.get_webview_window("main").ok_or("Missing TEC")?;
    let mut builder =
        WebviewWindowBuilder::new(&app, "floating", WebviewUrl::App("index.html".into()))
            .title("TEC Mini")
            .inner_size(480., 270.)
            .decorations(false)
            .resizable(false)
            .focused(false)
            .always_on_top(true)
            .skip_taskbar(true);
    if let Some(m) = main.current_monitor().map_err(super::error)? {
        let area = m.work_area();
        let scale = m.scale_factor();
        let key = format!("mini-{}-{}.json", m.position().x, m.position().y);
        let previous = app
            .path()
            .app_local_data_dir()
            .ok()
            .and_then(|dir| std::fs::read(dir.join(key)).ok())
            .and_then(|raw| serde_json::from_slice::<[i32; 2]>(&raw).ok());
        let left = area.position.x;
        let top = area.position.y;
        let dx = (area.size.width as i32 - (480. * scale).ceil() as i32).max(0);
        let dy = (area.size.height as i32 - (270. * scale).ceil() as i32).max(0);
        let [x, y] = previous.unwrap_or([left + dx / 2, top + dy - (18. * scale) as i32]);
        builder = builder.position(
            x.clamp(left, left + dx) as f64 / scale,
            y.clamp(top, top + dy) as f64 / scale,
        );
    }
    builder.build().map_err(super::error)?;
    Ok(())
}

#[tauri::command]
pub async fn transport(action: String) -> Result<String, String> {
    use windows::Media::Control::GlobalSystemMediaTransportControlsSessionManager as Manager;
    let manager = Manager::RequestAsync()
        .map_err(super::error)?
        .await
        .map_err(super::error)?;
    let session = manager.GetCurrentSession().map_err(|_| "MEDIA_MISSING")?;
    let request = match action.as_str() {
        "resume" => session.TryPlayAsync(),
        "pause" => session.TryPauseAsync(),
        "next" => session.TrySkipNextAsync(),
        "previous" => session.TrySkipPreviousAsync(),
        _ => return Err("Unknown transport".into()),
    }
    .map_err(super::error)?;
    if !request.await.map_err(super::error)? {
        return Err("MEDIA_MISSING".into());
    }
    if matches!(action.as_str(), "resume" | "pause") {
        use windows::Media::Control::GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status;
        return tauri::async_runtime::spawn_blocking(move || {
            for _ in 0..5 {
                std::thread::sleep(std::time::Duration::from_millis(150));
                let status = session
                    .GetPlaybackInfo()
                    .and_then(|info| info.PlaybackStatus());
                match status {
                    Ok(Status::Playing) if action == "resume" => return "playing".to_owned(),
                    Ok(Status::Paused) if action == "pause" => return "paused".to_owned(),
                    _ => {}
                }
            }
            "unknown".to_owned()
        })
        .await
        .map_err(super::error);
    }
    Ok("sent".into())
}

pub fn register_shortcut(app: AppHandle) {
    std::thread::spawn(move || unsafe {
        use windows_sys::Win32::UI::{
            Input::KeyboardAndMouse::{RegisterHotKey, MOD_ALT, MOD_CONTROL, MOD_NOREPEAT},
            WindowsAndMessaging::{GetMessageW, MSG, WM_HOTKEY},
        };
        if RegisterHotKey(
            std::ptr::null_mut(),
            1,
            MOD_CONTROL | MOD_ALT | MOD_NOREPEAT,
            0x54,
        ) == 0
        {
            return;
        }
        let mut msg: MSG = std::mem::zeroed();
        while GetMessageW(&mut msg, std::ptr::null_mut(), WM_HOTKEY, WM_HOTKEY) > 0 {
            if msg.wParam == 1 {
                let copy = app.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = panel(copy, "open".into()).await;
                });
            }
        }
    });
}
