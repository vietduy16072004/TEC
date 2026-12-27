use serde_json::{json, Value};
use tauri::{plugin::PluginHandle, State, Wry};
type Handle = PluginHandle<Wry>;

#[tauri::command]
pub async fn launch(
    handle: State<'_, Handle>,
    target: String,
    query: String,
) -> Result<(), String> {
    let query = if target == "app" {
        crate::catalog::resolve(&crate::catalog::android_list(&handle).await?, &query)?
    } else {
        query
    };
    handle
        .run_mobile_plugin_async::<Value>("launch", json!({"target":target,"query":query}))
        .await
        .map_err(super::error)?;
    Ok(())
}

#[tauri::command]
pub async fn speak(handle: State<'_, Handle>, lang: String, text: String) -> Result<(), String> {
    handle
        .run_mobile_plugin_async::<Value>("speak", json!({"lang":lang,"text":text}))
        .await
        .map_err(super::error)?;
    Ok(())
}
#[tauri::command]
pub async fn phone(handle: State<'_, Handle>, op: String, args: Value) -> Result<Value, String> {
    let method = match op.as_str() {
        "scan" => "scan",
        "voice" => "voice",
        "assistant" => "assistant",
        "spotify" => "spotify",
        "permissions" => "permissions",
        "pick" => "pick",
        "export" => "exportFile",
        _ => return Err("Unknown action".into()),
    };
    handle
        .run_mobile_plugin_async(method, args)
        .await
        .map_err(super::error)
}
