use crate::error;
use windows::{
    ApplicationModel::{StartupTask, StartupTaskState as State},
    Win32::{
        Foundation::ERROR_INSUFFICIENT_BUFFER, Storage::Packaging::Appx::GetCurrentPackageFullName,
    },
};
use winreg::{enums::*, RegKey};

#[derive(serde::Serialize)]
pub struct Status {
    enabled: bool,
    managed: bool,
    packaged: bool,
}

#[tauri::command]
pub async fn startup(change: Option<bool>) -> Result<Status, String> {
    let mut len = 0;
    if unsafe { GetCurrentPackageFullName(&mut len, None) } == ERROR_INSUFFICIENT_BUFFER {
        let task = StartupTask::GetAsync(&"TECLogin".into())
            .map_err(error)?
            .await
            .map_err(error)?;
        let state = task.State().map_err(error)?;
        match (change, state) {
            (Some(true), State::Disabled) => {
                task.RequestEnableAsync()
                    .map_err(error)?
                    .await
                    .map_err(error)?;
            }
            (Some(false), State::Enabled) => task.Disable().map_err(error)?,
            _ => (),
        }
        let now = task.State().map_err(error)?;
        return Ok(Status {
            enabled: matches!(now, State::Enabled | State::EnabledByPolicy),
            managed: !matches!(now, State::Enabled | State::Disabled),
            packaged: true,
        });
    }
    let user = RegKey::predef(HKEY_CURRENT_USER);
    let path = r"Software\Microsoft\Windows\CurrentVersion\Run";
    let value = format!("\"{}\"", std::env::current_exe().map_err(error)?.display());
    let current = user.open_subkey(path).and_then(|k| {
        k.get_value::<String, _>(if option_env!("TEC_PRODUCTION_URL").is_some() {
            "TEC"
        } else {
            "TEC Sandbox"
        })
    });
    let ours = match current {
        Ok(s) if s.eq_ignore_ascii_case(&value) => true,
        Ok(_) => return Err("Another TEC installation owns this startup entry.".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => false,
        Err(e) => return Err(error(e)),
    };
    let blocked = user
        .open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run")
        .and_then(|k| {
            k.get_raw_value(if option_env!("TEC_PRODUCTION_URL").is_some() {
                "TEC"
            } else {
                "TEC Sandbox"
            })
        })
        .is_ok_and(|v| matches!(v.bytes.first(), Some(3 | 7)));
    if let Some(on) = change {
        if on != ours && !blocked {
            let (key, _) = user.create_subkey(path).map_err(error)?;
            if on {
                key.set_value(
                    if option_env!("TEC_PRODUCTION_URL").is_some() {
                        "TEC"
                    } else {
                        "TEC Sandbox"
                    },
                    &value,
                )
                .map_err(error)?
            } else {
                key.delete_value(if option_env!("TEC_PRODUCTION_URL").is_some() {
                    "TEC"
                } else {
                    "TEC Sandbox"
                })
                .map_err(error)?
            }
            return Ok(Status {
                enabled: on,
                managed: false,
                packaged: false,
            });
        }
    }
    Ok(Status {
        enabled: ours && !blocked,
        managed: blocked,
        packaged: false,
    })
}
