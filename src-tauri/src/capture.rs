use cpal::{
    traits::{DeviceTrait, HostTrait, StreamTrait},
    Device, FromSample, SampleFormat, SizedSample, Stream, StreamConfig,
};
use serde_json::{json, Value};
use std::sync::{
    mpsc::{self, Sender},
    Arc, Mutex,
};
use std::time::Duration;
#[derive(Default)]
struct Samples {
    pcm: Vec<f32>,
    peak: f32,
    rate: u32,
    failed: bool,
    preview_end: Option<usize>,
}
struct Session {
    data: Arc<Mutex<Samples>>,
    quit: Sender<()>,
}
static MIC: Mutex<Option<Session>> = Mutex::new(None);

// An interim frame may be silent or too short. Keep recording for the next poll.
fn ends_capture(op: &str, failed: bool) -> bool {
    matches!(op, "stop" | "cancel" | "finish") || (failed && op != "preview")
}

#[tauri::command]
pub fn microphones() -> Result<Value, String> {
    let host = cpal::default_host();
    let default = host.default_input_device().and_then(|d| d.name().ok());
    let names: Vec<_> = host
        .input_devices()
        .map_err(crate::error)?
        .filter_map(|d| d.name().ok())
        .collect();
    Ok(json!({"default":default,"names":names}))
}
fn stream<T: SizedSample>(
    device: &Device,
    config: &StreamConfig,
    data: Arc<Mutex<Samples>>,
) -> Result<Stream, String>
where
    f32: FromSample<T>,
{
    let channels = config.channels as usize;
    let errors = data.clone();
    device
        .build_input_stream(
            config,
            move |buffer: &[T], _| {
                let Ok(mut samples) = data.lock() else { return };
                let mut peak = 0f32;
                for frame in buffer.chunks_exact(channels) {
                    if samples.pcm.len() >= samples.rate as usize * 60 {
                        break;
                    }
                    let sample =
                        frame.iter().map(|s| s.to_sample::<f32>()).sum::<f32>() / channels as f32;
                    peak = peak.max(sample.abs());
                    samples.pcm.push(sample)
                }
                samples.peak = samples.peak.max(peak);
            },
            move |_| {
                if let Ok(mut d) = errors.lock() {
                    d.failed = true
                }
            },
            None,
        )
        .map_err(|_| "MIC_ACCESS".into())
}
fn start(name: &str) -> Result<Session, String> {
    let host = cpal::default_host();
    let dev = if name.is_empty() {
        host.default_input_device()
    } else {
        host.input_devices()
            .map_err(crate::error)?
            .find(|d| d.name().ok().as_deref() == Some(name))
    }
    .ok_or("MIC_DEVICE")?;
    let cfg = dev.default_input_config().map_err(|_| "MIC_ACCESS")?;
    let data = Arc::new(Mutex::new(Samples {
        rate: cfg.sample_rate().0,
        ..Default::default()
    }));
    let (quit, done) = mpsc::channel();
    let (tx, rx) = mpsc::channel();
    let thread_data = data.clone();
    std::thread::spawn(move || {
        let open = || -> Result<Stream, String> {
            let config = cfg.config();
            let s = match cfg.sample_format() {
                SampleFormat::F32 => stream::<f32>(&dev, &config, thread_data.clone())?,
                SampleFormat::I16 => stream::<i16>(&dev, &config, thread_data.clone())?,
                SampleFormat::I32 => stream::<i32>(&dev, &config, thread_data.clone())?,
                SampleFormat::U16 => stream::<u16>(&dev, &config, thread_data.clone())?,
                _ => return Err("MIC_FORMAT".into()),
            };
            s.play().map_err(|_| "MIC_ACCESS")?;
            Ok(s)
        };
        match open() {
            Ok(s) => {
                let _ = tx.send(Ok(()));
                let _ = done.recv_timeout(Duration::from_secs(61));
                drop(s);
            }
            Err(e) => {
                let _ = tx.send(Err(e));
            }
        }
    });
    rx.recv_timeout(Duration::from_secs(5))
        .map_err(|_| "MIC_ACCESS")??;
    Ok(Session { data, quit })
}
fn convert(s: &Samples) -> Result<Vec<i16>, String> {
    if s.failed || s.pcm.is_empty() {
        return Err("MIC_ACCESS".into());
    }
    let rate = s.rate as usize;
    if s.pcm.len() < rate / 4 {
        return Err("MIC_SHORT".into());
    }
    let peak = s.pcm.iter().map(|x| x.abs()).fold(0f32, f32::max);
    if peak < 0.002 {
        return Err("MIC_SILENT".into());
    }
    let gain = (0.9 / peak).clamp(1., 16.);
    let mut pcm = vec![0; 3200];
    for i in 0..s.pcm.len() * 16000 / rate {
        let a = i * rate / 16000;
        let b = ((i + 1) * rate / 16000).max(a + 1);
        let mono = s.pcm[a..b].iter().sum::<f32>() / (b - a) as f32;
        pcm.push((mono * gain * 32767.) as i16);
    }
    pcm.resize((pcm.len() + 8000).max(24000), 0);
    Ok(pcm)
}
// Reuse only a complete preview with a quiet tail. Any newer sound
// (including words after a pause) requires a fresh final transcription.
fn quiet_tail(s:&Samples)->bool {
    let Some(end)=s.preview_end else{return false};
    let margin=s.rate as usize/12;
    !s.failed && end>margin && end<=s.pcm.len() &&
        s.pcm[end-margin..].iter().all(|x|x.abs()<0.004)
}
fn operation(op: &str, device: &str) -> Result<(Value, Option<Vec<i16>>), String> {
    let mut guard = MIC.lock().map_err(crate::error)?;
    match op {
        "start" => {
            guard.take();
            *guard = Some(start(device)?);
        }
        "poll" => {
            let mut d = guard
                .as_ref()
                .ok_or("MIC_ACCESS")?
                .data
                .lock()
                .map_err(crate::error)?;
            if d.failed {
                return Err("MIC_ACCESS".into());
            }
            let peak = std::mem::take(&mut d.peak);
            return Ok((
                json!({"level":(peak*3.).min(1.),"done":d.pcm.len()>=d.rate as usize*60}),
                None,
            ));
        }
        "preview" => {
            let session = guard.as_ref().ok_or("MIC_ACCESS")?;
            let mut samples = session.data.lock().map_err(crate::error)?;
            samples.preview_end=Some(samples.pcm.len());
            return Ok((json!({}), Some(convert(&samples)?)));
        }
        "stop" | "finish" | "cancel" => {
            if let Some(session) = guard.take() {
                let _ = session.quit.send(());
                if op != "cancel" {
                    let samples = session.data.lock().map_err(crate::error)?;
                    if op=="finish" && quiet_tail(&samples){
                        return Ok((json!({"reuse":true}),None));
                    }
                    return Ok((json!({}), Some(convert(&samples)?)));
                }
            }
        }
        _ => return Err("Invalid operation".into()),
    }
    Ok((json!({}), None))
}
static OWNER: Mutex<Option<String>> = Mutex::new(None);
pub fn release_panel(){
    if let Ok(mut owner)=OWNER.lock(){
        if owner.as_deref()==Some("floating"){
            let _=operation("cancel","");
            *owner=None;
        }
    }
}

#[tauri::command]
pub async fn capture(window:tauri::Window,op:String,device:String,lang:String)->Result<Value,String>{
    let background=op.starts_with("wake:");
    let op=op.strip_prefix("wake:").unwrap_or(&op).to_owned();
    let label=if background {
        if window.label()!="main"{return Err("MIC_ACCESS".into())}
        "wake".to_owned()
    }else{window.label().to_string()};
    let preview=op=="preview";
    let (v,pcm)=tauri::async_runtime::spawn_blocking(move ||{
        let mut owner=OWNER.lock().map_err(crate::error)?;
        if op=="start" && !background && owner.as_deref()==Some("wake") {
            let _=operation("cancel","");
            *owner=None;
        }
        if owner.as_ref().is_some_and(|v| v!=&label) || (op!="start" && owner.is_none()){
            return Err("MIC_ACCESS".into());
        }
        let result=operation(&op,&device);
        if ends_capture(&op, result.is_err()) {
            if result.is_err(){let _=operation("cancel","");}
            *owner=None;
        }else if op=="start"{*owner=Some(label);}
        result
    }).await.map_err(crate::error)??;
    recognize_frame(v,pcm,lang,preview).await
}

#[cfg(test)]
async fn test_capture(op: String, device: String, lang: String) -> Result<Value, String> {
    let preview=op=="preview";
    let (v, pcm) = tauri::async_runtime::spawn_blocking(move || operation(&op, &device))
        .await
        .map_err(crate::error)??;
    recognize_frame(v,pcm,lang,preview).await
}
async fn recognize_frame(v:Value,pcm:Option<Vec<i16>>,lang:String,preview:bool)->Result<Value,String>{
    if let Some(data) = pcm {
        let text = if preview {
            crate::recognize(data, lang, true).await?
        } else {
            crate::transcribe(data, lang).await?
        };
        return Ok(json!({"text":text}));
    }
    Ok(v)
}
#[cfg(test)]
mod tests {
    #[test]
    fn failed_preview_keeps_capture_open() {
        assert!(!ends_capture("preview", true));
        assert!(!ends_capture("poll", false));
        assert!(ends_capture("poll", true));
        for op in ["stop", "cancel", "finish"] {
            assert!(ends_capture(op, false));
            assert!(ends_capture(op, true));
        }
    }
    use super::*;
    #[test]
    #[ignore = "Opens the local default microphone briefly, discards all samples"]
    fn device_stream() {
        let session = start("").unwrap();
        std::thread::sleep(Duration::from_millis(650));
        session.quit.send(()).unwrap();
        let s = session.data.lock().unwrap();
        println!("Input frames: {}, rate: {}", s.pcm.len(), s.rate);
        assert!(!s.failed && !s.pcm.is_empty());
    }
    #[test]
    fn preview_requires_quiet_tail(){
        let mut s=Samples{rate:16000,pcm:vec![0.;24000],preview_end:Some(16000),..Default::default()};
        assert!(quiet_tail(&s));
        s.pcm[18000]=0.02;
        assert!(!quiet_tail(&s));
        s.pcm[18000]=0.;
        s.pcm[15950]=0.02;
        assert!(!quiet_tail(&s));
    }
    #[test]
    fn conversion() {
        let mut s = Samples {
            rate: 48000,
            pcm: vec![0.; 48000],
            ..Default::default()
        };
        assert!(convert(&s).is_err());
        s.pcm[6000] = 0.04;
        assert_eq!(convert(&s).unwrap().len(), 27200);
    }
    #[test]
    fn inputs() {
        let v = microphones().unwrap();
        println!(
            "Default input: {:?}, count {}",
            v["default"],
            v["names"].as_array().unwrap().len()
        );
    }
    #[test]
    #[ignore = "Requires prepared local voice pack and sample"]
    fn offline_transcript() {
        let sample = std::fs::read("target/test.wav").unwrap();
        let offset = sample.windows(4).position(|v| v == b"data").unwrap() + 8;
        let pcm = sample[offset..]
            .chunks_exact(2)
            .map(|bytes| i16::from_le_bytes([bytes[0], bytes[1]]) as f32 / 32768.)
            .collect();
        let (quit, _receiver) = mpsc::channel();
        *MIC.lock().unwrap() = Some(Session {
            data: Arc::new(Mutex::new(Samples {
                pcm,
                rate: 16000,
                ..Default::default()
            })),
            quit,
        });
        let text = tauri::async_runtime::block_on(test_capture("preview".into(), "".into(), "en".into())).unwrap();
        println!("Preview while recording: {}", text["text"]);
        assert!(text["text"].as_str().unwrap().to_lowercase().contains("calculator"));
        assert!(operation("poll", "").is_ok());
        let audio = operation("stop", "").unwrap().1.unwrap();
        let text = tauri::async_runtime::block_on(crate::transcribe(audio, "en".into())).unwrap();
        println!("Transcript: {text}");
        assert!(text.to_lowercase().contains("calculator"));
    }
}
